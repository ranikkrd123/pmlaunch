import { useState } from 'react';
import { Modal } from 'react-bootstrap';
import { Link } from 'react-router-dom';
import { DateRange, Search, Select } from '../../components/filters.jsx';
import { Async, Card, DataTable, Empty, Field, FormError, FormModal, Loading, PageHeader, Pager, Stat, Status, SubmitButton, statusLabel, useAction, useToast } from '../../components/ui.jsx';
import { api } from '../../lib/api.js';
import { dateTime } from '../../lib/format.js';
import { useFetch, useFilters, useForm } from '../../lib/hooks.js';

const TABS = { '': 'Overview', history: 'History', types: 'Types and templates', settings: 'Schedule' };
const STATUSES = ['PENDING', 'SENDING', 'SENT', 'RETRY_SCHEDULED', 'FAILED', 'CANCELLED'];
const GROUPS = { student: 'Students', security: 'Account security', admin: 'Administrators', system: 'System' };

export default function Email() {
  const [filters, setFilter, clear] = useFilters();
  const tab = TABS[filters.tab] ? filters.tab : '';
  const Tab = { '': Overview, history: History, types: Types, settings: Schedule }[tab];
  return (
    <>
      <PageHeader title="Email" sub="Messages the platform sends to students and administrators" />
      <nav className="nav nav-pills mb-3" aria-label="Email sections">{Object.entries(TABS).map(([id, name]) => <button key={id} type="button" className={`nav-link ${tab === id ? 'active' : ''}`} aria-current={tab === id ? 'page' : undefined} onClick={() => { clear(); if (id) setTimeout(() => setFilter({ tab: id })); }}>{name}</button>)}</nav>
      <Tab {...{ filters, setFilter }} />
    </>
  );
}

function Overview({ setFilter }) {
  const q = useFetch('/admin/email/overview');
  const [run, busy] = useAction();
  const toast = useToast();
  const [test, setTest] = useState(false);
  const act = (fn) => run(async () => { await fn(); q.reload(); });
  return (
    <Async q={q}>{({ smtp, counts, jobs, backup }) => (
      <>
        <div className="stats mb-3">
          <Stat label="Accepted, last 7 days" value={counts.week.SENT ?? 0} note="by the mail server" />
          <Stat label="Waiting" value={(counts.all.PENDING ?? 0) + (counts.all.SENDING ?? 0)} />
          <Stat label="Retry planned" value={counts.all.RETRY_SCHEDULED ?? 0} />
          <Stat label="Failed, last 7 days" value={counts.week.FAILED ?? 0} />
          <Stat label="Not sent on purpose" value={counts.week.CANCELLED ?? 0} note="last 7 days" />
        </div>
        <div className="cols-2 mb-3">
          <Card title="Mail server" icon="envelope-check">
            <p><Status value={!smtp.configured ? 'not_configured' : !smtp.lastCheck ? 'not_checked' : smtp.lastCheck.ok ? 'working' : 'not_working'} /></p>
            <p>{!smtp.configured ? 'The server has no SMTP settings yet. Messages wait until they are added.' : smtp.lastCheck?.message ?? 'The connection has not been checked yet.'}</p>
            <dl className="row small mb-3"><dt className="col-5">Sender</dt><dd className="col-7 text-break">{smtp.from.name}<br />{smtp.from.address || '–'}</dd><dt className="col-5">Last check</dt><dd className="col-7">{smtp.lastCheck ? dateTime(smtp.lastCheck.checkedAt) : 'Never'}</dd></dl>
            <div className="d-flex flex-wrap gap-2">
              <button type="button" className="btn btn-primary" disabled={!smtp.configured} onClick={() => setTest(true)}>Send test email</button>
              <button type="button" className="btn btn-outline-secondary" disabled={busy} onClick={() => act(() => api.post('/admin/email/check'))}>Check connection</button>
              {counts.week.FAILED > 0 && <><button type="button" className="btn btn-outline-secondary" disabled={busy} onClick={() => act(async () => toast(`${(await api.post('/admin/email/retry-failed')).data.queued} emails are sent again`))}>Retry failed</button><button type="button" className="btn btn-link" onClick={() => setFilter({ tab: 'history', status: 'FAILED' })}>See failed</button></>}
            </div>
          </Card>
          <Card title="Scheduled jobs" icon="clock-history" flush>
            <DataTable rowKey={(j) => j.name} rows={jobs} columns={[
              { label: 'Job', render: (j) => j.label },
              { label: 'Last cron run', render: (j) => (j.cron ? <><Status value={`job_${j.cron.status}`} /><div className="small text-secondary">{dateTime(j.cron.startedAt)}</div>{j.cron.error && <div className="small text-danger">{j.cron.error}</div>}</> : <span className="text-secondary">Never</span>) },
              { label: '', end: true, render: (j) => <button type="button" className="btn btn-link btn-sm" disabled={busy} aria-label={`Run now: ${j.label}`} onClick={() => act(async () => { const { data } = await api.post(`/admin/email/jobs/${j.name}/run`); toast(data.status === 'ok' ? 'Job finished' : data.error ?? 'This job is already running', data.status === 'ok' ? 'success' : 'error'); })}>Run now</button> },
            ]} />
            <p className="small text-secondary px-3 py-2 mb-0">Last backup report: {backup ? `${backup.result === 'ok' ? 'successful' : 'problem'}, ${dateTime(backup.happenedAt)}` : 'none yet'}</p>
          </Card>
        </div>
        {test && <FormModal title="Send test email" initial={{ to: '' }} saveLabel="Send" onClose={() => setTest(false)} onSave={async (v) => { const { data } = await api.post('/admin/email/test', v); q.reload(); if (data.status !== 'SENT') throw new Error(data.error ?? 'The test email was not sent.'); toast('The mail server accepted the test email. Now check that it arrived.'); }}>
          {({ bind }) => <Field label="Send to" type="email" required autoFocus {...bind('to')} />}
        </FormModal>}
      </>
    )}</Async>
  );
}

function History({ filters, setFilter }) {
  const { tab, ...params } = filters;
  const q = useFetch('/admin/email/messages', params);
  const types = useFetch('/admin/email/types').data ?? [];
  const [run, busy] = useAction();
  return (
    <>
      <div className="filters">
        <Search label="Student or address" value={filters.q} onChange={setFilter} />
        <Select name="type" label="All types" value={filters.type} options={types.map((t) => ({ value: t.id, label: `${t.label}${t.group === 'admin' ? ' (admin)' : ''}` }))} onChange={setFilter} />
        <Select name="status" label="Any status" value={filters.status} options={STATUSES.map((s) => ({ value: s, label: statusLabel(s) }))} onChange={setFilter} />
        <DateRange filters={filters} setFilter={setFilter} />
      </div>
      <Card flush><Async q={q}>{(d) => <><DataTable rows={d.items} empty={<Empty icon="envelope" title="No emails found" />} columns={[
        { label: 'Email', render: (m) => <><span className="fw-semibold">{m.subject}</span><div className="small text-secondary">{m.typeLabel}</div></> },
        { label: 'To', render: (m) => <>{m.user?.isStudent ? <Link to={`/admin/users/${m.user.id}`}>{m.user.fullName}</Link> : m.user?.fullName}<div className="small text-secondary text-break">{m.recipient}</div></> },
        { label: 'Status', render: (m) => <><Status value={m.status} />{m.error && <div className={`small ${m.status === 'CANCELLED' ? 'text-secondary' : 'text-danger'}`}>{m.error}</div>}{m.nextAttemptAt && <div className="small text-secondary">Next try {dateTime(m.nextAttemptAt)}</div>}</> },
        { label: 'Attempts', end: true, render: (m) => m.attempts },
        { label: 'Time', render: (m) => <>{dateTime(m.sentAt ?? m.createdAt)}{!m.sentAt && <div className="small text-secondary">created</div>}</> },
        { label: '', end: true, render: (m) => m.status === 'FAILED' && <button type="button" className="btn btn-link btn-sm" disabled={busy} onClick={() => run(async () => { await api.post(`/admin/email/messages/${m.id}/retry`); q.reload(); }, 'The email is sent again')}>Retry</button> },
      ]} /><Pager data={d} onPage={(page) => setFilter({ page })} /></>}</Async></Card>
      <p className="small text-secondary mt-2">“Accepted” means that the mail server took the message. It does not prove that it reached the inbox.</p>
    </>
  );
}

function Types() {
  const q = useFetch('/admin/email/types');
  const [run, busy] = useAction();
  const [open, setOpen] = useState(null);
  const toggle = (t, all) => run(async () => {
    const disabledTypes = all.filter((x) => (x.id === t.id ? x.enabled : !x.enabled)).map((x) => x.id);
    await api.put('/admin/email/settings', { disabledTypes });
    q.reload();
  }, t.enabled ? 'Switched off' : 'Switched on');
  return (
    <>
      <Async q={q}>{(all) => <div className="d-grid gap-3">{Object.entries(GROUPS).map(([group, title]) => (
        <Card key={group} title={title} flush><DataTable rows={all.filter((t) => t.group === group)} columns={[
          { label: 'Email', render: (t) => <>{t.label}{t.studentChoice && <div className="small text-secondary">Students can switch this off</div>}{t.adminChoice && <div className="small text-secondary">Each administrator can switch this off</div>}</> },
          { label: 'Sending', render: (t) => (t.mandatory ? <span className="text-secondary">Always on</span> : <label className="form-check form-switch mb-0"><input type="checkbox" role="switch" className="form-check-input" checked={t.enabled} disabled={busy} aria-label={`${t.label}: ${title}`} onChange={() => toggle(t, all)} /> {t.enabled ? 'On' : 'Off'}</label>) },
          { label: '', end: true, render: (t) => <button type="button" className="btn btn-link btn-sm" aria-label={`Preview: ${t.label}`} onClick={() => setOpen(t)}>Preview</button> },
        ]} /></Card>
      ))}</div>}</Async>
      {open && <Preview type={open} onClose={() => setOpen(null)} />}
    </>
  );
}
function Preview({ type, onClose }) {
  const q = useFetch(`/admin/email/types/${type.id}/preview`);
  const [text, setText] = useState(false);
  return (
    <Modal show onHide={onClose} centered size="lg" aria-labelledby="preview-title">
      <Modal.Header closeButton><Modal.Title id="preview-title" as="h2">{type.label}</Modal.Title></Modal.Header>
      <Modal.Body>{!q.data ? <Loading /> : <>
        <p className="mb-2"><span className="text-secondary">Subject: </span>{q.data.subject}</p>
        <label className="form-check mb-2"><input type="checkbox" className="form-check-input" checked={text} onChange={(e) => setText(e.target.checked)} /> Show the plain-text version</label>
        {text ? <pre className="mail-preview p-3 mb-0">{q.data.text}</pre> : <iframe title={`Preview of ${type.label}`} sandbox="" srcDoc={q.data.html} className="mail-preview" />}
        <p className="small text-secondary mt-2 mb-0">The names and figures are examples.</p>
      </>}</Modal.Body>
    </Modal>
  );
}

const DAYS = [1, 2, 3, 7];
function Schedule() {
  const q = useFetch('/admin/email/settings');
  return <Async q={q}>{(s) => <ScheduleForm s={s} />}</Async>;
}
function ScheduleForm({ s }) {
  const toast = useToast();
  const { disabledTypes, ...initial } = s;
  const form = useForm({ ...initial, storageLimitGb: s.storageLimitGb ?? '' });
  const { bind, values: v, set } = form;
  return (
    <form noValidate onSubmit={(e) => { e.preventDefault(); form.submit(async (values) => { await api.put('/admin/email/settings', values); toast('Email schedule saved'); }); }}>
      <FormError message={form.message} />
      <div className="cols-2 mb-3">
        <Card title="Daily task"><Field className="" label="Announce new tasks from" type="time" hint="Never before the task is open. A task that opens later in the day is announced when it opens." {...bind('dailyTaskTime')} /></Card>
        <Card title="Storage alert"><Field label="Space for uploads (GB)" type="number" min="1" hint="The space your hosting plan gives you. Empty = no alert." {...bind('storageLimitGb')} /><Field className="" label="Warn administrators at (%)" type="number" min="50" max="99" {...bind('storageAlertPercent')} /></Card>
        <Card title="Before the deadline">
          <Field label="Hours before the deadline" type="number" min="0" max="168" hint="0 switches this reminder off. Tasks that are open for less time than this get only the reminder on the day itself." {...bind('remindBeforeHours')} />
          <label className="form-check mb-3"><input type="checkbox" className="form-check-input" checked={v.remindOnDueDate} onChange={(e) => set({ remindOnDueDate: e.target.checked })} /> Remind on the day of the deadline</label>
          <Field className="" label="Time on that day" type="time" disabled={!v.remindOnDueDate} {...bind('dueDateTime')} />
        </Card>
        <Card title="After the deadline">
          <fieldset className="mb-3"><legend className="form-label fs-6">Remind this many days after</legend>{[...new Set([...DAYS, ...v.overdueDays])].map((d) => <label key={d} className="form-check form-check-inline"><input type="checkbox" className="form-check-input" checked={v.overdueDays.includes(d)} onChange={(e) => set({ overdueDays: e.target.checked ? [...v.overdueDays, d] : v.overdueDays.filter((x) => x !== d) })} /> {d}</label>)}</fieldset>
          <Field className="" label="Time" type="time" {...bind('overdueTime')} />
        </Card>
        <Card title="Limits"><Field label="Reminders for one task" type="number" min="1" max="10" hint="After this many, the student gets no more reminders for that task." {...bind('maxRemindersPerTask')} /><Field className="" label="Reminders for one student in a day" type="number" min="1" max="20" hint="The most urgent tasks come first." {...bind('maxRemindersPerDay')} /></Card>
      </div>
      <SubmitButton busy={form.busy}>Save schedule</SubmitButton>
      <p className="small text-secondary mt-2">All times are in the time zone of the platform. Approved, locked and paused work gets no reminders. Weekly reports go out when their cron job runs.</p>
    </form>
  );
}
