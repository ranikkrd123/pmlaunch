import { Field, FormError, SubmitButton } from '../components/ui.jsx';
import { useAuth } from '../lib/auth.jsx';
import { useForm } from '../lib/hooks.js';

export default function Login() {
  const { login } = useAuth();
  const form = useForm({ email: '', password: '' });
  return (
    <main className="login"><form className="login-card" noValidate onSubmit={(e) => { e.preventDefault(); form.submit(login); }}>
      <img src="/favicon.svg" alt="" width="40" height="40" className="mb-3" />
      <h1 className="mb-1">Sign in</h1><p className="text-secondary mb-4">Your trainer creates your account.</p>
      <FormError message={form.message} />
      <Field label="Email" type="email" autoComplete="username" autoFocus {...form.bind('email')} />
      <Field label="Password" type="password" autoComplete="current-password" {...form.bind('password')} />
      <SubmitButton busy={form.busy} className="btn btn-primary w-100">Sign in</SubmitButton>
    </form></main>
  );
}
