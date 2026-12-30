import { createContext, useCallback, useContext, useEffect, useId, useRef, useState } from 'react';
import { Modal, Toast, ToastContainer } from 'react-bootstrap';
import { api, errorInfo } from '../lib/api.js';
import { useForm } from '../lib/hooks.js';

export const Icon = ({ name, className = '' }) => <i className={`bi bi-${name} ${className}`} aria-hidden="true" />;

// ---- feedback ----
const ToastContext = createContext(() => {});
export const useToast = () => useContext(ToastContext);
export function ToastProvider({ children }) {
  const [items, setItems] = useState([]);
  const push = useCallback((text, kind = 'success') => setItems((l) => [...l.slice(-3), { id: crypto.randomUUID?.() ?? Math.random(), text, kind }]), []);
  return (
    <ToastContext.Provider value={push}>
      {children}
      <ToastContainer position="bottom-end" className="p-3 position-fixed" style={{ zIndex: 1100 }}>
        {items.map((t) => (
          <Toast key={t.id} autohide delay={t.kind === 'error' ? 8000 : 4000} onClose={() => setItems((l) => l.filter((x) => x.id !== t.id))}>
            <Toast.Body className="d-flex gap-2 align-items-start">
              <Icon name={t.kind === 'error' ? 'exclamation-circle-fill' : 'check-circle-fill'} className={t.kind === 'error' ? 'text-danger' : 'text-success'} />
              <span className="flex-grow-1">{t.text}</span>
              <button type="button" className="btn-close" aria-label="Close" onClick={() => setItems((l) => l.filter((x) => x.id !== t.id))} />
            </Toast.Body>
          </Toast>
        ))}
      </ToastContainer>
    </ToastContext.Provider>
  );
}
export const Loading = ({ label = 'Loading' }) => <div className="state" role="status"><span className="dots" aria-hidden="true"><i /><i /><i /></span>{label}…</div>;
export const ErrorState = ({ error, onRetry }) => (
  <div className="state" role="alert"><Icon name="exclamation-triangle" className="state-icon" /><p>{error?.message ?? 'Something went wrong'}</p>
    {onRetry && <button type="button" className="btn btn-outline-secondary btn-sm" onClick={onRetry}>Try again</button>}</div>
);
export const Empty = ({ icon = 'inbox', title, children }) => <div className="state"><Icon name={icon} className="state-icon" /><p className="fw-semibold mb-1">{title}</p>{children && <div className="text-secondary">{children}</div>}</div>;
/** Shows loading, error or content for a useFetch result. */
export function Async({ q, children }) {
  if (q.error && !q.data) return <ErrorState error={q.error} onRetry={q.reload} />;
  if (!q.data) return <Loading />;
  return <div className={q.loading ? 'refreshing' : undefined}>{q.error && <div className="alert alert-warning py-2">{q.error.message}</div>}{children(q.data)}</div>;
}

// ---- layout pieces ----
export const PageHeader = ({ title, sub, children }) => (
  <header className="page-header"><div className="min-w-0"><h1>{title}</h1>{sub && <div className="text-secondary">{sub}</div>}</div>{children && <div className="page-actions">{children}</div>}</header>
);
export const Card = ({ title, icon, action, children, className = '', flush }) => (
  <section className={`panel ${className}`}>{title && <div className="panel-head">{icon && <span className="ring-icon"><Icon name={icon} /></span>}<h2>{title}</h2>{action}</div>}<div className={flush ? '' : 'panel-body'}>{children}</div></section>
);
/** Cream card with one next step. */
export const GoalCard = ({ title, action, icon = 'cap', children }) => (
  <section className="goal"><div className="goal-text"><h2>{title}</h2>{children}{action}</div>{icon === 'cap' ? <Cap /> : <Icon name={icon} className="goal-icon" />}</section>
);
const Cap = () => (
  <svg className="goal-art" viewBox="0 0 120 92" aria-hidden="true"><path d="M26 44v26c0 8 15 14 34 14s34-6 34-14V44" fill="#122632" /><path d="M60 6 4 34l56 28 56-28z" fill="#24495d" /><path d="M60 34l42 7v23" fill="none" stroke="#f2a51e" strokeWidth="3" strokeLinecap="round" /><rect x="96" y="62" width="12" height="20" rx="4" fill="#f2a51e" /></svg>
);
export function Ring({ value, label }) {
  const length = 2 * Math.PI * 84;
  return (
    <div className="ring" role="progressbar" aria-label={label} aria-valuenow={value} aria-valuemin="0" aria-valuemax="100">
      <svg viewBox="0 0 200 200" aria-hidden="true"><circle cx="100" cy="100" r="84" className="ring-track" />{value > 0 && <circle cx="100" cy="100" r="84" className="ring-value" strokeLinecap={value < 5 || value > 95 ? 'butt' : 'round'} strokeDasharray={`${(value / 100) * length} ${length}`} transform="rotate(-90 100 100)" />}</svg>
      <div><span>{label}</span><b>{value}%</b></div>
    </div>
  );
}
/** The small box with the day number in front of a task. */
export const DayNo = ({ n, className = 'day-no' }) => <span className={className}>{n == null ? <>Final<b><Icon name="patch-check" /></b></> : <>Day<b>{n}</b></>}</span>;
export const Stat = ({ label, value, note }) => <div className="stat"><div className="stat-label">{label}</div><div className="stat-value">{value ?? '–'}</div>{note && <div className="stat-note">{note}</div>}</div>;
export const Progress = ({ value, label }) => (
  <div className="progress" role="progressbar" aria-label={label} aria-valuenow={value} aria-valuemin="0" aria-valuemax="100"><div className="progress-bar" style={{ width: `${value}%` }} /></div>
);
const STATUS = {
  assigned: ['Assigned', 'circle', 'neutral'], available: ['Available', 'unlock', 'neutral'], in_progress: ['In progress', 'circle-half', 'info'], submitted: ['Submitted', 'send', 'info'], under_review: ['Under review', 'eye', 'info'],
  revision_required: ['Revision required', 'arrow-repeat', 'warn'], approved: ['Approved', 'check-circle', 'good'], completed: ['Completed', 'check-circle-fill', 'good'], overdue: ['Overdue', 'exclamation-circle', 'bad'],
  locked: ['Locked', 'lock', 'neutral'], draft: ['Draft', 'pencil', 'neutral'], published: ['Published', 'broadcast', 'good'], archived: ['Archived', 'archive', 'neutral'], active: ['Active', 'check-circle', 'good'],
  passed: ['Passed', 'check-circle-fill', 'good'], issued: ['Issued', 'award', 'good'], ready: ['Waiting for your approval', 'hourglass-split', 'warn'], valid: ['Valid', 'check-circle', 'good'], withdrawn: ['Withdrawn', 'x-circle', 'bad'],
  inactive: ['Inactive', 'slash-circle', 'neutral'], paused: ['Paused', 'pause-circle', 'warn'], final: ['Final', 'check-circle', 'good'],
  PENDING: ['Waiting', 'hourglass-split', 'neutral'], SENDING: ['Sending', 'send', 'info'], SENT: ['Accepted', 'check-circle', 'good'], RETRY_SCHEDULED: ['Retry planned', 'arrow-repeat', 'warn'], FAILED: ['Failed', 'x-circle', 'bad'], CANCELLED: ['Not sent', 'slash-circle', 'neutral'],
  not_configured: ['Not configured', 'exclamation-circle', 'warn'], not_checked: ['Not checked', 'question-circle', 'neutral'], working: ['Working', 'check-circle', 'good'], not_working: ['Not working', 'x-circle', 'bad'],
  age_checked: ['18 or older', 'check-circle', 'good'], age_unknown: ['Age not checked', 'question-circle', 'warn'], expired: ['Deleted after 90 days', 'clock-history', 'neutral'], queued: ['Waiting', 'hourglass-split', 'neutral'], processing: ['In progress', 'circle-half', 'info'], failed: ['Not possible', 'x-circle', 'bad'], ended: ['Finished', 'check-circle', 'good'], connecting: ['Starting', 'circle-half', 'info'],
  job_ok: ['Finished', 'check-circle', 'good'], job_failed: ['Failed', 'x-circle', 'bad'], job_running: ['Running', 'circle-half', 'info'],
};
export const statusLabel = (s) => STATUS[s]?.[0] ?? s;
export const Status = ({ value }) => { const [label, icon, tone] = STATUS[value] ?? [value, 'circle', 'neutral']; return <span className={`status status-${tone}`}><Icon name={icon} />{label}</span>; };
export function Avatar({ user, size = 32 }) {
  const initials = (user?.fullName ?? '?').split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
  const style = { width: size, height: size, fontSize: size * 0.38 };
  return user?.avatarUrl ? <img className="avatar" src={user.avatarUrl} alt="" style={style} /> : <span className="avatar" style={style} aria-hidden="true">{initials}</span>;
}

/** Table on wide screens, stacked cards on phones. */
export function DataTable({ columns, rows, empty, rowKey = (r) => r.id }) {
  if (!rows.length) return empty ?? <Empty title="Nothing here yet" />;
  return (
    <div className="table-wrap"><table className="data-table">
      <thead><tr>{columns.map((c) => <th key={c.label || 'actions'} scope="col" className={c.end ? 'text-end' : undefined}>{c.label || <span className="visually-hidden">Actions</span>}</th>)}</tr></thead>
      <tbody>{rows.map((r) => <tr key={rowKey(r)}>{columns.map((c) => <td key={c.label || 'actions'} data-label={c.label} className={c.end ? 'text-end' : undefined}>{c.render(r)}</td>)}</tr>)}</tbody>
    </table></div>
  );
}
export function Pager({ data, onPage }) {
  const pages = Math.ceil(data.total / data.pageSize);
  if (pages <= 1) return null;
  return (
    <nav className="pager" aria-label="Pages"><span className="text-secondary">{data.total} results, page {data.page} of {pages}</span>
      <div className="btn-group btn-group-sm">
        <button type="button" className="btn btn-outline-secondary" disabled={data.page <= 1} onClick={() => onPage(String(data.page - 1))}>Previous</button>
        <button type="button" className="btn btn-outline-secondary" disabled={data.page >= pages} onClick={() => onPage(String(data.page + 1))}>Next</button>
      </div></nav>
  );
}

// ---- forms ----
export function Field({ label, error, hint, as = 'input', children, className = 'mb-3', options, ...props }) {
  const id = useId();
  const Tag = options ? 'select' : as;
  const secret = props.type === 'password';
  const [visible, setVisible] = useState(false);
  const control = (
    <Tag id={id} className={`${options ? 'form-select' : 'form-control'} ${error ? 'is-invalid' : ''}`} aria-invalid={Boolean(error)} aria-describedby={error || hint ? `${id}-help` : undefined} {...props} {...(secret && visible && { type: 'text', autoCapitalize: 'none', autoCorrect: 'off', spellCheck: false })}>
      {options ? options.map((o) => <option key={o.value} value={o.value} disabled={o.disabled}>{o.label}</option>) : children}
    </Tag>
  );
  return (
    <div className={className}>
      <label className="form-label" htmlFor={id}>{label}{props.required && <span className="text-danger" aria-hidden="true"> *</span>}</label>
      {secret ? (
        <div className="secret">{control}
          {/* mousedown is stopped so that the field keeps the cursor */}
          <button type="button" aria-label={visible ? 'Hide typed text' : 'Show typed text'} title={visible ? 'Hide' : 'Show'} aria-controls={id} disabled={props.disabled} onMouseDown={(e) => e.preventDefault()} onClick={() => setVisible(!visible)}><Icon name={visible ? 'eye-slash' : 'eye'} /></button>
        </div>
      ) : control}
      {(error || hint) && <div id={`${id}-help`} className={error ? 'invalid-feedback d-block' : 'form-text'}>{error || hint}</div>}
    </div>
  );
}
export const SubmitButton = ({ busy, children, className = 'btn btn-primary', ...p }) => <button type="submit" className={className} disabled={busy} {...p}>{busy && <span className="spinner-border spinner-border-sm me-2" />}{children}</button>;
export const FormError = ({ message }) => (message ? <div className="alert alert-danger py-2" role="alert">{message}</div> : null);

/** Dialog with a form. `onSave(values)` may throw; the server's messages are shown next to the fields. */
export function FormModal({ title, initial, onSave, onClose, saveLabel = 'Save', size, ready = true, children }) {
  const form = useForm(initial);
  return (
    <Modal show onHide={() => !form.busy && onClose()} centered size={size} backdrop="static" aria-labelledby="modal-title">
      <form noValidate onSubmit={(e) => { e.preventDefault(); form.submit(async (v) => { await onSave(v); onClose(); }); }}>
        <Modal.Header closeButton><Modal.Title id="modal-title" as="h2">{title}</Modal.Title></Modal.Header>
        <Modal.Body><FormError message={form.message} />{children(form)}</Modal.Body>
        <Modal.Footer><button type="button" className="btn btn-light" onClick={onClose} disabled={form.busy}>Cancel</button><SubmitButton busy={form.busy} disabled={form.busy || !ready}>{saveLabel}</SubmitButton></Modal.Footer>
      </form>
    </Modal>
  );
}
export const Confirm = ({ title, body, action, danger, onConfirm, onClose }) => {
  const form = useForm({});
  return (
    <Modal show onHide={() => !form.busy && onClose()} centered aria-labelledby="confirm-title">
      <Modal.Header closeButton><Modal.Title id="confirm-title" as="h2">{title}</Modal.Title></Modal.Header>
      <Modal.Body><FormError message={form.message} />{body}</Modal.Body>
      <Modal.Footer><button type="button" className="btn btn-light" onClick={onClose}>Cancel</button>
        <button type="button" className={`btn ${danger ? 'btn-danger' : 'btn-primary'}`} disabled={form.busy} onClick={() => form.submit(async () => { await onConfirm(); onClose(); })}>{action}</button></Modal.Footer>
    </Modal>
  );
};
/** For single-click actions: runs the call, shows a toast either way, ignores repeated clicks. */
export function useAction() {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const run = async (fn, success) => {
    if (lock.current) return undefined;
    lock.current = true; setBusy(true);
    try { const r = await fn(); if (success) toast(success); return r ?? true; } catch (e) { toast(errorInfo(e).message, 'error'); return undefined; } finally { lock.current = false; setBusy(false); }
  };
  return [run, busy];
}

/** Plays a private video through a temporary link, and renews the link when it expires. */
export function VideoPlayer({ file, videoRef }) {
  const [src, setSrc] = useState(null);
  const [error, setError] = useState(null);
  const ownRef = useRef(null);
  const ref = videoRef ?? ownRef;
  const resume = useRef(0);
  const renewed = useRef(0);
  const load = useCallback(async () => {
    setError(null);
    try { setSrc((await api.get(`/files/${file.id}/url`)).data.url); } catch (e) { setError(errorInfo(e)); }
  }, [file.id]);
  useEffect(() => { load(); }, [load]);
  if (error) return <div className="video-frame"><ErrorState error={error} onRetry={() => { renewed.current = 0; load(); }} /></div>;
  if (!src) return <div className="video-frame"><Loading label="Loading video" /></div>;
  return (
    // eslint-disable-next-line jsx-a11y/media-has-caption
    <video ref={ref} className="video-frame" src={src} controls playsInline preload="metadata" controlsList="nodownload" aria-label={file.originalName}
      onLoadedMetadata={() => { if (resume.current) ref.current.currentTime = resume.current; }}
      onError={() => {
        resume.current = ref.current?.currentTime ?? 0;
        if (Date.now() - renewed.current > 30_000) { renewed.current = Date.now(); load(); } else setError({ message: 'This browser cannot play the video. Some phone formats (HEVC) only play on certain devices; try Safari or Edge.' });
      }} />
  );
}
