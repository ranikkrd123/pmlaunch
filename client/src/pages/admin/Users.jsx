import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { DateRange, Search, Select, usePrograms } from '../../components/filters.jsx';
import { Async, Avatar, Card, Confirm, DataTable, Empty, Field, FormError, FormModal, PageHeader, Pager, Status, SubmitButton, useToast } from '../../components/ui.jsx';
import { AssignButton, PlanFields, newPlan } from '../../components/program.jsx';
import { AiAccess } from '../../components/aiAccess.jsx';
import { Analytics } from '../../components/work.jsx';
import { api, errorInfo } from '../../lib/api.js';
import { date, dateTime } from '../../lib/format.js';
import { useFetch, useFilters, useForm } from '../../lib/hooks.js';

const STATUS_OPTIONS = [{ value: 'active', label: 'Active' }, { value: 'inactive', label: 'Inactive' }];

export function Users() {
  const [filters, setFilter] = useFilters();
  const q = useFetch('/admin/users', filters);
  return (
    <>
      <PageHeader title="Users" sub="Students who can sign in"><Link className="btn btn-primary" to="/admin/users/create">Add user</Link></PageHeader>
      <div className="filters"><Search label="Search name, email or phone" value={filters.q} onChange={setFilter} /><Select name="status" label="Any status" value={filters.status} options={STATUS_OPTIONS} onChange={setFilter} /></div>
      <Card flush><Async q={q}>{(d) => (
        <><DataTable rows={d.items} empty={<Empty icon="people" title="No users found"><Link to="/admin/users/create">Add a user</Link></Empty>} columns={[
          { label: 'Name', render: (u) => <Link to={`/admin/users/${u.id}`} className="d-inline-flex align-items-center gap-2 fw-semibold text-decoration-none"><Avatar user={u} />{u.fullName}</Link> },
          { label: 'Email', render: (u) => u.email }, { label: 'Phone', render: (u) => u.phone ?? '–' }, { label: 'Program', render: (u) => u.enrollments.map((e) => e.programTitle).join(', ') || '–' },
          { label: 'Status', render: (u) => <Status value={u.status} /> }, { label: 'Created', render: (u) => date(u.createdAt) }, { label: 'Last login', render: (u) => (u.lastLoginAt ? dateTime(u.lastLoginAt) : 'Never') },
        ]} /><Pager data={d} onPage={(page) => setFilter({ page })} /></>
      )}</Async></Card>
    </>
  );
}
const UserFields = ({ bind }) => (
  <><Field label="Full name" required {...bind('fullName')} /><Field label="Email" type="email" required {...bind('email')} /><Field label="Phone number" type="tel" {...bind('phone')} /><Field label="Account status" options={STATUS_OPTIONS} {...bind('status')} /></>
);
export function UserCreate() {
  const navigate = useNavigate();
  const toast = useToast();
  const programs = usePrograms();
  const form = useForm({ fullName: '', email: '', phone: '', password: '', status: 'active', programId: '', ...newPlan() });
  const save = async ({ programId, startDate, unlockMode, unlockTime, fullName, email, phone, password, status }) => {
    const { data } = await api.post('/admin/users', { fullName, email, phone, password, status });
    toast('User created');
    if (!programId) return navigate(`/admin/users/${data.id}`);
    try {
      await api.post(`/admin/programs/${programId}/assign`, { userId: data.id, startDate, unlockMode, unlockTime });
      return navigate(`/admin/users/${data.id}/programs/${programId}`);
    } catch (e) {
      toast(`The program was not assigned. ${errorInfo(e).message}`, 'error');
      return navigate(`/admin/users/${data.id}`);
    }
  };
  return (
    <>
      <PageHeader title="Add user" />
      <form noValidate onSubmit={(e) => { e.preventDefault(); form.submit(save); }}><FormError message={form.message} />
        <div className="cols-2 mb-3">
          <Card title="Account"><UserFields bind={form.bind} /><Field label="Password" type="text" autoComplete="off" required hint="At least 8 characters with a letter and a number. Share it privately; the student can change it." {...form.bind('password')} /></Card>
          <Card title="Training"><Field label="Complete training program" options={[{ value: '', label: 'No program yet' }, ...programs]} {...form.bind('programId')} />{form.values.programId && <PlanFields bind={form.bind} startHint="Day 1 opens on this date. The other days follow automatically." />}</Card>
        </div>
        <SubmitButton busy={form.busy}>Create user</SubmitButton>
      </form>
    </>
  );
}
export function UserDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const [dialog, setDialog] = useState(null);
  const [filters, setFilter] = useFilters();
  const q = useFetch(`/admin/users/${id}`);
  const stats = useFetch(`/admin/users/${id}/analytics`, filters);
  const programs = usePrograms();
  const close = () => setDialog(null);
  const saved = (message) => { toast(message); q.reload(); stats.reload(); };
  return (
    <Async q={q}>{(u) => (
      <>
        <PageHeader title={<span className="d-flex align-items-center gap-2"><Avatar user={u} size={40} />{u.fullName}</span>} sub={u.email}>
          <button type="button" className="btn btn-outline-secondary" onClick={() => setDialog('edit')}>Edit</button><button type="button" className="btn btn-outline-secondary" onClick={() => setDialog('password')}>Reset password</button>
          <button type="button" className="btn btn-outline-secondary" onClick={() => setDialog('status')}>{u.status === 'active' ? 'Deactivate' : 'Activate'}</button><button type="button" className="btn btn-outline-danger" onClick={() => setDialog('delete')}>Delete</button>
        </PageHeader>
        <div className="stack">
          <div className="cols-2">
            <Card title="Account"><dl className="facts"><dt>Status</dt><dd><Status value={u.status} /></dd><dt>Phone</dt><dd>{u.phone ?? '–'}</dd><dt>Created</dt><dd>{date(u.createdAt)}</dd><dt>Last login</dt><dd>{u.lastLoginAt ? dateTime(u.lastLoginAt) : 'Never'}</dd></dl></Card>
            <Card title="Programs" flush>
              {u.enrollments.length ? u.enrollments.map((e) => (
                <div key={e.id} className="list-row flex-wrap"><span className="flex-grow-1"><Link className="fw-semibold d-block text-decoration-none" to={`/admin/users/${id}/programs/${e.programId}`}>{e.programTitle}</Link><small className="text-secondary">Started {date(e.startDate)}</small></span><Status value={e.status} />
                  <Link className="btn btn-outline-secondary btn-sm" to={`/admin/users/${id}/programs/${e.programId}`}>Open schedule</Link><button type="button" className="btn btn-link btn-sm text-danger" onClick={() => setDialog({ unenroll: e })}>Remove</button></div>
              )) : <Empty icon="mortarboard" title="No program assigned"><AssignButton userId={id} disabled={u.status !== 'active'} /></Empty>}
              {u.enrollments.length > 0 && programs.length > u.enrollments.length && <div className="panel-body"><AssignButton userId={id} disabled={u.status !== 'active'} /></div>}
            </Card>
          </div>
          <AiAccess userId={id} />
          <PageHeader title="Performance"><Link className="btn btn-outline-secondary" to={`/admin/submissions?tab=all&userId=${id}`}>Submissions</Link><Link className="btn btn-outline-secondary" to={`/admin/weekly-reports?userId=${id}`}>Weekly reports</Link><Link className="btn btn-outline-secondary" to={`/admin/reports?type=student&userId=${id}`}>Report</Link></PageHeader>
          <div className="filters"><Select name="programId" label="All programs" value={filters.programId} options={programs} onChange={setFilter} /><DateRange filters={filters} setFilter={setFilter} /></div>
          <Async q={stats}>{(d) => <Analytics data={d} submissionLink={(x) => `/admin/submissions/${x}/review`} />}</Async>
        </div>
        {dialog === 'edit' && <FormModal title="Edit user" initial={{ fullName: u.fullName, email: u.email, phone: u.phone ?? '', status: u.status }} onClose={close} onSave={async (v) => { await api.put(`/admin/users/${id}`, v); saved('User saved'); }}>{(f) => <UserFields bind={f.bind} />}</FormModal>}
        {dialog === 'password' && <FormModal title="Reset password" initial={{ password: '' }} saveLabel="Set password" onClose={close} onSave={async (v) => { await api.put(`/admin/users/${id}/password`, v); saved('Password changed'); }}>{(f) => <Field label="New password" autoComplete="off" required hint="The student is signed out everywhere." {...f.bind('password')} />}</FormModal>}
        {dialog === 'status' && <Confirm title={u.status === 'active' ? 'Deactivate this user?' : 'Activate this user?'} body={u.status === 'active' ? 'They are signed out at once and cannot sign in. Their work is kept.' : 'They can sign in again.'} action={u.status === 'active' ? 'Deactivate' : 'Activate'} onClose={close} onConfirm={async () => { await api.put(`/admin/users/${id}`, { fullName: u.fullName, email: u.email, phone: u.phone, status: u.status === 'active' ? 'inactive' : 'active' }); saved('Status changed'); }} />}
        {dialog === 'delete' && <Confirm danger title="Delete this user?" body="This only works for users who have not started any task." action="Delete" onClose={close} onConfirm={async () => { await api.delete(`/admin/users/${id}`); toast('User deleted'); navigate('/admin/users'); }} />}
        {dialog?.unenroll && <Confirm danger title={`Remove ${dialog.unenroll.programTitle}?`} body="Tasks the student has not started are withdrawn. Submitted work is kept." action="Remove" onClose={close} onConfirm={async () => { await api.delete(`/admin/users/${id}/enrollments/${dialog.unenroll.programId}`); saved('Program removed'); }} />}
      </>
    )}</Async>
  );
}
