import { AdminFilters, Select } from '../../components/filters.jsx';
import { Async, Card, DataTable, Empty, PageHeader, Stat, useAction } from '../../components/ui.jsx';
import { api } from '../../lib/api.js';
import { date, dateTime } from '../../lib/format.js';
import { useFetch, useFilters } from '../../lib/hooks.js';

const TYPES = [['daily', 'Daily submissions'], ['weekly', 'Weekly performance'], ['monthly', 'Monthly progress'], ['student', 'Individual student'], ['phase', 'By phase'], ['task', 'By task, with criteria']].map(([value, label]) => ({ value, label }));
export default function Reports() {
  const [filters, setFilter, clear] = useFilters();
  const [run, busy] = useAction();
  const type = filters.type ?? 'weekly';
  const ready = type !== 'student' || filters.userId;
  const params = { ...filters, type };
  const q = useFetch(ready ? '/admin/reports' : null, params);
  const tasks = (useFetch('/admin/tasks', { pageSize: 100 }).data?.items ?? []).map((t) => ({ value: String(t.id), label: `Day ${t.day.dayNumber}: ${t.title}` }));
  const download = (format) => run(async () => {
    const { data } = await api.get('/admin/reports', { params: { ...params, format }, responseType: 'blob' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(data);
    a.download = `${type}-report.${format}`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }, `${format.toUpperCase()} downloaded`);
  return (
    <>
      <PageHeader title="Reports">{['csv', 'pdf'].map((f) => <button key={f} type="button" className="btn btn-outline-secondary" disabled={!ready || busy || !q.data} onClick={() => download(f)}>Download {f.toUpperCase()}</button>)}</PageHeader>
      <AdminFilters show={['user', 'program', 'phase', 'dates']} {...{ filters, setFilter, clear }}><select className="form-select" aria-label="Report type" value={type} onChange={(e) => setFilter({ type: e.target.value })}>{TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}</select>{type === 'task' && <Select name="taskId" label="All tasks" value={filters.taskId} options={tasks} onChange={setFilter} />}</AdminFilters>
      {!ready ? <Card><Empty icon="person" title="Choose a student to see this report" /></Card> : <Async q={q}>{(r) => (
        <div className="stack">
          <div className="text-secondary">{r.from || r.to ? `${r.from ? date(r.from) : 'Start'} to ${r.to ? date(r.to) : 'today'}` : 'All dates'}</div>
          <div className="stats"><Stat label="Submissions" value={r.summary.submissions} /><Stat label="Approved" value={r.summary.approved} /><Stat label="Revision required" value={r.summary.revisions} /><Stat label="Late" value={r.summary.late} /><Stat label="Average" value={r.summary.averagePercent != null ? `${r.summary.averagePercent}%` : null} /></div>
          {r.groups.length > 1 && <Card title={`By ${r.groupBy}`} flush><DataTable rows={r.groups} rowKey={(g) => g.name} columns={[{ label: 'Name', render: (g) => g.name }, { label: 'Submissions', end: true, render: (g) => g.submissions }, { label: 'Approved', end: true, render: (g) => g.approved }, { label: 'Average', end: true, render: (g) => (g.averagePercent != null ? `${g.averagePercent}%` : '–') }]} /></Card>}
          <Card title="Submissions" flush><DataTable rows={r.rows} rowKey={(x) => x.submissionId} empty={<Empty icon="file-earmark-bar-graph" title="No submissions match these filters" />} columns={[
            { label: 'Student', render: (x) => x.student }, { label: 'Task', render: (x) => `Day ${x.day}: ${x.task}` }, { label: 'Attempt', end: true, render: (x) => x.attempt }, { label: 'Submitted', render: (x) => dateTime(x.submittedAt) }, { label: 'Status', render: (x) => x.status }, { label: 'Marks', end: true, render: (x) => (x.marks == null ? '–' : `${x.marks} / ${x.maxMarks}`) },
            ...(type === 'task' ? [{ label: 'Criteria', render: (x) => <small>{x.criteria || '–'}</small> }] : []), { label: 'Feedback', render: (x) => <small>{x.feedback.length > 140 ? `${x.feedback.slice(0, 137)}…` : x.feedback || '–'}</small> },
          ]} /></Card>
        </div>
      )}</Async>}
    </>
  );
}
