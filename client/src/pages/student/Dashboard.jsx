import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Badges, InstallCard, LearningPath, Mascot, PlayStats, achievements, useApprovalParty } from '../../components/play.jsx';
import { AiTeaser } from '../../components/ai.jsx';
import { MonthCalendar } from '../../components/TrainingCalendar.jsx';
import { ProgramFigures } from '../../components/program.jsx';
import { Async, Card, DayNo, Empty, GoalCard, Icon, Progress, Ring, Status, statusLabel } from '../../components/ui.jsx';
import { useAuth } from '../../lib/auth.jsx';
import { SUBMISSION_TYPES, dateTime, dayText, relative, shortDate } from '../../lib/format.js';
import { useFetch } from '../../lib/hooks.js';

const CTA = { assigned: 'Start task', in_progress: 'Continue', overdue: 'Do it now', revision_required: 'Submit again' };
const DONE = ['completed', 'approved'];
const PHASE_ICONS = ['chat-dots', 'people', 'pc-display', 'kanban', 'file-earmark-text', 'tools', 'arrow-repeat', 'briefcase', 'award'];
const BAR = { completed: 'good', submitted: 'info', under_review: 'info', in_progress: 'info', revision_required: 'warn', overdue: 'bad' };

const Row = ({ a, note }) => (
  <Link className="lesson-row" to={`/my-tasks/${a.id}`}>
    <DayNo n={a.task.dayNumber} className="day-box" />
    <span className={`lesson-text bar-${BAR[a.status] ?? 'open'}`}><b className="d-block text-truncate">{a.task.title}</b><small className="d-block text-secondary text-truncate">{a.task.phaseTitle}</small><small><span className="phone-status">{statusLabel(a.status)}, </span>{note}</small></span>
    <Status value={a.status} /><Icon name="chevron-right" />
  </Link>
);

function Goal({ d }) {
  const a = d.today[0] ?? d.pending[0];
  const percent = d.programs[0]?.progress.completionPercent;
  const done = percent > 0 && <p>{percent}% complete. {percent < 100 ? 'Keep going!' : 'Well done!'}</p>;
  if (!a) return <GoalCard title="Your daily learning goal"><p>{d.programs.length ? 'You are up to date. The next lesson opens by itself.' : 'Your trainer will assign a program. Your first lesson then appears here.'}</p>{done}</GoalCard>;
  return (
    <GoalCard title="Your daily learning goal" action={<Link className={`btn ${CTA[a.status] ? 'btn-primary' : 'btn-outline-secondary'}`} to={`/my-tasks/${a.id}`}>{CTA[a.status] ?? 'View'}<Icon name="arrow-right" className="ms-2" /></Link>}>
      <p className="goal-task">{dayText(a.task)}</p>
      <p>{SUBMISSION_TYPES[a.task.submissionType]}{a.task.estimatedMinutes && `, about ${a.task.estimatedMinutes} min`}{a.dueAt && `, due ${dateTime(a.dueAt)}`}</p>
      {done}
    </GoalCard>
  );
}

function Schedule({ d }) {
  const tabs = [
    ['Today', d.today, (a) => (a.dueAt ? `Until ${dateTime(a.dueAt)}` : 'No deadline'), 'cup-hot', 'No new task today'],
    ['Pending', d.pending, (a) => (a.dueAt ? `Due ${relative(a.dueAt)}` : 'No deadline'), 'check2-circle', 'Nothing pending'],
    ['Completed', d.completed, (a) => (a.score != null ? `Score ${a.score}%` : 'Approved'), 'flag', 'Your first approved task appears here'],
  ];
  const [tab, setTab] = useState(0);
  const [, items, note, icon, empty] = tabs[tab];
  return (
    <Card icon="calendar-week" title="Learning schedule" action={<Link to="/my-tasks">All tasks</Link>} flush>
      <div className="segment" role="group" aria-label="Show tasks">{tabs.map(([label, list], i) => <button key={label} type="button" aria-pressed={i === tab} onClick={() => setTab(i)}>{label}{list.length > 0 && <span>{list.length}</span>}</button>)}</div>
      {items.length ? items.map((a) => <Row key={a.id} a={a} note={note(a)} />) : <Empty icon={icon} title={empty} />}
    </Card>
  );
}

function Countdown({ to, onEnd }) {
  const [now, setNow] = useState(Date.now());
  const left = Math.max(0, Math.floor((new Date(to) - now) / 1000));
  const ended = left === 0;
  useEffect(() => {
    if (ended) { const t = setTimeout(onEnd, 1500); return () => clearTimeout(t); }
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [ended, onEnd]);
  const parts = [[Math.floor(left / 86400), 'd'], [Math.floor(left / 3600) % 24, 'h'], [Math.floor(left / 60) % 60, 'm'], [left % 60, 's']];
  return <span className="countdown" aria-hidden="true">{parts.map(([n, unit]) => <span key={unit}>{n}{unit}</span>)}</span>;
}
function Upcoming({ items, onOpen }) {
  const next = items.filter((i) => i.status === 'locked' && i.availableAt && !i.onHold).sort((a, b) => new Date(a.availableAt) - new Date(b.availableAt)).slice(0, 3);
  return (
    <Card icon="journal-bookmark" title="Upcoming lessons">
      {next.length ? <div className="upcoming">{next.map((i, n) => (
        <div key={`${i.dayNumber}-${i.title}`} className={n ? '' : 'first'}>
          <span className="min-w-0"><b>{i.title}</b><small className="accent">Day {i.dayNumber}, {i.phaseTitle}</small><small className="text-secondary"><Icon name="calendar3" /> {dateTime(i.availableAt)}</small></span>
          {n === 0 && <Countdown to={i.availableAt} onEnd={onOpen} />}
        </div>
      ))}</div> : <Empty icon="unlock" title="No locked lessons ahead" />}
    </Card>
  );
}

function ProgramCard({ p: { progress: p, ...program } }) {
  const paused = program.status === 'paused';
  const waiting = p.submitted + p.underReview;
  return (
    <Card icon="mortarboard" title={program.programTitle} className="ring-card">
      <Ring value={p.completionPercent} label="Completed" />
      <div className="chips"><span><i />{p.currentDay ? `Day ${p.currentDay} of ${p.totalDays}` : 'Not started yet'}</span>{waiting > 0 && <span><i className="alt" />{waiting} waiting for review</span>}{p.averageScore != null && <span><i className="alt" />Average score: {p.averageScore}%</span>}</div>
      <p className="text-center text-secondary mb-3">{paused ? 'Paused. New days open when training continues.' : p.nextUnlockAt ? `Next day opens ${dateTime(p.nextUnlockAt)}` : p.totalDays ? 'All days are open' : 'No days assigned'}</p>
      <Link className="btn btn-primary w-100" to={`/my-programs/${program.programId}`}>View details</Link>
    </Card>
  );
}

/** One upright bar per phase: how many of its days are approved. */
function Phases({ items }) {
  const phases = [...items.reduce((m, i) => { const x = m.get(i.phaseId) ?? { id: i.phaseId, title: i.phaseTitle, total: 0, done: 0 }; x.total += 1; x.done += DONE.includes(i.status) ? 1 : 0; return m.set(i.phaseId, x); }, new Map()).values()];
  if (!phases.length) return null;
  return (
    <section><h2 className="section-title">Phases</h2>
      <ul className="phases">{phases.map((p, n) => (
        <li key={p.id}><span className="phase-name">{p.title}</span>
          <span className="phase-track"><span className="phase-fill" style={{ height: `${(p.done / p.total) * 100}%` }} /><span className="phase-icon"><Icon name={PHASE_ICONS[n % PHASE_ICONS.length]} /></span></span>
          <span className="phase-value"><b>{p.done}</b> of {p.total}<span className="visually-hidden"> days approved</span></span></li>
      ))}</ul></section>
  );
}

export default function Dashboard() {
  const { user } = useAuth();
  const q = useFetch('/student/dashboard');
  const calendar = useFetch('/student/calendar');
  const notifications = useFetch('/notifications', { pageSize: 4 });
  const { reload } = q;
  useApprovalParty(user.id, calendar.data);
  const a = calendar.data?.length ? achievements(calendar.data) : null;
  const { reload: reloadCalendar } = calendar;
  const onOpen = useCallback(() => { reload(); reloadCalendar(); }, [reload, reloadCalendar]);
  return (
    <Async q={q}>{(d) => (
      <div className="stack dash">
        <header className="greeting"><Mascot size={76} mood={d.today.length || d.pending.length ? 'happy' : 'sleep'} /><div><h1>Welcome, <span className="accent">{user.fullName.split(' ')[0]}</span></h1><div className="text-secondary">{shortDate(new Date())}, your training today</div></div>{a && <PlayStats a={a} />}</header>
        <InstallCard />
        {calendar.data?.length > 0 && <LearningPath items={calendar.data} />}
        <div className="dash-grid">
          <div className="stack">
            <Goal d={d} />
            <Schedule d={d} />
            {calendar.data && <Upcoming items={calendar.data} onOpen={onOpen} />}
          </div>
          <div className="stack">
            {d.programs.map((p) => <ProgramCard key={p.id} p={p} />)}
            {!d.programs.length && <Card><Empty icon="mortarboard" title="No program assigned yet">Your trainer will assign one.</Empty></Card>}
            <AiTeaser />
            <Card icon="award" title="Latest evaluation">{d.latestEvaluation ? <><div className="text-secondary">{d.latestEvaluation.title}</div><div className="d-flex align-items-center gap-3 my-2"><span className="fs-2 fw-bold">{d.latestEvaluation.totalMarks}<span className="fs-6 fw-normal text-secondary"> / {d.latestEvaluation.maxMarks}</span></span><Status value={d.latestEvaluation.decision} /></div><Link to={`/my-submissions/${d.latestEvaluation.submissionId}`}>Read the feedback</Link></> : <Empty icon="award" title="No evaluation yet" />}</Card>
          </div>
        </div>
        {d.programs.map((p) => (
          <Card key={p.id} icon="graph-up-arrow" title="Learning dashboard" action={d.programs.length > 1 && <small className="text-secondary">{p.programTitle}</small>}>
            <div className="meters">
              <div><div><b>Approved:</b> {p.progress.approved} of {p.progress.totalDays} days</div><Progress value={p.progress.totalDays ? (p.progress.approved / p.progress.totalDays) * 100 : 0} label="Approved days" /></div>
              <div><div><b>Opened:</b> {p.progress.unlockedDays} of {p.progress.totalDays} days</div><Progress value={p.progress.totalDays ? (p.progress.unlockedDays / p.progress.totalDays) * 100 : 0} label="Opened days" /></div>
            </div>
            <ProgramFigures p={p.progress} />
          </Card>
        ))}
        {a && <Badges a={a} />}
        {calendar.data && <Phases items={calendar.data} />}
        <div className="cols-2">
          <Card icon="envelope" title="Messages" action={<Link to="/notifications">See all</Link>} flush>{notifications.data?.items.length ? notifications.data.items.map((n) => <Link key={n.id} className="list-row" to={n.link ?? '/notifications'}><span className="ring-icon"><Icon name="bell" /></span><span className="flex-grow-1 min-w-0"><b className="d-block">{n.title}</b><span className="d-block text-secondary text-truncate">{n.body}</span></span><small className="text-secondary flex-none">{relative(n.createdAt)}</small></Link>) : <Empty icon="bell" title="No notifications yet" />}</Card>
          <Card icon="calendar3" title="Calendar">{calendar.data && <MonthCalendar items={calendar.data.map((i) => ({ ...i, state: i.status }))} linkTo={(i) => (i.id ? `/my-tasks/${i.id}` : null)} />}</Card>
          <Card icon="camera-video" title="Recent submissions" action={<Link to="/my-submissions">All submissions</Link>} flush>{d.submissions.length ? d.submissions.map((s) => <Link key={s.id} className="list-row" to={`/my-submissions/${s.id}`}><span className="flex-grow-1 min-w-0"><span className="d-block fw-semibold text-truncate">{s.title}</span><small className="text-secondary">Attempt {s.submissionNumber}, {relative(s.submittedAt)}</small></span><Status value={s.status} /></Link>) : <Empty icon="camera-video" title="No submissions yet" />}</Card>
        </div>
      </div>
    )}</Async>
  );
}
