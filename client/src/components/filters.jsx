import { useEffect, useState } from 'react';
import { useFetch } from '../lib/hooks.js';
import { statusLabel } from './ui.jsx';

export const ASSIGNMENT_STATUS = ['assigned', 'in_progress', 'submitted', 'under_review', 'revision_required', 'completed', 'overdue'];
export const SUBMISSION_STATUS = ['submitted', 'under_review', 'revision_required', 'approved'];

export function Select({ name, label, value, options, onChange }) {
  return (
    <select className="form-select" aria-label={label} value={value ?? ''} onChange={(e) => onChange({ [name]: e.target.value })}>
      <option value="">{label}</option>{options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  );
}
export function Search({ value, onChange, label = 'Search' }) {
  const [text, setText] = useState(value ?? '');
  useEffect(() => {
    if (text === (value ?? '')) return undefined;
    const t = setTimeout(() => onChange({ q: text.trim() }), 300);
    return () => clearTimeout(t);
  }); // re-armed on every render so it always sees the current filters
  return <input type="search" className="form-control search" placeholder={label} aria-label={label} value={text} onChange={(e) => setText(e.target.value)} />;
}
export const useStudents = () => (useFetch('/admin/users', { pageSize: 100 }).data?.items ?? []).map((u) => ({ value: String(u.id), label: u.fullName }));
export const usePrograms = () => (useFetch('/admin/programs').data ?? []).map((p) => ({ value: String(p.id), label: p.title }));
export function useProgramTree(programId) {
  const q = useFetch(programId ? `/admin/programs/${programId}` : null);
  const phases = q.data?.phases ?? [];
  return { ...q, phases, days: phases.flatMap((p) => p.days.map((d) => ({ ...d, phaseTitle: p.title }))) };
}

/** One filter row for every admin list. `show` picks the controls. */
export function AdminFilters({ show, filters, setFilter, clear, statuses = SUBMISSION_STATUS, children }) {
  const has = (k) => show.includes(k);
  const students = useStudents();
  const programs = usePrograms();
  const programId = filters.programId || (programs.length === 1 ? programs[0].value : null); // with one program there is nothing to choose first
  const tree = useProgramTree((has('phase') || has('day')) && programId);
  const active = Object.keys(filters).some((k) => k !== 'page');
  return (
    <div className="filters">
      {children}
      {has('user') && <Select name="userId" label="All students" value={filters.userId} options={students} onChange={setFilter} />}
      {has('program') && <Select name="programId" label="All programs" value={filters.programId} options={programs} onChange={(v) => setFilter({ ...v, phaseId: '', dayId: '' })} />}
      {has('phase') && programId && <Select name="phaseId" label="All phases" value={filters.phaseId} options={tree.phases.map((p) => ({ value: String(p.id), label: p.title }))} onChange={(v) => setFilter({ ...v, dayId: '' })} />}
      {has('day') && programId && <Select name="dayId" label="All days" value={filters.dayId} options={tree.days.filter((d) => !filters.phaseId || String(d.phaseId) === filters.phaseId).map((d) => ({ value: String(d.id), label: `Day ${d.dayNumber}: ${d.title}` }))} onChange={setFilter} />}
      {has('status') && <Select name="status" label="Any status" value={filters.status} options={statuses.map((s) => ({ value: s, label: statusLabel(s) }))} onChange={setFilter} />}
      {has('dates') && <DateRange filters={filters} setFilter={setFilter} />}
      {active && <button type="button" className="btn btn-link btn-sm" onClick={clear}>Clear filters</button>}
    </div>
  );
}
export const DateRange = ({ filters, setFilter }) => (
  <>
    <input type="date" className="form-control" aria-label="From date" title="From date" value={filters.from ?? ''} max={filters.to} onChange={(e) => setFilter({ from: e.target.value })} />
    <input type="date" className="form-control" aria-label="To date" title="To date" value={filters.to ?? ''} min={filters.from} onChange={(e) => setFilter({ to: e.target.value })} />
  </>
);
