import { useQuery, useMutation } from '@tanstack/react-query';
import { api } from '../lib/api';
import { fmtDate, timeAgo } from '../lib/format';
import { useAuth } from '../lib/auth.jsx';
import PageHeader from '../components/PageHeader.jsx';
import {
  Activity, Users, AlertTriangle, Clock, RefreshCw, Wifi, WifiOff, ChevronRight,
} from 'lucide-react';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from 'recharts';
import { Link } from 'react-router-dom';

function StatCard({ icon: Icon, label, value, tone = 'brand' }) {
  const tones = {
    brand: 'bg-brand-50 text-brand-600',
    emerald: 'bg-emerald-50 text-emerald-600',
    amber: 'bg-amber-50 text-amber-600',
    rose: 'bg-rose-50 text-rose-600',
  };
  return (
    <div className="card">
      <div className="card-body flex items-center gap-3">
        <div className={`p-2.5 rounded-md ${tones[tone]}`}><Icon size={20} /></div>
        <div>
          <div className="text-xs text-slate-500 uppercase tracking-wide">{label}</div>
          <div className="text-2xl font-bold text-slate-900">{value ?? '—'}</div>
        </div>
      </div>
    </div>
  );
}

function DeviceCard({ d, onSyncTime, onSyncNow, isAdmin, busyKey }) {
  const ok = d.latest_run?.success;
  const status = !d.enabled ? 'disabled' : ok === true ? 'ok' : ok === false ? 'fail' : 'pending';
  const badges = {
    disabled: <span className="badge-mute"><WifiOff size={12}/> Disabled</span>,
    ok:       <span className="badge-ok"><Wifi size={12}/> Healthy</span>,
    fail:     <span className="badge-fail"><AlertTriangle size={12}/> Failing</span>,
    pending:  <span className="badge-info">Never synced</span>,
  };
  return (
    <div className="card">
      <div className="card-body">
        <div className="flex items-start justify-between mb-2">
          <div>
            <div className="font-semibold text-slate-900">{d.name}</div>
            <div className="text-xs text-slate-500">{d.ip}:{d.port} · machine #{d.machine_no ?? '—'}</div>
          </div>
          {badges[status]}
        </div>
        <div className="grid grid-cols-2 gap-2 text-sm mt-3">
          <div>
            <div className="text-xs text-slate-500">Today</div>
            <div className="font-semibold">{d.today_punches} punches</div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Last sync</div>
            <div className="font-semibold">{timeAgo(d.last_synced)}</div>
          </div>
        </div>
        {d.latest_run?.error_message && (
          <div className="mt-2 text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded p-2 line-clamp-2" title={d.latest_run.error_message}>
            {d.latest_run.error_message}
          </div>
        )}
        <div className="mt-3 flex gap-2">
          <button className="btn-secondary text-xs" onClick={() => onSyncTime(d)} disabled={!d.enabled || busyKey === `time:${d.id}`}>
            <Clock size={14}/> {busyKey === `time:${d.id}` ? 'Syncing…' : 'Sync time'}
          </button>
          {isAdmin && (
            <button className="btn-primary text-xs" onClick={() => onSyncNow(d)} disabled={!d.enabled || busyKey === `sync:${d.id}`}>
              <RefreshCw size={14}/> {busyKey === `sync:${d.id}` ? 'Syncing…' : 'Sync now'}
            </button>
          )}
          <Link to={`/devices`} className="btn-ghost text-xs ml-auto">Details <ChevronRight size={14}/></Link>
        </div>
      </div>
    </div>
  );
}

export default function Dashboard() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const { data, refetch, isFetching } = useQuery({
    queryKey: ['dashboard'],
    queryFn: () => api.get('/api/dashboard'),
    refetchInterval: 15_000,
  });

  const syncTime = useMutation({
    mutationFn: (d) => api.post(`/api/actions/devices/${d.id}/sync-time`),
    onSettled: () => refetch(),
  });
  const syncNow = useMutation({
    mutationFn: (d) => api.post(`/api/actions/devices/${d.id}/sync-now`, {}),
    onSettled: () => refetch(),
  });
  const busyKey = syncTime.isPending ? `time:${syncTime.variables?.id}`
                : syncNow.isPending  ? `sync:${syncNow.variables?.id}`
                : null;

  const sum = data?.summary || {};
  const hourly = (data?.hourly || []).map(h => ({ hour: `${h.hour}:00`, punches: h.punches }));

  return (
    <>
      <PageHeader
        title="Dashboard"
        subtitle="Live status of biometric devices and attendance flow"
        actions={
          <button onClick={() => refetch()} className="btn-secondary" disabled={isFetching}>
            <RefreshCw size={14} className={isFetching ? 'animate-spin' : ''}/>
            Refresh
          </button>
        }
      />
      <div className="p-6 space-y-6">
        {/* Stats */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <StatCard icon={Activity}      label="Today punches" value={sum.today_punches} tone="brand" />
          <StatCard icon={Clock}         label="Last hour"     value={sum.last_hour_punches} tone="emerald" />
          <StatCard icon={Users}         label="Active employees" value={sum.dohis_active_employees} tone="amber" />
          <StatCard icon={AlertTriangle} label="Recent failures (24h)" value={sum.recent_failures} tone={sum.recent_failures ? 'rose' : 'emerald'} />
        </div>

        {/* Hourly chart */}
        <div className="card">
          <div className="card-header">
            <div>
              <div className="font-semibold">Punches (last 24h)</div>
              <div className="text-xs text-slate-500">Grouped by hour</div>
            </div>
          </div>
          <div className="card-body h-72">
            <ResponsiveContainer>
              <BarChart data={hourly}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="hour" />
                <YAxis allowDecimals={false} />
                <Tooltip />
                <Bar dataKey="punches" fill="#3b6ef0" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Devices */}
        <div>
          <div className="flex items-center justify-between mb-2">
            <div>
              <div className="font-semibold text-lg">Devices</div>
              <div className="text-xs text-slate-500">Last refreshed {fmtDate(new Date())}</div>
            </div>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {data?.devices?.map((d) => (
              <DeviceCard
                key={d.id}
                d={d}
                onSyncTime={(x) => syncTime.mutate(x)}
                onSyncNow={(x) => syncNow.mutate(x)}
                isAdmin={isAdmin}
                busyKey={busyKey}
              />
            ))}
          </div>
        </div>
      </div>
    </>
  );
}
