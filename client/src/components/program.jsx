import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../lib/api.js';
import { date, dateTime, isoToday } from '../lib/format.js';
import { useFetch } from '../lib/hooks.js';
import { usePrograms, useStudents } from './filters.jsx';
import { Field, FormModal, Icon, Progress, Stat, statusLabel, useToast } from './ui.jsx';

export const UNLOCK = [{ value: 'daily', label: 'One new day every day' }, { value: 'weekdays', label: 'One new day, Monday to Friday' }];
export const UNLOCK_ALL = [...UNLOCK, { value: 'all', label: 'All days at once' }];

/** The same figures for the student and the administrator. Every assigned day is counted in exactly one box. */
export function ProgramProgress({ p, paused }) {
  const next = paused ? 'Paused. New days open when training continues.' : p.nextUnlockAt ? `Next day opens ${dateTime(p.nextUnlockAt)}` : p.totalDays ? 'All days are open' : 'No days assigned';
  return (
    <>
      <div className="d-flex flex-wrap justify-content-between gap-2 mb-2"><span><b>{p.currentDay ? `Day ${p.currentDay} of ${p.totalDays}` : 'Not started yet'}</b><span className="text-secondary ms-2">{next}</span></span><b>{p.completionPercent}% complete</b></div>
      <Progress value={p.completionPercent} label="Approved days" />
      <ProgramFigures p={p} />
    </>
  );
}
export const ProgramFigures = ({ p }) => (
      <div className="stats figures mt-3">
        <Stat label="Assigned days" value={p.totalDays} /><Stat label="Approved" value={p.approved} /><Stat label="Available" value={p.available} /><Stat label="In progress" value={p.inProgress} /><Stat label="Submitted" value={p.submitted} />
        <Stat label="Under review" value={p.underReview} /><Stat label="Revision required" value={p.revisionRequired} /><Stat label="Overdue" value={p.overdue} /><Stat label="Locked" value={p.locked} />
      </div>
);

const TONE = {
  approved: 'good', completed: 'good', submitted: 'info', under_review: 'info', in_progress: 'info', assigned: 'open', available: 'open', revision_required: 'warn', overdue: 'bad', locked: 'locked',
};
const KEY = [['open', 'Available'], ['info', 'In progress or sent in'], ['good', 'Approved'], ['warn', 'Revision required'], ['bad', 'Overdue'], ['locked', 'Locked']];
/** All days at a glance. `items`: { dayNumber, title, state, availableAt }. `linkTo` returns a link for open days. */
export function DayMap({ items, linkTo }) {
  return (
    <>
      <ol className="day-map" aria-label="All days">{items.map((i) => {
        const label = `Day ${i.dayNumber}: ${i.title}, ${statusLabel(i.state)}${i.state === 'locked' && i.availableAt ? `, opens ${date(i.availableAt)}` : ''}`;
        const to = linkTo(i);
        return <li key={`${i.dayNumber}-${i.id ?? i.assignmentId ?? i.title}`}>{to ? <Link className={`day-${TONE[i.state]}`} to={to} title={label} aria-label={label}>{i.dayNumber}</Link> : <span className={`day-${TONE[i.state]}`} title={label}>{i.dayNumber}<span className="visually-hidden">{label}</span></span>}</li>;
      })}</ol>
      <div className="day-key">{KEY.map(([tone, label]) => <span key={tone}><i className={`day-${tone}`} aria-hidden="true" />{label}</span>)}</div>
    </>
  );
}

function Readiness({ programId }) {
  const { data } = useFetch(programId ? `/admin/programs/${programId}/readiness` : null);
  return data && <ReadinessNote data={data} />;
}
export function ReadinessNote({ data }) {
  if (data.ready) return <p className="mb-3"><Icon name="check-circle-fill" className="text-success" /> All {data.durationDays} days have complete, published content.</p>;
  return (
    <div className="alert alert-warning"><b>{data.readyDays} of {data.durationDays} days are ready.</b> The program can be assigned when all days are complete.
      <details className="mt-1"><summary>What is missing</summary><ul className="mb-0 mt-1">{data.problems.slice(0, 20).map((p) => <li key={`${p.dayNumber}-${p.problem}`}>Day {p.dayNumber}: {p.problem}</li>)}{data.problems.length > 20 && <li>and {data.problems.length - 20} more</li>}</ul></details></div>
  );
}
export const PlanFields = ({ bind, options = UNLOCK, startHint }) => (
  <>
    <Field label="Start date" type="date" required hint={startHint} {...bind('startDate')} />
    <Field label="Daily rule" options={options} {...bind('unlockMode')} />
    <Field className="" label="Opens at" type="time" hint="Indian time (Asia/Kolkata)" {...bind('unlockTime')} />
  </>
);
export const newPlan = () => ({ startDate: isoToday(), unlockMode: 'daily', unlockTime: '00:00' });

export function AssignButton({ programId, userId, days = 90, disabled }) {
  const [open, setOpen] = useState(false);
  return <><button type="button" className="btn btn-primary" disabled={disabled} onClick={() => setOpen(true)}>Assign Complete {days}-Day Program</button>{open && <AssignDialog {...{ programId, userId, days }} onClose={() => setOpen(false)} />}</>;
}
function AssignDialog({ programId, userId, days, onClose }) {
  const navigate = useNavigate();
  const toast = useToast();
  const programs = usePrograms();
  const students = useStudents();
  const save = async (v) => {
    const program = programId ?? (v.programId || programs[0]?.value);
    const student = userId ?? v.userId;
    const { data } = await api.post(`/admin/programs/${program}/assign`, { userId: student, startDate: v.startDate, unlockMode: v.unlockMode, unlockTime: v.unlockTime });
    toast(data.alreadyAssigned ? 'This student already has this program. Nothing was changed.' : `${data.totalDays} days assigned`);
    navigate(`/admin/users/${student}/programs/${program}`);
  };
  return (
    <FormModal title={`Assign Complete ${days}-Day Program`} saveLabel="Assign all days" ready={Boolean(programId || programs.length)} initial={{ programId: '', userId: '', ...newPlan() }} onClose={onClose} onSave={save}>
      {(f) => (
        <>
          {!programId && <Field label="Program" options={programs} {...f.bind('programId')} value={f.values.programId || programs[0]?.value || ''} />}
          {!userId && <Field label="Student" required options={[{ value: '', label: 'Choose a student' }, ...students]} {...f.bind('userId')} />}
          <Readiness programId={programId ?? (f.values.programId || programs[0]?.value)} />
          <PlanFields bind={f.bind} startHint="Day 1 opens on this date. The other days follow automatically." />
        </>
      )}
    </FormModal>
  );
}
