import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Async, Card, Confirm, Empty, ErrorState, Field, FormError, Loading, PageHeader, Status, useToast } from '../../components/ui.jsx';
import { Answers, EvaluationResult, PreviousEvaluations, SubmissionFiles } from '../../components/work.jsx';
import { AiFeedbackLink } from '../../components/ai.jsx';
import { api, errorInfo } from '../../lib/api.js';
import { FEEDBACK_LABELS, dateTime, dayText, durationRange, fromLocalInput } from '../../lib/format.js';
import { useFetch, useForm } from '../../lib/hooks.js';
import { actionLabel } from './Lists.jsx';

export default function Review() {
  const { id } = useParams();
  const [state, setState] = useState({});
  useEffect(() => {
    let live = true;
    setState({});
    // Opening the page starts the review; the server ignores this for submissions that are already evaluated.
    api.post(`/admin/submissions/${id}/start-review`).then(({ data }) => live && setState({ data })).catch((e) => live && setState({ error: errorInfo(e) }));
    return () => { live = false; };
  }, [id]);
  if (state.error) return <ErrorState error={state.error} onRetry={() => window.location.reload()} />;
  if (!state.data) return <Loading />;
  return <ReviewPage key={id} s={state.data} onChange={(data) => setState({ data })} />;
}

function ReviewPage({ s, onChange }) {
  const [compare, setCompare] = useState(null);
  const open = ['submitted', 'under_review'].includes(s.status);
  const [amending, setAmending] = useState(false);
  const done = (data) => { setAmending(false); onChange(data); };
  return (
    <>
      <PageHeader title={dayText(s.task)} sub={<>{s.user.fullName}, attempt {s.submissionNumber}</>}><Status value={s.status} /><NextReview key={s.status} id={s.id} primary={!open} /></PageHeader>
      <div className="review-grid">
        <div className="stack">
          {s.files.length > 0 && <Card><SubmissionFiles files={s.files} /></Card>}
          {compare && <Card title={`Attempt ${compare.submissionNumber} for comparison`} action={<button type="button" className="btn btn-link btn-sm" onClick={() => setCompare(null)}>Close</button>}><Compare id={compare.id} /></Card>}
          <Card title="Submission"><dl className="facts">
            <dt>Submitted</dt><dd>{dateTime(s.submittedAt)}{s.isLate && <span className="text-danger"> (late)</span>}</dd><dt>Phase</dt><dd>{s.task.phaseTitle}</dd><dt>Expected length</dt><dd>{durationRange(s.task.expectedDurationMin, s.task.expectedDurationMax) ?? '–'}</dd></dl>
            {s.studentNotes && <><h3 className="mt-3 mb-1">Student's note</h3><div className="pre">{s.studentNotes}</div></>}</Card>
          {s.answers.length > 0 && <Card title="Written answers"><Answers answers={s.answers} /></Card>}
          <Card title="Submission history" flush>{s.history.map((h) => (
            <div key={h.id} className="list-row flex-wrap"><span className="flex-grow-1"><span className="fw-semibold">Attempt {h.submissionNumber}</span>{h.id === s.id && ' (open now)'}<small className="d-block text-secondary">{dateTime(h.submittedAt)}</small></span>{h.totalMarks != null && <span>{h.totalMarks} / {h.maxMarks}</span>}<Status value={h.status} />
              {h.id !== s.id && <><button type="button" className="btn btn-outline-secondary btn-sm" onClick={() => setCompare(h)}>Compare</button><Link className="btn btn-link btn-sm" to={`/admin/submissions/${h.id}/review`}>Open</Link></>}</div>
          ))}</Card>
          <ReviewLog key={`${s.status}${s.evaluation?.version}`} id={s.id} />
        </div>
        <div className="stack">
          <AiFeedbackLink admin id={s.id} files={s.files} />
          {open && <EvaluationForm s={s} onDone={done} />}
          {!open && amending && <EvaluationForm s={s} amend onDone={done} onCancel={() => setAmending(false)} />}
          {!open && !amending && s.evaluation && <Card title="Evaluation" action={<button type="button" className="btn btn-link btn-sm" onClick={() => setAmending(true)}>Change marks</button>}><EvaluationResult evaluation={s.evaluation} /><PreviousEvaluations list={s.previousEvaluations} /></Card>}
        </div>
      </div>
    </>
  );
}
/** The submission that has waited longest, so that a trainer can work through the list. */
function NextReview({ id, primary }) {
  const q = useFetch('/admin/submissions', { view: 'pending', pageSize: 2 });
  const next = q.data?.items.find((x) => x.id !== id);
  return next ? <Link className={`btn ${primary ? 'btn-primary' : 'btn-outline-secondary'}`} to={`/admin/submissions/${next.id}/review`}>Review next</Link> : null;
}
const EVENTS = { 'submission.started': 'Draft started', 'submission.submitted': 'Sent in', 'submission.resubmitted': 'Sent in again', 'evaluation.review_started': 'Review started', 'evaluation.draft_saved': 'Marks saved as a draft', 'evaluation.approved': 'Approved', 'evaluation.revision_requested': 'Revision requested', 'evaluation.marks_changed': 'Marks changed' };
function ReviewLog({ id }) {
  const q = useFetch(`/admin/submissions/${id}/log`);
  return (
    <Card title="Audit history" icon="clock-history" flush><Async q={q}>{(rows) => (rows.length ? rows.map((l) => (
      <div key={l.id} className="list-row"><span className="flex-grow-1"><span className="fw-semibold">{EVENTS[l.action] ?? actionLabel(l.action)}</span>{l.before != null && l.after != null && `: ${l.before} to ${l.after}`}<small className="d-block text-secondary">Attempt {l.attempt}, {l.userName}{l.reason && `. Reason: ${l.reason}`}</small></span><small className="text-secondary">{dateTime(l.createdAt)}</small></div>
    )) : <Empty title="Nothing recorded" />)}</Async></Card>
  );
}
function Compare({ id }) {
  const q = useFetch(`/admin/submissions/${id}`);
  return <Async q={q}>{(s) => <div className="stack">{s.files.length ? <SubmissionFiles files={s.files} /> : <Empty title="No files" />}{s.answers.length > 0 && <Answers answers={s.answers} />}{s.evaluation && <div className="border-top pt-3"><EvaluationResult evaluation={s.evaluation} /></div>}</div>}</Async>;
}

const ROWS = { didWell: 2, correctedSentences: 3, incorrectSentences: 3 };
function EvaluationForm({ s, amend, onDone, onCancel }) {
  const toast = useToast();
  const [confirm, setConfirm] = useState(null);
  // Corrections use the criteria stored with the evaluation, new reviews use the task's current ones.
  const rows = amend ? s.evaluation.scores : s.criteria;
  const saved = (r) => (amend ? r.marks : s.evaluation?.scores.find((x) => x.criterionId === r.id)?.marks) ?? '';
  const form = useForm({ marks: Object.fromEntries(rows.map((r) => [r.id, saved(r)])), ...Object.fromEntries(Object.keys(FEEDBACK_LABELS).map((k) => [k, s.evaluation?.feedback?.[k] ?? ''])), reason: '', revisionDueAt: '' });
  const { values: v, set, bind, errors } = form;
  const dirty = useRef(false);
  useEffect(() => { const h = (e) => { if (dirty.current) e.preventDefault(); }; window.addEventListener('beforeunload', h); return () => window.removeEventListener('beforeunload', h); }, []);
  const total = rows.reduce((t, r) => t + (Number(v.marks[r.id]) || 0), 0);
  const max = rows.reduce((t, r) => t + r.maxMarks, 0);
  const pass = amend ? null : s.task.passingMarks;
  const blocked = s.task.kind === 'assessment' && pass != null && total < pass; // the server refuses this too
  const tooHigh = (r) => v.marks[r.id] !== '' && (Number(v.marks[r.id]) > r.maxMarks || Number(v.marks[r.id]) < 0);
  const body = () => ({ feedback: Object.fromEntries(Object.keys(FEEDBACK_LABELS).map((k) => [k, v[k]])), scores: rows.map((r) => ({ [amend ? 'scoreId' : 'criterionId']: r.id, marks: v.marks[r.id] })) });

  const send = (decision) => form.submit(async () => {
    const { data } = amend
      ? await api.post(`/admin/submissions/${s.id}/evaluation/amend`, { ...body(), reason: v.reason })
      : await api.put(`/admin/submissions/${s.id}/evaluation`, { ...body(), decision, revisionDueAt: decision === 'revision_required' ? fromLocalInput(v.revisionDueAt) : null });
    dirty.current = false;
    toast(amend ? 'Marks changed. The earlier version is kept.' : { approved: 'Submission approved', revision_required: 'Revision requested' }[decision] ?? 'Evaluation draft saved');
    onDone(data);
  });
  return (
    <Card title={amend ? 'Change marks' : 'Evaluation'}>
      <form noValidate onChange={() => { dirty.current = true; }} onSubmit={(e) => { e.preventDefault(); if (amend) send(); else send(undefined); }}>
        <FormError message={form.message} />
        {!rows.length && <div className="alert alert-warning">This task has no evaluation criteria. <Link to={`/admin/tasks/${s.task.id}`}>Add them to the task</Link>.</div>}
        {rows.map((r) => (
          <div key={r.id}><div className="mark-row"><label htmlFor={`m${r.id}`}>{r.name}</label><input id={`m${r.id}`} type="number" inputMode="decimal" min="0" max={r.maxMarks} step="0.5" className={`form-control ${tooHigh(r) || errors[`criterion_${r.id}`] ? 'is-invalid' : ''}`} value={v.marks[r.id]} onChange={(e) => set({ marks: { ...v.marks, [r.id]: e.target.value } })} /><span className="text-secondary">/ {r.maxMarks}</span></div>
            {tooHigh(r) && <div className="text-danger small mb-2">Enter 0 to {r.maxMarks}</div>}</div>
        ))}
        <div className="total" aria-live="polite"><span>Total score</span><span><b>{Math.round(total * 100) / 100}</b> / {max}</span></div>
        {pass != null && <p className={total < pass ? 'text-danger' : 'text-secondary'}>Passing marks: {pass}{total < pass && (blocked ? '. A final assessment below this can only be sent back for revision.' : '. The total is below this.')}</p>}
        {errors.feedback && <div className="text-danger small mb-2">{errors.feedback}</div>}
        {Object.entries(FEEDBACK_LABELS).map(([k, label]) => <Field key={k} label={label} as="textarea" rows={ROWS[k] ?? 2} {...bind(k)} />)}
        {amend && <Field label="Reason for the change" required hint="Stored with the old and new marks." {...bind('reason')} />}
        {amend ? <div className="d-flex gap-2"><button type="submit" className="btn btn-primary" disabled={form.busy}>Save new marks</button><button type="button" className="btn btn-light" onClick={onCancel}>Cancel</button></div> : (
          <div className="d-grid gap-2"><button type="button" className="btn btn-primary" disabled={form.busy || !rows.length || blocked} onClick={() => setConfirm('approved')}>Approve submission</button>
            <button type="button" className="btn btn-outline-secondary" disabled={form.busy || !rows.length} onClick={() => setConfirm('revision_required')}>Request revision</button><button type="submit" className="btn btn-link" disabled={form.busy}>Save evaluation draft</button></div>
        )}
      </form>
      {confirm && <Confirm title={confirm === 'approved' ? `Approve with ${total} / ${max}?` : `Request a revision with ${total} / ${max}?`} action={confirm === 'approved' ? 'Approve' : 'Request revision'} onClose={() => setConfirm(null)} onConfirm={async () => { send(confirm); }}
        body={confirm === 'approved' ? <>{pass != null && total < pass && <div className="alert alert-warning">This is below the passing marks ({pass}). You can still approve, or request a revision.</div>}The day counts as completed and the student sees the marks and feedback.</> : <><p>The student sees the marks and feedback and can submit again.</p><Field className="" label="New deadline (optional)" type="datetime-local" {...bind('revisionDueAt')} /></>} />}
    </Card>
  );
}
