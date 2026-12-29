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
export const Loading = ({ label = 'Loading' }) => <div className="state" role="status"><span className="spinner-border spinner-border-sm" /> {label}…</div>;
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
export const Card = ({ title, action, children, className = '', flush }) => (
  <section className={`panel ${className}`}>{title && <div className="panel-head"><h2>{title}</h2>{action}</div>}<div className={flush ? '' : 'panel-body'}>{children}</div></section>
);
export const Stat = ({ label, value, note }) => <div className="stat"><div className="stat-label">{label}</div><div className="stat-value">{value ?? '–'}</div>{note && <div className="stat-note">{note}</div>}</div>;
export const Progress = ({ value, label }) => (
  <div className="progress" role="progressbar" aria-label={label} aria-valuenow={value} aria-valuemin="0" aria-valuemax="100"><div className="progress-bar" style={{ width: `${value}%` }} /></div>
);
const STATUS = {
  assigned: ['Assigned', 'circle', 'neutral'], available: ['Available', 'unlock', 'neutral'], in_progress: ['In progress', 'circle-half', 'info'], submitted: ['Submitted', 'send', 'info'], under_review: ['Under review', 'eye', 'info'],
  revision_required: ['Revision required', 'arrow-repeat', 'warn'], approved: ['Approved', 'check-circle', 'good'], completed: ['Completed', 'check-circle-fill', 'good'], overdue: ['Overdue', 'exclamation-circle', 'bad'],
  locked: ['Locked', 'lock', 'neutral'], draft: ['Draft', 'pencil', 'neutral'], published: ['Published', 'broadcast', 'good'], archived: ['Archived', 'archive', 'neutral'], active: ['Active', 'check-circle', 'good'],
  inactive: ['Inactive', 'slash-circle', 'neutral'], paused: ['Paused', 'pause-circle', 'warn'], final: ['Final', 'check-circle', 'good'],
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
  return (
    <div className={className}>
      <label className="form-label" htmlFor={id}>{label}{props.required && <span className="text-danger" aria-hidden="true"> *</span>}</label>
      <Tag id={id} className={`${options ? 'form-select' : 'form-control'} ${error ? 'is-invalid' : ''}`} aria-invalid={Boolean(error)} aria-describedby={error || hint ? `${id}-help` : undefined} {...props}>
        {options ? options.map((o) => <option key={o.value} value={o.value} disabled={o.disabled}>{o.label}</option>) : children}
      </Tag>
      {(error || hint) && <div id={`${id}-help`} className={error ? 'invalid-feedback d-block' : 'form-text'}>{error || hint}</div>}
    </div>
  );
}
export const SubmitButton = ({ busy, children, className = 'btn btn-primary', ...p }) => <button type="submit" className={className} disabled={busy} {...p}>{busy && <span className="spinner-border spinner-border-sm me-2" />}{children}</button>;
export const FormError = ({ message }) => (message ? <div className="alert alert-danger py-2" role="alert">{message}</div> : null);

/** Dialog with a form. `onSave(values)` may throw; the server's messages are shown next to the fields. */
export function FormModal({ title, initial, onSave, onClose, saveLabel = 'Save', size, children }) {
  const form = useForm(initial);
  return (
    <Modal show onHide={() => !form.busy && onClose()} centered size={size} backdrop="static" aria-labelledby="modal-title">
      <form noValidate onSubmit={(e) => { e.preventDefault(); form.submit(async (v) => { await onSave(v); onClose(); }); }}>
        <Modal.Header closeButton><Modal.Title id="modal-title" as="h2">{title}</Modal.Title></Modal.Header>
        <Modal.Body><FormError message={form.message} />{children(form)}</Modal.Body>
        <Modal.Footer><button type="button" className="btn btn-light" onClick={onClose} disabled={form.busy}>Cancel</button><SubmitButton busy={form.busy}>{saveLabel}</SubmitButton></Modal.Footer>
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
export function VideoPlayer({ file }) {
  const [src, setSrc] = useState(null);
  const [error, setError] = useState(null);
  const ref = useRef(null);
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
