import { useState } from 'react';
import { ASSIGNMENT_STATUS, AdminFilters, Select } from '../../components/filters.jsx';
import { Async, Card, Confirm, DataTable, Empty, Field, FormModal, PageHeader, Pager, Status, useToast } from '../../components/ui.jsx';
import { api } from '../../lib/api.js';
import { dateTime, fromLocalInput, toLocalInput } from '../../lib/format.js';
import { useFetch, useFilters } from '../../lib/hooks.js';

const EDITABLE = ['assigned', 'in_progress', 'overdue', 'revision_required'];
export default function Assignments() {
  const toast = useToast();
  const [filters, setFilter, clear] = useFilters();
  const [dialog, setDialog] = useState(null);
  const q = useFetch('/admin/assignments', filters);
  const users = useFetch('/admin/users', { pageSize: 100, status: 'active' }).data?.items ?? [];
  const tasks = (useFetch('/admin/tasks', { pageSize: 100, status: 'published' }).data?.items ?? []).map((t) => ({ value: String(t.id), label: `Day ${t.day.dayNumber}: ${t.title}` }));
  const close = () => setDialog(null);
  const assign = async (v) => {
    const { data } = await api.post('/admin/assignments', { taskId: v.taskId, userIds: v.userIds, availableAt: fromLocalInput(v.availableAt), dueAt: fromLocalInput(v.dueAt), note: v.note });
    toast(data.skipped.length ? `Assigned to ${data.assigned}. Already submitted by: ${data.skipped.map((s) => s.fullName).join(', ')}` : `Assigned to ${data.assigned} student${data.assigned === 1 ? '' : 's'}`);
    q.reload();
  };
  return (
    <>
      <PageHeader title="Assignments" sub="Which student has which task, and when"><button type="button" className="btn btn-primary" onClick={() => setDialog({ assign: true })}>Assign manually</button></PageHeader>
      <AdminFilters show={['user', 'program', 'phase', 'status']} statuses={ASSIGNMENT_STATUS} {...{ filters, setFilter, clear }}><Select name="taskId" label="All tasks" value={filters.taskId} options={tasks} onChange={setFilter} /></AdminFilters>
      <Card flush><Async q={q}>{(d) => (
        <><DataTable rows={d.items} empty={<Empty icon="person-check" title="No assignments found">Assign a program to a user, or assign a task manually.</Empty>} columns={[
          { label: 'Task', render: (a) => <span className="fw-semibold">Day {a.task.dayNumber}: {a.task.title}</span> }, { label: 'Student', render: (a) => a.user.fullName }, { label: 'Source', render: (a) => (a.isManual ? 'Manual' : 'Schedule') }, { label: 'Opens', render: (a) => dateTime(a.availableAt) }, { label: 'Due', render: (a) => dateTime(a.dueAt) },
          { label: 'Status', render: (a) => (a.onHold || new Date(a.availableAt) > new Date() ? <Status value="locked" /> : <Status value={a.status} />) },
          { label: '', end: true, render: (a) => <span className="text-nowrap">{EDITABLE.includes(a.status) && <button type="button" className="btn btn-link btn-sm" onClick={() => setDialog({ edit: a })}>Change dates</button>}{a.isManual && !a.startedAt && <button type="button" className="btn btn-link btn-sm text-danger" onClick={() => setDialog({ remove: a })}>Remove</button>}</span> },
        ]} /><Pager data={d} onPage={(page) => setFilter({ page })} /></>
      )}</Async></Card>
      {dialog?.assign && (
        <FormModal title="Assign a task manually" saveLabel="Assign" initial={{ taskId: filters.taskId ?? '', userIds: [], availableAt: '', dueAt: '', note: '' }} onClose={close} onSave={assign}>
          {({ bind, values, set, errors }) => (
            <><Field label="Task" options={[{ value: '', label: 'Choose a published task' }, ...tasks]} {...bind('taskId')} />
              <fieldset className="mb-3"><legend className="form-label fs-6">Students</legend>{users.map((u) => <label key={u.id} className="form-check"><input type="checkbox" className="form-check-input" checked={values.userIds.includes(u.id)} onChange={(e) => set({ userIds: e.target.checked ? [...values.userIds, u.id] : values.userIds.filter((x) => x !== u.id) })} /> {u.fullName}</label>)}{errors.userIds && <div className="text-danger small">{errors.userIds}</div>}</fieldset>
              <Field label="Opens" type="datetime-local" hint="Empty: right now" {...bind('availableAt')} /><Field label="Due" type="datetime-local" hint="Empty: by the task's own deadline rule" {...bind('dueAt')} /><Field className="" label="Note" {...bind('note')} /></>
          )}
        </FormModal>
      )}
      {dialog?.edit && <FormModal title="Change dates" initial={{ availableAt: toLocalInput(dialog.edit.availableAt), dueAt: toLocalInput(dialog.edit.dueAt) }} onClose={close} onSave={async (v) => { await api.put(`/admin/assignments/${dialog.edit.id}`, { availableAt: fromLocalInput(v.availableAt), dueAt: fromLocalInput(v.dueAt) }); toast('Dates changed'); q.reload(); }}>
        {({ bind }) => <><p className="text-secondary">These dates replace the schedule for {dialog.edit.user.fullName}.</p><Field label="Opens" type="datetime-local" disabled={Boolean(dialog.edit.startedAt)} {...bind('availableAt')} /><Field className="" label="Due" type="datetime-local" required {...bind('dueAt')} /></>}
      </FormModal>}
      {dialog?.remove && <Confirm danger title="Remove this assignment?" body="If the student is enrolled in the program, the task returns to its normal schedule." action="Remove" onClose={close} onConfirm={async () => { await api.delete(`/admin/assignments/${dialog.remove.id}`); toast('Assignment removed'); q.reload(); }} />}
    </>
  );
}
