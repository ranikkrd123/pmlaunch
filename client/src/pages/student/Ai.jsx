import { Link, useParams } from 'react-router-dom';
import { Advice, AgeNeeded, AiNote, Feedback, LEVEL_NAMES, Mistakes } from '../../components/ai.jsx';
import { ChartCard } from '../../components/charts.jsx';
import { Async, Card, DataTable, Empty, GoalCard, Icon, PageHeader, Pager, Progress, Stat, Status } from '../../components/ui.jsx';
import { dateTime, dayText, duration, shortDate } from '../../lib/format.js';
import { useFetch, useFilters } from '../../lib/hooks.js';

const analysisColumns = [
  { label: 'Task', render: (a) => <Link className="fw-semibold text-decoration-none" to={`/student/ai/feedback/${a.submissionId}`}>{dayText(a.task)}</Link> }, { label: 'Attempt', end: true, render: (a) => a.attempt },
  { label: 'Submitted', render: (a) => dateTime(a.submittedAt) }, { label: 'AI feedback', render: (a) => <Status value={a.status} /> },
];
const sessionColumns = [
  { label: 'Topic', render: (s) => <Link className="fw-semibold text-decoration-none" to={`/student/ai-speaking-coach/${s.id}`}>{s.topicTitle}</Link> }, { label: 'Date', render: (s) => dateTime(s.startedAt) }, { label: 'Level', render: (s) => LEVEL_NAMES[s.level] },
  { label: 'Length', end: true, render: (s) => duration(s.durationSeconds) }, { label: 'Answers', end: true, render: (s) => s.responses }, { label: 'Corrections', end: true, render: (s) => (s.reportStatus === 'completed' ? s.mistakes : '–') },
];
const Used = ({ label, x }) => <div><div className="d-flex justify-content-between"><b>{label}</b><span>{x.used} of {x.limit} today</span></div><Progress value={Math.min(100, (x.used / x.limit) * 100)} label={label} /></div>;
const Groups = ({ items }) => { const max = Math.max(...items.map((x) => x.count)); return <ul className="counts">{items.map((x) => <li key={x.category}><span>{x.label}</span><span className="bar" aria-hidden="true"><i style={{ width: `${(x.count / max) * 100}%` }} /></span><b>{x.count}</b></li>)}</ul>; };

export function AiHome() {
  const q = useFetch('/student/ai/overview');
  return (
    <><PageHeader title="AI practice" sub="Feedback on your videos and a coach to talk with"><Link className="btn btn-outline-secondary" to="/student/ai/history">History</Link></PageHeader>
      <Async q={q}>{(d) => (d.needsAge ? <AgeNeeded /> : !d.limits ? <Card><Empty icon="stars" title="AI practice is switched off">Your trainer can switch it on.</Empty></Card> : (
        <div className="stack">
          {d.can.coach ? <GoalCard icon="mic" title="Practise speaking now" action={<Link className="btn btn-primary" to="/student/ai-speaking-coach">Talk to the coach<Icon name="arrow-right" className="ms-2" /></Link>}><p>A real conversation in English, about the topics of your training. At most {d.limits.maxSessionMinutes} minutes.</p></GoalCard>
            : <Card><Empty icon="mic-mute" title="The speaking coach is switched off">Your trainer can switch it on.</Empty></Card>}
          <div className="stats"><Stat label="Conversations" value={d.totals.sessions} /><Stat label="Minutes of practice" value={d.totals.minutes} /><Stat label="Videos with AI feedback" value={d.totals.analyses} /></div>
          <div className="cols-2">
            <Card title="What to practise next" icon="bullseye"><Advice items={d.advice} empty="Advice appears after your first AI feedback" /></Card>
            <div className="stack">
              <Card title="Areas to improve" icon="bar-chart-steps" action={<small className="text-secondary">Last 30 days</small>}>{d.weakGroups.length ? <Groups items={d.weakGroups} /> : <Empty icon="emoji-smile" title="Nothing yet" />}</Card>
              <Card title="Usage" icon="speedometer2"><div className="meters">{d.can.coach && <Used label="Conversations" x={d.limits.sessions} />}{d.can.video && <Used label="Videos" x={d.limits.videos} />}{!d.can.coach && !d.can.video && <span className="text-secondary">AI is switched off at the moment.</span>}</div></Card>
            </div>
            <Card title="Recent AI feedback" icon="camera-video" flush>{d.analyses.length ? d.analyses.map((a) => <Link key={a.id} className="list-row" to={`/student/ai/feedback/${a.submissionId}`}><span className="flex-grow-1 min-w-0"><b className="d-block text-truncate">{dayText(a.task)}</b><small className="text-secondary">Attempt {a.attempt}, {shortDate(a.submittedAt)}</small></span><Status value={a.status} /></Link>) : <Empty icon="camera-video" title="No AI feedback yet">{d.can.video ? 'It is made by itself after you submit a video.' : 'AI feedback for videos is switched off at the moment.'}</Empty>}</Card>
            <Card title="Recent conversations" icon="chat-dots" flush>{d.sessions.length ? d.sessions.map((s) => <Link key={s.id} className="list-row" to={`/student/ai-speaking-coach/${s.id}`}><span className="flex-grow-1 min-w-0"><b className="d-block text-truncate">{s.topicTitle}</b><small className="text-secondary">{LEVEL_NAMES[s.level]}, {shortDate(s.startedAt)}</small></span><span>{duration(s.durationSeconds)}</span></Link>) : <Empty icon="chat-dots" title="No conversations yet" />}</Card>
          </div>
          <Card title="Grammar mistakes to watch" icon="spellcheck" action={<small className="text-secondary">Last 30 days</small>}><Mistakes items={d.grammar} empty="No grammar mistakes noted yet" /></Card>
          <AiNote />
        </div>
      ))}</Async></>
  );
}
export function AiHistory() {
  const [filters, setFilter] = useFilters();
  const coach = filters.tab !== 'videos';
  const q = useFetch(coach ? '/student/ai/coach/sessions' : '/student/ai/analyses', { page: filters.page });
  const rows = coach === Boolean(q.data?.items[0]?.topicKey) || !q.data?.items.length ? q : { ...q, data: null }; // the other tab is still loading
  const finished = coach && rows.data ? [...rows.data.items].reverse().filter((s) => s.reportStatus === 'completed' && s.words >= 25).map((s, i) => ({ n: `${i + 1}. ${shortDate(s.startedAt)}`, minutes: Math.round(s.durationSeconds / 6) / 10, rate: Math.round((s.mistakes / s.words) * 1000) / 10 })) : [];
  return (
    <><PageHeader title="AI history" sub="Only you and your trainer can see this" />
      <div className="tabs-row" role="group" aria-label="Show">{[['', 'Conversations'], ['videos', 'Video feedback']].map(([v, label]) => <button key={v} type="button" className={`btn btn-sm ${(filters.tab ?? '') === v ? 'btn-primary' : 'btn-light'}`} aria-pressed={(filters.tab ?? '') === v} onClick={() => setFilter({ tab: v })}>{label}</button>)}</div>
      {finished.length > 1 && <div className="cols-2 mb-3"><ChartCard title="Corrections per 100 words" xLabel="Conversation" type="line" data={finished} x="n" series={[{ key: 'rate', label: 'Corrections' }]} /><ChartCard title="Length in minutes" xLabel="Conversation" data={finished} x="n" series={[{ key: 'minutes', label: 'Minutes' }]} /></div>}
      <Card flush><Async q={rows}>{(d) => <><DataTable rows={d.items} columns={coach ? sessionColumns : analysisColumns} empty={<Empty icon="clock-history" title={coach ? 'No conversations yet' : 'No AI feedback yet'} />} /><Pager data={d} onPage={(page) => setFilter({ page })} /></>}</Async></Card></>
  );
}
export function AiFeedback() {
  const { id } = useParams();
  const q = useFetch(`/student/ai/submissions/${id}/analysis`);
  return <Async q={q}>{(d) => <><PageHeader title={dayText(d.task)} sub={`AI feedback for attempt ${d.submission.attempt}, submitted ${dateTime(d.submission.submittedAt)}`}><Link className="btn btn-outline-secondary" to={`/my-submissions/${d.submission.id}`}>View submission</Link></PageHeader><Feedback key={d.submission.id} data={d} reload={q.reload} base="/student" /></>}</Async>;
}
