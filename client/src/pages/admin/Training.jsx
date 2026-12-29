import { useState } from 'react';
import { Dropdown } from 'react-bootstrap';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Select, useProgramTree, usePrograms } from '../../components/filters.jsx';
import { Async, Card, Confirm, DataTable, Empty, Field, FormModal, Icon, PageHeader, Status, useAction, useToast } from '../../components/ui.jsx';
import { AssignButton, ReadinessNote } from '../../components/program.jsx';
import { api } from '../../lib/api.js';
import { date } from '../../lib/format.js';
import { useFetch, useFilters } from '../../lib/hooks.js';

const PROGRAM_STATUS = [{ value: 'draft', label: 'Draft' }, { value: 'published', label: 'Published' }, { value: 'archived', label: 'Archived' }];
const DAY_STATUS = [{ value: 'draft', label: 'Draft' }, { value: 'published', label: 'Published' }];

const ProgramModal = ({ program, onClose, onSaved }) => (
  <FormModal title={program ? 'Edit program' : 'New program'} onClose={onClose} initial={program ?? { title: '', description: '', durationDays: 90, status: 'draft' }}
    onSave={async ({ title, description, durationDays, status }) => { const body = { title, description, durationDays, status }; onSaved((program ? await api.put(`/admin/programs/${program.id}`, body) : await api.post('/admin/programs', body)).data); }}>
    {({ bind }) => <><Field label="Title" required {...bind('title')} /><Field label="Description" as="textarea" rows="3" {...bind('description')} /><Field label="Length in days" type="number" min="1" required {...bind('durationDays')} /><Field label="Status" options={PROGRAM_STATUS} hint="Students only see published programs." {...bind('status')} /></>}
  </FormModal>
);
const PhaseModal = ({ phase, programId, onClose, onSaved }) => (
  <FormModal title={phase ? 'Edit phase' : 'New phase'} onClose={onClose} initial={phase ?? { title: '', description: '' }}
    onSave={async ({ title, description }) => { if (phase) await api.put(`/admin/phases/${phase.id}`, { title, description }); else await api.post('/admin/phases', { programId, title, description }); onSaved('Phase saved'); }}>
    {({ bind }) => <><Field label="Title" required {...bind('title')} /><Field label="Description" as="textarea" rows="3" {...bind('description')} /></>}
  </FormModal>
);
const DayModal = ({ day, programId, phases, onClose, onSaved }) => (
  <FormModal title={day.id ? 'Edit day' : 'New day'} onClose={onClose} initial={{ title: '', description: '', status: 'draft', availableOn: '', ...day }}
    onSave={async ({ phaseId, dayNumber, title, description, status, availableOn }) => {
      const body = { phaseId, dayNumber, title, description, status, availableOn };
      if (day.id) await api.put(`/admin/days/${day.id}`, body); else await api.post('/admin/days', { ...body, programId });
      onSaved('Day saved');
    }}>
    {({ bind }) => (
      <><Field label="Phase" options={phases.map((p) => ({ value: p.id, label: p.title }))} {...bind('phaseId')} /><Field label="Day number" type="number" min="1" required {...bind('dayNumber')} /><Field label="Title" required {...bind('title')} />
        <Field label="Description" as="textarea" rows="2" {...bind('description')} /><Field label="Status" options={DAY_STATUS} {...bind('status')} />
        <Field label="Open on a fixed date" type="date" hint="Leave empty to follow each student's own schedule." {...bind('availableOn')} /></>
    )}
  </FormModal>
);
const nextDay = (days) => Math.max(0, ...days.map((d) => d.dayNumber)) + 1;

export function Programs() {
  const q = useFetch('/admin/programs');
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  return (
    <>
      <PageHeader title="Training programs"><button type="button" className="btn btn-primary" onClick={() => setOpen(true)}>New program</button></PageHeader>
      <Card flush><Async q={q}>{(rows) => <DataTable rows={rows} empty={<Empty icon="mortarboard" title="No programs yet">Create a program, then add phases, days and tasks.</Empty>} columns={[
        { label: 'Program', render: (p) => <Link className="fw-semibold text-decoration-none" to={`/admin/programs/${p.id}`}>{p.title}</Link> }, { label: 'Status', render: (p) => <Status value={p.status} /> },
        { label: 'Phases', end: true, render: (p) => p.phaseCount }, { label: 'Days published', end: true, render: (p) => `${p.publishedDayCount} of ${p.dayCount}` }, { label: 'Students', end: true, render: (p) => p.studentCount }, { label: 'Created', render: (p) => date(p.createdAt) },
      ]} />}</Async></Card>
      {open && <ProgramModal onClose={() => setOpen(false)} onSaved={(p) => navigate(`/admin/programs/${p.id}`)} />}
    </>
  );
}

const Move = ({ label, up, down, onMove, busy }) => (
  <span className="btn-group btn-group-sm"><button type="button" className="btn btn-light" disabled={!up || busy} aria-label={`Move ${label} up`} onClick={() => onMove(-1)}><Icon name="arrow-up" /></button><button type="button" className="btn btn-light" disabled={!down || busy} aria-label={`Move ${label} down`} onClick={() => onMove(1)}><Icon name="arrow-down" /></button></span>
);
export function ProgramDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const [run, busy] = useAction();
  const [dialog, setDialog] = useState(null);
  const q = useFetch(`/admin/programs/${id}`);
  const ready = useFetch(`/admin/programs/${id}/readiness`);
  const refresh = () => { q.reload(); ready.reload(); };
  const saved = (m) => { toast(m); refresh(); };
  const act = (fn, m) => run(async () => { await fn(); refresh(); }, m);
  const close = () => setDialog(null);
  return (
    <Async q={q}>{(p) => {
      const days = p.phases.flatMap((x) => x.days);
      const movePhase = (i, step) => { const ids = p.phases.map((x) => x.id); [ids[i], ids[i + step]] = [ids[i + step], ids[i]]; act(() => api.put(`/admin/programs/${id}/phase-order`, { ids })); };
      const moveDay = (day, step) => {
        const list = [...days].sort((a, b) => a.dayNumber - b.dayNumber).map((d) => ({ id: d.id, phaseId: d.phaseId }));
        const phase = p.phases.find((x) => x.id === day.phaseId).days;
        const other = phase[phase.findIndex((d) => d.id === day.id) + step];
        const a = list.findIndex((d) => d.id === day.id); const b = list.findIndex((d) => d.id === other.id);
        [list[a], list[b]] = [list[b], list[a]];
        act(() => api.put(`/admin/programs/${id}/day-order`, { days: list }));
      };
      return (
        <>
          <PageHeader title={p.title} sub={<span className="d-inline-flex gap-2 align-items-center"><Status value={p.status} />{p.durationDays} days</span>}>
            <button type="button" className="btn btn-outline-secondary" onClick={() => setDialog('program')}>Edit</button><button type="button" className="btn btn-outline-danger" onClick={() => setDialog('delete')}>Delete</button><button type="button" className="btn btn-outline-secondary" onClick={() => setDialog({ phase: null })}>Add phase</button><Link className="btn btn-outline-secondary" to={`/admin/programs/${id}/assessment`}>Final assessment</Link><AssignButton programId={id} days={p.durationDays} disabled={!ready.data?.ready || p.status !== 'published'} />
          </PageHeader>
          {ready.data && <ReadinessNote data={ready.data} />}
          {p.description && <p className="pre">{p.description}</p>}
          {!p.phases.length && <Card><Empty icon="layers" title="Add the first phase">Phases group the days of a program.</Empty></Card>}
          <div className="stack">{p.phases.map((phase, i) => (
            <Card key={phase.id} flush title={phase.title} action={<div className="d-flex gap-1 flex-wrap justify-content-end">
              <Move label={phase.title} up={i > 0} down={i < p.phases.length - 1} busy={busy} onMove={(s) => movePhase(i, s)} />
              <button type="button" className="btn btn-light btn-sm" onClick={() => setDialog({ phase })}>Edit</button><button type="button" className="btn btn-light btn-sm" onClick={() => setDialog({ deletePhase: phase })}>Delete</button>
              <button type="button" className="btn btn-outline-secondary btn-sm" onClick={() => setDialog({ day: { phaseId: phase.id, dayNumber: nextDay(days) } })}>Add day</button></div>}>
              {!phase.days.length && <Empty title="No days in this phase yet" />}
              {phase.days.map((d, n) => (
                <div key={d.id} className="list-row flex-wrap"><span className="day-no">Day<b>{d.dayNumber}</b></span>
                  <div className="flex-grow-1 min-w-0"><span className="fw-semibold">{d.title}</span>{d.availableOn && <small className="text-secondary ms-2">Opens {date(d.availableOn)}</small>}
                    <div className="small">{d.tasks.length ? d.tasks.map((t) => <Link key={t.id} className="me-3" to={`/admin/tasks/${t.id}`}>{t.title}{t.status === 'draft' && ' (draft)'}</Link>) : <span className="text-secondary">No task yet</span>}</div></div>
                  <Status value={d.status} /><Move label={`day ${d.dayNumber}`} up={n > 0} down={n < phase.days.length - 1} busy={busy} onMove={(s) => moveDay(d, s)} />
                  <Dropdown align="end"><Dropdown.Toggle size="sm" variant="light" className="no-caret" aria-label={`Actions for day ${d.dayNumber}`}><Icon name="three-dots" /></Dropdown.Toggle><Dropdown.Menu>
                    <Dropdown.Item as={Link} to={`/admin/tasks/create?dayId=${d.id}&programId=${id}`}>Add task</Dropdown.Item><Dropdown.Item as="button" onClick={() => setDialog({ day: d })}>Edit day</Dropdown.Item>
                    <Dropdown.Item as="button" onClick={() => act(() => api.put(`/admin/days/${d.id}`, { status: d.status === 'published' ? 'draft' : 'published' }), d.status === 'published' ? 'Day unpublished' : 'Day published')}>{d.status === 'published' ? 'Unpublish' : 'Publish'}</Dropdown.Item>
                    <Dropdown.Item as="button" onClick={() => act(() => api.post(`/admin/days/${d.id}/duplicate`, {}), 'Day copied to the end of the program as a draft')}>Duplicate</Dropdown.Item><Dropdown.Divider /><Dropdown.Item as="button" className="text-danger" onClick={() => setDialog({ deleteDay: d })}>Delete day</Dropdown.Item>
                  </Dropdown.Menu></Dropdown></div>
              ))}
            </Card>))}</div>
          {dialog === 'program' && <ProgramModal program={p} onClose={close} onSaved={() => saved('Program saved')} />}
          {dialog === 'delete' && <Confirm danger title="Delete this program?" body="Programs that students have worked on cannot be deleted. Archive them instead." action="Delete" onClose={close} onConfirm={async () => { await api.delete(`/admin/programs/${id}`); toast('Program deleted'); navigate('/admin/programs'); }} />}
          {dialog && 'phase' in dialog && <PhaseModal phase={dialog.phase} programId={id} onClose={close} onSaved={saved} />}
          {dialog?.day && <DayModal day={dialog.day} programId={id} phases={p.phases} onClose={close} onSaved={saved} />}
          {dialog?.deletePhase && <Confirm danger title={`Delete ${dialog.deletePhase.title}?`} body="Only empty phases can be deleted." action="Delete" onClose={close} onConfirm={async () => { await api.delete(`/admin/phases/${dialog.deletePhase.id}`); saved('Phase deleted'); }} />}
          {dialog?.deleteDay && <DeleteDay day={dialog.deleteDay} onClose={close} onSaved={saved} />}
        </>
      );
    }}</Async>
  );
}
const DeleteDay = ({ day, onClose, onSaved }) => <Confirm danger title={`Delete day ${day.dayNumber}?`} body="Its tasks are deleted too. Days that students have worked on cannot be deleted." action="Delete" onClose={onClose} onConfirm={async () => { await api.delete(`/admin/days/${day.id}`); onSaved('Day deleted'); }} />;

/** Phases and Days are flat views of one program, for quick edits. */
function ProgramTable({ title, addLabel, children }) {
  const [filters, setFilter] = useFilters();
  const programs = usePrograms();
  const programId = filters.programId ?? programs[0]?.value;
  const tree = useProgramTree(programId);
  const toast = useToast();
  const [dialog, setDialog] = useState(null);
  const saved = (m) => { toast(m); tree.reload(); };
  const view = children({ tree, programId, dialog, setDialog, saved, close: () => setDialog(null) });
  return (
    <>
      <PageHeader title={title}>{programId && <button type="button" className="btn btn-primary" onClick={view.add}>{addLabel}</button>}</PageHeader>
      <div className="filters"><Select name="programId" label="Choose a program" value={programId} options={programs} onChange={setFilter} /></div>
      <Card flush>{programId ? <Async q={tree}>{() => view.table}</Async> : <Empty icon="mortarboard" title="No program yet"><Link to="/admin/programs">Create a program</Link></Empty>}</Card>
      {view.dialogs}
    </>
  );
}
export const Phases = () => (
  <ProgramTable title="Phases" addLabel="Add phase">{({ tree, programId, dialog, setDialog, saved, close }) => ({
    add: () => setDialog({ phase: null }),
    table: <DataTable rows={tree.phases} empty={<Empty icon="layers" title="No phases yet" />} columns={[
      { label: 'Phase', render: (p) => <span className="fw-semibold">{p.title}</span> }, { label: 'Days', render: (p) => (p.days.length ? `${p.days[0].dayNumber}–${p.days.at(-1).dayNumber}` : '–') }, { label: 'Published', end: true, render: (p) => `${p.days.filter((d) => d.status === 'published').length} of ${p.days.length}` },
      { label: '', end: true, render: (p) => <><button type="button" className="btn btn-link btn-sm" onClick={() => setDialog({ phase: p })}>Edit</button><button type="button" className="btn btn-link btn-sm text-danger" onClick={() => setDialog({ remove: p })}>Delete</button></> },
    ]} />,
    dialogs: <>{dialog && 'phase' in dialog && <PhaseModal phase={dialog.phase} programId={programId} onClose={close} onSaved={saved} />}
      {dialog?.remove && <Confirm danger title={`Delete ${dialog.remove.title}?`} body="Only empty phases can be deleted." action="Delete" onClose={close} onConfirm={async () => { await api.delete(`/admin/phases/${dialog.remove.id}`); saved('Phase deleted'); }} />}</>,
  })}</ProgramTable>
);
export const Days = () => (
  <ProgramTable title="Days" addLabel="Add day">{({ tree, programId, dialog, setDialog, saved, close }) => ({
    add: () => (tree.phases.length ? setDialog({ day: { phaseId: tree.phases.at(-1).id, dayNumber: nextDay(tree.days) } }) : setDialog({ phase: null })),
    table: <DataTable rows={tree.days} empty={<Empty icon="calendar3" title="No days yet" />} columns={[
      { label: 'Day', render: (d) => `Day ${d.dayNumber}` }, { label: 'Title', render: (d) => <span className="fw-semibold">{d.title}</span> }, { label: 'Phase', render: (d) => d.phaseTitle }, { label: 'Tasks', end: true, render: (d) => d.tasks.length }, { label: 'Opens', render: (d) => (d.availableOn ? date(d.availableOn) : 'By schedule') }, { label: 'Status', render: (d) => <Status value={d.status} /> },
      { label: '', end: true, render: (d) => <><Link className="btn btn-link btn-sm" to={`/admin/tasks/create?dayId=${d.id}&programId=${programId}`}>Add task</Link><button type="button" className="btn btn-link btn-sm" onClick={() => setDialog({ day: d })}>Edit</button><button type="button" className="btn btn-link btn-sm text-danger" onClick={() => setDialog({ remove: d })}>Delete</button></> },
    ]} />,
    dialogs: <>{dialog?.day && <DayModal day={dialog.day} programId={programId} phases={tree.phases} onClose={close} onSaved={saved} />}{dialog && 'phase' in dialog && <PhaseModal programId={programId} onClose={close} onSaved={() => saved('Phase added. Now add a day.')} />}{dialog?.remove && <DeleteDay day={dialog.remove} onClose={close} onSaved={saved} />}</>,
  })}</ProgramTable>
);
