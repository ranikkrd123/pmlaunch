import { Async, Card, Field, FormError, PageHeader, SubmitButton, useToast } from '../../components/ui.jsx';
import { api } from '../../lib/api.js';
import { useAuth } from '../../lib/auth.jsx';
import { useFetch, useForm } from '../../lib/hooks.js';

export default function Settings() {
  const q = useFetch('/admin/settings');
  return <><PageHeader title="Settings" /><Async q={q}>{(s) => <SettingsForm s={s} />}</Async></>;
}
function SettingsForm({ s }) {
  const toast = useToast();
  const { setPlatformName } = useAuth();
  const { limits, storage, timezone, ...initial } = s;
  const form = useForm(initial);
  const { bind, values: v, set, errors } = form;
  return (
    <form noValidate onSubmit={(e) => { e.preventDefault(); form.submit(async () => { const { data } = await api.put('/admin/settings', v); setPlatformName(data.platformName); toast('Settings saved'); }); }}>
      <FormError message={form.message} />
      <div className="cols-2 mb-3">
        <Card title="General"><Field label="Platform name" required {...bind('platformName')} /><Field label="Default days to complete a task" type="number" min="1" hint="Used when a task has no deadline of its own. Applies the next time a schedule is updated." {...bind('defaultDueDays')} /><Field className="" label="Remind students this many hours before a deadline" type="number" min="1" {...bind('reminderHours')} /></Card>
        <Card title="Uploads">
          <Field label="Largest video (MB)" type="number" min="1" hint={limits.maxVideoMb ? `Server limit: ${limits.maxVideoMb} MB` : 'Empty = no limit'} {...bind('maxVideoMb')} /><Field label="Largest document (MB)" type="number" min="1" hint={limits.maxDocumentMb ? `Server limit: ${limits.maxDocumentMb} MB` : 'Empty = no limit'} {...bind('maxDocumentMb')} />
          <fieldset className="mb-3"><legend className="form-label fs-6">Video formats</legend>{limits.videoFormats.map((f) => <label key={f} className="form-check form-check-inline"><input type="checkbox" className="form-check-input" checked={v.allowedVideoFormats.includes(f)} onChange={(e) => set({ allowedVideoFormats: e.target.checked ? [...v.allowedVideoFormats, f] : v.allowedVideoFormats.filter((x) => x !== f) })} /> {f.toUpperCase()}</label>)}{errors.allowedVideoFormats && <div className="text-danger small">{errors.allowedVideoFormats}</div>}</fieldset>
          <small className="text-secondary">Storage: {storage === 's3' ? 'S3-compatible bucket' : 'private folder on this server'}. Time zone: {timezone}. Both are set in the server's .env file.</small>
        </Card>
      </div>
      <SubmitButton busy={form.busy}>Save settings</SubmitButton>
    </form>
  );
}
