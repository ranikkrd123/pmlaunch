import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useProgramTree, usePrograms } from '../../components/filters.jsx';
import { Async, Card, Confirm, Field, FormError, Icon, PageHeader, Status, useAction, useToast } from '../../components/ui.jsx';
import { api, openFile } from '../../lib/api.js';
import { SUBMISSION_TYPES, bytes, fromLocalInput, toLocalInput } from '../../lib/format.js';
import { useFetch, useForm } from '../../lib/hooks.js';

const DEFAULT_CRITERIA = ['Pronunciation', 'Grammar', 'Sentence Formation', 'Confidence', 'Fluency'].map((name) => ({ name, maxMarks: 20 }));
const blank = { title: '', description: '', learningObjectives: '', explanation: '', examples: '', instructions: '', activity: '', assignment: '', videoInstructions: '', expectedSubmission: '', submissionType: 'video', durationMin: '', durationMax: '', maxMarks: 100, passingMarks: '', estimatedMinutes: '', availableFrom: '', dueAt: '', dueInDays: '', questions: [{ questionText: '', isRequired: true }], criteria: DEFAULT_CRITERIA, links: [] };
const fromTask = (t) => ({
  ...blank, ...Object.fromEntries(Object.entries(t).filter(([, v]) => v !== null)), programId: String(t.program.id), trainingDayId: String(t.trainingDayId),
  durationMin: t.expectedDurationMin ? t.expectedDurationMin / 60 : '', durationMax: t.expectedDurationMax ? t.expectedDurationMax / 60 : '',
  availableFrom: toLocalInput(t.availableFrom), dueAt: toLocalInput(t.dueAt), links: t.resources.filter((r) => r.type === 'link'),
});
const seconds = (m) => (m ? Math.round(Number(m) * 60) : null);

export default function TaskForm() {
  const { id } = useParams();
  const [search] = useSearchParams();
  const q = useFetch(id ? `/admin/tasks/${id}` : null);
  if (!id) return <Editor initial={{ ...blank, programId: search.get('programId') ?? '', trainingDayId: search.get('dayId') ?? '' }} />;
  return <Async q={q}>{(t) => <Editor key={`${t.id}`} task={t} initial={fromTask(t)} reload={q.reload} />}</Async>;
}

function Editor({ task, initial, reload }) {
  const navigate = useNavigate();
  const toast = useToast();
  const [run, busyAction] = useAction();
  const [confirm, setConfirm] = useState(false);
  const form = useForm(initial);
  const { values: v, set, bind, errors } = form;
  const exam = task?.day.kind === 'assessment';
  const programs = usePrograms();
  const tree = useProgramTree(v.programId);
  const file = useRef(null);
  const total = v.criteria.reduce((s, c) => s + (Number(c.maxMarks) || 0), 0);
  const [dirty, setDirty] = useState(false);
  const first = useRef(true);
  useEffect(() => { if (first.current) first.current = false; else setDirty(true); }, [v]);
  useEffect(() => { const h = (e) => { if (dirty) e.preventDefault(); }; window.addEventListener('beforeunload', h); return () => window.removeEventListener('beforeunload', h); }, [dirty]);

  const item = (list, i, patch) => set((s) => ({ [list]: s[list].map((x, n) => (n === i ? { ...x, ...patch } : x)) }));
  const drop = (list, i) => set((s) => ({ [list]: s[list].filter((_, n) => n !== i) }));
  const add = (list, x) => set((s) => ({ [list]: [...s[list], x] }));
  const move = (list, i, step) => set((s) => { const l = [...s[list]]; [l[i], l[i + step]] = [l[i + step], l[i]]; return { [list]: l }; });

  const save = (status) => form.submit(async () => {
    const body = {
      trainingDayId: v.trainingDayId, title: v.title, description: v.description, learningObjectives: v.learningObjectives, instructions: v.instructions, explanation: v.explanation, examples: v.examples, activity: v.activity, assignment: v.assignment, videoInstructions: v.videoInstructions, expectedSubmission: v.expectedSubmission, passingMarks: v.passingMarks, submissionType: v.submissionType,
      expectedDurationMin: seconds(v.durationMin), expectedDurationMax: seconds(v.durationMax), maxMarks: v.maxMarks, estimatedMinutes: v.estimatedMinutes, dueInDays: v.dueInDays,
      availableFrom: fromLocalInput(v.availableFrom), dueAt: fromLocalInput(v.dueAt), status,
      questions: v.questions.filter((x) => x.questionText.trim()).map(({ id, questionText, isRequired }) => ({ id, questionText, isRequired })),
      criteria: v.criteria.filter((x) => x.name.trim()).map(({ id, name, maxMarks }) => ({ id, name, maxMarks })),
      links: v.links.filter((x) => x.title || x.url).map(({ id, title, url }) => ({ id, title, url })),
    };
    const { data } = task ? await api.put(`/admin/tasks/${task.id}`, body) : await api.post('/admin/tasks', body);
    toast(status === 'published' ? 'Task published' : 'Draft saved');
    if (task) { first.current = true; set(() => fromTask(data)); setDirty(false); reload(); } else navigate(`/admin/tasks/${data.id}`, { replace: true });
  });
  const attach = (f) => f && run(async () => { await api.post(`/admin/tasks/${task.id}/files`, f, { params: { fileName: f.name }, headers: { 'Content-Type': 'application/octet-stream' } }); reload(); }, 'File added');
  const nested = (list, i, key) => errors[`${list}.${i}.${key}`];

  return (
    <form noValidate onSubmit={(e) => { e.preventDefault(); save(task?.status ?? 'draft'); }}>
      <PageHeader title={task ? 'Edit task' : 'Create task'} sub={task && <Status value={task.status} />}>
        {task && <Link className="btn btn-outline-secondary" to={`/admin/assignments?taskId=${task.id}`}>Students</Link>}
        {task && !exam && <button type="button" className="btn btn-outline-secondary" disabled={busyAction} onClick={() => run(async () => { const { data } = await api.post(`/admin/tasks/${task.id}/duplicate`); navigate(`/admin/tasks/${data.id}`); }, 'Task duplicated as a draft')}>Duplicate</button>}
        {task && <button type="button" className="btn btn-outline-danger" onClick={() => setConfirm(true)}>Delete</button>}
        <button type="button" className="btn btn-outline-secondary" disabled={form.busy} onClick={() => save('draft')}>{task?.status === 'published' ? 'Unpublish' : 'Save draft'}</button>
        <button type="button" className="btn btn-primary" disabled={form.busy} onClick={() => save('published')}>{task?.status === 'published' ? 'Save changes' : 'Publish'}</button>
      </PageHeader>
      <FormError message={form.message} />
      <div className="task-grid">
        <div className="stack">
          <Card title="Task">
            <Field label="Title" required {...bind('title')} />
            {exam ? <p className="text-secondary">Part of the <Link to={`/admin/programs/${task.program.id}/assessment`}>final assessment</Link>.</p> : <div className="row"><Field className="mb-3 col-sm-6" label="Program" options={[{ value: '', label: 'Choose a program' }, ...programs]} {...bind('programId')} onChange={(e) => set({ programId: e.target.value, trainingDayId: '' })} />
              <Field className="mb-3 col-sm-6" label="Day" required disabled={!v.programId} options={[{ value: '', label: 'Choose a day' }, ...tree.days.map((d) => ({ value: d.id, label: `Day ${d.dayNumber}: ${d.title} (${d.phaseTitle})` }))]} {...bind('trainingDayId')} /></div>}
            <Field label="Description" as="textarea" rows="2" {...bind('description')} /><Field label="Learning objectives" as="textarea" rows="3" hint="One per line" {...bind('learningObjectives')} /><Field label="Explanation" as="textarea" rows="5" hint="Simple English, with Hindi where it helps" {...bind('explanation')} /><Field className="" label="Practical examples" as="textarea" rows="4" {...bind('examples')} />
          </Card>
          <Card title="What the student does">
            <Field label="Learning steps" as="textarea" rows="5" {...bind('instructions')} /><Field label="Practical activity" as="textarea" rows="3" {...bind('activity')} /><Field label="Assignment" as="textarea" rows="3" {...bind('assignment')} />
            <Field label="Video recording instructions" as="textarea" rows="2" {...bind('videoInstructions')} /><Field className="" label="Expected submission" as="textarea" rows="2" {...bind('expectedSubmission')} />
          </Card>
          <Card title="Questions" action={<button type="button" className="btn btn-link btn-sm" onClick={() => add('questions', { questionText: '', isRequired: true })}>Add question</button>}>
            {!v.questions.length && <p className="text-secondary mb-0">No questions.</p>}
            {v.questions.map((x, i) => (
              <div className="repeat-row" key={x.id ?? `n${i}`}><span className="pt-2 text-secondary">{i + 1}.</span>
                <div className="flex-grow-1"><textarea rows="1" className={`form-control ${nested('questions', i, 'questionText') ? 'is-invalid' : ''}`} aria-label={`Question ${i + 1}`} value={x.questionText} onChange={(e) => item('questions', i, { questionText: e.target.value })} />
                  <label className="form-check small mt-1"><input type="checkbox" className="form-check-input" checked={x.isRequired} onChange={(e) => item('questions', i, { isRequired: e.target.checked })} /> Required</label></div>
                <button type="button" className="btn btn-light btn-sm" disabled={!i} aria-label={`Move question ${i + 1} up`} onClick={() => move('questions', i, -1)}><Icon name="arrow-up" /></button><button type="button" className="btn btn-light btn-sm" aria-label={`Remove question ${i + 1}`} onClick={() => drop('questions', i)}><Icon name="x-lg" /></button></div>
            ))}
            {v.submissionType === 'video' && <small className="text-secondary">For video tasks the student answers these in the recording.</small>}
          </Card>
          <Card title="Reference materials" action={<button type="button" className="btn btn-link btn-sm" onClick={() => add('links', { title: '', url: '' })}>Add link</button>}>
            {v.links.map((x, i) => (
              <div className="mb-2" key={x.id ?? `n${i}`}><div className="repeat-row mb-0"><input className={`form-control ${nested('links', i, 'title') ? 'is-invalid' : ''}`} placeholder="Title" aria-label={`Link ${i + 1} title`} value={x.title} onChange={(e) => item('links', i, { title: e.target.value })} /><input type="url" className={`form-control ${nested('links', i, 'url') ? 'is-invalid' : ''}`} placeholder="https://" aria-label={`Link ${i + 1} address`} value={x.url} onChange={(e) => item('links', i, { url: e.target.value })} />
                <button type="button" className="btn btn-light btn-sm" aria-label={`Remove link ${i + 1}`} onClick={() => drop('links', i)}><Icon name="x-lg" /></button></div>{(nested('links', i, 'title') || nested('links', i, 'url')) && <div className="text-danger small">{nested('links', i, 'title') || nested('links', i, 'url')}</div>}</div>
            ))}
            {task?.resources.filter((r) => r.type === 'file').map((r) => (
              <div className="file-row mb-2" key={r.id}><Icon name="file-earmark-text" /><button type="button" className="btn btn-link p-0 text-truncate flex-grow-1 text-start" onClick={() => run(() => openFile(r.id, 'resources'))}>{r.title}</button><small className="text-secondary">{bytes(r.sizeBytes)}</small>
                <button type="button" className="btn btn-light btn-sm" aria-label={`Remove ${r.title}`} disabled={busyAction} onClick={() => run(async () => { await api.delete(`/admin/resources/${r.id}`); reload(); }, 'File removed')}><Icon name="x-lg" /></button></div>
            ))}
            {task ? <><input ref={file} type="file" hidden onChange={(e) => { attach(e.target.files[0]); e.target.value = ''; }} /><button type="button" className="btn btn-outline-secondary btn-sm" disabled={busyAction} onClick={() => file.current.click()}>Upload file</button></> : <small className="text-secondary">Save the draft first to upload files.</small>}
          </Card>
        </div>
        <div className="stack">
          <Card title="Submission">
            <Field label="Type" options={Object.entries(SUBMISSION_TYPES).map(([value, label]) => ({ value, label }))} {...bind('submissionType')} />
            <div className="row"><Field className="mb-3 col-6" label="Video from (min)" type="number" min="0" step="0.5" {...bind('durationMin')} error={errors.expectedDurationMin} /><Field className="mb-3 col-6" label="to (min)" type="number" min="0" step="0.5" {...bind('durationMax')} error={errors.expectedDurationMax} /></div>
            <Field className="" label="Estimated time (min)" type="number" min="1" {...bind('estimatedMinutes')} />
          </Card>
          <Card title="Evaluation criteria" action={<button type="button" className="btn btn-link btn-sm" onClick={() => add('criteria', { name: '', maxMarks: 10 })}>Add</button>}>
            <div className="row"><Field className="mb-3 col-6" label="Maximum marks" type="number" min="1" step="0.5" required {...bind('maxMarks')} /><Field className="mb-3 col-6" label="Passing marks" type="number" min="0.5" step="0.5" {...bind('passingMarks')} /></div>
            {v.criteria.map((x, i) => (
              <div className="repeat-row" key={x.id ?? `n${i}`}><input className="form-control" aria-label={`Criterion ${i + 1}`} placeholder="Criterion" value={x.name} onChange={(e) => item('criteria', i, { name: e.target.value })} /><input type="number" min="0.5" step="0.5" className={`form-control ${nested('criteria', i, 'maxMarks') ? 'is-invalid' : ''}`} style={{ maxWidth: 88 }} aria-label={`Marks for criterion ${i + 1}`} value={x.maxMarks} onChange={(e) => item('criteria', i, { maxMarks: e.target.value })} />
                <button type="button" className="btn btn-light btn-sm" aria-label={`Remove criterion ${i + 1}`} onClick={() => drop('criteria', i)}><Icon name="x-lg" /></button></div>
            ))}
            <div className={total === Number(v.maxMarks) ? 'text-secondary' : 'text-danger'}>Criteria total: {total} of {v.maxMarks || 0}</div>{errors.criteria && <div className="text-danger small">{errors.criteria}</div>}
          </Card>
          {!exam && <Card title="Schedule">
            <Field label="Days to complete" type="number" min="1" hint="1 = due at the end of the day it opens. Empty uses the default in Settings." {...bind('dueInDays')} />
            <Field label="Fixed opening time" type="datetime-local" hint="Empty: opens by each student's schedule." {...bind('availableFrom')} /><Field className="" label="Fixed due time" type="datetime-local" {...bind('dueAt')} />
          </Card>}
        </div>
      </div>
      {confirm && <Confirm danger title="Delete this task?" body="Tasks that students have worked on cannot be deleted. Unpublish them instead." action="Delete" onClose={() => setConfirm(false)} onConfirm={async () => { await api.delete(`/admin/tasks/${task.id}`); toast('Task deleted'); navigate('/admin/tasks'); }} />}
    </form>
  );
}
