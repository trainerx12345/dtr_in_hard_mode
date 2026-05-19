import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';
import { fmtDate } from '../lib/format';
import PageHeader from '../components/PageHeader.jsx';
import { Download, Filter, ChevronLeft, ChevronRight } from 'lucide-react';

export default function Logs() {
  const [filters, setFilters] = useState({
    name: '', user_id: '', sn: '', from: '', to: '', checktype: '',
  });
  const [appliedFilters, setApplied] = useState(filters);
  const [page, setPage] = useState(1);
  const pageSize = 50;

  const params = new URLSearchParams({
    ...Object.fromEntries(Object.entries(appliedFilters).filter(([_, v]) => v)),
    page: String(page),
    page_size: String(pageSize),
  });

  const { data, isLoading, isFetching } = useQuery({
    queryKey: ['logs', appliedFilters, page],
    queryFn: () => api.get(`/api/logs?${params.toString()}`),
    keepPreviousData: true,
  });

  function applyFilters() { setPage(1); setApplied(filters); }
  function clearFilters() {
    const empty = { name: '', user_id: '', sn: '', from: '', to: '', checktype: '' };
    setFilters(empty); setApplied(empty); setPage(1);
  }

  function downloadCsv() {
    const dlParams = new URLSearchParams(Object.fromEntries(Object.entries(appliedFilters).filter(([_, v]) => v)));
    api.downloadCsv(`/api/logs/export.csv?${dlParams.toString()}`, `checkinout_${Date.now()}.csv`);
  }

  return (
    <>
      <PageHeader
        title="Attendance logs"
        subtitle="Browse the CHECKINOUT table"
        actions={
          <button className="btn-secondary" onClick={downloadCsv}>
            <Download size={14}/> Export CSV
          </button>
        }
      />
      <div className="p-6 space-y-4">
        {/* Filters */}
        <div className="card">
          <div className="card-body">
            <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
              <div>
                <label className="label">Name search</label>
                <input className="input" value={filters.name} onChange={(e) => setFilters({ ...filters, name: e.target.value })} placeholder="part of name" />
              </div>
              <div>
                <label className="label">User ID</label>
                <input className="input" value={filters.user_id} onChange={(e) => setFilters({ ...filters, user_id: e.target.value })} />
              </div>
              <div>
                <label className="label">Serial #</label>
                <input className="input" value={filters.sn} onChange={(e) => setFilters({ ...filters, sn: e.target.value })} />
              </div>
              <div>
                <label className="label">From</label>
                <input type="datetime-local" className="input" value={filters.from} onChange={(e) => setFilters({ ...filters, from: e.target.value })} />
              </div>
              <div>
                <label className="label">To</label>
                <input type="datetime-local" className="input" value={filters.to} onChange={(e) => setFilters({ ...filters, to: e.target.value })} />
              </div>
              <div>
                <label className="label">Type</label>
                <select className="input" value={filters.checktype} onChange={(e) => setFilters({ ...filters, checktype: e.target.value })}>
                  <option value="">All</option>
                  <option value="I">Check-in (I)</option>
                  <option value="O">Check-out (O)</option>
                </select>
              </div>
            </div>
            <div className="flex gap-2 mt-3">
              <button className="btn-primary" onClick={applyFilters}><Filter size={14}/> Apply</button>
              <button className="btn-secondary" onClick={clearFilters}>Clear</button>
            </div>
          </div>
        </div>

        {/* Table */}
        <div className="card">
          <div className="overflow-x-auto">
            <table className="table-base">
              <thead>
                <tr>
                  <th>User ID</th>
                  <th>Name</th>
                  <th>Time</th>
                  <th>Type</th>
                  <th>Verify</th>
                  <th>Sensor #</th>
                  <th>Serial</th>
                </tr>
              </thead>
              <tbody>
                {isLoading && <tr><td colSpan="7" className="text-center text-slate-500 py-8">Loading…</td></tr>}
                {!isLoading && data?.logs?.length === 0 && (
                  <tr><td colSpan="7" className="text-center text-slate-500 py-8">No records match.</td></tr>
                )}
                {data?.logs?.map((row, i) => (
                  <tr key={`${row.user_id}_${row.check_time}_${i}`}>
                    <td className="font-mono text-xs">{row.user_id}</td>
                    <td>
                      {row.user_name ? (
                        <div>
                          <div>{row.user_name}</div>
                          {row.user_code && <div className="text-xs text-slate-500">{row.user_code}</div>}
                        </div>
                      ) : (
                        <span className="badge-warn" title="No DOHIS employee linked to this biometric ID">unmatched</span>
                      )}
                    </td>
                    <td className="font-mono text-xs">{fmtDate(row.check_time)}</td>
                    <td>
                      {row.check_type === 'I' ? <span className="badge-ok">IN</span>
                       : row.check_type === 'O' ? <span className="badge-info">OUT</span>
                       : <span className="badge-mute">{row.check_type || '—'}</span>}
                    </td>
                    <td>{row.verify_code ?? '—'}</td>
                    <td>{row.sensor_id || '—'}</td>
                    <td className="font-mono text-xs text-slate-600">{row.device_sn || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="px-4 py-3 border-t border-slate-200 flex items-center justify-between text-sm">
            <div className="text-slate-600">
              {data ? `${(page - 1) * pageSize + 1}–${Math.min(page * pageSize, data.total)} of ${data.total.toLocaleString()}` : ''}
              {isFetching && <span className="ml-2 text-slate-400">refreshing…</span>}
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
