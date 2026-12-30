import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Async, Card, Confirm, FormError, Icon, PageHeader, Progress, Status, VideoPlayer, useAction, useToast } from '../../components/ui.jsx';
import { AiVideoNotice } from '../../components/ai.jsx';
import { celebrate } from '../../components/play.jsx';
import { EvaluationResult } from '../../components/work.jsx';
import { api, errorInfo, openFile } from '../../lib/api.js';
import { SUBMISSION_TYPES, bytes, dateTime, duration, durationRange } from '../../lib/format.js';
import { useFetch, useForm } from '../../lib/hooks.js';
import { startUpload } from '../../lib/uploader.js';

export default function TaskDetail() {
  const { id } = useParams();
  const q = useFetch(`/student/tasks/${id}`);
  return <Async q={q}>{(t) => <TaskPage t={t} reload={q.reload} setData={q.setData} />}</Async>;
}

function TaskPage({ t, reload, setData }) {
  const { task } = t;
  const [run, busy] = useAction();
  const begin = () => run(async () => setData((await api.post(`/student/tasks/${t.id}/start`)).data));
  const length = durationRange(task.expectedDurationMin, task.expectedDurationMax);
  const latest = t.submissions[0];
  return (
    <>
      <PageHeader title={task.title} sub={task.dayNumber == null ? <Link to="/final-assessment">Final assessment</Link> : `Day ${task.dayNumber}, ${task.phaseTitle}`}><Status value={t.status} /></PageHeader>
      {t.revisionOf && <Revision id={t.revisionOf} />}
      {!t.canEdit && latest && <div className="alert alert-light border d-flex flex-wrap gap-2 align-items-center"><span className="flex-grow-1">Submitted {dateTime(latest.submittedAt)}.</span><Link to={`/my-submissions/${latest.id}`}>View submission and result</Link></div>}
      <div className="task-grid">
        <div className="stack">
          {(task.description || task.learningObjectives || task.explanation || task.examples) && <Card title="Learn">
            {task.description && <p className="pre">{task.description}</p>}
            {task.learningObjectives && <><h3>You will learn to</h3><ul>{task.learningObjectives.split('\n').filter((x) => x.trim()).map((x) => <li key={x}>{x}</li>)}</ul></>}
            <Section title="Explanation" text={task.explanation} /><Section title="Examples" text={task.examples} /></Card>}
          {(task.instructions || task.activity) && <Card title="Do it step by step"><Section text={task.instructions} /><Section title="Practical activity" text={task.activity} /></Card>}
          {(task.assignment || task.expectedSubmission || task.videoInstructions) && <Card title="Your assignment"><Section text={task.assignment} strong /><Section title="Recording the video" text={task.videoInstructions} /><Section title="What to submit" text={task.expectedSubmission} /></Card>}
          {t.draft ? <Work key={t.draft.submissionNumber} t={t} reload={reload} /> : (
            <>{task.questions.length > 0 && <Card title="Questions"><ol className="questions">{task.questions.map((x) => <li key={x.id} className="pre">{x.questionText}</li>)}</ol></Card>}
              {t.canEdit && <Card><div className="text-center py-2"><p>{t.revisionOf ? 'Start a new attempt. Your earlier answers are copied; the earlier video stays saved.' : 'Start when you are ready. You can save and come back.'}</p><button type="button" className="btn btn-primary btn-lg" disabled={busy} onClick={begin}>{t.revisionOf ? 'Start new attempt' : 'Start task'}</button></div></Card>}</>
          )}
        </div>
        <div className="stack">
          <Card title="Requirements"><dl className="facts"><dt>Submit</dt><dd>{SUBMISSION_TYPES[task.submissionType]}</dd>{length && <><dt>Video length</dt><dd>{length}</dd></>}<dt>Maximum marks</dt><dd>{task.maxMarks}</dd>{task.passingMarks != null && <><dt>Passing marks</dt><dd>{task.passingMarks}</dd></>}<dt>Deadline</dt><dd>{dateTime(t.dueAt)}</dd>{task.estimatedMinutes && <><dt>Estimated time</dt><dd>{task.estimatedMinutes} min</dd></>}</dl></Card>
          <Card title="How you are marked"><dl className="facts">{task.criteria.map((c) => <div key={c.id} style={{ display: 'contents' }}><dt>{c.name}</dt><dd>{c.maxMarks}</dd></div>)}</dl></Card>
          {task.resources.length > 0 && <Card title="Reference materials">{task.resources.map((r) => <div key={r.id} className="mb-2">{r.type === 'link' ? <a href={r.url} target="_blank" rel="noopener noreferrer"><Icon name="link-45deg" /> {r.title}</a> : <button type="button" className="btn btn-link p-0" onClick={() => run(() => openFile(r.id, 'resources'))}><Icon name="file-earmark-text" /> {r.title} ({bytes(r.sizeBytes)})</button>}</div>)}</Card>}
        </div>
      </div>
    </>
  );
}
const Section = ({ title, text, strong }) => (text ? <div className="lesson">{title && <h3 className="mb-1">{title}</h3>}<div className={`pre ${strong ? 'fw-semibold' : ''}`}>{text}</div></div> : null);

function Revision({ id }) {
  const q = useFetch(`/student/submissions/${id}`);
  return (
    <div className="alert alert-warning" role="alert"><h2 className="mb-2"><Icon name="arrow-repeat" /> Revision requested</h2><p>Read the feedback below, then submit a new version.</p>
      <details open className="bg-white border rounded p-3"><summary className="fw-semibold mb-2">Trainer's feedback</summary><Async q={q}>{(s) => <><EvaluationResult evaluation={s.evaluation} /><div className="mt-2"><Link to={`/my-submissions/${id}`}>Open the previous submission</Link></div></>}</Async></details></div>
  );
}

function Work({ t, reload }) {
  const { task, draft, limits } = t;
  const navigate = useNavigate();
  const toast = useToast();
  const [confirm, setConfirm] = useState(false);
  const form = useForm({ answers: Object.fromEntries(draft.answers.map((a) => [a.questionId, a.answerText ?? ''])), studentNotes: draft.studentNotes ?? '' });
  const { values: v, set, errors } = form;
  const [saved, setSaved] = useState({ state: 'saved', at: draft.savedAt });
  const [active, setActive] = useState(0);
  const written = ['written', 'video_written'].includes(task.submissionType);
  const wantsVideo = ['video', 'video_written', 'multiple_files'].includes(task.submissionType);
  const body = useCallback(() => ({ answers: Object.entries(v.answers).map(([questionId, answerText]) => ({ questionId, answerText })), studentNotes: v.studentNotes }), [v]);

  const chain = useRef(Promise.resolve());
  const latest = useRef(body); latest.current = body;
  const finished = useRef(false);
  const save = useCallback(() => {
    // Saves run one after another, so an older one can never overwrite a newer one.
    chain.current = chain.current.catch(() => {}).then(async () => {
      if (finished.current) return;
      const sent = latest.current;
      setSaved({ state: 'saving' });
      try {
        const { data } = await api.put(`/student/tasks/${t.id}/draft`, sent());
        setSaved(latest.current === sent ? { state: 'saved', at: data.savedAt } : { state: 'dirty' });
      } catch (e) { setSaved({ state: 'error', message: errorInfo(e).message }); throw e; }
    });
    return chain.current;
  }, [t.id]);
  useEffect(() => { if (saved.state !== 'dirty') return undefined; const timer = setTimeout(() => save().catch(() => {}), 2500); return () => clearTimeout(timer); }, [v, saved.state, save]);
  useEffect(() => { const h = (e) => { if (['dirty', 'saving', 'error'].includes(saved.state) || active) e.preventDefault(); }; window.addEventListener('beforeunload', h); return () => window.removeEventListener('beforeunload', h); }, [saved.state, active]);
  const unsaved = useRef(false); unsaved.current = saved.state === 'dirty';
  useEffect(() => () => { if (unsaved.current) save().catch(() => {}); }, [save]); // leaving the page keeps the last words
  const edit = (patch) => { set(patch); setSaved({ state: 'dirty' }); };

  const video = draft.files.some((f) => f.kind === 'video');
  const missing = [
    ...(['video', 'video_written'].includes(task.submissionType) && !video ? ['your video'] : []),
    ...(['document', 'multiple_files'].includes(task.submissionType) && !draft.files.length ? ['a file'] : []),
    ...(written ? task.questions.filter((x) => x.isRequired && !v.answers[x.id]?.trim()).map((x) => `answer ${task.questions.indexOf(x) + 1}`) : []),
  ];
  const submit = () => form.submit(async () => {
    finished.current = true;
    try {
      await chain.current.catch(() => {});
      const { data } = await api.post(`/student/tasks/${t.id}/submit`, body());
      setSaved({ state: 'saved' });
      celebrate({ title: 'Great work!', text: 'Submitted. Your trainer has been notified.' });
      navigate(`/my-submissions/${data.submissionId}`);
    } catch (e) { finished.current = false; if (errorInfo(e).status === 409) reload(); throw e; }
  });
  const status = { saved: saved.at ? `Saved ${dateTime(saved.at)}` : 'Saved', saving: 'Saving…', dirty: 'Not saved yet', error: `Not saved: ${saved.message}` }[saved.state];
  return (
    <>
      {task.questions.length > 0 && <Card title={written ? 'Your answers' : 'Answer these in your video'}>
        <ol className="questions">{task.questions.map((x) => <li key={x.id}><label htmlFor={`q${x.id}`} className="pre fw-semibold mb-1">{x.questionText}{written && x.isRequired && <span className="text-danger"> *</span>}</label>{written && <textarea id={`q${x.id}`} rows="3" className="form-control" value={v.answers[x.id] ?? ''} onChange={(e) => edit({ answers: { ...v.answers, [x.id]: e.target.value } })} />}</li>)}</ol></Card>}
      {wantsVideo && <Uploader t={t} kind="video" title="Your video" formats={limits.videoFormats} maxMb={limits.maxVideoMb} onBusy={(n) => setActive((a) => a + n)} reload={reload} single={task.submissionType !== 'multiple_files'} />}
      <Uploader t={t} kind="document" title={['document', 'multiple_files'].includes(task.submissionType) ? 'Your files' : 'Supporting files (optional)'} formats={limits.documentFormats} maxMb={limits.maxDocumentMb} onBusy={(n) => setActive((a) => a + n)} reload={reload} />
      <Card title="Finish">
        <label className="form-label" htmlFor="notes">Note for your trainer (optional)</label><textarea id="notes" rows="2" className="form-control mb-3" value={v.studentNotes} onChange={(e) => edit({ studentNotes: e.target.value })} />
        <FormError message={form.message && [form.message, ...Object.values(errors).filter((m) => m !== form.message)].join(' ')} />
        <div className="d-flex flex-wrap gap-2 align-items-center"><button type="button" className="btn btn-primary" disabled={form.busy || active > 0 || missing.length > 0} onClick={() => setConfirm(true)}>{form.busy ? 'Submitting…' : 'Submit assignment'}</button><button type="button" className="btn btn-outline-secondary" disabled={saved.state === 'saving' || form.busy} onClick={() => save().then(() => toast('Draft saved'), () => {})}>Save draft</button><small className={saved.state === 'error' ? 'text-danger' : 'text-secondary'} role="status">{status}</small></div>
        {(missing.length > 0 || active > 0) && <p className="text-secondary mt-2 mb-0">{active > 0 ? 'Wait for the upload to finish.' : `Still needed: ${missing.join(', ')}.`}</p>}
      </Card>
      {confirm && <Confirm title="Submit this assignment?" body={<>You cannot change it after submitting, unless your trainer asks for a revision.<AiVideoNotice type={task.submissionType} /></>} action="Submit" onClose={() => setConfirm(false)} onConfirm={async () => { submit(); }} />}
    </>
  );
}

function Uploader({ t, kind, title, formats, maxMb, onBusy, reload, single }) {
  const toast = useToast();
  const [run, busy] = useAction();
  const [job, setJob] = useState(null); // { file, percent, phase, error }
  const [over, setOver] = useState(false);
  const picker = useRef(null);
  const camera = useRef(null);
  const upload = useRef(null);
  const files = t.draft.files.filter((f) => f.kind === kind);
  const pending = t.draft.pendingUploads.filter((u) => u.kind === kind);
  const isTouch = window.matchMedia?.('(pointer: coarse)').matches;

  const send = async (file) => {
    const ext = file.name.split('.').pop().toLowerCase();
    if (!formats.includes(ext)) return setJob({ file, error: `This file type is not allowed. Use ${formats.join(', ').toUpperCase()}.`, final: true });
    if (maxMb && file.size > maxMb * 1048576) return setJob({ file, error: `This file is ${bytes(file.size)}. The limit is ${maxMb} MB.`, final: true });
    if (!file.size) return setJob({ file, error: 'This file is empty.', final: true });
    setJob({ file, percent: 0, phase: 'uploading' });
    onBusy(1);
    const current = startUpload({ taskId: t.id, file, kind, onProgress: (p) => setJob((j) => (j && j.file === file ? { ...j, ...p } : j)) });
    upload.current = current;
    try {
      await current.promise;
      setJob(null);
      toast(kind === 'video' ? 'Video uploaded and checked' : 'File uploaded');
      reload();
    } catch (e) {
      const info = errorInfo(e);
      setJob((j) => (j?.file === file ? { file, error: info.message, final: info.status === 422 } : j)); // cancelled jobs were already cleared
    } finally { onBusy(-1); if (upload.current === current) upload.current = null; }
    return undefined;
  };
  const choose = (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) send(f); };
  const cancel = async () => { const current = upload.current; setJob(null); await current?.cancel(); reload(); };
  const showPicker = !job && !(single && files.length);
  return (
    <Card title={title}>
      <input ref={picker} type="file" hidden data-kind={kind} accept={kind === 'video' ? 'video/*,.mov,.mp4,.m4v,.webm' : formats.map((f) => `.${f}`).join(',')} onChange={choose} />
      {kind === 'video' && <input ref={camera} type="file" hidden accept="video/*" capture="user" onChange={choose} />}
      <div className="stack">
        {files.map((f) => (
          <div key={f.id}>{kind === 'video' && <div className="mb-2"><VideoPlayer file={f} /></div>}
            <div className="file-row"><Icon name={kind === 'video' ? 'camera-video' : 'file-earmark-text'} className="fs-5" /><div className="flex-grow-1 min-w-0"><div className="text-truncate">{f.originalName}</div><small className="text-secondary">{bytes(f.sizeBytes)}{f.durationSeconds != null && `, ${duration(f.durationSeconds)}`}</small></div>
              {single && !job && <button type="button" className="btn btn-outline-secondary btn-sm" onClick={() => picker.current.click()}>Replace</button>}
              <button type="button" className="btn btn-light btn-sm" aria-label={`Remove ${f.originalName}`} disabled={busy || Boolean(job)} onClick={() => run(async () => { await api.delete(`/student/files/${f.id}`); reload(); }, 'File removed')}><Icon name="trash" /></button></div></div>
        ))}
        {job && !job.error && <div><div className="d-flex justify-content-between gap-2 mb-1"><span className="text-truncate">{job.phase === 'checking' ? 'Checking the file…' : job.file.name}</span><b>{job.percent}%</b></div><Progress value={job.percent} label="Upload progress" /><div className="d-flex justify-content-between align-items-center mt-2"><small className="text-secondary">{bytes(job.file.size)}. {job.phase === 'waiting' ? 'Connection lost. It continues by itself.' : 'Keep this page open.'}</small>{job.phase !== 'checking' && <button type="button" className="btn btn-outline-secondary btn-sm" onClick={cancel}>Cancel</button>}</div></div>}
        {job?.error && <div className="alert alert-danger mb-0" role="alert"><div className="fw-semibold text-break">{job.file.name}</div><p className="mb-2">{job.error}</p>{!job.final && <button type="button" className="btn btn-primary btn-sm me-2" onClick={() => send(job.file)}>Try again</button>}<button type="button" className="btn btn-outline-secondary btn-sm" onClick={() => setJob(null)}>{job.final ? 'Choose another file' : 'Close'}</button></div>}
        {!job && pending.map((u) => <div key={u.id} className="alert alert-warning mb-0"><b className="text-break">{u.originalName}</b> was not finished. Choose the same file again to continue, or <button type="button" className="btn btn-link p-0 align-baseline" disabled={busy} onClick={() => run(async () => { await api.delete(`/student/uploads/${u.id}`); reload(); }, 'Upload cancelled')}>discard it</button>.</div>)}
        {showPicker && (
          <div className={`drop ${over ? 'over' : ''}`} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files[0]; if (f) send(f); }}>
            <div className="d-flex flex-wrap gap-2 justify-content-center mb-2"><button type="button" className="btn btn-outline-secondary" onClick={() => picker.current.click()}><Icon name="upload" /> {kind === 'video' ? 'Choose video' : 'Choose file'}</button>{kind === 'video' && isTouch && <button type="button" className="btn btn-outline-secondary" onClick={() => camera.current.click()}><Icon name="camera-video" /> Record now</button>}</div>
            <small className="text-secondary">{formats.join(', ').toUpperCase()}, {maxMb ? `up to ${maxMb} MB` : 'any size'}{!isTouch && '. You can also drop a file here.'}</small></div>
        )}
      </div>
    </Card>
  );
}
