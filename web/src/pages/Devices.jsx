import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth.jsx';
import { fmtDate } from '../lib/format';
import PageHeader from '../components/PageHeader.jsx';
import { Plus, Pencil, Trash2, Wifi, WifiOff, RefreshCw, X, Save } from 'lucide-react';

function emptyForm() {
  return { name: '', ip: '', port: 4370, inport: 5210, machine_no: null, serial_hint: '', enabled: true };
}

function DeviceModal({ open, onClose, initial, onSubmit }) {
  const [form, setForm] = useState(initial || emptyForm());
  const [err, setErr] = useState(null);
  if (!open) return null;
  const isEdit = !!initial?.id;

  function set(k, v) { setForm({ ...form, [k]: v }); }

  async function submit(e) {
    e.preventDefault();
    setErr(null);
    try {
      await onSubmit(form);
      onClose();
    } catch (e) { setErr(e.message); }
  }

  return (
    <div className="fixed inset-0 bg-black/40 grid place-items-center z-50">
      <div className="card w-full max-w-md">
        <div className="card-header">
          <div className="font-semibold">{isEdit ? 'Edit device' : 'New device'}</div>
          <button onClick={onClose} className="btn-ghost"><X size={16}/></button>
        </div>
        <form onSubmit={submit} className="card-body space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div className="col-span-2">
              <label className="label">Name</label>
              <input className="input" value={form.name} onChange={(e) => set('name', e.target.value)} required />
            </div>
            <div>
              <label className="label">IP address</label>
              <input className="input" value={form.ip} onChange={(e) => set('ip', e.target.value)} required />
            </div>
            <div>
              <label className="label">Port</label>
              <input type="number" className="input" value={form.port} onChange={(e) => set('port', parseInt(e.target.value, 10))} />
            </div>
            <div>
              <label className="label">Inport (UDP)</label>
              <input type="number" className="input" value={form.inport} onChange={(e) => set('inport', parseInt(e.target.value, 10))} required />
            </div>
            <div>
              <label className="label">Machine No.</label>
              <input type="number" className="input" value={form.machine_no ?? ''} onChange={(e) => set('machine_no', e.target.value === '' ? null : parseInt(e.target.value, 10))} />
            </div>
            <div className="col-span-2">
              <label className="label">Serial hint (optional)</label>
              <input className="input" value={form.serial_hint || ''} onChange={(e) => set('serial_hint', e.target.value)} />
            </div>
            <div className="col-span-2 flex items-center gap-2">
              <input id="en" type="checkbox" checked={!!form.enabled} onChange={(e) => set('enabled', e.target.checked)} />
              <label htmlFor="en" className="text-sm">Enabled</label>
            </div>
          </div>
          {err && <div className="text-sm text-rose-600">{err}</div>}
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
            <button type="submit" className="btn-primary"><Save size={14}/> Save</button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default function Devices() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const qc = useQueryClient();

  const { data, isLoading, refetch } = useQuery({
    queryKey: ['devices'],
    queryFn: () => api.get('/api/devices'),
    refetchInterval: 20_000,
  });

  const [modal, setModal] = useState({ open: false, initial: null });

  const create = useMutation({
    mutationFn: (form) => api.post('/api/devices', form),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['devices'] }),
  });
  const update = useMutation({
    mutationFn: ({ id, ...form }) => api.patch(`/api/devices/${id}`, form),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['devices'] }),
  });
  const remove = useMutation({
    mutationFn: (id) => api.delete(`/api/devices/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['devices'] }),
  });
  const test = useMutation({
    mutationFn: (id) => api.post(`/api/actions/devices/${id}/test`),
    onSettled: () => refetch(),
  });

  function onSubmit(form) {
    return form.id ? update.mutateAsync(form) : create.mutateAsync(form);
  }

  return (
    <>
      <PageHeader
        title="Devices"
        subtitle="Biometric terminals — add, edit, enable/disable"
        actions={isAdmin && (
          <button className="btn-primary" onClick={() => setModal({ open: true, initial: emptyForm() })}>
            <Plus size={14}/> New device
          </button>
        )}
      />
      <div className="p-6">
        <div className="card">
          <div className="overflow-x-auto">
            <table className="table-base">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>IP</th>
                  <th>Port</th>
                  <th>Inport</th>
                  <th>Machine #</th>
                  <th>Serial</th>
                  <th>Last sync</th>
                  <th>Status</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {isLoading && <tr><td colSpan="9" className="text-center text-slate-500 py-8">Loading…</td></tr>}
                {data?.devices?.map((d) => (
                  <tr key={d.id}>
                    <td className="font-medium">{d.name}</td>
                    <td className="font-mono text-xs">{d.ip}</td>
                    <td>{d.port}</td>
                    <td>{d.inport}</td>
                    <td>{d.machineNo ?? '—'}</td>
                    <td className="font-mono text-xs">{d.last_serial || d.serialHint || '—'}</td>
                    <td className="text-xs text-slate-600">{fmtDate(d.last_synced)}</td>
                    <td>
                      {!d.enabled ? <span className="badge-mute"><WifiOff size={12}/> Disabled</span>
                        : d.last_status === 'ok' ? <span className="badge-ok"><Wifi size={12}/> OK</span>
                        : d.last_status === 'fail' ? <span className="badge-fail">Failed</span>
                        : <span className="badge-info">Pending</span>}
                    </td>
                    <td className="text-right">
                      <div className="flex justify-end gap-1">
                        <button className="btn-ghost" title="Test" onClick={() => test.mutate(d.id)} disabled={!d.enabled}>
                          <RefreshCw size={14} className={test.isPending && test.variables === d.id ? 'animate-spin' : ''}/>
                        </button>
                        {isAdmin && (
                          <>
                            <button className="btn-ghost" title="Edit" onClick={() => setModal({ open: true, initial: { ...d, machine_no: d.machineNo, serial_hint: d.serialHint } })}>
                              <Pencil size={14}/>
                            </button>
                            <button className="btn-ghost text-rose-600" title="Delete" onClick={() => { if (confirm(`Delete device "${d.name}"?`)) remove.mutate(d.id); }}>
                              <Trash2 size={14}/>
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
      <DeviceModal
        open={modal.open}
        initial={modal.initial}
        onClose={() => setModal({ open: false, initial: null })}
        onSubmit={onSubmit}
      />
    </>
  );
}
