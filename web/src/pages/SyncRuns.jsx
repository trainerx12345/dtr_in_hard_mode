import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';
import { fmtDate } from '../lib/format';
import PageHeader from '../components/PageHeader.jsx';
import { CheckCircle2, XCircle, ChevronLeft, ChevronRight } from 'lucide-react';

export default function SyncRuns() {
  const [filters, setFilters] = useState({ device_name: '', success: '', action: '' });
  const [applied, setApplied] = useState(filters);
  const [page, setPage] = useState(1);
  const pageSize = 25;

  const params = new URLSearchParams({
    ...Object.fromEntries(Object.entries(applied).filter(([_, v]) => v)),
    page: String(page),
    page_size: String(pageSize),
  });

  const { data, isLoading } = useQuery({
    queryKey: ['sync-runs', applied, page],
    queryFn: () => api.get(`/api/sync-runs?${params.toString()}`),
    refetchInterval: 10_000,
    keepPreviousData: true,
  });

  const { data: devs } = useQuery({
    queryKey: ['devices-mini'],
    queryFn: () => api.get('/api/devices'),
    staleTime: 60_000,
  });

  return (
    <>
      <PageHeader title="Sync runs" subtitle="History of every sync attempt against every device" />
      <div className="p-6 space-y-4">
        <div className="card">
          <div className="card-body flex flex-wrap items-end gap-3">
            <div>
              <label className="label">Device</label>
              <select className="input" value={filters.device_name} onChange={(e) => setFilters({ ...filters, device_name: e.target.value })}>
                <option value="">All</option>
                {devs?.devices?.map((d) => (<option key={d.id} value={d.name}>{d.name}</option>))}
              </select>
            </div>
            <div>
              <label className="label">Status</label>
              <select className="input" value={filters.success} onChange={(e) => setFilters({ ...filters, success: e.target.value })}>
                <option value="">All</option>
                <option value="true">Success</option>
                <option value="false">Failed</option>
              </select>
            </div>
            <div>
              <label className="label">Action</label>
              <select className="input" value={filters.action} onChange={(e) => setFilters({ ...filters, action: e.target.value })}>
                <option value="">All</option>
                <option value="sync">Full sync</option>
                <option value="time-sync">Time sync</option>
                <option value="logs-only">Logs only</option>
                <option value="users-only">Users only</option>
              </select>
            </div>
            <button className="btn-primary" onClick={() => { setPage(1); setApplied(filters); }}>Apply</button>
            <button className="btn-secondary" onClick={() => { const empty = { device_name: '', success: '', action: '' }; setFilters(empty); setApplied(empty); setPage(1); }}>Clear</button>
          </div>
        </div>

        <div className="card">
          <div className="overflow-x-auto">
            <table className="table-base">
              <thead>
                <tr>
                  <th>When</th>
                  <th>Device</th>
                  <th>Action</th>
                  <th>Status</th>
                  <th>Logs pulled</th>
                  <th>Logs inserted</th>
                  <th>Users</th>
                  <th>Time?</th>
                  <th>Error</th>
                </tr>
              </thead>
              <tbody>
                {isLoading && <tr><td colSpan="9" className="text-center text-slate-500 py-8">Loading…</td></tr>}
                {data?.runs?.map((r) => (
                  <tr key={r.id}>
                    <td className="font-mono text-xs">{fmtDate(r.finished_at || r.started_at)}</td>
                    <td className="font-medium">{r.device_name}</td>
                    <td><span className="badge-mute">{r.action}</span></td>
                    <td>
                      {r.success
                        ? <span className="badge-ok"><CheckCircle2 size={12}/> OK</span>
                        : <span className="badge-fail"><XCircle size={12}/> FAIL</span>}
                    </td>
                    <td>{r.logs_pulled}</td>
                    <td className="font-semibold">{r.logs_inserted}</td>
                    <td>{r.users_pulled}</td>
                    <td>{r.time_synced ? '✓' : '—'}</td>
                    <td className="text-xs text-rose-700 max-w-md truncate" title={r.error_message || ''}>{r.error_message || ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="px-4 py-3 border-t border-slate-200 flex items-center justify-between text-sm">
            <div className="text-slate-600">
              {data ? `${(page - 1) * pageSize + 1}–${Math.min(page * pageSize, data.total)} of ${data.total.toLocaleString()}` : ''}
            </div>
            <div className="flex items-center gap-2">
              <button className="btn-secondary" onClick={() => setPage(Math.max(1, page - 1))} disabled={page === 1}>
                <ChevronLeft size={14}/> Prev
              </button>
              <div className="text-sm">Page {page} / {data?.pages || 1}</div>
              <button className="btn-secondary" onClick={() => setPage(p => p + 1)} disabled={!data || page >= data.pages}>
                Next <ChevronRight size={14}/>
              </button>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
