import { useState, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api';
import PageHeader from '../components/PageHeader.jsx';
import { Save, Info } from 'lucide-react';

export default function Settings() {
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ['settings'], queryFn: () => api.get('/api/settings') });
  const [form, setForm] = useState({});
  const [msg, setMsg] = useState(null);

  useEffect(() => {
    if (data?.settings) setForm(data.settings);
  }, [data]);

  const save = useMutation({
    mutationFn: (payload) => api.put('/api/settings', payload),
    onSuccess: (r) => { setMsg(r.message); qc.invalidateQueries({ queryKey: ['settings'] }); },
  });

  function submit(e) {
    e.preventDefault();
    setMsg(null);
    save.mutate(form);
  }

  return (
    <>
      <PageHeader title="Settings" subtitle="Sync engine configuration (admin only)" />
      <div className="p-6 max-w-2xl">
        <form onSubmit={submit} className="card">
          <div className="card-body space-y-4">
            <div>
              <label className="label">Sync schedule (cron)</label>
              <input className="input font-mono" value={form.sync_cron || ''} onChange={(e) => setForm({ ...form, sync_cron: e.target.value })} placeholder="*/15 * * * *" />
              <div className="text-xs text-slate-500 mt-1">Examples: <code>*/5 * * * *</code> (every 5 min), <code>0 * * * *</code> (hourly)</div>
            </div>

            <div>
              <label className="label">Sync device clocks?</label>
              <select className="input" value={form.sync_time_enabled || 'true'} onChange={(e) => setForm({ ...form, sync_time_enabled: e.target.value })}>
                <option value="true">Yes — push server time on every run</option>
                <option value="false">No — leave device clocks alone</option>
              </select>
            </div>

            <div>
              <label className="label">CHECKTYPE mapping</label>
              <select className="input" value={form.checktype_mapping || 'io'} onChange={(e) => setForm({ ...form, checktype_mapping: e.target.value })}>
                <option value="io">io — even state → I, odd → O (default)</option>
                <option value="raw">raw — store raw digit (diagnostic)</option>
              </select>
            </div>

            <div>
              <label className="label">Clear device logs after successful sync?</label>
              <select className="input" value={form.clear_logs_after_sync || 'false'} onChange={(e) => setForm({ ...form, clear_logs_after_sync: e.target.value })}>
                <option value="false">No — keep device logs (safe, recommended)</option>
                <option value="true">Yes — clear after DB commit</option>
              </select>
            </div>

            <div className="bg-amber-50 border border-amber-200 rounded p-3 text-sm text-amber-900 flex gap-2">
              <Info size={16} className="shrink-0 mt-0.5"/>
              <div>
                Settings are stored in <code>zk_app_settings</code>. The sync engine reads its
                cron expression from <code>.env</code>'s <code>SYNC_CRON</code> on startup —
                changing it here is informational. To actually change the schedule, edit
                <code>.env</code> and restart the sync process.
              </div>
            </div>

            {msg && <div className="text-sm text-emerald-700">{msg}</div>}
            {save.isError && <div className="text-sm text-rose-600">{save.error.message}</div>}

            <div className="flex justify-end pt-2">
              <button type="submit" className="btn-primary" disabled={save.isPending}>
                <Save size={14}/> {save.isPending ? 'Saving…' : 'Save'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </>
  );
}
