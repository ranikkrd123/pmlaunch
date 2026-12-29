import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Select } from '../../components/filters.jsx';
import { DayMap, PlanFields, ProgramProgress, UNLOCK_ALL } from '../../components/program.jsx';
import { MonthCalendar } from '../../components/TrainingCalendar.jsx';
import { Async, Card, Confirm, DataTable, Empty, Field, FormModal, PageHeader, Status, statusLabel, useToast } from '../../components/ui.jsx';
import { api } from '../../lib/api.js';
import { date, dateTime, fromLocalInput, toLocalInput } from '../../lib/format.js';
import { useFetch, useFilters } from '../../lib/hooks.js';

const STATES = ['available', 'in_progress', 'submitted', 'under_review', 'revision_required', 'approved', 'overdue', 'locked'];
const EDITABLE = ['locked', 'available', 'in_progress', 'overdue', 'revision_required'];

/** One student's complete program: every day, its state and its dates. */
export default function Schedule() {
  const { id, programId } = useParams();
  const url = `/admin/users/${id}/programs/${programId}`;
  const q = useFetch(`${url}/schedule`);
  const toast = useToast();
  const [filters, setFilter] = useFilters();
  const [dialog, setDialog] = useState(null);
  const close = () => setDialog(null);
  const saved = (message) => { toast(message); q.reload(); };
  return (
    <Async q={q}>{({ student, program, enrollment: e, progress, days }) => {
      const paused = e.status === 'paused';
      const rows = days.filter((d) => !filters.status || d.state === filters.status);
      const review = (d) => (d.submissionId ? `/admin/submissions/${d.submissionId}/review` : null);
      const started = (d) => ['in_progress', 'revision_required'].includes(d.state) || (d.state === 'overdue' && d.attempts > 0);
      return (
        <>
          <PageHeader title={program.title} sub={<><Link to={`/admin/users/${id}`}>{student.fullName}</Link>, started {date(e.startDate)}, {UNLOCK_ALL.find((o) => o.value === e.unlockMode).label.toLowerCase()} at {e.unlockTime}</>}>
            <Link className="btn btn-outline-secondary" to={`/admin/users/${id}/programs/${programId}/completion`}>Completion</Link>
            <button type="button" className="btn btn-outline-secondary" onClick={() => setDialog({ plan: true })}>Change schedule</button>
            {paused ? <button type="button" className="btn btn-primary" onClick={() => setDialog({ resume: true })}>Resume program</button> : <button type="button" className="btn btn-outline-secondary" onClick={() => setDialog({ pause: true })}>Pause program</button>}
          </PageHeader>
          <div className="stack">
            {paused && <div className="alert alert-warning mb-0">Paused since {dateTime(e.pauses[0]?.pausedAt)}{e.pauses[0]?.reason && `: ${e.pauses[0].reason}`}. Open days stay available and their deadlines do not run. No new day opens.</div>}
            {days.length < program.durationDays && <div className="alert alert-warning mb-0">{program.durationDays - days.length} days are missing because their day or task is not published. They are added when you publish them.</div>}
            <Card title="Progress"><ProgramProgress p={progress} paused={paused} /></Card>
            <div className="cols-2">
              <Card title={`All ${days.length} days`}><DayMap items={days} linkTo={review} /></Card>
              <Card title="Calendar"><MonthCalendar items={days} linkTo={review} start={days.find((d) => d.dayNumber === progress.currentDay)?.date ?? days[0]?.date} /></Card>
            </div>
            <Card title="Schedule" flush action={<Select name="status" label="Any status" value={filters.status} options={STATES.map((s) => ({ value: s, label: `${statusLabel(s)} (${days.filter((d) => d.state === s).length})` }))} onChange={setFilter} />}>
              <DataTable rows={rows} rowKey={(d) => d.assignmentId} empty={<Empty icon="calendar3" title="No days with this status" />} columns={[
                { label: 'Day', render: (d) => <span className="text-nowrap">Day {d.dayNumber}</span> },
                { label: 'Task', render: (d) => <><Link className="fw-semibold text-decoration-none" to={`/admin/tasks/${d.taskId}`}>{d.title}</Link><small className="d-block text-secondary">{d.phaseTitle}</small></> },
                { label: 'Opens', render: (d) => (d.onHold ? 'After the pause' : <>{dateTime(d.availableAt)}{d.isManual && <small className="d-block text-secondary">Set by hand</small>}</>) },
                { label: 'Due', render: (d) => (d.onHold ? '–' : dateTime(d.dueAt)) }, { label: 'Status', render: (d) => <Status value={d.state} /> }, { label: 'Score', end: true, render: (d) => (d.score == null ? '–' : `${d.score}%`) },
                { label: '', end: true, render: (d) => <span className="text-nowrap">{d.submissionId && <Link className="btn btn-link btn-sm" to={review(d)}>{['submitted', 'under_review'].includes(d.state) ? 'Review' : 'Submission'}</Link>}
                  {EDITABLE.includes(d.state) && <button type="button" className="btn btn-link btn-sm" aria-label={`Change dates of day ${d.dayNumber}`} onClick={() => setDialog({ dates: d })}>Change dates</button>}
                  {d.isManual && ['locked', 'available'].includes(d.state) && <button type="button" className="btn btn-link btn-sm" aria-label={`Use the normal date for day ${d.dayNumber}`} onClick={() => setDialog({ reset: d })}>Undo</button>}</span> },
              ]} />
            </Card>
            {e.pauses.length > 0 && <Card title="Pauses" flush>{e.pauses.map((p) => <div key={p.id} className="list-row flex-wrap"><span className="flex-grow-1">{dateTime(p.pausedAt)} to {p.resumedAt ? dateTime(p.resumedAt) : 'now'}{p.reason && <small className="d-block text-secondary">{p.reason}</small>}</span>{p.days != null && <span className="text-secondary">{p.days} days</span>}</div>)}</Card>}
          </div>
          {dialog?.plan && <FormModal title="Change schedule" initial={{ startDate: e.startDate, unlockMode: e.unlockMode, unlockTime: e.unlockTime }} onClose={close} onSave={async (v) => { await api.put(`/admin/users/${id}/enrollments`, { programId, ...v }); saved('Schedule changed'); }}>
            {(f) => <><p className="text-secondary">All days the student has not started move to the new dates, so an open day can lock again. Started and submitted work, and dates set by hand, do not move.</p><PlanFields bind={f.bind} options={UNLOCK_ALL} startHint="Day 1 opens on this date" /></>}
          </FormModal>}
          {dialog?.pause && <FormModal title="Pause this program?" saveLabel="Pause program" initial={{ reason: '' }} onClose={close} onSave={async (v) => { await api.post(`${url}/pause`, v); saved('Program paused'); }}>
            {(f) => <><p>No new days open until you resume. Open days stay available, and all work, marks and videos are kept.</p><Field className="" label="Reason (optional)" {...f.bind('reason')} /></>}
          </FormModal>}
          {dialog?.resume && <Confirm title="Resume this program?" body="The next locked day opens today, and the rest follow. Deadlines of open days move by the time lost." action="Resume program" onClose={close} onConfirm={async () => { await api.post(`${url}/resume`); saved('Program resumed'); }} />}
          {dialog?.dates && <FormModal title={`Dates for day ${dialog.dates.dayNumber}`} initial={{ availableAt: toLocalInput(dialog.dates.availableAt), dueAt: toLocalInput(dialog.dates.dueAt) }} onClose={close}
            onSave={async (v) => {
              const moved = v.availableAt !== toLocalInput(dialog.dates.availableAt);
              const extended = v.dueAt !== toLocalInput(dialog.dates.dueAt);
              // An unchanged deadline follows the new opening date.
              await api.put(`/admin/assignments/${dialog.dates.assignmentId}`, { availableAt: moved ? fromLocalInput(v.availableAt) : null, dueAt: moved && !extended ? null : fromLocalInput(v.dueAt) });
              saved('Dates changed');
            }}>
            {(f) => <><p className="text-secondary">Only this day changes. To move all days, use Change schedule or Pause.</p><Field label="Opens" type="datetime-local" disabled={started(dialog.dates)} {...f.bind('availableAt')} /><Field className="" label="Due" type="datetime-local" {...f.bind('dueAt')} /></>}
          </FormModal>}
          {dialog?.reset && <Confirm title={`Use the normal dates for day ${dialog.reset.dayNumber}?`} body="The day returns to its place in the schedule." action="Use normal dates" onClose={close} onConfirm={async () => { await api.delete(`/admin/assignments/${dialog.reset.assignmentId}`); saved('Normal dates restored'); }} />}
        </>
      );
    }}</Async>
  );
}
