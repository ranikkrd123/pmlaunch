import { Link } from 'react-router-dom';
import { openFile } from '../lib/api.js';
import { FEEDBACK_LABELS, bytes, date, dateTime, duration, shortDate } from '../lib/format.js';
import { ChartCard } from './charts.jsx';
import { ProgramProgress } from './program.jsx';
import { Card, Icon, Stat, Status, VideoPlayer, useAction } from './ui.jsx';

/** Files of a submission: videos play in place, documents download. */
export function SubmissionFiles({ files }) {
  const [run, busy] = useAction();
  const videos = files.filter((f) => f.kind === 'video');
  const documents = files.filter((f) => f.kind !== 'video');
  return (
    <div className="stack">
      {videos.map((f) => <figure key={f.id} className="m-0"><VideoPlayer file={f} /><figcaption className="text-secondary small mt-2 text-break">{f.originalName} · {duration(f.durationSeconds)} · {bytes(f.sizeBytes)} · uploaded {dateTime(f.uploadedAt)}</figcaption></figure>)}
      {documents.map((f) => (
        <div key={f.id} className="file-row"><Icon name="file-earmark-text" className="fs-4" /><div className="flex-grow-1 min-w-0"><div className="text-truncate">{f.originalName}</div><small className="text-secondary">{bytes(f.sizeBytes)}</small></div>
          <button type="button" className="btn btn-outline-secondary btn-sm" disabled={busy} onClick={() => run(() => openFile(f.id))}>Download</button></div>
      ))}
    </div>
  );
}
export const Answers = ({ answers }) => (
  <ol className="questions">{answers.map((a) => <li key={a.id}><div className="fw-semibold pre">{a.questionText}</div><div className="pre">{a.answerText || <span className="text-secondary">No answer</span>}</div></li>)}</ol>
);
export function EvaluationResult({ evaluation: e }) {
  const feedback = Object.entries(FEEDBACK_LABELS).filter(([k]) => e.feedback?.[k]);
  return (
    <>
      <div className="d-flex align-items-baseline gap-2 mb-3"><span className="fs-2 fw-bold">{e.totalMarks}</span><span className="text-secondary">/ {e.maxMarks}</span><span className="ms-auto"><Status value={e.decision ?? 'draft'} /></span></div>
      <dl className="facts mb-3">{e.scores.map((s) => <div key={s.id} style={{ display: 'contents' }}><dt>{s.name}</dt><dd>{s.marks ?? '–'} / {s.maxMarks}</dd></div>)}</dl>
      {feedback.map(([k, label]) => <div key={k} className="mb-3"><h3 className="mb-1">{label}</h3><div className="pre">{e.feedback[k]}</div></div>)}
      <small className="text-secondary">Evaluated {dateTime(e.finalizedAt)}{e.reviewer && ` by ${e.reviewer}`}{e.version > 1 && `, version ${e.version}: ${e.changeReason}`}</small>
    </>
  );
}
export const PreviousEvaluations = ({ list }) => (list.length > 0 && (
  <details className="mt-3"><summary>Earlier marks ({list.length})</summary>{list.map((e) => <div key={e.id} className="border rounded p-3 mt-2"><div className="small text-secondary mb-2">Version {e.version}</div><EvaluationResult evaluation={e} /></div>)}</details>
)) || null;

/** Performance view shared by the student's own progress page and the admin's user page. */
export function Analytics({ data, submissionLink }) {
  const { summary: s } = data;
  return (
    <div className="stack">
      <div className="stats">
        <Stat label="Assigned" value={s.total} /><Stat label="Submitted" value={s.submitted} /><Stat label="Approved" value={s.completed} /><Stat label="Needs revision" value={s.revision} /><Stat label="Overdue" value={s.overdue} />
        <Stat label="Average score" value={s.averageScore != null ? `${s.averageScore}%` : null} /><Stat label="Best score" value={s.bestScore != null ? `${s.bestScore}%` : null} /><Stat label="Lowest score" value={s.lowestScore != null ? `${s.lowestScore}%` : null} />
        <Stat label="On-time rate" value={s.consistencyPercent != null ? `${s.consistencyPercent}%` : null} note="Tasks sent before the deadline" />
        <Stat label="Streak" value={data.streak.current === 1 ? '1 day' : `${data.streak.current} days`} note={`Days in a row with a submission. Longest: ${data.streak.longest}`} />
      </div>
      {data.programs.map((p) => <Card key={p.programId} title={p.title} icon="mortarboard"><ProgramProgress p={p} paused={p.status === 'paused'} /></Card>)}
      <div className="cols-2">
        <ChartCard title="Daily activity" xLabel="Date" data={data.daily} x="date" format={shortDate} series={[{ key: 'submitted', label: 'Submitted' }, { key: 'completed', label: 'Approved' }]} emptyText="No activity in this period" />
        <ChartCard title="Score by submission (%)" xLabel="Submission" type="line" percent data={data.improvement} x="label" series={[{ key: 'score', label: 'Score' }]} emptyText="Scores appear after the first evaluation" />
        <ChartCard title="Average score by week (%)" xLabel="Week from" type="line" percent data={data.weekly} x="week" format={shortDate} series={[{ key: 'averageScore', label: 'Average score' }]} emptyText="Scores appear after the first evaluation" />
        <ChartCard title="Average score by phase (%)" xLabel="Phase" percent data={data.phases} x="title" series={[{ key: 'averageScore', label: 'Average score' }]} emptyText="Scores appear after the first evaluation" />
      </div>
      {data.recentFeedback.length > 0 && <Card title="Recent feedback" icon="chat-left-text" flush>{data.recentFeedback.map((f) => (
        <Link key={f.submissionId} className="list-row align-items-start" to={submissionLink(f.submissionId)}><span className="flex-grow-1 min-w-0"><span className="fw-semibold d-block">Day {f.dayNumber}: {f.title}</span>{f.didWell && <span className="d-block"><Icon name="hand-thumbs-up" /><span className="visually-hidden">Went well:</span> {f.didWell}</span>}{f.improve && <span className="d-block text-secondary"><Icon name="bullseye" /><span className="visually-hidden">To improve:</span> {f.improve}</span>}</span><span className="text-end"><b className="d-block">{f.score}%</b><Status value={f.decision} /></span></Link>
      ))}</Card>}
      {data.phases.length > 0 && <Card title="Phases" flush>{data.phases.map((p) => <div key={p.phaseId} className="list-row"><span className="flex-grow-1">{p.title}</span><span className="text-secondary">{p.completed} of {p.total} approved</span></div>)}</Card>}
    </div>
  );
}
export const dueText = (a) => (a.dueAt ? `Due ${date(a.dueAt)}` : 'No deadline');
