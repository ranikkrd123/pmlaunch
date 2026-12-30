// Tests with the REAL Gemini: npm run ai:check
// Needs GEMINI_API_KEY in server/.env. Uses only computer voices from tests/fixtures: no student, no database, nothing switched on.
// The same code runs as in the app: gemini.js, live.js, the instructions and the checks of the answers.
// "--stand-in" is only for developing this file itself; its result is marked and is not a test of Gemini.
import fs from 'node:fs/promises';
import path from 'node:path';
import { env } from '../src/config/env.js';
import { AiError } from '../src/services/ai/errors.js';
import { checkModels, deleteFile, generateJson, uploadFile, waitUntilReady } from '../src/services/ai/gemini.js';
import { openLive } from '../src/services/ai/live.js';
import { SESSION_SYSTEM, VIDEO_SYSTEM, coachSystem, sessionTask, videoTask } from '../src/services/ai/prompts.js';
import { groundMistakes, sessionShape, videoShape } from '../src/services/ai/shapes.js';
import { tidy } from '../src/services/ai/videoAnalysis.js';

const standIn = process.argv.includes('--stand-in');
if (!env.aiReady) { console.error('GEMINI_API_KEY is not set. Put it in server/.env first. Nothing was tested.'); process.exit(2); }
if (!standIn && env.GEMINI_API_URL !== 'https://generativelanguage.googleapis.com') { console.error('GEMINI_API_URL does not point to Google. Nothing was tested.'); process.exit(2); }

// US dollars per million tokens, paid tier, from https://aistudio.google.com/docs/pricing on 30 December 2026. Only for the estimate at the end.
const PRICES = { video: { in: 1.5, out: 7.5 }, live: { TEXT: 0.75, AUDIO: 3, outTEXT: 4.5, outAUDIO: 12 } };
const spent = { video: 0, live: 0 }; let unpriced = 0;
const priceText = (u) => { spent.video += (u.inputTokens * PRICES.video.in + u.outputTokens * PRICES.video.out) / 1e6; };
function priceLive(u) {
  const part = (details, total, prefix) => { if (!details?.length) { unpriced += total ?? 0; return; } for (const d of details) spent.live += (d.tokenCount ?? 0) * (PRICES.live[prefix + d.modality] ?? PRICES.live[`${prefix}AUDIO`]) / 1e6; };
  part(u.promptTokensDetails, u.promptTokenCount, ''); part(u.responseTokensDetails, u.responseTokenCount, 'out');
}

const results = [];
const need = (ok, what) => { if (!ok) throw new Error(what); };
async function step(name, fn) {
  const t = Date.now(); let ok = true; let text;
  try { text = await fn(); } catch (e) { ok = false; text = `${e instanceof AiError ? `${e.code} ${e.status ?? ''} ` : ''}${e.message}`; }
  results.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name} (${((Date.now() - t) / 1000).toFixed(1)} s)\n${String(text).split('\n').map((l) => `      ${l}`).join('\n')}`);
}
/** Google is sometimes overloaded (503). The app tries again, up to five times; so does this. Every failure is printed. */
async function patient(request) {
  for (let n = 1; ; n += 1) {
    const t = Date.now();
    try { const r = await generateJson(request); console.log(`      (answer ${n > 1 ? `at try ${n} ` : ''}after ${((Date.now() - t) / 1000).toFixed(1)} s)`); return r; } catch (e) {
      console.log(`      (try ${n} failed after ${((Date.now() - t) / 1000).toFixed(1)} s: ${e.code ?? e.message} ${e.status ?? ''})`);
      if (!e.retry || n === 5) throw e;
      await new Promise((next) => { setTimeout(next, n * 10_000); });
    }
  }
}
const load = (name) => fs.readFile(path.join(import.meta.dirname, 'fixtures', name));
const pcmOf = (wav) => wav.subarray(wav.indexOf('data') + 8);
const answerSound = pcmOf(await load('speech.wav')); const interruptSound = pcmOf(await load('real-interrupt.wav'));

// ---- video ----
const TASK = {
  title: 'Introduce yourself at work', description: 'Introduce yourself to a new team.', learningObjectives: 'Say who you are and what you do', instructions: 'Answer all three questions in one video.', submissionType: 'video',
  day: { kind: 'training', dayNumber: 1, program: { title: 'Synthetic test program' }, phase: { title: 'Speaking basics' } },
};
const QUESTIONS = ['What is your name?', 'Where do you work and since when?', 'What is your biggest strength as a project manager?'].map((questionText) => ({ questionText }));
async function analyse(name, seconds) {
  const bytes = await load(name);
  const file = await uploadFile({ store: { read: async (_key, start, length) => bytes.subarray(start, start + length) }, key: name, size: bytes.length, mimeType: 'video/mp4' });
  try {
    await waitUntilReady(file, { pause: 1000 });
    const { data, usage } = await patient({ system: VIDEO_SYSTEM, schema: videoShape, parts: [{ fileData: { fileUri: file.uri, mimeType: file.mimeType } }, { text: videoTask({ task: TASK, phaseNumber: 1, questions: QUESTIONS, videos: [{ seconds }] }) }] });
    priceText(usage);
    return { ...tidy(data, [{ id: 1, durationSeconds: seconds }]), usage };
  } finally { need(await deleteFile(file), 'The copy at Google could not be deleted'); }
}

// ---- voice ----
const TOPIC = { title: 'Introducing yourself', about: 'Self introduction, daily sentences, basic grammar' };
/** One conversation. `script` gets helpers and drives it. */
function talk(level, script, extra) {
  return new Promise((yes, no) => {
    const opened = Date.now(); const lines = []; const usage = []; const waiters = []; let bytes = 0; let part = { student: '', coach: '' }; let sender = null; let over = false; const at = { audio: [], turn: 0 };
    const wait = (event, ms = 30_000) => new Promise((ok, bad) => { const t = setTimeout(() => bad(new Error(`No "${event}" within ${ms / 1000} s`)), ms); waiters.push({ event, ok: (v) => { clearTimeout(t); ok(v); } }); });
    const tell = (event, v) => { for (const w of waiters.filter((x) => x.event === event)) { waiters.splice(waiters.indexOf(w), 1); w.ok(v); } };
    const flush = () => { for (const role of ['student', 'coach']) if (part[role].trim()) lines.push({ seq: lines.length + 1, role, text: part[role].replace(/\s+/g, ' ').trim() }); part = { student: '', coach: '' }; };
    const end = (error, value) => { if (over) return; over = true; clearInterval(sender); live.close(); flush(); if (error) no(error); else yes({ ...value, lines, usage, bytes }); };
    const live = openLive({
      systemFor: () => coachSystem({ topic: TOPIC, days: [], level, weak: [], ...extra }),
      hello: () => 'The learner has just joined. Greet them in one short sentence, say what you will practise today, and ask your first question.',
      on(event, v) {
        if (event === 'audio') { bytes += v.data.length * 0.75; at.audio.push(Date.now()); }
        if (event === 'turn') at.turn = Date.now();
        if (event === 'text') part[v.role] += v.text;
        if (event === 'usage') { usage.push(v); priceLive(v); }
        if (event === 'turn' || event === 'interrupted') flush();
        if (event === 'closed' && !over) end(v.error ?? new Error('closed'));
        tell(event, v);
      },
    });
    /** Sends sound at the speed of speech, then silence like an open microphone. Resolves when the last word was sent. */
    const say = (pcm) => new Promise((done) => { let at = 0; clearInterval(sender); sender = setInterval(() => { const piece = pcm.subarray(at, at + 3200); at += 3200; live.audio(piece.length === 3200 ? piece : Buffer.concat([piece, Buffer.alloc(3200 - piece.length)])); if (at >= pcm.length) done(); }, 100); });
    /** Until the coach has answered and nobody has said anything for three seconds. Returns when the answer began. */
    const settle = async (spoken) => {
      for (const stop = Date.now() + 60_000; Date.now() < stop; await new Promise((n) => { setTimeout(n, 100); })) if (at.turn > spoken && at.turn >= (at.audio.at(-1) ?? 0) && Date.now() - at.turn > 3000) return at.audio.find((t) => t > spoken) ?? null;
      throw new Error('The coach did not finish an answer within 60 s');
    };
    script({ live, wait, say, settle, since: opened, text: () => part.coach }).then((v) => end(null, v), (e) => end(e));
  });
}
const words = (lines) => lines.filter((l) => l.role === 'coach').map((l) => l.text.split(' ').length);
const english = (lines) => !/[\u0900-\u097F]/.test(lines.filter((l) => l.role === 'coach').map((l) => l.text).join(' '));
const show = (lines) => lines.map((l) => `${l.role}: ${l.text}`).join('\n');
const conversations = {};
const exchange = (level) => step(`Voice, ${level}: greeting, hearing the learner, answering`, async () => {
  const r = await talk(level, async ({ live, wait, say, settle, since }) => {
    await wait('ready', 20_000); const connected = Date.now() - since; const asked = Date.now();
    live.greet(); await wait('audio'); const greeting = Date.now() - asked; await wait('turn', 45_000);
    await say(answerSound); const spoken = Date.now(); const began = await settle(spoken);
    return { connected, greeting, answer: began && began - spoken };
  });
  conversations[level] = r.lines;
  const heard = r.lines.filter((l) => l.role === 'student').map((l) => l.text).join(' ');
  need(standIn || /ravi|software|company/i.test(heard), `The learner was not understood: "${heard}"`);
  need(english(r.lines), 'The coach did not stay with English'); need(standIn || r.bytes > 24_000, 'Hardly any voice arrived');
  return `connected after ${r.connected} ms, greeting after ${r.greeting} ms, answer ${r.answer} ms after the last word (Google waits for a pause first)\ncoach words per turn: ${words(r.lines).join(', ')}\nprompt tokens per usage message: ${r.usage.map((u) => u.promptTokenCount).join(', ')}\n${show(r.lines)}`;
});

console.log(standIn ? 'STAND-IN: this is NOT a test of Gemini.\n' : `Real Gemini, ${new Date().toISOString()}, models ${env.GEMINI_MODEL} (generateContent) and ${env.GEMINI_LIVE_MODEL} (BidiGenerateContent)\n`);
await step('Key and models', async () => { const r = await checkModels(); for (const x of [r.video, r.coach]) need(x.ok, `${x.model}: ${x.message}`); return 'Both models can be used with this key'; });
if (!results[0]) { console.log('\nThe other tests need a working key and were not run.'); process.exit(1); }
await Promise.all([
  step('Video: transcript, corrections, task, missing answer', async () => {
    const r = await analyse('real-video.mp4', 19.7); const said = r.segments.map((s) => s.text).join(' ');
    const report = `"${said}"\n${r.mistakes.map((m) => `[${m.category}] ${m.original} -> ${m.corrected}`).join('\n')}\n${r.result.task.points.map((p) => `${p.covered}: ${p.requirement} (${p.note})`).join('\n')}\ntask: ${r.result.task.rating}; corrected answer: ${r.result.sampleAnswer}\ntokens: ${r.usage.inputTokens} in, ${r.usage.outputTokens} out`;
    if (standIn) return report;
    need(/meera|mira/i.test(said) && /software/i.test(said), `Transcript: ${report}`);
    need(/am work/i.test(said), `The transcript was corrected instead of written as spoken:\n${report}`);
    need(r.mistakes.length >= 3, `Fewer than 3 of at least 4 mistakes found:\n${report}`);
    need(r.result.task.points.some((p) => p.covered === 'no' && /strength/i.test(p.requirement)), `The missing answer was not noticed:\n${report}`);
    need(!/strength[^.\[]*\bis (?!\[)/i.test(r.result.sampleAnswer), `The corrected answer makes up a strength that nobody mentioned:\n${report}`);
    need(!/\b(he|she|himself|herself)\b/i.test(r.result.summary), `The summary guesses the gender: ${r.result.summary}\n${report}`);
    return report;
  }),
  step('Video without speech: nothing invented', async () => {
    const r = await analyse('valid.mp4', 3);
    if (!standIn) { need(r.speech !== 'clear', `speech: ${r.speech}, ${JSON.stringify(r.segments)}`); need(!r.mistakes.length && Object.values(r.result.areas).every((a) => a.rating === 'insufficient_evidence'), 'It judged a video without speech'); }
    return `speech: ${r.speech}, transcript parts: ${r.segments.length}, tokens: ${r.usage.inputTokens} in, ${r.usage.outputTokens} out`;
  }),
  exchange('beginner'), exchange('intermediate'), exchange('advanced'),
  step('Voice: interrupting the coach', async () => {
    const r = await talk('beginner', async ({ live, wait, say, settle }) => {
      await wait('ready', 20_000); live.greet(); await wait('audio');
      const started = Date.now(); const stop = wait('interrupted', 15_000).then(() => Date.now() - started); await say(interruptSound); const spoken = Date.now();
      const took = standIn ? 0 : await stop; if (standIn) stop.catch(() => {});
      await settle(spoken); return { took };
    });
    return `the coach stopped ${r.took} ms after the learner began to speak\n${show(r.lines)}`;
  }),
  step('Errors of Google are recognised: unreadable video', async () => {
    const small = Buffer.alloc(2000, 7); const seen = [];
    const file = await uploadFile({ store: { read: async (_k, a, n) => small.subarray(a, a + n) }, key: 'x', size: small.length, mimeType: 'video/mp4' });
    try { await waitUntilReady(file, { pause: 1000 }); await generateJson({ system: 'x', schema: sessionShape, parts: [{ fileData: { fileUri: file.uri, mimeType: 'video/mp4' } }] }); } catch (e) { seen.push(e.code); } finally { await deleteFile(file); }
    need(standIn || ['BAD_MEDIA', 'REJECTED'].includes(seen[0]), `unreadable video: ${seen[0]}`);
    return `unreadable video: ${seen[0] ?? 'accepted'}`;
  }),
]);
await step('Report of a conversation', async () => {
  const messages = conversations.intermediate ?? conversations.beginner; need(messages?.length, 'There is no conversation to report on');
  const { data, usage } = await patient({ system: SESSION_SYSTEM, schema: sessionShape, maxOutputTokens: 12_288, parts: [{ text: sessionTask({ topic: TOPIC, level: 'intermediate', dayNumber: 1, topics: [{ key: 'basics', title: TOPIC.title }], messages }) }] });
  priceText(usage);
  const mistakes = groundMistakes(data.mistakes, messages.filter((m) => m.role === 'student'));
  need(standIn || mistakes.length, 'No correction in a conversation with mistakes');
  return `${data.summary}\n${mistakes.map((m) => `${m.original} -> ${m.corrected}`).join('\n')}\nnext: ${data.nextTopicKey}, level: ${data.recommendedLevel} (${data.levelReason})\ntokens: ${usage.inputTokens} in, ${usage.outputTokens} out`;
});
// These two change the settings of this process, so they run last and alone.
await step('Errors of Google are recognised: wrong model name, wrong key', async () => {
  const { GEMINI_MODEL, GEMINI_API_KEY } = env; const code = () => generateJson({ system: 'x', schema: sessionShape, parts: [{ text: 'x' }] }).then(() => 'accepted', (e) => e.code);
  try {
    env.GEMINI_MODEL = 'gemini-does-not-exist'; const model = await code(); env.GEMINI_MODEL = GEMINI_MODEL;
    env.GEMINI_API_KEY = 'not-a-real-key'; const key = await code();
    need(standIn || (model === 'NO_MODEL' && key === 'BAD_KEY'), `model: ${model}, key: ${key}`); return `wrong model: ${model}, wrong key: ${key}`;
  } finally { Object.assign(env, { GEMINI_MODEL, GEMINI_API_KEY }); }
});
const failed = results.filter((ok) => !ok).length;
console.log(`\nEstimated cost at the prices of 30 December 2026: video and report ${spent.video.toFixed(4)} USD, voice ${spent.live.toFixed(4)} USD${unpriced ? `, plus ${unpriced} voice tokens that Google did not split by kind` : ''}. Your Google bill is what counts.`);
console.log(`${failed ? `${failed} of ${results.length} FAILED` : `ALL ${results.length} PASSED`}${standIn ? ' with the STAND-IN, not with Gemini' : ''}`);
process.exit(failed ? 1 : 0);
