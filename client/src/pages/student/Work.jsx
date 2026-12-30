import { Link, useParams } from 'react-router-dom';
import { SUBMISSION_STATUS, Select } from '../../components/filters.jsx';
import { TrainingCalendar } from '../../components/TrainingCalendar.jsx';
import { LearningPath } from '../../components/play.jsx';
import { AiFeedbackLink } from '../../components/ai.jsx';
import { DayMap, ProgramProgress } from '../../components/program.jsx';
import { Async, Card, DataTable, Empty, PageHeader, Pager, Progress, Status, statusLabel } from '../../components/ui.jsx';
import { Answers, EvaluationResult, PreviousEvaluations, SubmissionFiles } from '../../components/work.jsx';
import { date, dateTime, dayText } from '../../lib/format.js';
import { useFetch, useFilters } from '../../lib/hooks.js';

const GROUPS = [['', 'All'], ['pending', 'To do'], ['review', 'Under review'], ['completed', 'Completed']];
export function MyTasks() {
  const [filters, setFilter] = useFilters();
  const q = useFetch('/student/tasks', filters);
  return (
    <>
      <PageHeader title="My tasks" />
      <ul className="nav nav-pills mb-3 gap-1">{GROUPS.map(([v, l]) => <li key={v} className="nav-item"><button type="button" className={`btn btn-sm ${(filters.group ?? '') === v ? 'btn-primary' : 'btn-light'}`} aria-pressed={(filters.group ?? '') === v} onClick={() => setFilter({ group: v })}>{l}</button></li>)}</ul>
      <Card flush><Async q={q}>{(d) => <><DataTable rows={d.items} empty={<Empty icon="list-task" title="No tasks here">New tasks open by your training schedule.</Empty>} columns={[
        { label: 'Task', render: (a) => <Link className="fw-semibold text-decoration-none" to={`/my-tasks/${a.id}`}>{dayText(a.task)}</Link> }, { label: 'Phase', render: (a) => a.task.phaseTitle }, { label: 'Due', render: (a) => dateTime(a.dueAt) }, { label: 'Status', render: (a) => <Status value={a.status} /> }, { label: 'Score', end: true, render: (a) => (a.score != null ? `${a.score}%` : '–') },
      ]} /><Pager data={d} onPage={(page) => setFilter({ page })} /></>}</Async></Card>
    </>
  );
}
export function MyPrograms() {
  const q = useFetch('/student/programs');
  return <><PageHeader title="My programs" /><Async q={q}>{(rows) => (rows.length ? <div className="stack">{rows.map((p) => (
    <Card key={p.id} title={<Link className="text-decoration-none" to={`/my-programs/${p.programId}`}>{p.programTitle}</Link>} action={<Status value={p.status} />}>{p.description && <p className="pre">{p.description}</p>}<Progress value={p.progress.progressPercent} label="Progress" /><div className="mt-2 text-secondary">{p.progress.completed} of {p.progress.total} tasks completed, started {date(p.startDate)}</div></Card>
  ))}</div> : <Card><Empty icon="mortarboard" title="No program assigned yet">Your trainer will assign one.</Empty></Card>)}</Async></>;
}
export function MyProgram() {
  const { id } = useParams();
  const programs = useFetch('/student/programs');
  const q = useFetch('/student/calendar', { programId: id });
  const program = programs.data?.find((p) => String(p.programId) === id);
  if (programs.data && !program) return <Empty icon="compass" title="Program not found" />;
  return (
    <>
      <PageHeader title={program?.programTitle ?? 'Program'} sub={program && program.status === 'paused' && <Status value="paused" />} />
      {program && <div className="mb-3"><Card title="Progress"><ProgramProgress p={program.progress} paused={program.status === 'paused'} /></Card></div>}
      {q.data?.length > 0 && <div className="mb-3"><LearningPath items={q.data} /></div>}
      {q.data?.length > 0 && <div className="mb-3"><Card title={`All ${q.data.length} days`}><DayMap items={q.data.map((i) => ({ ...i, state: i.status }))} linkTo={(i) => (i.id ? `/my-tasks/${i.id}` : null)} /></Card></div>}
      <div className="task-grid"><Async q={q}>{(items) => {
        const phases = new Map();
        for (const i of [...items].sort((a, b) => a.dayNumber - b.dayNumber)) phases.set(i.phaseId, [...(phases.get(i.phaseId) ?? []), i]);
        return <div className="stack">{!items.length && <Card><Empty icon="calendar3" title="No days published yet" /></Card>}{[...phases.values()].map((list) => <Card key={list[0].phaseId} title={list[0].phaseTitle} flush>{list.map((i) => {
          const body = <><span className="day-no">Day<b>{i.dayNumber}</b></span><span className="flex-grow-1 min-w-0"><span className="d-block fw-semibold">{i.title}</span><small className="text-secondary">{i.id ? `Due ${dateTime(i.dueAt)}` : i.onHold ? 'Opens after the pause' : `Opens ${dateTime(i.availableAt)}`}</small></span><Status value={i.status} /></>;
          const key = `${i.dayNumber}-${i.id ?? i.title}`;
          return i.id ? <Link key={key} className="list-row" to={`/my-tasks/${i.id}`}>{body}</Link> : <div key={key} className="list-row text-secondary">{body}</div>;
        })}</Card>)}</div>;
      }}</Async><Card title="Calendar"><TrainingCalendar programId={id} /></Card></div>
    </>
  );
}
const submissionColumns = [
  { label: 'Task', render: (s) => <Link className="fw-semibold text-decoration-none" to={`/my-submissions/${s.id}`}>{dayText(s.task)}</Link> }, { label: 'Attempt', end: true, render: (s) => s.submissionNumber }, { label: 'Submitted', render: (s) => dateTime(s.submittedAt) },
  { label: 'Status', render: (s) => <Status value={s.status} /> }, { label: 'Marks', end: true, render: (s) => (s.totalMarks == null ? '–' : `${s.totalMarks} / ${s.maxMarks}`) },
];
export function MySubmissions() {
  const [filters, setFilter] = useFilters();
  const q = useFetch('/student/submissions', filters);
  return <><PageHeader title="My submissions" /><div className="filters"><Select name="status" label="Any status" value={filters.status} options={SUBMISSION_STATUS.map((s) => ({ value: s, label: statusLabel(s) }))} onChange={setFilter} /></div><Card flush><Async q={q}>{(d) => <><DataTable rows={d.items} columns={submissionColumns} empty={<Empty icon="camera-video" title="No submissions yet" />} /><Pager data={d} onPage={(page) => setFilter({ page })} /></>}</Async></Card></>;
}
export function MyResults() {
  const [filters, setFilter] = useFilters();
  const q = useFetch('/student/submissions', { ...filters, evaluated: 'true' });
  const columns = [submissionColumns[0], submissionColumns[1], { label: 'Evaluated', render: (s) => dateTime(s.reviewedAt) }, submissionColumns[3], submissionColumns[4]];
  return <><PageHeader title="My results" sub="Marks and feedback from your trainer" /><Card flush><Async q={q}>{(d) => <><DataTable rows={d.items} columns={columns} empty={<Empty icon="award" title="No results yet">Results appear after your trainer evaluates a submission.</Empty>} /><Pager data={d} onPage={(page) => setFilter({ page })} /></>}</Async></Card></>;
}
export function MySubmission() {
  const { id } = useParams();
  const q = useFetch(`/student/submissions/${id}`);
  return (
    <Async q={q}>{(s) => (
      <>
        <PageHeader title={dayText(s.task)} sub={`Attempt ${s.submissionNumber}, submitted ${dateTime(s.submittedAt)}`}><Status value={s.status} /></PageHeader>
        {s.status === 'revision_required' && s.history[0].id === s.id && <div className="alert alert-warning d-flex flex-wrap gap-2 align-items-center"><span className="flex-grow-1"><b>Your trainer asked for a revision.</b> Read the feedback, then submit a new version. This one stays saved.</span><Link className="btn btn-primary" to={`/my-tasks/${s.assignmentId}`}>Submit again</Link></div>}
        <div className="review-grid">
          <div className="stack">{s.files.length > 0 && <Card><SubmissionFiles files={s.files} /></Card>}{s.answers.length > 0 && <Card title="Your answers"><Answers answers={s.answers} /></Card>}{s.studentNotes && <Card title="Your note"><div className="pre">{s.studentNotes}</div></Card>}</div>
          <div className="stack">
            <AiFeedbackLink id={s.id} files={s.files} />
            <Card title="Result">{s.evaluation ? <><EvaluationResult evaluation={s.evaluation} /><PreviousEvaluations list={s.previousEvaluations} /></> : <Empty icon="hourglass-split" title="Waiting for evaluation">You get a notification when it is ready.</Empty>}</Card>
            {s.history.length > 1 && <Card title="All attempts" flush>{s.history.map((h) => <Link key={h.id} className="list-row" to={`/my-submissions/${h.id}`}><span className="flex-grow-1">Attempt {h.submissionNumber}{h.id === s.id && ' (open now)'}</span>{h.totalMarks != null && <span>{h.totalMarks} / {h.maxMarks}</span>}<Status value={h.status} /></Link>)}</Card>}
          </div>
        </div>
      </>
    )}</Async>
  );
}
