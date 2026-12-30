import { Link, useParams } from 'react-router-dom';
import { Feedback, LEVEL_NAMES, SessionReport } from '../../components/ai.jsx';
import { DateRange, Select, useStudents } from '../../components/filters.jsx';
import { Async, Card, DataTable, Empty, Field, FormError, Icon, PageHeader, Pager, Stat, Status, SubmitButton, useAction, useToast } from '../../components/ui.jsx';
import { EvaluationResult } from '../../components/work.jsx';
import { api } from '../../lib/api.js';
import { dateTime, dayText, duration } from '../../lib/format.js';
import { useFetch, useFilters, useForm } from '../../lib/hooks.js';

const MODULE = { video: 'Video feedback', coach: 'Conversations', report: 'Conversation reports' };
const n = (x) => x.toLocaleString('en-IN');
const minutes = (s) => `${Math.round(s / 60)} min`;
const student = { label: 'Student', render: (r) => <Link className="fw-semibold text-decoration-none" to={`/admin/users/${r.user.id}`}>{r.user.fullName}</Link> };
const LISTS = {
  usage: { url: '/admin/ai/usage', dates: true, empty: 'Nothing used yet', columns: [student, { label: 'Videos', end: true, render: (r) => r.video }, { label: 'Conversations', end: true, render: (r) => r.coach }, { label: 'Reports', end: true, render: (r) => r.report }, { label: 'Failed', end: true, render: (r) => r.failed }, { label: 'Video and talk time', end: true, render: (r) => minutes(r.seconds) }, { label: 'Tokens', end: true, render: (r) => n(r.tokens) }] },
  analyses: { url: '/admin/ai/analyses', dates: true, statuses: [['queued', 'Waiting'], ['processing', 'In progress'], ['completed', 'Completed'], ['failed', 'Not possible']], empty: 'No video feedback yet', columns: [{ label: 'Task', render: (a) => <Link className="fw-semibold text-decoration-none" to={`/admin/ai/feedback/${a.submissionId}`}>{dayText(a.task)}</Link> }, { label: 'Student', render: (a) => a.user.fullName }, { label: 'Attempt', end: true, render: (a) => a.attempt }, { label: 'Requested', render: (a) => dateTime(a.requestedAt) }, { label: 'Status', render: (a) => <Status value={a.status} /> }] },
  sessions: { url: '/admin/ai/sessions', dates: true, statuses: [['active', 'Active'], ['ended', 'Finished'], ['failed', 'Not possible']], empty: 'No conversations yet', columns: [{ label: 'Topic', render: (s) => <Link className="fw-semibold text-decoration-none" to={`/admin/ai/sessions/${s.id}`}>{s.topicTitle}</Link> }, { label: 'Student', render: (s) => s.user.fullName }, { label: 'Date', render: (s) => dateTime(s.startedAt) }, { label: 'Level', render: (s) => LEVEL_NAMES[s.level] }, { label: 'Length', end: true, render: (s) => duration(s.durationSeconds) }, { label: 'Answers', end: true, render: (s) => s.responses }, { label: 'Status', render: (s) => <Status value={s.status} /> }] },
  recommendations: { url: '/admin/ai/recommendations', empty: 'No recommendations yet', columns: [{ label: 'Weak area', render: (r) => <><b>{r.weakness}</b><small className="d-block text-secondary">{r.categoryLabel}</small></> }, { label: 'Student', render: (r) => r.user.fullName }, { label: 'Recommendation', render: (r) => r.recommendation }, { label: 'From', render: (r) => <Link to={r.sessionId ? `/admin/ai/sessions/${r.sessionId}` : `/admin/ai/feedback/${r.submissionId}`}>{r.sessionId ? 'Conversation' : 'Video'}</Link> }, { label: 'Date', render: (r) => dateTime(r.createdAt) }] },
  failures: { url: '/admin/ai/failures', noStudent: true, empty: 'No failures', columns: [{ label: 'Problem', render: (f) => <><b>{f.error}</b><small className="d-block text-secondary">{f.errorCode}</small></> }, { label: 'Function', render: (f) => MODULE[f.module] }, { label: 'Student', render: (f) => f.user.fullName }, { label: 'Date', render: (f) => dateTime(f.createdAt) }, { label: 'Now', render: (f) => (f.analysisStatus ? <Link to={`/admin/ai/feedback/${f.submissionId}`}><Status value={f.analysisStatus} /></Link> : f.sessionId ? <Link to={`/admin/ai/sessions/${f.sessionId}`}>Conversation</Link> : '–') }] },
};
const TABS = [['', 'Overview'], ['usage', 'Usage'], ['analyses', 'Video feedback'], ['sessions', 'Conversations'], ['recommendations', 'Recommendations'], ['failures', 'Failures']];

export function AiAdmin() {
  const [filters, setFilter] = useFilters();
  const tab = LISTS[filters.tab] ? filters.tab : '';
  return (
    <><PageHeader title="AI management" sub="AI gives advice. Marks and approval stay with you." />
      <div className="tabs-row" role="group" aria-label="Show">{TABS.map(([v, label]) => <button key={v} type="button" className={`btn btn-sm ${tab === v ? 'btn-primary' : 'btn-light'}`} aria-pressed={tab === v} onClick={() => setFilter({ tab: v, status: '' })}>{label}</button>)}</div>
      {tab ? <List key={tab} def={LISTS[tab]} filters={filters} setFilter={setFilter} /> : <Overview />}</>
  );
}
function List({ def, filters: { tab, ...filters }, setFilter }) {
  const q = useFetch(def.url, filters);
  const students = useStudents();
  return (
    <>{!def.noStudent && <div className="filters"><Select name="userId" label="All students" value={filters.userId} options={students} onChange={setFilter} />{def.statuses && <Select name="status" label="Any status" value={filters.status} options={def.statuses.map(([value, label]) => ({ value, label }))} onChange={setFilter} />}{def.dates && <DateRange filters={filters} setFilter={setFilter} />}</div>}
      <Card flush><Async q={q}>{(d) => <><DataTable rows={d.items} columns={def.columns} empty={<Empty icon="stars" title={def.empty} />} /><Pager data={d} onPage={(page) => setFilter({ page })} /></>}</Async></Card></>
  );
}

function Overview() {
  const q = useFetch('/admin/ai/overview');
  const check = useAction();
  const toast = useToast();
  const test = () => check[0](async () => {
    const { data } = await api.post('/admin/ai/check');
    const bad = [data.video, data.coach].find((x) => !x.ok);
    if (bad) throw new Error(`${bad.message} (${bad.model})`);
    toast('Connected. Both AI models are available.');
  });
  return (
    <Async q={q}>{(d) => (
      <div className="stack">
        {!d.configured && <div className="alert alert-warning mb-0"><b>The Gemini key is missing.</b> Set GEMINI_API_KEY on the server and restart the app. Until then both functions stay off, whatever is chosen below.</div>}
        <div className="stats"><Stat label="Conversations now" value={d.talking} /><Stat label="Videos waiting" value={d.waiting} /><Stat label="Videos without feedback" value={d.failures} note="After all tries" /><Stat label="Tokens today" value={n(d.day.reduce((t, x) => t + x.tokens, 0))} /></div>
        <div className="cols-2">
          <Controls key={JSON.stringify(d.settings)} d={d} setData={q.setData} />
          <div className="stack">
            <Card title="Connection" icon="plug" action={<button type="button" className="btn btn-outline-secondary btn-sm" disabled={check[1] || !d.configured} onClick={test}>Check connection</button>}><dl className="facts mb-0"><dt>Key</dt><dd>{d.configured ? 'Set on the server' : 'Missing'}</dd><dt>Videos and reports</dt><dd>{d.models.video}</dd><dt>Conversations</dt><dd>{d.models.coach}</dd><dt>Students with checked age</dt><dd>{d.students.verified} of {d.students.active}. Only they can use AI. Check the age on the page of a student under <Link to="/admin/users">Users</Link>.</dd><dt>Kept for</dt><dd>{d.retentionDays} days, then transcripts and reports are deleted</dd></dl><small className="text-secondary">The key and the models are set in the environment of the server.</small></Card>
            <Programs d={d} setData={q.setData} />
            <Card title="Weak areas of all students" icon="bullseye" action={<small className="text-secondary">Last 30 days</small>} flush>{d.weakAreas.length ? d.weakAreas.map((w) => <div key={w.category} className="list-row"><span className="flex-grow-1">{w.label}</span><b>{w.count}</b></div>) : <Empty title="Nothing yet" />}</Card>
          </div>
        </div>
        <Card title="Usage of the last 30 days" icon="speedometer2" flush><DataTable rows={d.month} rowKey={(r) => r.module} columns={[{ label: 'Function', render: (r) => <b>{MODULE[r.module]}</b> }, { label: 'Calls', end: true, render: (r) => n(r.calls) }, { label: 'Failed', end: true, render: (r) => n(r.failed) }, { label: 'Time', end: true, render: (r) => (r.module === 'report' ? '–' : minutes(r.seconds)) }, { label: 'Tokens in', end: true, render: (r) => n(r.inputTokens) }, { label: 'Tokens out', end: true, render: (r) => n(r.outputTokens) }, { label: 'Tokens in total', end: true, render: (r) => n(r.tokens) }]} />
          <p className="p-3 mb-0 text-secondary">Token numbers come from Gemini. What they cost is shown in your Google account.</p></Card>
      </div>
    )}</Async>
  );
}
const LIMITS = [['videosPerStudentPerDay', 'Videos per student and day'], ['videosPerDay', 'Videos per day for all students'], ['maxVideoMinutes', 'Longest video (minutes)'], ['sessionsPerStudentPerDay', 'Conversations per student and day'], ['maxSessionMinutes', 'Longest conversation (minutes)'], ['sessionsAtOnce', 'Conversations at the same time']];
const Switch = ({ label, hint, checked, onChange }) => <label className="form-check form-switch mb-3"><input type="checkbox" role="switch" className="form-check-input" checked={checked} onChange={(e) => onChange(e.target.checked)} /><span className="form-check-label fw-semibold">{label}</span>{hint && <small className="d-block text-secondary">{hint}</small>}</label>;
function Controls({ d, setData }) {
  const toast = useToast();
  const form = useForm(d.settings);
  const { values: v, set, bind } = form;
  return (
    <Card title="Functions and limits" icon="sliders"><form noValidate onSubmit={(e) => { e.preventDefault(); form.submit(async () => { const { data } = await api.put('/admin/ai/settings', v); toast('AI settings saved'); setData(data); }); }}>
      <FormError message={form.message} />
      <Switch label="AI feedback for videos" hint="New video submissions are sent to Google Gemini." checked={v.videoEnabled} onChange={(videoEnabled) => set({ videoEnabled })} />
      <Switch label="Speaking coach" hint="Students can talk with Gemini. Their voice is not recorded." checked={v.coachEnabled} onChange={(coachEnabled) => set({ coachEnabled })} />
      <div className="form-grid">{LIMITS.map(([k, label]) => <Field key={k} label={label} type="number" min="1" inputMode="numeric" {...bind(k)} />)}</div>
      <fieldset className="mb-3"><legend className="form-label fs-6">Levels students can choose</legend>{Object.entries(LEVEL_NAMES).map(([k, label]) => <label key={k} className="form-check form-check-inline"><input type="checkbox" className="form-check-input" checked={v.levels.includes(k)} onChange={(e) => set({ levels: e.target.checked ? [...v.levels, k] : v.levels.filter((x) => x !== k) })} /><span className="form-check-label">{label}</span></label>)}{form.errors.levels && <div className="invalid-feedback d-block">{form.errors.levels}</div>}</fieldset>
      <SubmitButton busy={form.busy}>Save</SubmitButton></form></Card>
  );
}
function Programs({ d, setData }) {
  const [run, busy] = useAction();
  return <Card title="AI per program" icon="mortarboard">{d.programs.length ? d.programs.map((p) => <Switch key={p.id} label={p.title} checked={p.aiEnabled} onChange={(aiEnabled) => !busy && run(async () => setData((await api.put(`/admin/ai/programs/${p.id}`, { aiEnabled })).data), 'Saved')} />) : <Empty title="No programs yet" />}</Card>;
}

export function AiAdminFeedback() {
  const { id } = useParams();
  const q = useFetch(`/admin/ai/submissions/${id}/analysis`);
  return <Async q={q}>{(d) => <><PageHeader title={dayText(d.task)} sub={`AI feedback for ${d.user.fullName}, attempt ${d.submission.attempt}`}><Link className="btn btn-primary" to={`/admin/submissions/${id}/review`}>Open review</Link></PageHeader>
    <Feedback key={d.submission.id} data={d} reload={q.reload} base="/admin" side={<Card title="Official evaluation" icon="award">{d.evaluation ? <EvaluationResult evaluation={d.evaluation} /> : <Empty icon="hourglass-split" title="Not evaluated yet">AI does not give marks.</Empty>}{d.analysis?.errorCode && <small className="text-secondary"><Icon name="exclamation-circle" /> {d.analysis.errorCode}, {d.analysis.attempts} tries</small>}</Card>} /></>}</Async>;
}
export function AiAdminSession() {
  const { id } = useParams();
  const q = useFetch(`/admin/ai/sessions/${id}`);
  return <Async q={q}>{(s) => <><PageHeader title={s.topicTitle} sub={`${s.user.fullName}, ${dateTime(s.startedAt)}`}><Status value={s.status} /></PageHeader><SessionReport s={s} admin /></>}</Async>;
}
