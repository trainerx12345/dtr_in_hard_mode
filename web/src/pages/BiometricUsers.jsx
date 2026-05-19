import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';
import { fmtDate } from '../lib/format';
import PageHeader from '../components/PageHeader.jsx';
import { Download, Search, ChevronLeft, ChevronRight } from 'lucide-react';

export default function BiometricUsers() {
  const [q, setQ] = useState('');
  const [applied, setApplied] = useState('');
  const [page, setPage] = useState(1);
  const pageSize = 50;

  const params = new URLSearchParams({
    ...(applied ? { q: applied } : {}),
    page: String(page),
    page_size: String(pageSize),
  });

  const { data, isLoading, isFetching } = useQuery({
    queryKey: ['bio-users', applied, page],
    queryFn: () => api.get(`/api/users?${params.toString()}`),
    keepPreviousData: true,
  });

  function downloadCsv() {
    api.downloadCsv('/api/users/export.csv', `zk_users_${Date.now()}.csv`);
  }

  return (
    <>
      <PageHeader
        title="Biometric users"
        subtitle="Users enrolled on devices (synced into zk_device_users)"
        actions={<button className="btn-secondary" onClick={downloadCsv}><Download size={14}/> Export CSV</button>}
      />
      <div className="p-6 space-y-4">
        <div className="card">
          <div className="card-body flex gap-2">
            <div className="flex-1 relative">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"/>
              <input className="input pl-9" placeholder="Search name, user ID, or card number"
                value={q} onChange={(e) => setQ(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && (setPage(1), setApplied(q))} />
            </div>
            <button className="btn-primary" onClick={() => { setPage(1); setApplied(q); }}>Search</button>
            {applied && <button className="btn-secondary" onClick={() => { setQ(''); setApplied(''); setPage(1); }}>Clear</button>}
          </div>
        </div>

        <div className="card">
          <div className="overflow-x-auto">
            <table className="table-base">
              <thead>
                <tr>
                  <th>User ID</th>
                  <th>Device name</th>
                  <th>DOHIS employee</th>
                  <th>Card #</th>
                  <th>Role</th>
                  <th>Device SN</th>
                  <th>Last synced</th>
                </tr>
              </thead>
              <tbody>
                {isLoading && <tr><td colSpan="7" className="text-center text-slate-500 py-8">Loading…</td></tr>}
                {!isLoading && data?.users?.length === 0 && (
                  <tr><td colSpan="7" className="text-center text-slate-500 py-8">No users found.</td></tr>
                )}
                {data?.users?.map((u) => (
                  <tr key={u.id}>
                    <td className="font-mono text-xs">{u.user_id}</td>
                    <td>{u.name || <span className="text-slate-400">—</span>}</td>
                    <td>
                      {u.employee ? (
                        <div>
                          <div className="font-medium">{u.employee.full_name}</div>
                          <div className="text-xs text-slate-500">@{u.employee.username} · {u.employee.user_code || '—'}</div>
                        </div>
                      ) : (
                        <span className="badge-warn" title="No DOHIS employee has this biometric ID">unmatched</span>
                      )}
                    </td>
                    <td className="font-mono text-xs">{u.card_number || '—'}</td>
                    <td>{u.role === 14 ? <span className="badge-warn">admin</span> : <span className="badge-mute">user</span>}</td>
                    <td className="font-mono text-xs text-slate-600">{u.device_sn}</td>
                    <td className="text-xs text-slate-600">{fmtDate(u.last_synced)}</td>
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
