import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { CheckList, PartList } from '../../components/completion.jsx';
import { Select, usePrograms, useStudents } from '../../components/filters.jsx';
import { Async, Card, Confirm, DataTable, Empty, Field, FormError, FormModal, PageHeader, Pager, Stat, Status, SubmitButton, useAction, useToast } from '../../components/ui.jsx';
import { api, download } from '../../lib/api.js';
import { SUBMISSION_TYPES, date, dateTime } from '../../lib/format.js';
import { useFetch, useFilters, useForm } from '../../lib/hooks.js';

const saveFile = (c) => download(`/admin/certificates/${c.id}/pdf`, `${c.number}.pdf`);

/** Content, pass marks and rules of a program's final assessment, and where each student stands. */
export function Assessment() {
  const { id } = useParams();
  const q = useFetch(`/admin/programs/${id}/assessment`);
  const toast = useToast();
  const [run, busy] = useAction();
  const [part, setPart] = useState(null);
  return (
    <Async q={q}>{(d) => (
      <>
        <PageHeader title="Final assessment" sub={<Link to={`/admin/programs/${id}`}>{d.program.title}</Link>} />
        {!d.exists ? (
          <Card><Empty icon="patch-check" title="This program has no final assessment yet">
            <p>Eight parts are added: IT fundamentals, project management theory, documentation, Jira and Excel, Agile and Scrum, a case study, a client meeting and an interview. You can edit each part. The training days do not change.</p>
            <button type="button" className="btn btn-primary" disabled={busy} onClick={() => run(async () => q.setData((await api.post(`/admin/programs/${id}/assessment`)).data), 'Final assessment added')}>Add the final assessment</button></Empty></Card>
        ) : (
          <div className="stack">
            <div className="cols-2">
              <Card title="Parts" icon="patch-check" flush>{d.parts.map((p, i) => (
                <div key={p.taskId} className="list-row flex-wrap"><span className="day-no">Part<b>{i + 1}</b></span><span className="flex-grow-1 min-w-0"><Link className="fw-semibold text-decoration-none" to={`/admin/tasks/${p.taskId}`}>{p.title}</Link><small className="d-block text-secondary">{SUBMISSION_TYPES[p.submissionType]}, pass with {p.passingMarks} of {p.maxMarks}, {p.isMandatory ? 'mandatory' : 'optional'}</small></span>
                  {p.status !== 'published' && <Status value={p.status} />}<button type="button" className="btn btn-link btn-sm" aria-label={`Passing criteria of ${p.title}`} onClick={() => setPart(p)}>Passing criteria</button></div>
              ))}</Card>
              <Rules rules={d.rules} id={id} onSaved={(data) => { q.setData(data); toast('Rules saved'); }} />
            </div>
            <Card title="Students" icon="people" flush><DataTable rows={d.students} rowKey={(s) => s.userId} empty={<Empty icon="people" title="No student has this program yet" />} columns={[
              { label: 'Student', render: (s) => <Link className="fw-semibold text-decoration-none" to={`/admin/users/${s.userId}/programs/${id}/completion`}>{s.fullName}</Link> }, { label: 'Training days approved', end: true, render: (s) => `${s.approvedDays} of ${s.totalDays}` },
              { label: 'Assessment', render: (s) => (s.opened ? `${s.passed} of ${s.mandatory} passed` : 'Not open yet') }, { label: 'Waiting for review', end: true, render: (s) => s.waiting },
              { label: 'Certificate', render: (s) => (s.certificate ? <Status value="issued" /> : s.ready ? <Status value="ready" /> : '–') },
            ]} /></Card>
          </div>
        )}
        {part && <FormModal title={part.title} initial={{ isMandatory: part.isMandatory, passingMarks: part.passingMarks }} onClose={() => setPart(null)} onSave={async (v) => { await api.put(`/admin/assessment-parts/${part.taskId}`, v); toast('Passing criteria saved'); q.reload(); }}>
          {({ bind, values, set }) => <><Field label={`Passing marks (of ${part.maxMarks})`} type="number" min="0.5" step="0.5" required hint="Below these marks you cannot approve this part." {...bind('passingMarks')} /><label className="form-check"><input type="checkbox" className="form-check-input" checked={values.isMandatory} onChange={(e) => set({ isMandatory: e.target.checked })} /> Needed for the certificate</label></>}
        </FormModal>}
      </>
    )}</Async>
  );
}
function Rules({ rules, id, onSaved }) {
  const form = useForm({ ...rules, signatoryName: rules.signatoryName ?? '' });
  return (
    <Card title="Rules for the certificate" icon="sliders"><form noValidate onSubmit={(e) => { e.preventDefault(); form.submit(async (v) => onSaved((await api.put(`/admin/programs/${id}/completion-rules`, v)).data)); }}>
      <FormError message={form.message} />
      <Field label="The assessment opens" options={[{ value: 'all_approved', label: 'When all training days are approved' }, { value: 'all_open', label: 'When the last training day is open' }]} {...form.bind('opensWhen')} />
      <div className="row"><Field className="mb-3 col-6" label="Assessment average (%)" type="number" min="0" max="100" hint="Lowest that passes" {...form.bind('minAssessmentAverage')} /><Field className="mb-3 col-6" label="Training average (%)" type="number" min="0" max="100" hint="0 = not checked" {...form.bind('minTrainingAverage')} /></div>
      <Field label="Share of the assessment in the final score (%)" type="number" min="0" max="100" hint="The rest is the average of the training days." {...form.bind('assessmentWeight')} />
      <Field label="Name under the certificate" hint="Empty: the name of the administrator who approves it." {...form.bind('signatoryName')} /><SubmitButton busy={form.busy}>Save rules</SubmitButton>
    </form></Card>
  );
}

/** One student at the end of the program: every condition, and the approval of the certificate. */
export function Completion() {
  const { id, programId } = useParams();
  const q = useFetch(`/admin/users/${id}/programs/${programId}/completion`);
  const toast = useToast();
  const [run, busy] = useAction();
  const [dialog, setDialog] = useState(null);
  const percent = (n) => (n == null ? null : `${n}%`);
  return (
    <Async q={q}>{(c) => (
      <>
        <PageHeader title={c.studentName} sub={<Link to={`/admin/programs/${programId}/assessment`}>{c.programTitle}</Link>}><Link className="btn btn-outline-secondary" to={`/admin/users/${id}/programs/${programId}`}>Schedule</Link></PageHeader>
        <div className="stack">
          <section className="goal"><div className="goal-text"><h2>{c.certificate ? 'Certificate issued' : c.ready ? 'Ready for the certificate' : 'Not ready for the certificate'}</h2>
            {c.certificate ? <><p>{c.certificate.number}, issued {dateTime(c.certificate.issuedAt)}</p><div className="d-flex flex-wrap gap-2"><button type="button" className="btn btn-primary" disabled={busy} onClick={() => run(() => saveFile(c.certificate), 'Certificate downloaded')}>Download PDF</button><button type="button" className="btn btn-outline-secondary" onClick={() => setDialog('revoke')}>Withdraw</button></div></>
              : c.ready ? <><p>Final score {c.finalScore}%, completed {date(c.completionDate)}. The certificate is issued only when you approve it.</p><button type="button" className="btn btn-primary" onClick={() => setDialog('issue')}>Approve and issue</button></>
                : <p>{c.checks.filter((x) => !x.ok).length} of {c.checks.length} conditions are still open.</p>}</div></section>
          <div className="stats"><Stat label="Training average" value={percent(c.trainingAverage)} /><Stat label="Assessment average" value={percent(c.assessmentAverage)} /><Stat label="Final score" value={percent(c.finalScore)} note={c.ready ? undefined : 'Known when all conditions are met'} /></div>
          <div className="cols-2"><CheckList checks={c.checks} />{c.parts.length > 0 ? <PartList parts={c.parts} linkTo={(p) => (p.submissionId ? `/admin/submissions/${p.submissionId}/review` : null)} /> : <Card><Empty icon="patch-check" title="No final assessment in this program"><Link to={`/admin/programs/${programId}/assessment`}>Add it</Link></Empty></Card>}</div>
        </div>
        {dialog === 'issue' && <Confirm title={`Issue the certificate to ${c.studentName}?`} body="The student gets a notification and an email, and can download the PDF. Name, dates and score are then fixed on the certificate." action="Issue certificate" onClose={() => setDialog(null)} onConfirm={async () => { await api.post('/admin/certificates', { userId: id, programId }); toast('Certificate issued'); q.reload(); }} />}
        {dialog === 'revoke' && <Withdraw c={c.certificate} onClose={() => setDialog(null)} onSaved={q.reload} />}
      </>
    )}</Async>
  );
}
function Withdraw({ c, onClose, onSaved }) {
  const toast = useToast();
  return (
    <FormModal title={`Withdraw ${c.number}?`} initial={{ reason: '' }} saveLabel="Withdraw certificate" onClose={onClose} onSave={async (v) => { await api.post(`/admin/certificates/${c.id}/revoke`, v); toast('Certificate withdrawn'); onSaved(); }}>
      {({ bind }) => <><p>The public check then shows this certificate as withdrawn. You can issue a new one afterwards.</p><Field className="" label="Reason" required hint="Only administrators see it." {...bind('reason')} /></>}
    </FormModal>
  );
}
export function Certificates() {
  const [filters, setFilter] = useFilters();
  const q = useFetch('/admin/certificates', filters);
  const [run, busy] = useAction();
  const [revoke, setRevoke] = useState(null);
  return (
    <>
      <PageHeader title="Certificates" sub="Issued one by one after your approval" />
      <div className="filters"><Select name="userId" label="All students" value={filters.userId} options={useStudents()} onChange={setFilter} /><Select name="programId" label="All programs" value={filters.programId} options={usePrograms()} onChange={setFilter} /></div>
      <Card flush><Async q={q}>{(d) => <><DataTable rows={d.items} empty={<Empty icon="award" title="No certificates yet">When a student meets every condition you get a notification. Open a program and choose Final assessment to see who is close.</Empty>} columns={[
        { label: 'Student', render: (c) => <Link className="fw-semibold text-decoration-none" to={`/admin/users/${c.userId}/programs/${c.programId}/completion`}>{c.studentName}</Link> }, { label: 'Program', render: (c) => c.programTitle }, { label: 'Certificate ID', render: (c) => <a href={`/verify/${c.number}`} target="_blank" rel="noopener">{c.number}</a> },
        { label: 'Completed', render: (c) => date(c.completionDate) }, { label: 'Score', end: true, render: (c) => `${c.finalScore}%` }, { label: 'Status', render: (c) => <><Status value={c.valid ? 'valid' : 'withdrawn'} />{c.revokeReason && <small className="d-block text-secondary">{c.revokeReason}</small>}</> },
        { label: '', end: true, render: (c) => <span className="text-nowrap"><button type="button" className="btn btn-link btn-sm" disabled={busy} onClick={() => run(() => saveFile(c), 'Certificate downloaded')}>PDF</button>{c.valid && <button type="button" className="btn btn-link btn-sm text-danger" onClick={() => setRevoke(c)}>Withdraw</button>}</span> },
      ]} /><Pager data={d} onPage={(page) => setFilter({ page })} /></>}</Async></Card>
      {revoke && <Withdraw c={revoke} onClose={() => setRevoke(null)} onSaved={q.reload} />}
    </>
  );
}
