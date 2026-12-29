import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { date } from '../lib/format.js';
import { calm, dismissInstall, install, useInstall } from '../lib/pwa.js';
import { Card, Icon, statusLabel } from './ui.jsx';

const SENT = ['submitted', 'under_review', 'revision_required', 'completed', 'approved'];
const DONE = ['completed', 'approved'];
const isDone = (i) => DONE.includes(i.status);
/** One star for an approved day, two from 75%, three from 90%. */
export const starsOf = (i) => (isDone(i) ? 1 + (i.score >= 75) + (i.score >= 90) : 0);

/** Streak, stars and badges. Everything is worked out from the calendar, nothing is stored. */
export function achievements(items) {
  const open = items.filter((i) => i.status !== 'locked').sort((a, b) => a.dayNumber - b.dayNumber);
  let run = 0; let best = 0; let streak = 0;
  open.forEach((i, n) => {
    if (SENT.includes(i.status)) run += 1;
    else if (n < open.length - 1 || i.status === 'overdue') run = 0; // the newest day may still be done today
    best = Math.max(best, run); streak = run;
  });
  const done = items.filter(isDone).length;
  const stars = items.reduce((n, i) => n + starsOf(i), 0);
  const phases = new Map();
  for (const i of items) phases.set(i.phaseId, [...(phases.get(i.phaseId) ?? []), i]);
  const badges = [
    ['rocket-takeoff', 'First step', 'Get one day approved', done >= 1],
    ['fire', 'On a roll', 'Send work 3 days in a row', best >= 3],
    ['lightning-charge', 'Super week', 'Send work 7 days in a row', best >= 7],
    ['bullseye', 'Top marks', 'Score 90% or more', items.some((i) => isDone(i) && i.score >= 90)],
    ['stars', 'Star collector', 'Collect 50 stars', stars >= 50],
    ['trophy', 'Phase hero', 'Finish a whole phase', [...phases.values()].some((p) => p.every(isDone))],
    ['flag', 'Halfway there', 'Get half of the days approved', items.length > 0 && done >= items.length / 2],
    ['mortarboard', 'Graduate', 'Get every day approved', items.length > 0 && done === items.length],
  ].map(([icon, title, how, earned]) => ({ icon, title, how, earned }));
  return { streak, stars, badges, earned: badges.filter((b) => b.earned).length };
}

/** The owl. mood: happy | cheer | shy | sleep */
export const Mascot = ({ mood = 'happy', size = 120, className = '' }) => (
  <svg className={`owl owl-${mood} ${className}`} width={size} height={size} viewBox="0 0 120 120" aria-hidden="true">
    <ellipse className="owl-shadow" cx="60" cy="114" rx="28" ry="4" fill="#172f3d" opacity=".14" />
    <g className="owl-body">
      <path d="M28 34 24 12l20 10zM92 34l4-22-20 10z" fill="#172f3d" />
      <rect x="22" y="18" width="76" height="88" rx="38" fill="#24495d" />
      <ellipse cx="60" cy="82" rx="24" ry="22" fill="#fff0e6" />
      <path d="M50 74q5 5 10 0q5 5 10 0M46 84q7 6 14 0q7 6 14 0" fill="none" stroke="#ffb491" strokeWidth="2.5" strokeLinecap="round" />
      <circle cx="44" cy="48" r="17" fill="#fff" /><circle cx="76" cy="48" r="17" fill="#fff" />
      <g className="owl-eyes">{mood === 'sleep' || mood === 'cheer'
        ? <path d={mood === 'sleep' ? 'M35 48q9 8 18 0M67 48q9 8 18 0' : 'M35 51q9-10 18 0M67 51q9-10 18 0'} fill="none" stroke="#172f3d" strokeWidth="4" strokeLinecap="round" />
        : <><circle cx="46" cy="49" r="8" fill="#172f3d" /><circle cx="74" cy="49" r="8" fill="#172f3d" /><circle cx="49" cy="46" r="2.8" fill="#fff" /><circle cx="77" cy="46" r="2.8" fill="#fff" /></>}</g>
      <path d="M54 58h12l-6 9z" fill="#ff9a3d" />
      <path className="owl-wing-l" d="M24 58q-14 18 2 36q8-16-2-36z" fill="#172f3d" /><path className="owl-wing-r" d="M96 58q14 18-2 36q-8-16 2-36z" fill="#172f3d" />
      <path d="M48 104v6M54 104v6M66 104v6M72 104v6" stroke="#ff9a3d" strokeWidth="4" strokeLinecap="round" />
      <path d="M60 6 34 16l26 10 26-10z" fill="#ff6628" /><path d="M80 18v10" stroke="#f2a51e" strokeWidth="2.5" strokeLinecap="round" /><circle cx="80" cy="30" r="3" fill="#f2a51e" />
    </g>
  </svg>
);

/** Counts up to the value once. The real value is what screen readers get. */
export function CountUp({ value }) {
  const [shown, setShown] = useState(calm() ? value : 0);
  useEffect(() => {
    if (calm()) { setShown(value); return undefined; }
    let frame; const start = performance.now();
    const step = (t) => { const p = Math.min(1, Math.max(0, (t - start) / 700)); setShown(Math.round(value * (1 - (1 - p) ** 3))); if (p < 1) frame = requestAnimationFrame(step); };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [value]);
  return <><span aria-hidden="true">{shown}</span><span className="visually-hidden">{value}</span></>;
}

export const PlayStats = ({ a }) => (
  <ul className="play-stats">
    {[['fire', 'streak', a.streak, a.streak === 1 ? 'day in a row' : 'days in a row'], ['star-fill', 'star', a.stars, a.stars === 1 ? 'star' : 'stars'], ['trophy-fill', 'badge', a.earned, `of ${a.badges.length} badges`]].map(([icon, kind, value, label]) => (
      <li key={kind} className={value ? `lit lit-${kind}` : ''}><Icon name={icon} /><div><b><CountUp value={value} /></b><span>{label}</span></div></li>
    ))}
  </ul>
);
export const Badges = ({ a }) => (
  <Card icon="trophy" title="Badges"><ul className="badges">{a.badges.map((b) => (
    <li key={b.title} className={b.earned ? 'earned' : ''}><span className="medal"><Icon name={b.earned ? b.icon : 'lock-fill'} /></span><b>{b.title}</b><small>{b.how}</small><span className="visually-hidden">{b.earned ? 'Earned' : 'Not earned yet'}</span></li>
  ))}</ul></Card>
);

const NODE = { completed: 'check-lg', approved: 'check-lg', submitted: 'send-fill', under_review: 'eye-fill', revision_required: 'arrow-repeat', overdue: 'exclamation-lg', locked: 'lock-fill' };
const STEP = 96;
const at = (n) => ({ x: STEP / 2 + n * STEP, y: 92 + Math.round(Math.sin(n * 1.15) * 26) });
const line = (count) => Array.from({ length: count }, (_, n) => at(n)).map((p, n, all) => (n ? `C${all[n - 1].x + STEP / 2} ${all[n - 1].y} ${p.x - STEP / 2} ${p.y} ${p.x} ${p.y}` : `M${p.x} ${p.y}`)).join('');
/** The days of one phase as stops on a winding path. The owl stands on the day to do next. */
export function LearningPath({ items }) {
  const phases = [...items.reduce((m, i) => m.set(i.phaseId, [...(m.get(i.phaseId) ?? []), i]), new Map()).values()];
  const todo = items.find((i) => i.id && !SENT.includes(i.status)) ?? items.find((i) => i.status === 'revision_required') ?? items.filter((i) => i.id).at(-1);
  const [chosen, setChosen] = useState(null);
  const box = useRef(null);
  const index = chosen ?? Math.max(0, phases.findIndex((p) => p.includes(todo)));
  const list = phases[index] ?? [];
  const here = list.indexOf(todo);
  useEffect(() => { if (box.current) box.current.scrollLeft = Math.max(0, here * STEP - box.current.clientWidth / 2 + STEP / 2); }, [here, index]);
  if (!list.length) return null;
  const opened = list.filter((i) => i.id).length;
  return (
    <Card icon="signpost-split" title="Learning path" className="path-card" flush action={(
      <div className="d-flex gap-1"><button type="button" className="icon-btn" aria-label="Previous phase" disabled={!index} onClick={() => setChosen(index - 1)}><Icon name="chevron-left" /></button><button type="button" className="icon-btn" aria-label="Next phase" disabled={index === phases.length - 1} onClick={() => setChosen(index + 1)}><Icon name="chevron-right" /></button></div>
    )}>
      <p className="path-phase" aria-live="polite">Phase {index + 1}: <b>{list[0].phaseTitle}</b></p>
      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex */}
      <div className="path-scroll" ref={box} tabIndex="0" role="group" aria-label="Days of this phase"><ol key={index} className="path" style={{ width: list.length * STEP }}>
        <svg width={list.length * STEP} height="178" aria-hidden="true"><path d={line(list.length)} className="path-line" />{opened > 1 && <path d={line(opened)} className="path-walked" pathLength="1" />}</svg>
        {list.map((i, n) => {
          const p = at(n);
          const label = `Day ${i.dayNumber}: ${i.title}, ${statusLabel(i.status)}${i.status === 'locked' && i.availableAt ? `, opens ${date(i.availableAt)}` : ''}`;
          const inner = <><span className={`stop stop-${i.status}`}>{NODE[i.status] ? <Icon name={NODE[i.status]} /> : <Icon name="play-fill" />}</span><span className="stop-label">{starsOf(i) > 0 ? <span className="stop-stars">{[1, 2, 3].map((s) => <Icon key={s} name={s <= starsOf(i) ? 'star-fill' : 'star'} />)}</span> : `Day ${i.dayNumber}`}</span></>;
          return (
            <li key={`${i.dayNumber}-${i.title}`} className={n === here ? 'here' : ''} style={{ left: p.x, top: p.y, '--n': n }}>
              {n === here && <Mascot size={52} className="path-owl" />}
              {i.id ? <Link to={`/my-tasks/${i.id}`} aria-label={label} title={label}>{inner}</Link> : <span title={label}>{inner}<span className="visually-hidden">{label}</span></span>}
            </li>
          );
        })}
      </ol></div>
    </Card>
  );
}

// ---- celebration ----
export const celebrate = (detail) => window.dispatchEvent(new CustomEvent('celebrate', { detail }));
const COLORS = ['#ff6628', '#f2a51e', '#5fb565', '#2f8fd8', '#172f3d', '#ffb491'];
function Confetti() {
  const ref = useRef(null);
  useEffect(() => {
    const canvas = ref.current; const c = canvas.getContext('2d');
    canvas.width = window.innerWidth; canvas.height = window.innerHeight;
    const bits = Array.from({ length: 130 }, (_, i) => ({ x: canvas.width / 2 + (Math.random() - 0.5) * 120, y: canvas.height * 0.45, vx: (Math.random() - 0.5) * 15, vy: -6 - Math.random() * 12, s: 5 + Math.random() * 7, r: Math.random() * 6, vr: (Math.random() - 0.5) * 0.3, color: COLORS[i % COLORS.length], round: i % 3 === 0 }));
    let frame; let last = performance.now();
    const draw = (t) => {
      const k = Math.min(3, Math.max(0, (t - last) / 16.7)); last = t;
      c.clearRect(0, 0, canvas.width, canvas.height);
      let alive = false;
      for (const b of bits) {
        b.vy += 0.32 * k; b.vx *= 0.99 ** k; b.x += b.vx * k; b.y += b.vy * k; b.r += b.vr * k;
        if (b.y > canvas.height + 20) continue;
        alive = true;
        c.save(); c.translate(b.x, b.y); c.rotate(b.r); c.fillStyle = b.color;
        if (b.round) { c.beginPath(); c.arc(0, 0, b.s / 2, 0, 7); c.fill(); } else c.fillRect(-b.s / 2, -b.s / 4, b.s, b.s / 2);
        c.restore();
      }
      if (alive) frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, []);
  return <canvas ref={ref} className="confetti" aria-hidden="true" />;
}
/** Shown on top for a few seconds. It never blocks the page behind it. */
export function Celebrations() {
  const [item, setItem] = useState(null);
  useEffect(() => { const h = (e) => setItem({ ...e.detail, key: Date.now() }); window.addEventListener('celebrate', h); return () => window.removeEventListener('celebrate', h); }, []);
  useEffect(() => { if (!item) return undefined; const t = setTimeout(() => setItem(null), 5500); return () => clearTimeout(t); }, [item]);
  return (
    <div className="celebration" role="status">{item && <div key={item.key}>{!calm() && <Confetti />}
      <div className="celebration-card"><Mascot mood="cheer" size={112} />{item.stars > 0 && <div className="big-stars">{[1, 2, 3].map((s) => <Icon key={s} name={s <= item.stars ? 'star-fill' : 'star'} />)}</div>}<b>{item.title}</b><p>{item.text}</p><button type="button" className="btn btn-primary" onClick={() => setItem(null)}>Continue</button></div></div>}</div>
  );
}
/** Celebrates once per device when the trainer has approved more days since the last visit. */
export function useApprovalParty(userId, items) {
  useEffect(() => {
    if (!items) return;
    const done = items.filter(isDone);
    const key = `approved-days-${userId}`;
    try {
      const before = localStorage.getItem(key);
      localStorage.setItem(key, String(done.length));
      if (before === null || done.length <= Number(before)) return;
    } catch { return; } // private mode: no celebration
    const last = done.at(-1);
    celebrate(done.length === items.length
      ? { title: 'You finished the whole program!', text: 'Every day is approved. What an achievement!', stars: 3 }
      : { title: `Day ${last.dayNumber} approved!`, text: `${last.title}: you earned ${starsOf(last)} ${starsOf(last) === 1 ? 'star' : 'stars'}.`, stars: starsOf(last) });
  }, [userId, items]);
}

export function InstallCard() {
  const { mode, dismissed } = useInstall();
  if (!mode || dismissed) return null;
  return (
    <section className="install"><img src="/icons/icon-192.png" alt="" width="52" height="52" /><div className="flex-grow-1 min-w-0"><b>Put the app on your phone or computer</b><div className="text-secondary">{mode === 'ios' ? <>Tap <Icon name="box-arrow-up" /> Share, then <b>Add to Home Screen</b>.</> : 'It opens like a normal app, with its own icon.'}</div></div>
      {mode === 'prompt' && <button type="button" className="btn btn-primary" onClick={install}>Install</button>}<button type="button" className="icon-btn" aria-label="Hide" onClick={dismissInstall}><Icon name="x-lg" /></button></section>
  );
}
