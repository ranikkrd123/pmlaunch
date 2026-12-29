import { api } from '../lib/api.js';
import { useFetch } from '../lib/hooks.js';
import { Async, Card, useAction } from './ui.jsx';

/** Which messages a person gets, in the app and by e-mail. */
export function Preferences() {
  const q = useFetch('/notifications/preferences');
  const [run, busy] = useAction();
  const save = (patch) => run(async () => q.setData((await api.put('/notifications/preferences', patch)).data), 'Choice saved');
  return (
    <Card title="What you hear about" className="prefs-card"><Async q={q}>{(rows) => (
      <table className="prefs"><thead><tr><th><span className="visually-hidden">Message</span></th><th scope="col">In the app</th><th scope="col">Email</th></tr></thead>
        <tbody>{rows.map((r) => <tr key={r.key}><th scope="row">{r.label}</th>{[['inApp', 'in the app'], ['email', 'email']].map(([k, label]) => <td key={k}><span className="form-check form-switch"><input type="checkbox" role="switch" className="form-check-input" aria-label={`${r.label}: ${label}`} checked={r[k]} disabled={busy} onChange={(e) => save({ key: r.key, [k]: e.target.checked })} /></span></td>)}</tr>)}</tbody></table>
    )}</Async><p className="small text-secondary mb-0 mt-3">Messages about your password, your submissions and marks, and changes to your program are always sent.</p></Card>
  );
}
