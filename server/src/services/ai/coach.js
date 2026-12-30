// The live conversation. The browser sends sound with normal HTTPS requests and gets sound and text back on one long answer;
// this server holds the WebSocket to Gemini. That keeps the key here, lets the server enforce every limit, and works on hosting
// that allows WebSockets only from the server to the outside.
import { AiMessage, AiPreference, AiRecommendation, AiSession, User, sequelize } from '../../models/index.js';
import { env } from '../../config/env.js';
import { HttpError, conflict, invalid } from '../../utils/errors.js';
import { getSettings } from '../settings.js';
import { openTopics } from './curriculum.js';
import { requireAdult } from './eligibility.js';
import { AiError, toAiError } from './errors.js';
import { usageOf } from './gemini.js';
import { openLive } from './live.js';
import { COACH_CONTINUE, COACH_START, coachSystem } from './prompts.js';
import { kickAi } from './queue.js';
import { expiryFrom } from './retention.js';
import { wordsOf } from './report.js';
import { recordUsage, today } from './usage.js';

const LISTENER_GONE = 30_000; // the student closed the page or lost the internet
const SILENT = 4 * 60_000;
const CHECK = 5000;
const BYTES_PER_SECOND = 32_000; // 16 kHz, 16 bit, mono
const live = new Map(); // session id -> running conversation of this process
export const liveCount = () => live.size;

async function prepare(userId, { topicKey, taskId, level }) {
  const { ai } = await getSettings();
  if (!env.aiReady || !ai.coachEnabled) throw conflict('The speaking coach is switched off at the moment.', { code: 'AI_NOT_POSSIBLE' });
  await requireAdult(userId);
  if (!ai.levels.includes(level)) throw invalid('This level is not available', { level: 'Choose another level' });
  const { program, currentDay, topics } = await openTopics(userId);
  const topic = topics.find((t) => t.key === topicKey);
  const days = taskId ? topic?.days.filter((d) => d.taskId === taskId) : topic?.days;
  if (!days?.length) throw conflict('This topic opens later in your training.', { code: 'TOPIC_LOCKED' });
  if (live.size >= ai.sessionsAtOnce) throw conflict('All places are in use at the moment. Try again in a few minutes.', { code: 'AI_BUSY' });
  const weak = (await AiRecommendation.findAll({ where: { userId }, order: [['id', 'DESC']], limit: 5 })).map((r) => r.weakness);
  return { ai, program, currentDay, topic, days, weak: [...new Set(weak)], level, taskId };
}

/** Starts a conversation. Answers only after Gemini is really connected. */
export async function startSession(userId, input) {
  const plan = await prepare(userId, input);
  for (const s of live.values()) if (s.userId === userId) await s.finish('replaced');
  const row = await sequelize.transaction(async (transaction) => {
    await User.findByPk(userId, { transaction, lock: transaction.LOCK.UPDATE });
    const used = (await AiSession.findAll({ where: { userId, createdAt: today() }, attributes: ['status'], transaction }));
    if (used.some((s) => s.status === 'connecting')) throw conflict('A conversation is already starting. Wait a moment.', { code: 'AI_BUSY' });
    if (used.filter((s) => s.status !== 'failed').length >= plan.ai.sessionsPerStudentPerDay) throw conflict('You have used all conversations for today. Come back tomorrow.', { code: 'AI_LIMIT' });
    await AiPreference.upsert({ userId, level: plan.level }, { transaction });
    return AiSession.create({ userId, programId: plan.program.id, taskId: plan.taskId ?? null, dayNumber: plan.taskId ? plan.days[0].dayNumber : plan.currentDay, topicKey: plan.topic.key, level: plan.level, model: env.GEMINI_LIVE_MODEL, expiresAt: expiryFrom() }, { transaction });
  });
  const session = createSession(row, plan);
  live.set(row.id, session);
  try { await session.started; } catch (error) {
    const e = toAiError(error, `coach ${row.id}`);
    throw new HttpError(503, `${e.message} Try again in a few minutes.`, { code: 'AI_UNAVAILABLE' });
  }
  return session.state();
}

function createSession(row, plan) {
  const openedAt = Date.now(); let startedAt = null; let status = 'connecting';
  let listener = null; let listenerLeft = Date.now(); let lastTalk = Date.now(); let lastSaved = Date.now(); let bytes = 0;
  const messages = []; // finished parts, as stored
  let part = { student: '', coach: '', next: '', coachAt: 0 }; let saving = Promise.resolve(); let finishing = null;
  const tokens = { input: 0, output: 0, total: 0 }; let started; let refused;
  const ready = new Promise((yes, no) => { started = yes; refused = no; });
  ready.catch(() => {});
  const seconds = () => (startedAt ? Math.round((Date.now() - startedAt) / 1000) : 0);
  const limit = plan.ai.maxSessionMinutes * 60;
  const emit = (event) => {
    if (!listener) return;
    if (listener.writableLength > 4 * 1024 * 1024) { listener.destroy(); return; } // a connection that no longer takes data
    listener.write(`${JSON.stringify(event)}\n`);
  };

  function store(role, text) {
    const clean = text.replace(/\s+/g, ' ').trim().slice(0, 8000);
    if (!clean) return;
    const m = { seq: messages.length + 1, role, text: clean, atSeconds: seconds() };
    messages.push(m);
    emit({ t: 'message', ...m });
    saving = saving.then(() => AiMessage.create({ sessionId: row.id, ...m })).catch((e) => console.error(`AI coach ${row.id}: message not saved`, e.name));
  }
  /** Both sides of one exchange are stored together, because the text of the student can arrive after the answer has begun. */
  function flush() {
    const p = part;
    part = { student: p.next, coach: '', next: '', coachAt: 0 };
    store('student', p.student); store('coach', p.coach);
  }
  const handlers = {
    ready({ again }) {
      if (!again) {
        startedAt = Date.now(); status = 'active';
        saving = saving.then(() => AiSession.update({ status, startedAt: new Date(startedAt), lastSeenAt: new Date() }, { where: { id: row.id } }));
        saving.then(started, refused);
      }
      emit({ t: 'ready' });
    },
    reconnecting() { emit({ t: 'reconnecting' }); },
    audio({ data, rate }) { emit({ t: 'audio', data, rate }); },
    text({ role, text }) {
      if (role === 'coach') { part.coachAt ||= Date.now(); part.coach += text; } else {
        lastTalk = Date.now();
        if (part.coach && Date.now() - part.coachAt > 2000) part.next += text; else part.student += text;
      }
      emit({ t: 'text', role, text });
    },
    interrupted() { emit({ t: 'interrupted' }); flush(); },
    turn() { flush(); emit({ t: 'turn' }); },
    usage(u) { const x = usageOf(u); tokens.input += x.inputTokens ?? 0; tokens.output += x.outputTokens ?? 0; tokens.total += x.totalTokens ?? 0; },
    closed({ error }) { if (!finishing) { if (error && startedAt) toAiError(error, `coach ${row.id}`); finish('connection_lost', error ?? new AiError('UNAVAILABLE')); } },
  };
  const gemini = openLive({
    on: (event, value) => handlers[event](value ?? {}),
    systemFor: (fresh) => coachSystem({ ...plan, days: plan.days.slice(-8).map((d) => ({ dayNumber: d.dayNumber, title: d.title, goals: d.task.learningObjectives })), recent: fresh ? messages.slice(-12) : null }),
    hello: (again) => (again ? COACH_CONTINUE : COACH_START),
  });

  const timer = setInterval(() => {
    const now = Date.now();
    if (startedAt && seconds() >= limit) finish('time_limit');
    else if (!listener && startedAt && now - listenerLeft > LISTENER_GONE) finish('left');
    else if (startedAt && now - lastTalk > SILENT) finish('silent');
    else {
      emit({ t: 'ping', elapsed: seconds() });
      if (startedAt && now - lastSaved > 30_000) { lastSaved = now; AiSession.update({ lastSeenAt: new Date(), ...counts() }, { where: { id: row.id, status: 'active' } }).catch(() => {}); }
    }
  }, CHECK);
  const counts = () => { const own = messages.filter((m) => m.role === 'student'); return { studentMessages: own.length, studentWords: own.reduce((n, m) => n + wordsOf(m.text), 0) }; };

  function finish(reason, error) {
    if (finishing) return finishing;
    // Starts on the next tick: closing the connection below reports back here and must find `finishing` set.
    finishing = Promise.resolve().then(async () => {
      clearInterval(timer);
      const duration = seconds();
      flush(); if (part.student) flush();
      gemini.close();
      live.delete(row.id);
      await saving.catch(() => {});
      const c = counts();
      await AiSession.update({
        status: startedAt ? 'ended' : 'failed', endReason: reason, endedAt: new Date(), expiresAt: expiryFrom(), lastSeenAt: new Date(), durationSeconds: duration, ...c, errorCode: error?.code ?? null,
        reportStatus: startedAt && c.studentMessages ? 'queued' : 'none',
      }, { where: { id: row.id } });
      await recordUsage({ userId: row.userId, module: 'coach', sessionId: row.id, model: env.GEMINI_LIVE_MODEL, mediaSeconds: duration, startedAt: openedAt, error, usage: { inputTokens: tokens.input, outputTokens: tokens.output, totalTokens: tokens.total } });
      emit({ t: 'ended', reason });
      listener?.end(); listener = null;
      if (!startedAt) refused(error ?? new AiError('UNAVAILABLE'));
      kickAi();
    }).catch((e) => { console.error(`AI coach ${row.id}: could not close`, e.name, e.message); refused(new AiError('INTERNAL')); });
    return finishing;
  }

  return {
    userId: row.userId, started: ready, finish,
    state: () => ({
      id: row.id, status, topicKey: plan.topic.key, topicTitle: plan.topic.title, dayNumber: row.dayNumber, level: plan.level, elapsed: seconds(), limitSeconds: limit,
      messages, open: { student: part.student, coach: part.coach },
    }),
    /** The newest page listens; an older one is told to stop. */
    listen(res) {
      if (listener) { emit({ t: 'replaced' }); listener.end(); }
      listener = res;
      emit({ t: 'state', ...this.state() });
      lastTalk = Date.now();
      gemini.greet();
      res.on('close', () => { if (listener === res) { listener = null; listenerLeft = Date.now(); } });
    },
    audio(pcm) {
      bytes += pcm.length;
      // Sound cannot arrive faster than it is spoken. More than that is not a microphone.
      if (!startedAt || bytes > (seconds() + 15) * BYTES_PER_SECOND * 1.2) return false;
      gemini.audio(pcm);
      return true;
    },
  };
}

export function runningSession(id, userId) {
  const s = live.get(id);
  if (!s || s.userId !== userId) throw conflict('This conversation has ended.', { code: 'SESSION_ENDED' });
  return s;
}
/** The conversation a student left open, for example after a reload. */
export const currentSession = (userId) => [...live.values()].find((s) => s.userId === userId)?.state() ?? null;
/** The permission of a student was taken away. */
export const endFor = (userId, reason) => Promise.all([...live.values()].filter((s) => s.userId === userId).map((s) => s.finish(reason)));
export const stopCoach = () => Promise.all([...live.values()].map((s) => s.finish('server_restart')));
