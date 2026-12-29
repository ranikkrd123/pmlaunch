import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Mascot } from '../components/play.jsx';
import { Field, FormError, SubmitButton } from '../components/ui.jsx';
import { useAuth } from '../lib/auth.jsx';
import { useForm } from '../lib/hooks.js';

export default function Login() {
  const { login } = useAuth();
  const [secret, setSecret] = useState(false); // the owl looks away while a password is typed
  const form = useForm({ email: '', password: '' });
  return (
    <main className="login"><form className="login-card" noValidate onSubmit={(e) => { e.preventDefault(); form.submit(login); }}>
      <Mascot size={112} mood={secret ? 'shy' : 'happy'} className="login-owl" />
      <h1 className="mb-1">Sign in</h1><p className="text-secondary mb-4">Your trainer creates your account.</p>
      <FormError message={form.message} />
      <Field label="Email" type="email" autoComplete="username" autoFocus {...form.bind('email')} />
      <Field label="Password" type="password" autoComplete="current-password" onFocus={() => setSecret(true)} onBlur={() => setSecret(false)} {...form.bind('password')} />
      <SubmitButton busy={form.busy} className="btn btn-primary w-100">Sign in</SubmitButton>
      <p className="text-center mt-3 mb-0"><Link to="/forgot-password">Forgot password?</Link></p>
    </form></main>
  );
}
