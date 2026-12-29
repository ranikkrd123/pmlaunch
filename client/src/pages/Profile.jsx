import { useRef } from 'react';
import { Avatar, Card, Field, FormError, PageHeader, SubmitButton, useAction, useToast } from '../components/ui.jsx';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { useFetch, useForm } from '../lib/hooks.js';

const CHOICES = [['dailyTasks', 'New task each day'], ['reminders', 'Deadline reminders'], ['weeklyReport', 'Weekly progress report']];
function EmailChoices() {
  const q = useFetch('/profile/email-preferences');
  const [run, busy] = useAction();
  const save = (patch) => run(async () => q.setData((await api.put('/profile/email-preferences', { ...q.data, ...patch })).data), 'Email choices saved');
  return (
    <Card title="Emails you get">
      {q.data ? CHOICES.map(([key, label]) => <label key={key} className="form-check form-switch mb-2"><input type="checkbox" role="switch" className="form-check-input" checked={q.data[key]} disabled={busy} onChange={(e) => save({ [key]: e.target.checked })} /> {label}</label>) : <p className="text-secondary">{q.error?.message ?? 'Loading…'}</p>}
      <p className="small text-secondary mb-0 mt-3">Emails about your password, submissions and changes to your program are always sent.</p>
    </Card>
  );
}

export default function Profile() {
  const { user, setUser } = useAuth();
  const toast = useToast();
  const file = useRef(null);
  const [run, busy] = useAction();
  const profile = useForm({ fullName: user.fullName, phone: user.phone ?? '' });
  const pass = useForm({ currentPassword: '', newPassword: '', repeat: '' });
  const saveAvatar = (f) => f && run(async () => setUser((await api.put('/profile/avatar', f, { params: { fileName: f.name }, headers: { 'Content-Type': 'application/octet-stream' } })).data), 'Photo updated');
  const mismatch = pass.values.repeat && pass.values.repeat !== pass.values.newPassword;
  return (
    <>
      <PageHeader title="Profile" sub={user.email} />
      <div className="cols-2">
        <Card title="Your details">
          <div className="d-flex align-items-center gap-3 mb-3"><Avatar user={user} size={64} />
            <input ref={file} type="file" accept="image/png,image/jpeg" hidden onChange={(e) => { saveAvatar(e.target.files[0]); e.target.value = ''; }} />
            <button type="button" className="btn btn-outline-secondary btn-sm" disabled={busy} onClick={() => file.current.click()}>Change photo</button></div>
          <form noValidate onSubmit={(e) => { e.preventDefault(); profile.submit(async (v) => { setUser((await api.put('/profile', v)).data); toast('Profile saved'); }); }}>
            <FormError message={profile.message} />
            <Field label="Full name" autoComplete="name" required {...profile.bind('fullName')} /><Field label="Phone number" type="tel" autoComplete="tel" {...profile.bind('phone')} />
            <SubmitButton busy={profile.busy}>Save details</SubmitButton>
          </form>
        </Card>
        <Card title="Change password">
          <form noValidate onSubmit={(e) => { e.preventDefault(); if (pass.values.repeat !== pass.values.newPassword) return; pass.submit(async ({ repeat, ...v }) => { await api.put('/profile/password', v); pass.reset({ currentPassword: '', newPassword: '', repeat: '' }); toast('Password changed. Other devices were signed out.'); }); }}>
            <FormError message={pass.message} />
            <Field label="Current password" type="password" autoComplete="current-password" required {...pass.bind('currentPassword')} />
            <Field label="New password" type="password" autoComplete="new-password" required hint="At least 8 characters with a letter and a number" {...pass.bind('newPassword')} />
            <Field label="Repeat new password" type="password" autoComplete="new-password" required {...pass.bind('repeat')} error={mismatch ? 'The passwords do not match' : undefined} />
            <SubmitButton busy={pass.busy}>Change password</SubmitButton>
          </form>
        </Card>
        {user.role === 'student' && <EmailChoices />}
      </div>
    </>
  );
}
