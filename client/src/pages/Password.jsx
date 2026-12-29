import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Mascot } from '../components/play.jsx';
import { Field, FormError, Loading, SubmitButton } from '../components/ui.jsx';
import { api, errorInfo } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { useForm } from '../lib/hooks.js';

const Card = ({ title, mood = 'happy', children }) => (
  <main className="login"><div className="login-card"><Mascot size={112} mood={mood} className="login-owl" /><h1 className="mb-3">{title}</h1>{children}</div></main>
);

export function ForgotPassword() {
  const form = useForm({ email: '' });
  const [sent, setSent] = useState('');
  if (sent) return <Card title="Check your email"><p role="status">{sent}</p><p className="text-secondary">Nothing after a few minutes? Look in the spam folder, or ask your trainer.</p><Link to="/login">Back to sign in</Link></Card>;
  return (
    <Card title="Forgot password">
      <form noValidate onSubmit={(e) => { e.preventDefault(); form.submit(async (v) => setSent((await api.post('/auth/forgot-password', v, { skipRefresh: true })).data.message)); }}>
        <p className="text-secondary">Enter your email address. We send you a link to choose a new password.</p>
        <FormError message={form.message} />
        <Field label="Email" type="email" autoComplete="username" autoFocus {...form.bind('email')} />
        <SubmitButton busy={form.busy} className="btn btn-primary w-100 mb-3">Send link</SubmitButton>
      </form>
      <Link to="/login">Back to sign in</Link>
    </Card>
  );
}

export function ResetPassword() {
  const navigate = useNavigate();
  const { logout, user } = useAuth();
  // Read once, then removed from the address bar, so the link does not stay in the browser history.
  const [token] = useState(() => new URLSearchParams(window.location.search).get('token') ?? '');
  const [state, setState] = useState({ status: 'checking' });
  const form = useForm({ newPassword: '', repeat: '' });
  useEffect(() => {
    window.history.replaceState(window.history.state, '', '/reset-password');
    api.post('/auth/reset-password/check', { token }, { skipRefresh: true })
      .then(({ data }) => setState({ status: 'open', purpose: data.purpose }))
      .catch((e) => { const info = errorInfo(e); setState({ status: 'closed', message: info.fields.token ? 'This link has expired or was already used.' : info.message }); });
  }, [token]);
  const { newPassword, repeat } = form.values;
  const mismatch = repeat && repeat !== newPassword;

  if (state.status === 'checking') return <Card title="One moment"><Loading label="Checking your link" /></Card>;
  if (state.status === 'closed') return <Card title="This link does not work" mood="sleep"><p role="alert">{state.message}</p><Link className="btn btn-primary w-100" to="/forgot-password">Get a new link</Link></Card>;
  if (state.status === 'done') return <Card title="Password saved" mood="cheer"><p role="status">You can now sign in with your new password.</p><button type="button" className="btn btn-primary w-100" onClick={() => navigate('/login')}>Sign in</button></Card>;
  return (
    <Card title={state.purpose === 'setup' ? 'Welcome! Set your password' : 'Choose a new password'} mood="shy">
      <form noValidate onSubmit={(e) => { e.preventDefault(); if (repeat !== newPassword) return; form.submit(async () => { await api.post('/auth/reset-password', { token, newPassword }, { skipRefresh: true }); if (user) await logout(); setState({ status: 'done' }); }); }}>
        <FormError message={form.message} />
        <Field label="New password" type="password" autoComplete="new-password" autoFocus required hint="At least 8 characters with a letter and a number" {...form.bind('newPassword')} />
        <Field label="Repeat new password" type="password" autoComplete="new-password" required {...form.bind('repeat')} error={mismatch ? 'The passwords do not match' : undefined} />
        <SubmitButton busy={form.busy} className="btn btn-primary w-100">Save password</SubmitButton>
      </form>
    </Card>
  );
}
