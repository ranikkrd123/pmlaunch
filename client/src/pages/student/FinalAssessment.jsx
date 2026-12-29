import { CheckList, PartList } from '../../components/completion.jsx';
import { Mascot } from '../../components/play.jsx';
import { Async, Card, Empty, PageHeader, useAction } from '../../components/ui.jsx';
import { download } from '../../lib/api.js';
import { date } from '../../lib/format.js';
import { useFetch } from '../../lib/hooks.js';

export default function FinalAssessment() {
  const q = useFetch('/student/assessment');
  const certificates = useFetch('/student/certificates');
  const [run, busy] = useAction();
  return (
    <>
      <PageHeader title="Final assessment" sub="The last step to your certificate" />
      {(certificates.data ?? []).map((c) => (
        <section key={c.id} className="goal mb-3"><div className="goal-text"><h2>Your certificate is ready</h2><p>{c.programTitle}, completed {date(c.completionDate)}. Final score {c.finalScore}%.</p><p className="small">Certificate ID <b>{c.number}</b>. Anyone can <a href={`/verify/${c.number}`} target="_blank" rel="noopener">check it</a>.</p>
          <button type="button" className="btn btn-primary" disabled={busy} onClick={() => run(() => download(`/student/certificates/${c.id}/pdf`, `${c.number}.pdf`), 'Certificate downloaded')}>Download PDF</button></div><Mascot size={96} /></section>
      ))}
      <Async q={q}>{(list) => (list.length ? <div className="stack">{list.map((c) => (
        <div key={c.programId} className="stack">
          {list.length > 1 && <h2>{c.programTitle}</h2>}
          {!c.opened && c.parts.length > 0 && <div className="alert alert-light border mb-0">{c.rules.opensWhen === 'all_open' ? 'The assessment opens when your last training day is open.' : `The assessment opens by itself when all your training days are approved. Approved so far: ${c.trainingApproved} of ${c.trainingDays}.`}</div>}
          {c.ready && !c.certificate && <div className="alert alert-success mb-0">You met every condition. Your trainer now checks and approves your certificate.</div>}
          <div className="cols-2"><PartList parts={c.parts} linkTo={(p) => (p.assignmentId ? `/my-tasks/${p.assignmentId}` : null)} /><CheckList checks={c.checks} /></div>
        </div>
      ))}</div> : <Card><Empty icon="patch-check" title="No final assessment yet">It appears here when your trainer adds it to your program.</Empty></Card>)}</Async>
    </>
  );
}
