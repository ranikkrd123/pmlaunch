import { useState } from 'react';
import { Modal } from 'react-bootstrap';
import { Link } from 'react-router-dom';
import { AdminFilters } from '../../components/filters.jsx';
import { Async, Card, DataTable, Empty, PageHeader, Pager, Status } from '../../components/ui.jsx';
import { Answers, SubmissionFiles } from '../../components/work.jsx';
import { dateTime, dayText, relative } from '../../lib/format.js';
import { useFetch, useFilters } from '../../lib/hooks.js';

const TABS = [['pending', 'To review'], ['revision', 'Revision required'], ['overdue', 'Overdue'], ['approved', 'Approved'], ['all', 'All attempts']];
const EMPTY = { pending: ['check2-circle', 'Nothing is waiting for review'], revision: ['arrow-repeat', 'No open revisions'], overdue: ['calendar-check', 'Nothing is overdue'], approved: ['award', 'Nothing approved yet'], all: ['camera-video', 'No submissions found'] };

export default function Submissions() {
  const [filters, setFilter, clear] = useFilters();
  const [preview, setPreview] = useState(null);
  const { tab = 'pending', page, ...rest } = filters;
  const { from, to, ...content } = rest;
  const overdue = tab === 'overdue';
  const counts = useFetch('/admin/review-summary', rest);
  const q = useFetch(overdue ? '/admin/assignments' : '/admin/submissions', overdue ? { ...content, page, status: 'overdue' } : { ...rest, page, ...(tab !== 'all' && { view: tab }) });
  // While another tab loads, the old rows have a different shape.
  const rows = (q.data?.items ?? []).filter((r) => overdue === !('submissionNumber' in r));
  const task = (r, to_) => <><Link className="fw-semibold text-decoration-none" to={to_}>{dayText(r.task)}</Link><small className="d-block text-secondary">{r.task.phaseTitle}</small></>;
  const columns = overdue ? [
    { label: 'Task', render: (a) => task(a, `/admin/users/${a.user.id}/programs/${a.task.programId}`) }, { label: 'Student', render: (a) => a.user.fullName }, { label: 'Due', render: (a) => <>{dateTime(a.dueAt)}<small className="d-block text-danger">{relative(a.dueAt)}</small></> }, { label: 'Status', render: (a) => <Status value={a.status} /> },
  ] : [
    { label: 'Task', render: (s) => task(s, `/admin/submissions/${s.id}/review`) }, { label: 'Student', render: (s) => s.user.fullName }, { label: 'Attempt', end: true, render: (s) => s.submissionNumber },
    { label: 'Submitted', render: (s) => <>{dateTime(s.submittedAt)}{s.isLate && <span className="text-danger"> (late)</span>}{tab === 'pending' && <small className="d-block text-secondary">{relative(s.submittedAt)}</small>}</> }, { label: 'Status', render: (s) => <Status value={s.status} /> }, { label: 'Marks', end: true, render: (s) => (s.totalMarks == null ? '–' : `${s.totalMarks} / ${s.maxMarks}`) },
    { label: '', end: true, render: (s) => <span className="text-nowrap"><button type="button" className="btn btn-link btn-sm" aria-label={`Preview: ${s.user.fullName}, ${dayText(s.task)}`} onClick={() => setPreview(s)}>{s.hasVideo ? 'Watch' : 'Preview'}</button><Link className="btn btn-outline-secondary btn-sm" to={`/admin/submissions/${s.id}/review`}>{['submitted', 'under_review'].includes(s.status) ? 'Review' : 'Open'}</Link></span> },
  ];
  return (
    <>
      <PageHeader title="Submissions" sub="Review the work of your students" />
      <div className="tabs-row" role="group" aria-label="Show">{TABS.map(([v, label]) => <button key={v} type="button" className={`btn btn-sm ${tab === v ? 'btn-primary' : 'btn-light'}`} aria-pressed={tab === v} onClick={() => setFilter({ tab: v === 'pending' ? '' : v })}>{counts.data?.[v] > 0 ? `${label} (${counts.data[v]})` : label}</button>)}</div>
      <AdminFilters show={['user', 'program', 'phase', 'day', ...(overdue ? [] : ['dates'])]} filters={rest} setFilter={setFilter} clear={clear} />
      <Card flush><Async q={q}>{(d) => <><DataTable rows={rows} columns={columns} empty={<Empty icon={EMPTY[tab]?.[0]} title={EMPTY[tab]?.[1]} />} /><Pager data={d} onPage={(p) => setFilter({ page: p })} /></>}</Async></Card>
      {preview && <Preview s={preview} onClose={() => setPreview(null)} />}
    </>
  );
}
function Preview({ s, onClose }) {
  const q = useFetch(`/admin/submissions/${s.id}`);
  return (
    <Modal show onHide={onClose} centered size="lg" aria-labelledby="preview-title">
      <Modal.Header closeButton><Modal.Title id="preview-title" as="h2">{s.user.fullName}, {dayText(s.task)}, attempt {s.submissionNumber}</Modal.Title></Modal.Header>
      <Modal.Body><Async q={q}>{(d) => <div className="stack">{d.files.length > 0 && <SubmissionFiles files={d.files} />}{d.answers.length > 0 && <Answers answers={d.answers} />}{d.studentNotes && <div className="pre">{d.studentNotes}</div>}</div>}</Async></Modal.Body>
      <Modal.Footer><Link className="btn btn-primary" to={`/admin/submissions/${s.id}/review`}>Open the review page</Link></Modal.Footer>
    </Modal>
  );
}
