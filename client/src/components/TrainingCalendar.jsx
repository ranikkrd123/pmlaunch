import { useState } from 'react';
import { Link } from 'react-router-dom';
import { isoToday } from '../lib/format.js';
import { useFetch } from '../lib/hooks.js';
import { Async, Icon, statusLabel } from './ui.jsx';

/** The student's own calendar. */
export function TrainingCalendar({ programId }) {
  const q = useFetch('/student/calendar', { programId });
  return <Async q={q}>{(items) => <MonthCalendar items={items.map((i) => ({ ...i, state: i.status }))} linkTo={(i) => (i.id ? `/my-tasks/${i.id}` : null)} />}</Async>;
}

const TONE = { completed: ['good', 'check-lg'], approved: ['good', 'check-lg'], available: ['neutral', 'circle'], submitted: ['info', 'send'], under_review: ['info', 'eye'], in_progress: ['info', 'circle-half'], assigned: ['neutral', 'circle'], revision_required: ['warn', 'arrow-repeat'], overdue: ['bad', 'exclamation-lg'], locked: ['', 'lock'] };
const pad = (n) => String(n).padStart(2, '0');

/** `items`: { date, dayNumber, title, state }. Days without a date (on hold) are not drawn. */
export function MonthCalendar({ items, linkTo, start }) {
  const now = new Date(`${start ?? isoToday()}T12:00:00`);
  const [month, setMonth] = useState({ y: now.getFullYear(), m: now.getMonth() });
  const step = (n) => setMonth(({ y, m }) => { const d = new Date(y, m + n, 1); return { y: d.getFullYear(), m: d.getMonth() }; });
  const first = new Date(month.y, month.m, 1);
  const count = new Date(month.y, month.m + 1, 0).getDate();
  const offset = (first.getDay() + 6) % 7;
  const byDate = new Map();
  for (const i of items.filter((x) => x.date && !x.onHold)) byDate.set(i.date, [...(byDate.get(i.date) ?? []), i]);
  const used = [...new Set(items.map((i) => i.state))];
  return (
        <>
          <div className="d-flex align-items-center justify-content-between mb-2"><button type="button" className="icon-btn" aria-label="Previous month" onClick={() => step(-1)}><Icon name="chevron-left" /></button><b>{first.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })}</b><button type="button" className="icon-btn" aria-label="Next month" onClick={() => step(1)}><Icon name="chevron-right" /></button></div>
          <div className="calendar">
            {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => <div key={d} className="cal-head">{d}</div>)}
            {Array.from({ length: offset }, (_, i) => <span key={`b${i}`} />)}
            {Array.from({ length: count }, (_, i) => {
              const iso = `${month.y}-${pad(month.m + 1)}-${pad(i + 1)}`;
              const list = byDate.get(iso);
              const cls = `cal-day ${iso === isoToday() ? 'today' : ''}`;
              if (!list) return <div key={iso} className={cls}><span>{i + 1}</span></div>;
              // The day shows the item that needs attention first.
              const order = ['overdue', 'revision_required', 'assigned', 'available', 'in_progress', 'submitted', 'under_review', 'completed', 'approved', 'locked'];
              const top = [...list].sort((a, b) => order.indexOf(a.state) - order.indexOf(b.state))[0];
              const [tone, icon] = TONE[top.state];
              const label = list.map((x) => `Day ${x.dayNumber}: ${x.title}, ${statusLabel(x.state)}`).join('; ');
              const body = <><span>{i + 1}</span><Icon name={icon} /></>;
              const to = linkTo(top);
              return to ? <Link key={iso} className={`${cls} cal-${tone}`} to={to} title={label} aria-label={`${iso}: ${label}`}>{body}</Link> : <div key={iso} className={`${cls} ${tone && `cal-${tone}`}`} title={label}>{body}<span className="visually-hidden">{label}</span></div>;
            })}
          </div>
          {used.length > 0 && <div className="d-flex flex-wrap gap-3 mt-3 small text-secondary">{used.map((s) => <span key={s}><Icon name={TONE[s][1]} /> {statusLabel(s)}</span>)}</div>}
        </>
  );
}
