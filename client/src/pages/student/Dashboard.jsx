import { Link } from 'react-router-dom';
import { TrainingCalendar } from '../../components/TrainingCalendar.jsx';
import { ProgramProgress } from '../../components/program.jsx';
import { Async, Card, Empty, Icon, Status } from '../../components/ui.jsx';
import { useAuth } from '../../lib/auth.jsx';
import { SUBMISSION_TYPES, dateTime, relative } from '../../lib/format.js';
import { useFetch } from '../../lib/hooks.js';

const TaskRow = ({ a, note }) => (
  <Link className="list-row" to={`/my-tasks/${a.id}`}><span className="day-no">Day<b>{a.task.dayNumber}</b></span><span className="flex-grow-1 min-w-0"><span className="d-block fw-semibold text-truncate">{a.task.title}</span><small className="text-secondary">{note ?? a.task.phaseTitle}</small></span><Status value={a.status} /></Link>
);
const CTA = { assigned: 'Start task', in_progress: 'Continue', overdue: 'Do it now', revision_required: 'Submit again' };
export default function Dashboard() {
  const { user } = useAuth();
  const q = useFetch('/student/dashboard');
  const notifications = useFetch('/notifications', { pageSize: 4 });
  return (
    <Async q={q}>{(d) => (
      <div className="stack">
        <h1>Welcome, {user.fullName.split(' ')[0]}</h1>
        <Card title="Today">{d.today.length ? d.today.map((a) => (
          <div key={a.id} className="d-flex flex-wrap gap-3 align-items-center mb-2">
            <div className="flex-grow-1"><div className="fs-5 fw-semibold">Day {a.task.dayNumber}: {a.task.title}</div><div className="text-secondary">{SUBMISSION_TYPES[a.task.submissionType]}{a.task.estimatedMinutes && `, about ${a.task.estimatedMinutes} min`}{a.dueAt && `, due ${dateTime(a.dueAt)}`}</div></div>
            <Status value={a.status} /><Link className={`btn ${CTA[a.status] ? 'btn-primary' : 'btn-outline-secondary'}`} to={`/my-tasks/${a.id}`}>{CTA[a.status] ?? 'View'}</Link></div>
        )) : <Empty icon="cup-hot" title="No new task today">{d.pending.length ? 'Use the time to finish your pending tasks.' : 'You are up to date.'}</Empty>}</Card>
        {d.programs.map((p) => (
          <Card key={p.id} title={p.programTitle} action={<Link to={`/my-programs/${p.programId}`}>Open program</Link>}>
            <ProgramProgress p={p.progress} paused={p.status === 'paused'} />{p.progress.averageScore != null && <p className="mt-3 mb-0">Average score: <b>{p.progress.averageScore}%</b></p>}
          </Card>
        ))}
        {!d.programs.length && <Card><Empty icon="mortarboard" title="No program assigned yet">Your trainer will assign one.</Empty></Card>}
        <div className="cols-2">
          <Card title="Pending" action={<Link to="/my-tasks?group=pending">All pending</Link>} flush>{d.pending.length ? d.pending.map((a) => <TaskRow key={a.id} a={a} />) : <Empty icon="check2-circle" title="Nothing pending" />}</Card>
          <Card title="Upcoming deadlines" flush>{d.deadlines.length ? d.deadlines.map((a) => <TaskRow key={a.id} a={a} note={`Due ${relative(a.dueAt)}`} />) : <Empty icon="calendar-check" title="No upcoming deadlines" />}</Card>
          <Card title="Latest evaluation">{d.latestEvaluation ? <><div className="text-secondary">{d.latestEvaluation.title}</div><div className="d-flex align-items-center gap-3 my-2"><span className="fs-2 fw-bold">{d.latestEvaluation.totalMarks}<span className="fs-6 fw-normal text-secondary"> / {d.latestEvaluation.maxMarks}</span></span><Status value={d.latestEvaluation.decision} /></div><Link to={`/my-submissions/${d.latestEvaluation.submissionId}`}>Read the feedback</Link></> : <Empty icon="award" title="No evaluation yet" />}</Card>
          <Card title="Calendar"><TrainingCalendar /></Card>
          <Card title="Completed" action={<Link to="/my-tasks?group=completed">All completed</Link>} flush>{d.completed.length ? d.completed.map((a) => <TaskRow key={a.id} a={a} note={a.score != null ? `Score ${a.score}%` : undefined} />) : <Empty icon="flag" title="Your first approved task appears here" />}</Card>
          <Card title="Recent submissions" action={<Link to="/my-submissions">All submissions</Link>} flush>{d.submissions.length ? d.submissions.map((s) => <Link key={s.id} className="list-row" to={`/my-submissions/${s.id}`}><span className="flex-grow-1 min-w-0"><span className="d-block fw-semibold text-truncate">{s.title}</span><small className="text-secondary">Attempt {s.submissionNumber}, {relative(s.submittedAt)}</small></span><Status value={s.status} /></Link>) : <Empty icon="camera-video" title="No submissions yet" />}</Card>
        </div>
        <Card title="Notifications" action={<Link to="/notifications">See all</Link>} flush>{notifications.data?.items.length ? notifications.data.items.map((n) => <Link key={n.id} className="list-row" to={n.link ?? '/notifications'}><Icon name="bell" className="text-secondary" /><span className="flex-grow-1"><b>{n.title}</b> {n.body}</span><small className="text-secondary">{relative(n.createdAt)}</small></Link>) : <Empty icon="bell" title="No notifications yet" />}</Card>
      </div>
    )}</Async>
  );
}
