import { DateRange, Select } from '../../components/filters.jsx';
import { Async, PageHeader } from '../../components/ui.jsx';
import { Analytics } from '../../components/work.jsx';
import { useFetch, useFilters } from '../../lib/hooks.js';

export default function Progress() {
  const [filters, setFilter] = useFilters();
  const q = useFetch('/student/progress', filters);
  const programs = (useFetch('/student/programs').data ?? []).map((p) => ({ value: String(p.programId), label: p.programTitle }));
  return <><PageHeader title="My progress" /><div className="filters">{programs.length > 1 && <Select name="programId" label="All programs" value={filters.programId} options={programs} onChange={setFilter} />}<DateRange filters={filters} setFilter={setFilter} /></div><Async q={q}>{(d) => <Analytics data={d} submissionLink={(id) => `/my-submissions/${id}`} />}</Async></>;
}
