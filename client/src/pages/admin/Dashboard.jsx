import { Link } from 'react-router-dom';
import { ChartCard } from '../../components/charts.jsx';
import { ASSIGNMENT_STATUS, AdminFilters } from '../../components/filters.jsx';
import { InstallCard } from '../../components/play.jsx';
import { Async, Card, DayNo, Empty, GoalCard, Icon, PageHeader, Stat, Status } from '../../components/ui.jsx';
import { bytes, dateTime, relative, shortDate } from '../../lib/format.js';
import { useFetch, useFilters } from '../../lib/hooks.js';
import { actionLabel } from './Lists.jsx';

const SubmissionRow = ({ s }) => (
  <Link className="list-row" to={`/admin/submissions/${s.id}/review`}><DayNo n={s.task.dayNumber} />
    <span className="flex-grow-1 min-w-0"><span className="d-block text-truncate fw-semibold">{s.task.title}</span><small className="text-secondary">{s.userName}, {relative(s.submittedAt)}</small></span><Status value={s.status} /></Link>
);
export default function Dashboard() {
  const [filters, setFilter, clear] = useFilters();
  const q = useFetch('/admin/dashboard', filters);
  return (
    <>
      <PageHeader title="Dashboard"><Link className="btn btn-primary" to="/admin/tasks/create">Create task</Link></PageHeader>
      <AdminFilters show={['user', 'program', 'phase', 'day', 'status', 'dates']} statuses={ASSIGNMENT_STATUS} {...{ filters, setFilter, clear }} />
      <Async q={q}>{({ stats: s, ...d }) => (
        <div className="stack dash">
          <InstallCard />
          <GoalCard title="Today's reviews" icon="camera-video" action={d.pendingReviews.length > 0 && <Link className="btn btn-primary" to={`/admin/submissions/${d.pendingReviews[0].id}/review`}>Review next<Icon name="arrow-right" className="ms-2" /></Link>}>
            <p>{s.videosAwaitingReview ? `${s.videosAwaitingReview} ${s.videosAwaitingReview === 1 ? 'video is' : 'videos are'} waiting for your review.` : 'No video is waiting for your review.'}{s.overdue > 0 && ` ${s.overdue} ${s.overdue === 1 ? 'task is' : 'tasks are'} overdue.`}</p>
          </GoalCard>
          <div className="stats">
            <Stat label="Videos awaiting review" value={s.videosAwaitingReview} /><Stat label="Videos submitted" value={s.videosSubmitted} /><Stat label="Revision required" value={s.revisionRequired} /><Stat label="Overdue" value={s.overdue} />
            <Stat label="Tasks assigned" value={s.assignedTasks} /><Stat label="Tasks pending" value={s.pendingTasks} /><Stat label="Tasks completed" value={s.completedTasks} /><Stat label="Average score" value={s.averageScore != null ? `${s.averageScore}%` : null} />
            <Stat label="Opened today" value={s.unlockedToday} /><Stat label="Total students" value={s.totalUsers} /><Stat label="Active students" value={s.activeUsers} /><Stat label="Finished the program" value={s.completedStudents} /><Stat label="Students at risk" value={s.studentsAtRisk} />
            <Stat label="Training programs" value={s.totalPrograms} /><Stat label="Storage used" value={s.storageBytes ? bytes(s.storageBytes) : '0 KB'} note={s.storageLimitBytes ? `${Math.round((s.storageBytes / s.storageLimitBytes) * 1000) / 10}% of ${bytes(s.storageLimitBytes)}` : undefined} /><Stat label="Failed emails" value={s.failedNotifications} note={s.failedNotifications > 0 ? <Link to="/admin/email?tab=history&status=FAILED">Show them</Link> : undefined} />
          </div>
          <div className="cols-2">
            <Card icon="hourglass-split" title="Pending reviews" action={<Link to="/admin/submissions">All submissions</Link>} flush>{d.pendingReviews.length ? d.pendingReviews.map((x) => <SubmissionRow key={x.id} s={x} />) : <Empty icon="check2-circle" title="Nothing waiting for review" />}</Card>
            <Card icon="calendar-week" title="Upcoming deadlines" flush>{d.deadlines.length ? d.deadlines.map((a) => (
              <Link key={a.id} className="list-row" to={`/admin/assignments?userId=${a.user.id}`}><DayNo n={a.task.dayNumber} /><span className="flex-grow-1 min-w-0"><span className="d-block text-truncate fw-semibold">{a.task.title}</span><small className="text-secondary">{a.user.fullName}</small></span><small>{dateTime(a.dueAt)}</small></Link>
            )) : <Empty icon="calendar-check" title="No upcoming deadlines" />}</Card>
          </div>
          <Card icon="life-preserver" title="Students at risk" flush>{d.atRisk.length ? d.atRisk.map((r) => <Link key={r.userId} className="list-row" to={`/admin/users/${r.userId}`}><Icon name="exclamation-triangle" className="text-danger" /><span className="flex-grow-1 min-w-0"><span className="fw-semibold d-block">{r.name}</span><small className="text-secondary">{r.reasons.join('. ')}</small></span><Icon name="chevron-right" /></Link>) : <Empty icon="emoji-smile" title="Nobody needs attention">A student appears here with 3 or more overdue tasks, an average below 60%, or no submission for 4 days.</Empty>}</Card>
          <div className="cols-2">
            <ChartCard title="Activity by week" xLabel="Week from" data={d.weeklyActivity} x="week" format={shortDate} series={[{ key: 'submitted', label: 'Submitted' }, { key: 'approved', label: 'Approved' }]} emptyText="No activity in the last 8 weeks" />
            <ChartCard title="Submissions per day" xLabel="Date" data={d.activity} x="date" format={shortDate} series={[{ key: 'submitted', label: 'Submitted' }]} emptyText="No submissions in this period" />
            <ChartCard title="Tasks completed per day" xLabel="Date" data={d.activity} x="date" format={shortDate} series={[{ key: 'completed', label: 'Completed' }]} emptyText="No completed tasks in this period" />
            <ChartCard title="Average score by student (%)" xLabel="Student" percent data={d.performance} x="name" series={[{ key: 'averageScore', label: 'Average score' }]} emptyText="Scores appear after the first evaluation" />
            <Card icon="camera-video" title="Recent submissions" flush>{d.recentSubmissions.length ? d.recentSubmissions.map((x) => <SubmissionRow key={x.id} s={x} />) : <Empty icon="camera-video" title="No submissions yet" />}</Card>
          </div>
          <Card icon="clock-history" title="Recent activity" action={<Link to="/admin/activity-logs">All activity</Link>} flush>{d.activities.length ? d.activities.map((l) => <div key={l.id} className="list-row"><span className="flex-grow-1"><b>{l.userName}</b> {actionLabel(l.action)}</span><small className="text-secondary">{relative(l.createdAt)}</small></div>) : <Empty title="No activity yet" />}</Card>
        </div>
      )}</Async>
    </>
  );
}
