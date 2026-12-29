import { useState } from 'react';
import { Link } from 'react-router-dom';
import { AdminFilters, Search, Select } from '../../components/filters.jsx';
import { Async, Card, Confirm, DataTable, Empty, Field, FormModal, PageHeader, Pager, Status, useAction, useToast } from '../../components/ui.jsx';
import { api } from '../../lib/api.js';
import { SUBMISSION_TYPES, dateTime } from '../../lib/format.js';
import { useFetch, useFilters } from '../../lib/hooks.js';

export const actionLabel = (a) => a.replace(/[._]/g, ' ');

function ListPage({ title, sub, url, action, show = [], extra, columns, empty }) {
  const [filters, setFilter, clear] = useFilters();
  const q = useFetch(url, filters);
  return (
    <>
      <PageHeader title={title} sub={sub}>{typeof action === 'function' ? action(q) : action}</PageHeader>
      <AdminFilters show={show} {...{ filters, setFilter, clear }}>{extra?.(filters, setFilter)}</AdminFilters>
      <Card flush><Async q={q}>{(d) => <><DataTable rows={d.items} columns={typeof columns === 'function' ? columns(q) : columns} empty={empty} /><Pager data={d} onPage={(page) => setFilter({ page })} /></>}</Async></Card>
    </>
  );
}
export function Tasks() {
  const [run, busy] = useAction();
  return <ListPage title="Tasks" url="/admin/tasks" show={['program', 'phase', 'day']} action={<Link className="btn btn-primary" to="/admin/tasks/create">Create task</Link>}
    extra={(f, set) => <><Search label="Search tasks" value={f.q} onChange={set} /><Select name="status" label="Any status" value={f.status} options={[{ value: 'draft', label: 'Draft' }, { value: 'published', label: 'Published' }]} onChange={set} /></>}
    empty={<Empty icon="list-task" title="No tasks found"><Link to="/admin/tasks/create">Create a task</Link></Empty>}
    columns={(q) => [
      { label: 'Task', render: (t) => <Link className="fw-semibold text-decoration-none" to={`/admin/tasks/${t.id}`}>{t.title}</Link> }, { label: 'Day', render: (t) => `Day ${t.day.dayNumber}` }, { label: 'Phase', render: (t) => t.phase.title }, { label: 'Type', render: (t) => SUBMISSION_TYPES[t.submissionType] }, { label: 'Marks', end: true, render: (t) => t.maxMarks }, { label: 'Status', render: (t) => <Status value={t.status} /> },
      { label: '', end: true, render: (t) => <button type="button" className="btn btn-link btn-sm" disabled={busy} onClick={() => run(async () => { await api.put(`/admin/tasks/${t.id}/status`, { status: t.status === 'published' ? 'draft' : 'published' }); q.reload(); }, t.status === 'published' ? 'Task unpublished' : 'Task published')}>{t.status === 'published' ? 'Unpublish' : 'Publish'}</button> },
    ]} />;
}
export function Questions() {
  const toast = useToast();
  const [dialog, setDialog] = useState(null);
  const tasks = useFetch('/admin/tasks', { pageSize: 100 });
  const options = (tasks.data?.items ?? []).map((t) => ({ value: String(t.id), label: `Day ${t.day.dayNumber}: ${t.title}` }));
  const Dialogs = ({ q }) => (
    <>
      {dialog?.edit && <FormModal title={dialog.edit.id ? 'Edit question' : 'New question'} initial={dialog.edit} onClose={() => setDialog(null)} onSave={async ({ id, taskId, questionText, isRequired }) => { if (id) await api.put(`/admin/questions/${id}`, { questionText, isRequired }); else await api.post('/admin/questions', { taskId, questionText, isRequired }); toast('Question saved'); q.reload(); }}>
        {({ bind, values, set }) => <><Field label="Task" disabled={Boolean(values.id)} options={[{ value: '', label: 'Choose a task' }, ...options]} {...bind('taskId')} /><Field label="Question" as="textarea" rows="3" required {...bind('questionText')} /><label className="form-check"><input type="checkbox" className="form-check-input" checked={values.isRequired} onChange={(e) => set({ isRequired: e.target.checked })} /> Required</label></>}
      </FormModal>}
      {dialog?.remove && <Confirm danger title="Delete this question?" body="Answers already given to it are kept." action="Delete" onClose={() => setDialog(null)} onConfirm={async () => { await api.delete(`/admin/questions/${dialog.remove.id}`); toast('Question deleted'); q.reload(); }} />}
    </>
  );
  return <ListPage title="Questions" url="/admin/questions" show={['program']} extra={(f, set) => <><Search label="Search questions" value={f.q} onChange={set} /><Select name="taskId" label="All tasks" value={f.taskId} options={options} onChange={set} /></>}
    action={(q) => <><button type="button" className="btn btn-primary" onClick={() => setDialog({ edit: { taskId: '', questionText: '', isRequired: true } })}>Add question</button>{Dialogs({ q })}</>}
    empty={<Empty icon="question-circle" title="No questions found" />}
    columns={[
      { label: 'Question', render: (x) => <span className="pre">{x.questionText}</span> }, { label: 'Task', render: (x) => <Link to={`/admin/tasks/${x.taskId}`}>Day {x.dayNumber}: {x.taskTitle}</Link> }, { label: 'Required', render: (x) => (x.isRequired ? 'Yes' : 'No') },
      { label: '', end: true, render: (x) => <span className="text-nowrap"><button type="button" className="btn btn-link btn-sm" onClick={() => setDialog({ edit: x })}>Edit</button><button type="button" className="btn btn-link btn-sm text-danger" onClick={() => setDialog({ remove: x })}>Delete</button></span> },
    ]} />;
}
export const Submissions = () => <ListPage title="Submissions" url="/admin/submissions" show={['user', 'program', 'phase', 'day', 'status', 'dates']} empty={<Empty icon="camera-video" title="No submissions found" />} columns={[
  { label: 'Task', render: (s) => <Link className="fw-semibold text-decoration-none" to={`/admin/submissions/${s.id}/review`}>Day {s.task.dayNumber}: {s.task.title}</Link> }, { label: 'Student', render: (s) => s.user.fullName }, { label: 'Attempt', end: true, render: (s) => s.submissionNumber },
  { label: 'Submitted', render: (s) => <>{dateTime(s.submittedAt)}{s.isLate && <span className="text-danger"> (late)</span>}</> }, { label: 'Status', render: (s) => <Status value={s.status} /> }, { label: 'Marks', end: true, render: (s) => (s.totalMarks == null ? '–' : `${s.totalMarks} / ${s.maxMarks}`) },
]} />;
export const Evaluations = () => <ListPage title="Evaluations" url="/admin/evaluations" show={['user']} extra={(f, set) => <Select name="decision" label="Any decision" value={f.decision} options={[{ value: 'approved', label: 'Approved' }, { value: 'revision_required', label: 'Revision required' }]} onChange={set} />} empty={<Empty icon="clipboard-check" title="No evaluations yet" />} columns={[
  { label: 'Task', render: (e) => <Link className="fw-semibold text-decoration-none" to={`/admin/submissions/${e.submissionId}/review`}>{e.taskTitle}</Link> }, { label: 'Student', render: (e) => e.userName }, { label: 'Attempt', end: true, render: (e) => e.submissionNumber }, { label: 'Result', render: (e) => <Status value={e.decision ?? 'draft'} /> },
  { label: 'Marks', end: true, render: (e) => `${e.totalMarks} / ${e.maxMarks}` }, { label: 'Version', end: true, render: (e) => e.version }, { label: 'Reviewer', render: (e) => e.reviewer }, { label: 'Date', render: (e) => dateTime(e.finalizedAt ?? e.updatedAt) },
]} />;
const detail = (d) => (d ? JSON.stringify(d).replace(/[{}"]/g, '').replace(/,/g, ', ').replace(/:/g, ': ').slice(0, 300) : '–');
export const ActivityLogs = () => <ListPage title="Activity logs" sub="Every change to accounts, content, submissions and marks" url="/admin/activity-logs" show={['user', 'dates']} extra={(f, set) => <Select name="action" label="All activity" value={f.action} options={[['auth', 'Sign-in'], ['user', 'Users'], ['task', 'Tasks'], ['submission', 'Submissions'], ['evaluation', 'Evaluations'], ['marks_changed', 'Marks changed'], ['settings', 'Settings']].map(([value, label]) => ({ value, label }))} onChange={set} />} empty={<Empty icon="clock-history" title="No activity found" />} columns={[
  { label: 'Time', render: (l) => <span className="text-nowrap">{dateTime(l.createdAt)}</span> }, { label: 'User', render: (l) => l.userName }, { label: 'Activity', render: (l) => actionLabel(l.action) }, { label: 'Record', render: (l) => (l.entityType ? `${l.entityType} ${l.entityId ?? ''}` : '–') }, { label: 'Details', render: (l) => <small className="text-break">{detail(l.details)}</small> }, { label: 'IP', render: (l) => l.ip ?? '–' },
]} />;
