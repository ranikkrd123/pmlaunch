import { Link } from 'react-router-dom';
import { SUBMISSION_TYPES } from '../lib/format.js';
import { Card, Icon, Status } from './ui.jsx';

export const CheckList = ({ checks }) => (
  <Card title="Conditions for the certificate" icon="list-check" flush>{checks.map((c) => (
    <div key={c.key} className="list-row"><Icon name={c.ok ? 'check-circle-fill' : 'circle'} className={c.ok ? 'text-success' : 'text-secondary'} /><span className="flex-grow-1">{c.label}<span className="visually-hidden">{c.ok ? ': done' : ': not yet'}</span></span><span className="text-secondary text-nowrap">{c.detail}</span></div>
  ))}</Card>
);
/** `linkTo(part)` returns the page of the part, or nothing while it is locked. */
export const PartList = ({ parts, linkTo }) => (
  <Card title="Final assessment" icon="patch-check" flush>{parts.map((p, i) => {
    const to = linkTo(p);
    const body = <><span className="day-no">Part<b>{i + 1}</b></span><span className="flex-grow-1 min-w-0"><span className="fw-semibold d-block">{p.title}</span><small className="text-secondary">{SUBMISSION_TYPES[p.submissionType]}{p.estimatedMinutes && `, about ${p.estimatedMinutes} min`}, pass with {p.passPercent}%{!p.isMandatory && ', optional'}</small></span>{p.score != null && <b>{p.score}%</b>}<Status value={p.passed ? 'passed' : p.status} /></>;
    return to ? <Link key={p.taskId} className="list-row" to={to}>{body}</Link> : <div key={p.taskId} className="list-row">{body}</div>;
  })}</Card>
);
