import { useNavigate } from 'react-router-dom';
import { Async, Card, Empty, Icon, PageHeader, Pager, useAction } from '../components/ui.jsx';
import { Preferences } from '../components/preferences.jsx';
import { PushCard } from '../components/push.jsx';
import { api } from '../lib/api.js';
import { dateTime } from '../lib/format.js';
import { useFetch, useFilters } from '../lib/hooks.js';

export default function Notifications() {
  const [filters, setFilter] = useFilters();
  const q = useFetch('/notifications', filters);
  const navigate = useNavigate();
  const [run, busy] = useAction();
  const open = async (n) => {
    if (!n.readAt) await api.post(`/notifications/${n.id}/read`).catch(() => {});
    if (n.link) navigate(n.link); else q.reload();
  };
  return (
    <>
      <PageHeader title="Notifications" sub={q.data && `${q.data.unread} unread`}>
        <button type="button" className="btn btn-outline-secondary" disabled={busy || !q.data?.unread} onClick={() => run(async () => { await api.post('/notifications/read-all'); window.dispatchEvent(new Event('notices-read')); q.reload(); }, 'All marked as read')}>Mark all as read</button>
      </PageHeader>
      <div className="tabs-row" role="group" aria-label="Show">{[['', 'All'], ['true', 'Unread']].map(([v, label]) => <button key={v} type="button" className={`btn btn-sm ${(filters.unread ?? '') === v ? 'btn-primary' : 'btn-light'}`} aria-pressed={(filters.unread ?? '') === v} onClick={() => setFilter({ unread: v })}>{label}</button>)}</div>
      <Card flush><Async q={q}>{(d) => (d.items.length ? (
        <>{d.items.map((n) => (
          <button key={n.id} type="button" className={`list-row w-100 text-start border-0 border-bottom ${n.readAt ? 'bg-white' : 'notif unread'}`} onClick={() => open(n)}>
            <Icon name={n.readAt ? 'envelope-open' : 'envelope-fill'} className="text-secondary" />
            <span className="flex-grow-1 min-w-0"><span className="fw-semibold">{n.title}</span><span className="d-block text-secondary">{n.body}</span></span>
            <small className="text-secondary">{dateTime(n.createdAt)}</small>
          </button>))}<Pager data={d} onPage={(page) => setFilter({ page })} /></>
      ) : <Empty icon="bell" title={filters.unread ? 'You have read everything' : 'No notifications yet'} />)}</Async></Card>
      <div className="cols-2 mt-3"><PushCard /><Preferences /></div>
    </>
  );
}
