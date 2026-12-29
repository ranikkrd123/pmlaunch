import { Link, useParams } from 'react-router-dom';
import { Select, usePrograms, useStudents } from '../components/filters.jsx';
import { Async, Card, DataTable, Empty, PageHeader, Pager, Stat, useAction } from '../components/ui.jsx';
import { download } from '../lib/api.js';
import { date, shortDate } from '../lib/format.js';
import { useFetch, useFilters } from '../lib/hooks.js';

const week = (r) => `${shortDate(r.weekStart)} to ${date(r.weekEnd)}`;
function AdminFilter({ filters, setFilter }) {
  return <div className="filters"><Select name="userId" label="All students" value={filters.userId} options={useStudents()} onChange={setFilter} /><Select name="programId" label="All programs" value={filters.programId} options={usePrograms()} onChange={setFilter} /></div>;
}
export function WeeklyReports({ admin }) {
  const [filters, setFilter] = useFilters();
  const q = useFetch(admin ? '/admin/weekly-reports' : '/student/weekly-reports', filters);
  return (
    <>
      <PageHeader title="Weekly reports" sub="One report for each full week, Monday to Sunday" />
      {admin && <AdminFilter {...{ filters, setFilter }} />}
      <Card flush><Async q={q}>{(d) => <><DataTable rows={d.items} empty={<Empty icon="calendar-week" title="No weekly report yet">The first one is made on the Monday after the first training week.</Empty>} columns={[
        { label: 'Week', render: (r) => <Link className="fw-semibold text-decoration-none" to={`${admin ? '/admin/weekly-reports' : '/my-reports'}/${r.id}`}>{week(r)}</Link> },
        ...(admin ? [{ label: 'Student', render: (r) => r.studentName }] : []), { label: 'Program', render: (r) => r.programTitle },
        { label: 'Sent in', end: true, render: (r) => r.completed }, { label: 'Approved', end: true, render: (r) => r.approved }, { label: 'Open', end: true, render: (r) => r.pending }, { label: 'Average', end: true, render: (r) => (r.averageMarks == null ? '–' : `${r.averageMarks}%`) },
      ]} /><Pager data={d} onPage={(page) => setFilter({ page })} /></>}</Async></Card>
    </>
  );
}
const Notes = ({ title, icon, list, empty }) => <Card title={title} icon={icon}>{list.length ? <ul className="notes">{list.map((x, i) => <li key={i}>{typeof x === 'string' ? x : <>{x.task && <small className="d-block text-secondary">{x.task}</small>}<span className="pre">{x.text}</span></>}</li>)}</ul> : <p className="text-secondary mb-0">{empty}</p>}</Card>;
export function WeeklyReport({ admin }) {
  const { id } = useParams();
  const url = `${admin ? '/admin' : '/student'}/weekly-reports/${id}`;
  const q = useFetch(url);
  const [run, busy] = useAction();
  return (
    <Async q={q}>{(r) => (
      <>
        <PageHeader title={`Week ${week(r)}`} sub={admin ? <><Link to={`/admin/users/${r.userId}`}>{r.studentName}</Link>, {r.programTitle}</> : r.programTitle}>
          {['csv', 'pdf'].map((f) => <button key={f} type="button" className="btn btn-outline-secondary" disabled={busy} onClick={() => run(() => download(url, `weekly-report-${r.weekStart}.${f}`, { format: f }), `${f.toUpperCase()} downloaded`)}>Download {f.toUpperCase()}</button>)}
        </PageHeader>
        <div className="stack">
          <div className="stats"><Stat label="Tasks available" value={r.available} note="Opened this week" /><Stat label="Tasks completed" value={r.completed} note="Sent in this week" /><Stat label="Tasks approved" value={r.approved} /><Stat label="Tasks pending" value={r.pending} note={r.overdue > 0 ? `${r.overdue} overdue` : undefined} /><Stat label="Average marks" value={r.averageMarks != null ? `${r.averageMarks}%` : null} note="Approved work only" /></div>
          <div className="cols-2">
            <Notes title="Areas to improve" icon="bullseye" list={r.improvementAreas} empty="Nothing noted this week." /><Notes title="Feedback from the trainer" icon="chat-left-text" list={r.adminFeedback} empty="No written feedback this week." />
            <Notes title="Recommended practice" icon="lightning" list={r.recommendedPractice} empty="Keep going with the next tasks." />
            <Card title="Tasks of the week" icon="list-task" flush>{r.tasks.length ? r.tasks.map((t) => <div key={t.title} className="list-row"><span className="flex-grow-1 min-w-0">{t.title}</span><span className="text-secondary text-nowrap">{t.status}{t.score != null && `, ${t.score}%`}</span></div>) : <Empty title="No tasks this week" />}</Card>
          </div>
        </div>
      </>
    )}</Async>
  );
}
