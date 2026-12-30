import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { AgeNeeded, AiNote, Bubbles, LEVEL_NAMES, SessionReport } from '../../components/ai.jsx';
import { Mascot } from '../../components/play.jsx';
import { Async, Card, Empty, Field, Icon, PageHeader } from '../../components/ui.jsx';
import { api, errorInfo } from '../../lib/api.js';
import { dateTime, duration } from '../../lib/format.js';
import { useFetch, useFilters } from '../../lib/hooks.js';
import { closeMicrophone, converse, openMicrophone } from '../../lib/voice.js';

const LEVEL_TEXT = { beginner: 'Short, slow and easy questions about everyday things.', intermediate: 'Office situations with follow-up questions.', advanced: 'Client meetings and job interviews, as in real life.' };

export function Coach() {
  const q = useFetch('/student/ai/coach');
  const [talk, setTalk] = useState(null);
  if (talk) return <Live {...talk} />;
  return <><PageHeader title="Speaking coach" sub="A live conversation in English" /><Async q={q}>{(d) => <Setup key={d.level} d={d} onTalk={setTalk} setData={q.setData} reload={q.reload} />}</Async></>;
}

function Setup({ d, onTalk, setData, reload }) {
  const [filters] = useFilters();
  const open = d.topics.filter((t) => t.open);
  const [level, setLevel] = useState(d.level);
  const [topicKey, setTopicKey] = useState(() => (open.find((t) => t.key === filters.topic) ?? open.at(-1))?.key);
  const [taskId, setTaskId] = useState('');
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState('');
  const topic = open.find((t) => t.key === topicKey);
  if (d.needsAge) return <AgeNeeded />;
  if (!d.available) return <Card><Empty icon="mic-mute" title="The speaking coach is switched off">Your trainer can switch it on.</Empty></Card>;
  if (!topic) return <Card><Empty icon="unlock" title="The coach opens with your first training day">You then talk about the topics you are learning.</Empty></Card>;
  const left = d.sessions.limit - d.sessions.used;
  const start = async (running) => {
    if (busy) return;
    setError(''); setBusy('Waiting for the microphone');
    let microphone;
    try {
      microphone = await openMicrophone(); // first the microphone, so that a refusal does not use up a conversation
      setBusy('Calling the coach');
      const session = running ?? (await api.post('/student/ai/coach/sessions', { level, topicKey, taskId: taskId || null })).data;
      onTalk({ session, microphone });
    } catch (e) {
      if (microphone) closeMicrophone(microphone);
      setError(e.mic ? e.message : errorInfo(e).message); setBusy(null);
      if (running) reload();
    }
  };
  const accept = async () => { try { setData((await api.put('/student/ai/coach/level', { level: d.suggestedLevel })).data); } catch (e) { setError(errorInfo(e).message); } };
  return (
    <div className="coach-setup">
      <div className="stack">
        {d.running && <div className="alert alert-warning d-flex flex-wrap gap-2 align-items-center mb-0"><span className="flex-grow-1"><b>Your conversation is still open:</b> {d.running.topicTitle}</span><button type="button" className="btn btn-primary" disabled={Boolean(busy)} onClick={() => start(d.running)}>Continue</button></div>}
        {d.suggestedLevel && <div className="alert alert-light border d-flex flex-wrap gap-2 align-items-center mb-0"><span className="flex-grow-1"><b>{LEVEL_NAMES[d.suggestedLevel]} may suit you better,</b> going by your last conversations. You decide.</span><button type="button" className="btn btn-outline-secondary btn-sm" onClick={accept}>Change to {LEVEL_NAMES[d.suggestedLevel]}</button></div>}
        <Card title="Level" icon="bar-chart"><div className="choices" role="radiogroup" aria-label="Level">{d.levels.map((l) => <label key={l} className={level === l ? 'on' : ''}><input type="radio" name="level" checked={level === l} onChange={() => setLevel(l)} /><b>{LEVEL_NAMES[l]}</b><small>{LEVEL_TEXT[l]}</small></label>)}</div></Card>
        <Card title="Topic" icon="chat-dots" action={<small className="text-secondary">You are on day {d.currentDay}</small>}>
          <div className="choices" role="radiogroup" aria-label="Topic">{d.topics.map((t) => <label key={t.key} className={`${topicKey === t.key ? 'on' : ''} ${t.open ? '' : 'locked'}`}><input type="radio" name="topic" disabled={!t.open} checked={topicKey === t.key} onChange={() => { setTopicKey(t.key); setTaskId(''); }} /><b>{!t.open && <Icon name="lock-fill" />} {t.title}</b><small>{t.open ? t.about : `Opens from day ${t.from}`}</small></label>)}</div>
          <Field className="mt-3" label="Lesson" hint="Talk about one lesson, or about everything you have opened in this topic." value={taskId} onChange={(e) => setTaskId(e.target.value)} options={[{ value: '', label: 'All opened lessons' }, ...topic.days.map((x) => ({ value: x.taskId, label: `Day ${x.dayNumber}: ${x.title}` }))]} />
        </Card>
      </div>
      <Card className="coach-start">
        <Mascot size={132} />
        <h2>{topic.title}</h2><p className="text-secondary">{LEVEL_NAMES[level]}, up to {d.maxSessionMinutes} minutes</p>
        {error && <div className="alert alert-danger py-2" role="alert">{error}</div>}
        <button type="button" className="btn btn-primary btn-lg w-100" disabled={Boolean(busy) || left <= 0} onClick={() => start()}>{busy ? <><span className="spinner-border spinner-border-sm me-2" />{busy}…</> : <><Icon name="mic-fill" className="me-2" />Start talking</>}</button>
        <p className="mt-2 mb-3">{left > 0 ? `${left} of ${d.sessions.limit} conversations left today` : 'You have used all conversations for today. Come back tomorrow.'}</p>
        <AiNote>You talk with an AI. Your voice is sent to Google Gemini while you talk and is not recorded. The written transcript is saved for you and your trainer. Do not say private things such as passwords or addresses.</AiNote>
      </Card>
    </div>
  );
}

const REASONS = { not_allowed: 'Your access to AI was closed. Ask your trainer.', time_limit: 'The time is over.', silent: 'The conversation ended because nothing was said for a while.', connection_lost: 'The connection to the coach was lost. Everything said so far is saved.', offline: 'Your internet connection was lost. Everything said so far is saved.', left: 'The conversation ended because the page was closed.', server_restart: 'The conversation was interrupted. Everything said so far is saved.', gone: 'This conversation has ended.' };
function Live({ session, microphone }) {
  const navigate = useNavigate();
  const [messages, setMessages] = useState(session.messages);
  const [open, setOpen] = useState(session.open ?? {});
  const [state, setState] = useState('connecting'); // connecting, on, offline, ended
  const [speaking, setSpeaking] = useState(false);
  const [level, setLevel] = useState(0);
  const [muted, setMuted] = useState(false);
  const [captions, setCaptions] = useState(true);
  const [notice, setNotice] = useState('');
  const [begin, setBegin] = useState(Date.now() - session.elapsed * 1000);
  const [now, setNow] = useState(Date.now());
  const link = useRef(null); const box = useRef(null); const lastTalk = useRef(0);

  useEffect(() => {
    let closed = false;
    // On the next tick: React mounts twice during development, and the first round must not touch the microphone.
    const timer = setTimeout(() => { link.current = converse({ id: session.id, microphone, on(e) {
      if (closed) return;
      if (e.t === 'state') { setMessages(e.messages); setOpen(e.open); setBegin(Date.now() - e.elapsed * 1000); setState('on'); }
      if (e.t === 'ready') setState('on');
      if (e.t === 'reconnecting' || e.t === 'offline') setState('offline');
      if (e.t === 'text') setOpen((o) => ({ ...o, [e.role]: (o[e.role] ?? '') + e.text }));
      if (e.t === 'message') { setMessages((l) => (l.some((m) => m.seq === e.seq) ? l : [...l, e])); setOpen((o) => ({ ...o, [e.role]: '' })); }
      if (e.t === 'speaking') setSpeaking(e.on);
      if (e.t === 'mic') { if (e.level > 0.02) lastTalk.current = Date.now(); setLevel(e.level); }
      if (e.t === 'micLost') setNotice('The microphone was disconnected. End the conversation and start again.');
      if (e.t === 'replaced') { setState('ended'); setNotice('This conversation was opened in another window.'); }
      if (e.t === 'ended') { setState('ended'); if (e.reason === 'student') navigate(`/student/ai-speaking-coach/${session.id}`, { replace: true }); else setNotice(REASONS[e.reason] ?? REASONS.gone); }
    } }); });
    let lock; navigator.wakeLock?.request('screen').then((l) => { if (closed) l.release(); else lock = l; }, () => {}); // the screen of a phone stays on
    return () => { closed = true; clearTimeout(timer); link.current?.stop(); lock?.release().catch(() => {}); };
  }, [session.id, microphone, navigate]);
  useEffect(() => { if (state === 'ended') return undefined; const t = setInterval(() => setNow(Date.now()), 500); return () => clearInterval(t); }, [state]);
  useEffect(() => { if (box.current) box.current.scrollTop = box.current.scrollHeight; }, [messages, open]);

  const [ending, setEnding] = useState(false);
  const end = async () => {
    setEnding(true);
    try { await api.post(`/student/ai/coach/sessions/${session.id}/end`); navigate(`/student/ai-speaking-coach/${session.id}`, { replace: true }); } catch (e) {
      if (errorInfo(e).code === 'SESSION_ENDED') navigate(`/student/ai-speaking-coach/${session.id}`, { replace: true }); else { setNotice(errorInfo(e).message); setEnding(false); }
    }
  };
  const passed = Math.max(0, Math.min(session.limitSeconds, (now - begin) / 1000));
  const left = session.limitSeconds - passed;
  const talking = !muted && !speaking && now - lastTalk.current < 900;
  const label = { connecting: 'Connecting', offline: 'Connecting again', ended: 'Conversation ended' }[state] ?? (speaking ? 'The coach is speaking' : muted ? 'Your microphone is off' : talking ? 'Listening to you' : 'Your turn to speak');
  return (
    <div className="live">
      <header className="live-head"><div className="min-w-0"><h1 className="text-truncate">{session.topicTitle}</h1><div className="text-secondary">Day {session.dayNumber}, {LEVEL_NAMES[session.level]}</div></div>
        <div className={`live-time ${left <= 60 ? 'soon' : ''}`}><Icon name="clock" /> <span role="timer">{duration(Math.floor(passed))}</span> <small>of {duration(session.limitSeconds)}</small></div></header>
      <section className={`stage ${state === 'on' ? (speaking ? 'coach-on' : talking ? 'student-on' : '') : 'off'}`}>
        <div className="coach-face"><span className="halo" /><Mascot size={150} mood={state === 'ended' ? 'sleep' : 'happy'} /></div>
        <p className="live-state" role="status">{label}</p>
        <div className="mic-meter" aria-hidden="true">{[0.5, 0.8, 1, 0.8, 0.5].map((k, i) => <i key={i} style={{ height: `${8 + Math.min(1, level * 7) * k * 34}px` }} />)}</div>
        {left <= 60 && state === 'on' && <p className="text-secondary mb-0">Less than a minute left</p>}
        {notice && <div className="alert alert-warning py-2 mb-0" role="alert">{notice}</div>}
        <div className="live-buttons">
          {state === 'ended' ? <button type="button" className="btn btn-primary" onClick={() => navigate(`/student/ai-speaking-coach/${session.id}`, { replace: true })}>See the report</button> : <>
            <button type="button" className={`round ${muted ? 'muted' : ''}`} aria-pressed={muted} onClick={() => { link.current?.mute(!muted); setMuted(!muted); }}><Icon name={muted ? 'mic-mute-fill' : 'mic-fill'} /><span>{muted ? 'Unmute' : 'Mute'}</span></button>
            <button type="button" className="round end" disabled={ending} onClick={end}><Icon name="telephone-x-fill" /><span>End</span></button>
            <button type="button" className="round" aria-pressed={captions} onClick={() => setCaptions(!captions)}><Icon name={captions ? 'chat-text-fill' : 'chat-text'} /><span>{captions ? 'Voice only' : 'Show text'}</span></button></>}
        </div>
      </section>
      {captions && <section className="panel live-text" aria-label="Transcript"><div className="panel-body" ref={box}>{messages.length || open.coach || open.student ? <Bubbles messages={messages} open={open} /> : <p className="text-secondary text-center m-0">What you both say appears here.</p>}</div></section>}
    </div>
  );
}

export function CoachReport() {
  const { id } = useParams();
  const q = useFetch(`/student/ai/coach/sessions/${id}`);
  const waiting = ['queued', 'processing'].includes(q.data?.reportStatus);
  const { reload } = q;
  useEffect(() => { if (!waiting) return undefined; const t = setInterval(() => document.visibilityState === 'visible' && reload(), 4000); return () => clearInterval(t); }, [waiting, reload]);
  return <Async q={q}>{(s) => <><PageHeader title={s.topicTitle} sub={`Conversation on ${dateTime(s.startedAt)}`} />{REASONS[s.endReason] && s.endReason !== 'gone' && <p className="text-secondary">{REASONS[s.endReason]}</p>}<SessionReport s={s} /></>}</Async>;
}
