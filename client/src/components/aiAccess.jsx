import { useState } from 'react';
import { api } from '../lib/api.js';
import { date } from '../lib/format.js';
import { useFetch } from '../lib/hooks.js';
import { Async, Card, Confirm, Field, FormModal, Status, useToast } from './ui.jsx';

const METHODS = [{ value: 'id_in_person', label: 'Photo ID, seen in person' }, { value: 'id_video_call', label: 'Photo ID, seen in a video call' }, { value: 'official_record', label: 'Official college or employment record' }];
/** The administrator records an age check. The server works out the age; ticking the box alone gives no access. */
export function AiAccess({ userId }) {
  const q = useFetch(`/admin/ai/eligibility/${userId}`);
  const toast = useToast();
  const [dialog, setDialog] = useState(null);
  const url = `/admin/ai/eligibility/${userId}`;
  const close = () => setDialog(null);
  const save = async (v) => { try { const { data } = await api.put(url, v); q.setData(data); toast('Age check saved'); } catch (e) { q.reload(); throw e; } };
  return (
    <Card title="Access to AI" icon="person-badge" action={q.data && <Status value={q.data.eligible ? 'age_checked' : 'age_unknown'} />}><Async q={q}>{(d) => (
      <>
        {d.eligible ? <dl className="facts"><dt>Date of birth</dt><dd>{date(d.dateOfBirth)}</dd><dt>How checked</dt><dd>{METHODS.find((m) => m.value === d.method)?.label}</dd><dt>Checked by</dt><dd>{d.verifiedBy}, {date(d.verifiedAt)}</dd></dl>
          : <p>AI feedback and the speaking coach stay closed for this student until you have checked an official document. Google allows them only from 18 years on.</p>}
        <div className="d-flex gap-2 mt-3"><button type="button" className="btn btn-outline-secondary btn-sm" onClick={() => setDialog('check')}>{d.eligible ? 'Correct' : 'Record age check'}</button>{d.eligible && <button type="button" className="btn btn-link btn-sm text-danger" onClick={() => setDialog('remove')}>Remove access</button>}</div>
        {dialog === 'check' && <FormModal title="Record age check" saveLabel="Save" initial={{ dateOfBirth: d.dateOfBirth ?? '', method: d.method ?? 'id_in_person', documentChecked: false }} onClose={close} onSave={save}>{(f) => <>
          <Field label="Date of birth on the document" type="date" required {...f.bind('dateOfBirth')} /><Field label="How did you check it?" options={METHODS} {...f.bind('method')} />
          <label className="form-check"><input type="checkbox" className="form-check-input" checked={f.values.documentChecked} onChange={(e) => f.set({ documentChecked: e.target.checked })} /><span className="form-check-label">I saw the document myself, and name and photo or record belong to this student</span></label>{f.errors.documentChecked && <div className="invalid-feedback d-block">{f.errors.documentChecked}</div>}
          <small className="text-secondary d-block mt-2">Do not upload or write down the document or its number.</small></>}</FormModal>}
        {dialog === 'remove' && <Confirm danger title="Remove access to AI?" body="The date of birth is deleted and a running conversation ends. Training, submissions and marks are not changed." action="Remove access" onClose={close} onConfirm={async () => { const { data } = await api.delete(url); q.setData(data); toast('Access removed'); }} />}
      </>
    )}</Async></Card>
  );
}
