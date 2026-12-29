import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Field, Icon, Loading } from '../components/ui.jsx';
import { date } from '../lib/format.js';
import { useFetch } from '../lib/hooks.js';

/** Open to everyone: tells whether a certificate is real. */
export default function Verify() {
  const { number } = useParams();
  const navigate = useNavigate();
  const [value, setValue] = useState('');
  const q = useFetch(number ? `/certificates/${encodeURIComponent(number)}` : null);
  const c = q.data;
  const unknown = [404, 422].includes(q.error?.status);
  return (
    <main className="login"><div className="login-card verify"><Link to="/" className="brand"><img src="/favicon.svg" alt="" width="38" height="38" />PMLaunch</Link>
      <h1 className="mb-3">Certificate check</h1>
      {number && q.loading && <Loading label="Checking" />}
      {number && !q.loading && <div role="status" className="mb-3">
        {c?.status === 'valid' && <><div className="verdict good"><Icon name="patch-check-fill" />This certificate is valid</div><dl className="facts"><dt>Name</dt><dd>{c.studentName}</dd><dt>Program</dt><dd>{c.programTitle}</dd><dt>Started</dt><dd>{date(c.startDate)}</dd><dt>Completed</dt><dd>{date(c.completionDate)}</dd><dt>Issued by</dt><dd>{c.issuedBy}</dd><dt>Certificate ID</dt><dd>{c.number}</dd></dl></>}
        {c?.status === 'withdrawn' && <div className="verdict bad"><Icon name="x-octagon-fill" />This certificate was withdrawn and is no longer valid</div>}
        {q.error && <div className="verdict bad"><Icon name="question-octagon-fill" />{unknown ? 'No certificate has this ID. Check the letters and numbers.' : q.error.message}</div>}
      </div>}
      <form noValidate onSubmit={(e) => { e.preventDefault(); if (value.trim()) { navigate(`/verify/${encodeURIComponent(value.trim())}`); setValue(''); } }}>
        <Field label={number ? 'Check another certificate' : 'Certificate ID'} placeholder="PML-2027-…" autoComplete="off" autoCapitalize="characters" value={value} onChange={(e) => setValue(e.target.value)} />
        <button type="submit" className="btn btn-primary w-100">Check</button>
      </form>
    </div></main>
  );
}
