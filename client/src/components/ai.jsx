import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api.js';
import { date, dateTime, duration } from '../lib/format.js';
import { useFetch } from '../lib/hooks.js';
import { Card, Empty, Icon, Status, VideoPlayer, useAction } from './ui.jsx';

export const LEVEL_NAMES = { beginner: 'Beginner', intermediate: 'Intermediate', advanced: 'Advanced' };
const RATING = {
  strong: ['Strong', 'check-circle-fill', 'good'], good: ['Good', 'check-circle', 'good'], developing: ['Getting there', 'arrow-up-circle', 'info'], needs_work: ['Needs practice', 'bullseye', 'warn'],
  insufficient_evidence: ['Not enough evidence', 'question-circle', 'neutral'], on_task: ['Fits the task', 'check-circle-fill', 'good'], partly_on_task: ['Fits in part', 'circle-half', 'warn'], off_task: ['Does not fit the task', 'x-circle', 'bad'],
  yes: ['Covered', 'check-circle', 'good'], partly: ['In part', 'circle-half', 'warn'], no: ['Missing', 'x-circle', 'bad'],
};
export const Rating = ({ value }) => { const [label, icon, tone] = RATING[value] ?? [value, 'circle', 'neutral']; return <span className={`status status-${tone}`}><Icon name={icon} />{label}</span>; };
export const SPEECH = { clear: 'Clear', partly_clear: 'Mostly clear', unclear: 'Hard to understand', none: 'No speech found' };

export const AiNote = ({ children }) => <p className="ai-note"><Icon name="stars" /><span>{children ?? 'Made by AI, so it can contain mistakes. It is practice advice and never changes your marks. Your trainer decides about marks and approval.'}</span></p>;
/** Tells students before they hand in a video where it goes. */
export function AiVideoNotice({ type }) {
  const q = useFetch(type === 'written' || type === 'document' ? null : '/student/ai/overview');
  return q.data?.can.video ? <p className="ai-note mt-3 mb-0"><Icon name="stars" /><span>For AI feedback, a video is also sent to Google Gemini. Your name is not sent, and the copy at Google is removed after the analysis.</span></p> : null;
}

/** For students whose age nobody has checked yet. The server decides this, not the page. */
export const AgeNeeded = () => <Card><Empty icon="person-badge" title="Your age has to be checked first">AI practice is only for students aged 18 or older. Show your trainer an official document with your date of birth. The rest of your training works without it.</Empty></Card>;
const Until = ({ at }) => (at ? <p className="text-secondary small mb-0"><Icon name="clock-history" /> The transcript and this feedback are deleted on {date(at)}. Your video and your marks stay.</p> : null);
const Gone = ({ children }) => <Empty icon="clock-history" title="Deleted after 90 days">{children}</Empty>;

/** Without comments when every area has its own card below. */
export const Areas = ({ areas, short }) => (
  <dl className={`areas ${short ? 'short' : ''}`}>{areas.map((a) => <div key={a.key}><dt>{a.label}<Rating value={a.rating} /></dt>{!short && <dd>{a.comment}</dd>}</div>)}</dl>
);
const None = ({ children }) => <p className="none"><Icon name="check2-circle" />{children}</p>;
export function Mistakes({ items, onSeek, empty = 'No mistakes of this kind were found' }) {
  if (!items.length) return <None>{empty}</None>;
  return (
    <ul className="mistakes">{items.map((m) => (
      <li key={m.id}>
        <div className="mistake-head"><span className="tag">{m.categoryLabel}</span>{m.startSeconds != null && onSeek && <button type="button" className="btn btn-link btn-sm p-0" onClick={() => onSeek(m)} aria-label={`Play the video at ${duration(m.startSeconds)}`}><Icon name="play-circle" /> {duration(m.startSeconds)}</button>}</div>
        <p className="said"><Icon name="x-lg" /><span className="visually-hidden">You said:</span> {m.original}</p>
        <p className="better"><Icon name="check-lg" /><span className="visually-hidden">Better:</span> {m.corrected}</p>
        <p className="text-secondary mb-0">{m.explanation}</p>
      </li>
    ))}</ul>
  );
}
export const Advice = ({ items, empty = 'No weak areas were found' }) => (items.length ? (
  <ul className="advice">{items.map((w) => <li key={w.id}><span className="tag">{w.categoryLabel}</span><b className="d-block">{w.weakness}</b><p>{w.recommendation}</p><p className="exercise"><Icon name="pencil-square" /><span><b>Try this today:</b> {w.practice}</span></p></li>)}</ul>
) : <None>{empty}</None>);
export const Points = ({ items, icon = 'hand-thumbs-up' }) => <ul className="points">{items.map((x) => <li key={x}><Icon name={icon} />{x}</li>)}</ul>;

/** The conversation as chat bubbles. */
export const Bubbles = ({ messages, open, me = 'You' }) => (
  <div className="bubbles">{messages.map((m) => <div key={m.seq} className={`bubble ${m.role}`}><small>{m.role === 'coach' ? 'Coach' : me}{m.atSeconds != null && `, ${duration(m.atSeconds)}`}</small>{m.text}</div>)}
    {['student', 'coach'].map((r) => open?.[r] && <div key={r} className={`bubble open ${r}`}><small>{r === 'coach' ? 'Coach' : 'You'}</small>{open[r]}</div>)}</div>
);

/** Card on a submission page: state of the AI feedback and the way to it. */
export function AiFeedbackLink({ id, files, admin }) {
  const video = files.some((f) => f.kind === 'video');
  const base = admin ? '/admin' : '/student';
  const q = useFetch(video ? `${base}/ai/submissions/${id}/analysis` : null);
  const a = q.data?.analysis;
  if (!q.data || (!a && q.data.blocked?.code === 'off')) return null;
  return (
    <Card title="AI feedback" icon="stars" action={a && <Status value={a.status} />}>
      <p>{a?.status === 'completed' ? a.summary : a?.error ?? (a ? 'The feedback is being prepared. This can take a few minutes.' : q.data.blocked?.message ?? 'There is no AI feedback for this version yet.')}</p>
      <Link className="btn btn-outline-secondary btn-sm" to={`${base}/ai/feedback/${id}`}>{a?.status === 'completed' ? 'Open AI feedback' : 'Details'}</Link>
    </Card>
  );
}

/** Way into the AI section from the dashboard. Hidden while everything is switched off. */
export function AiTeaser() {
  const { data: d } = useFetch('/student/ai/overview');
  if (!d || (!d.can.coach && !d.can.video)) return null;
  const left = d.limits.sessions.limit - d.limits.sessions.used;
  return (
    <Card title="AI practice" icon="stars" action={<Link to="/student/ai">Overview</Link>}>
      {d.advice[0] ? <p><b>Practise next:</b> {d.advice[0].weakness}. {d.advice[0].practice}</p> : <p>{d.can.coach ? 'Talk with the coach about the topics of your training.' : 'You get AI feedback after you submit a video.'}</p>}
      {d.can.coach && <Link className="btn btn-primary w-100" to="/student/ai-speaking-coach"><Icon name="mic-fill" className="me-2" />{left > 0 ? 'Talk to the coach' : 'Speaking coach'}</Link>}
    </Card>
  );
}

const WORKING = ['queued', 'processing'];
/** Full feedback for one submission version, for the student and for the trainer. */
export function Feedback({ data: d, reload, base, side }) {
  const { analysis: a } = d;
  const [run, busy] = useAction();
  const videos = useRef({});
  const [now, setNow] = useState({});
  const waiting = WORKING.includes(a?.status);
  useEffect(() => { if (!waiting) return undefined; const t = setInterval(() => document.visibilityState === 'visible' && reload(), 8000); return () => clearInterval(t); }, [waiting, reload]);
  const start = () => run(async () => { await api.post(`${base}/ai/submissions/${d.submission.id}/analysis`); reload(); }, 'AI feedback requested');
  const seek = ({ fileId, startSeconds }) => { const v = videos.current[fileId]?.current; if (!v) return; v.currentTime = startSeconds; v.play().catch(() => {}); v.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); };
  const versions = d.versions.length > 1 && <Card title="All attempts" flush>{d.versions.map((v) => <Link key={v.id} className="list-row" aria-current={v.id === d.submission.id ? 'page' : undefined} to={`${base}/ai/feedback/${v.id}`}><span className="flex-grow-1"><b>Attempt {v.attempt}</b>{v.id === d.submission.id && ' (open now)'}<small className="d-block text-secondary">{dateTime(v.submittedAt)}</small></span>{v.aiStatus ? <Status value={v.aiStatus} /> : <span className="text-secondary">No AI feedback</span>}</Link>)}</Card>;
  const player = <Card>{d.videos.map((f, i) => <SegmentVideo key={f.id} file={f} label={d.videos.length > 1 && `Video ${i + 1}`} store={videos} onTime={(t) => setNow({ fileId: f.id, t })} />)}</Card>;

  if (a?.status !== 'completed') return (
    <div className="review-grid"><div className="stack">{player}</div><div className="stack">
      <Card>{waiting ? <div className="state" role="status"><span className="dots" aria-hidden="true"><i /><i /><i /></span><p className="fw-semibold mb-1">{a.willRetry ? 'This takes longer than usual' : 'Your video is being analysed'}</p><p className="text-secondary mb-0">{a.willRetry ? `${a.error} The next try is planned for ${dateTime(a.nextAttemptAt)}. You do not have to do anything.` : 'This takes a few minutes. You can leave this page; a notification tells you when it is ready.'}</p></div> : a?.status === 'expired' ? <Gone>AI feedback is kept for 90 days. The video, the marks and the feedback of the trainer are still there.</Gone> : (
        <Empty icon={a ? 'exclamation-triangle' : 'stars'} title={a ? 'The feedback could not be made' : 'No AI feedback for this version'}><p>{d.blocked?.message ?? a?.error ?? 'You can ask for it now.'}</p>{!d.blocked && <button type="button" className="btn btn-primary" disabled={busy} onClick={start}>{a ? 'Try again' : 'Get AI feedback'}</button>}</Empty>)}</Card>
      {side}{versions}</div></div>
  );
  const of = (...c) => a.mistakes.filter((m) => c.includes(m.category));
  const area = (key) => a.areas.find((x) => x.key === key);
  return (
    <>
      <AiNote>{base === '/admin' ? 'Made by AI, so it can contain mistakes. It does not change marks or approval: only your evaluation counts.' : undefined}</AiNote>
      <div className="review-grid">
        <div className="stack">
          {player}
          <Card title="Transcript" icon="card-text" action={<small className="text-secondary">{SPEECH[a.speech]}{a.primaryLanguage && `, mainly ${a.primaryLanguage}`}</small>}>
            {a.segments.length ? <ol className="segments">{a.segments.map((s) => <li key={s.seq} className={now.fileId === s.fileId && now.t >= s.startSeconds && now.t < s.endSeconds ? 'now' : ''}><button type="button" onClick={() => seek(s)} aria-label={`Play from ${duration(s.startSeconds)}`}><Icon name="play-fill" />{duration(s.startSeconds)}</button><span className={s.unclear ? 'text-secondary fst-italic' : ''}>{s.text}{s.unclear && <small> (unclear)</small>}{s.language && s.language !== a.primaryLanguage && <span className="tag ms-2">{s.language}</span>}</span></li>)}</ol> : <Empty icon="mic-mute" title="No speech was found in this video" />}
          </Card>
          <Card title="The task" icon="clipboard-check" action={<Rating value={a.task.rating} />}><p>{area('task_relevance')?.comment}</p>{a.task.points.length > 0 && <ul className="task-points">{a.task.points.map((p) => <li key={p.requirement}><span className="flex-grow-1"><b>{p.requirement}</b><small className="d-block text-secondary">{p.note}</small></span><Rating value={p.covered} /></li>)}</ul>}</Card>
          {a.sampleAnswer && <Card title="Your answer, corrected" icon="chat-quote"><p className="pre mb-0">{a.sampleAnswer}</p></Card>}
          {versions}
        </div>
        <div className="stack">
          {side}
          <Card title="Summary" icon="stars"><p className="pre">{a.summary}</p><Areas areas={a.areas} short /></Card>
          <Section area={area('grammar')} title="Grammar" icon="spellcheck"><Mistakes items={of('grammar')} onSeek={seek} empty="No grammar mistakes were found" /></Section>
          <Section area={area('sentence_formation')} title="Sentences" icon="text-paragraph"><Mistakes items={of('sentence_formation')} onSeek={seek} empty="No sentences need correcting" /></Section>
          <Section area={area('vocabulary')} title="Vocabulary" icon="book"><Mistakes items={of('vocabulary')} onSeek={seek} empty="No wrong words were found" />{a.betterWords.length > 0 && <ul className="points mt-3">{a.betterWords.map((w) => <li key={w.used + w.better}><Icon name="lightbulb" /><span><b>{w.better}</b> instead of “{w.used}”. {w.why} <i>{w.example}</i></span></li>)}</ul>}</Section>
          <Section area={area('fluency')} title="Fluency" icon="soundwave" />
          <Section area={area('delivery')} title="Speaking delivery" icon="volume-up" />
          <Section area={area('pronunciation')} title="Pronunciation" icon="megaphone">{of('pronunciation').length > 0 && <Mistakes items={of('pronunciation')} onSeek={seek} />}<small className="text-secondary">An accent is not a mistake.</small></Section>
          <Card title="What went well" icon="hand-thumbs-up">{a.strengths.length ? <Points items={a.strengths} /> : <Empty icon="mic" title="There was not enough speech to judge" />}</Card>
          <Card title="What to practise" icon="bullseye"><Advice items={a.weakAreas} /></Card>
          <Until at={a.expiresAt} />
        </div>
      </div>
    </>
  );
}
const Section = ({ area, title, icon, children }) => <Card title={title} icon={icon} action={<Rating value={area?.rating} />}><p>{area?.comment}</p>{children}</Card>;
function SegmentVideo({ file, label, store, onTime }) {
  const ref = useRef(null);
  store.current[file.id] = ref;
  return <figure className="m-0" onTimeUpdateCapture={(e) => onTime(e.target.currentTime)}>{label && <figcaption className="fw-semibold mb-1">{label}</figcaption>}<VideoPlayer file={file} videoRef={ref} /></figure>;
}

/** Finished conversation: figures, report and transcript, for the student and for the trainer. */
export function SessionReport({ s, admin }) {
  const r = s.report;
  const waiting = WORKING.includes(s.reportStatus);
  const gone = s.reportStatus === 'expired';
  return (
    <>
      <div className="stats mb-3">{[['Length', duration(s.durationSeconds)], [admin ? 'Answers' : 'Your answers', s.responses], ['Level', LEVEL_NAMES[s.level]], ['Training day', s.dayNumber]].map(([label, value]) => <div key={label} className="stat"><div className="stat-label">{label}</div><div className="stat-value">{value}</div></div>)}</div>
      {r && <AiNote>{admin ? 'Made by AI from the written transcript, so it can contain mistakes. It does not count for marks.' : undefined}</AiNote>}
      <div className="review-grid">
        <div className="stack">
          {!r && <Card>{waiting ? <div className="state" role="status"><span className="dots" aria-hidden="true"><i /><i /><i /></span><p className="fw-semibold mb-1">The report is being written</p><p className="text-secondary mb-0">{s.willRetry ? `${s.error} It is tried again by itself.` : 'This usually takes less than a minute.'}</p></div>
            : gone ? <Gone>Transcripts and reports of conversations are kept for 90 days.</Gone> : <Empty icon="chat-dots" title={s.reportStatus === 'none' ? 'No report for this conversation' : 'The report could not be written'}>{s.reportStatus === 'none' ? 'Nothing was said by the student, so there is nothing to report.' : s.error}</Empty>}</Card>}
          {r && <><Card title="Summary" icon="stars"><p className="pre">{r.summary}</p><Areas areas={r.areas} /></Card>
            <Card title="Corrected sentences" icon="spellcheck"><Mistakes items={r.mistakes} empty="No mistakes were found" /></Card>
            <Card title="What went well" icon="hand-thumbs-up">{r.strengths.length ? <Points items={r.strengths} /> : <Empty title="Not enough was said to judge" />}</Card>
            <Card title="What to practise" icon="bullseye"><Advice items={r.weakAreas} /></Card></>}
        </div>
        <div className="stack">
          {r && (r.nextTopicTitle || r.recommendedLevel) && <Card title="Next step" icon="signpost-split">{r.nextTopicTitle && <p><b>Topic:</b> {r.nextTopicTitle}</p>}{r.recommendedLevel && <p className="mb-0"><b>Level:</b> {LEVEL_NAMES[r.recommendedLevel]}. {r.levelReason}</p>}{!admin && <Link className="btn btn-primary w-100 mt-3" to={`/student/ai-speaking-coach${r.nextTopicKey ? `?topic=${r.nextTopicKey}` : ''}`}>Practise again</Link>}</Card>}
          <Card title="Transcript" icon="card-text">{s.messages.length ? <Bubbles messages={s.messages} me={admin ? 'Student' : 'You'} /> : <Empty title={gone ? 'Deleted after 90 days' : 'Nothing was said'} />}{s.expiresAt && <p className="text-secondary small mt-3 mb-0"><Icon name="clock-history" /> Transcript and report are deleted on {date(s.expiresAt)}.</p>}</Card>
        </div>
      </div>
    </>
  );
}
