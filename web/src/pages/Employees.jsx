import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';
import { fmtDate, timeAgo } from '../lib/format';
import PageHeader from '../components/PageHeader.jsx';
import { Search, ChevronLeft, ChevronRight, AlertTriangle, UserX } from 'lucide-react';

function EmployeeList() {
  const [q, setQ] = useState('');
  const [applied, setApplied] = useState('');
  const [page, setPage] = useState(1);
  const pageSize = 25;

  const params = new URLSearchParams({
    ...(applied ? { q: applied } : {}),
    page: String(page),
    page_size: String(pageSize),
  });

  const { data, isLoading, isFetching } = useQuery({
    queryKey: ['employees', applied, page],
    queryFn: () => api.get(`/api/employees?${params.toString()}`),
    keepPreviousData: true,
  });

  return (
    <div className="card">
      <div className="card-header">
        <div className="font-semibold">DOHIS employees</div>
        <div className="flex gap-2 w-1/2">
          <div className="flex-1 relative">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"/>
            <input className="input pl-9" placeholder="Search name, username, user_code, biometric ID, email"
              value={q} onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && (setPage(1), setApplied(q))} />
          </div>
          <button className="btn-primary" onClick={() => { setPage(1); setApplied(q); }}>Search</button>
          {applied && <button className="btn-secondary" onClick={() => { setQ(''); setApplied(''); setPage(1); }}>Clear</button>}
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="table-base">
          <thead>
            <tr>
              <th>Employee</th>
              <th>Username</th>
              <th>User code</th>
              <th>Biometric ID</th>
              <th>Email</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {isLoading && <tr><td colSpan="6" className="text-center text-slate-500 py-8">Loading…</td></tr>}
            {!isLoading && data?.employees?.length === 0 && (
              <tr><td colSpan="6" className="text-center text-slate-500 py-8">No employees found.</td></tr>
            )}
            {data?.employees?.map((e) => (
              <tr key={e.user_id}>
                <td>
                  <div className="font-medium">{e.full_name || '—'}</div>
                  {e.nickname && <div className="text-xs text-slate-500">{e.nickname}</div>}
                </td>
                <td className="font-mono text-xs">{e.username || '—'}</td>
                <td className="font-mono text-xs">{e.user_code || '—'}</td>
                <td className="font-mono text-xs">
                  {e.biometrics_id || <span className="badge-warn">none</span>}
                </td>
                <td className="text-xs">{e.email_address || '—'}</td>
                <td>
                  {e.account_status === 'Active'
                    ? <span className="badge-ok">Active</span>
                    : <span className="badge-mute">{e.account_status || '—'}</span>}
                </td>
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
  );
}

function UnmatchedReport() {
  const { data, isLoading } = useQuery({
    queryKey: ['unmatched'],
    queryFn: () => api.get('/api/employees/integrity/unmatched'),
  });

  return (
    <div className="card">
      <div className="card-header">
        <div className="flex items-center gap-2">
          <AlertTriangle size={16} className="text-amber-600"/>
          <div>
            <div className="font-semibold">Unmatched biometric IDs (last 60 days)</div>
            <div className="text-xs text-slate-500">Biometric users punching but with no DOHIS employee linked</div>
          </div>
        </div>
        {data && <div className="text-sm">{data.unmatched_count} of {data.checked} unmatched</div>}
      </div>
      <div className="card-body">
        {isLoading ? (
          <div className="text-slate-500">Loading…</div>
        ) : data?.unmatched?.length === 0 ? (
          <div className="text-emerald-700">All biometric IDs in recent punches are linked. ✓</div>
        ) : (
          <table className="table-base">
            <thead>
              <tr>
                <th>Biometric ID</th>
                <th>Punch count</th>
                <th>Last seen</th>
              </tr>
            </thead>
            <tbody>
              {data?.unmatched?.map((u) => (
                <tr key={u.biometric_id}>
                  <td className="font-mono text-xs">{u.biometric_id}</td>
                  <td>{u.punch_count}</td>
                  <td className="text-xs">{timeAgo(u.last_seen)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

function OrphansReport() {
  const { data, isLoading } = useQuery({
    queryKey: ['orphans'],
    queryFn: () => api.get('/api/employees/integrity/orphans'),
  });

  return (
    <div className="card">
      <div className="card-header">
        <div className="flex items-center gap-2">
          <UserX size={16} className="text-rose-600"/>
          <div>
            <div className="font-semibold">Active employees never enrolled</div>
            <div className="text-xs text-slate-500">DOHIS active users with biometric ID set, but no punches ever recorded</div>
          </div>
        </div>
        {data && <div className="text-sm">{data.never_punched_count} of {data.total_active_with_biometric} never punched</div>}
      </div>
      <div className="card-body">
        {isLoading ? (
          <div className="text-slate-500">Loading…</div>
        ) : data?.orphans?.length === 0 ? (
          <div className="text-emerald-700">All active employees with a biometric ID have at least one punch on record. ✓</div>
        ) : (
          <table className="table-base">
            <thead>
              <tr>
                <th>Employee</th>
                <th>Username</th>
                <th>User code</th>
                <th>Biometric ID</th>
              </tr>
            </thead>
            <tbody>
              {data?.orphans?.map((o) => (
                <tr key={o.user_id}>
                  <td className="font-medium">{o.full_name}</td>
                  <td className="font-mono text-xs">{o.username}</td>
                  <td className="font-mono text-xs">{o.user_code}</td>
                  <td className="font-mono text-xs">{o.biometrics_id}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

export default function Employees() {
  const [tab, setTab] = useState('list');
  return (
    <>
      <PageHeader title="Employees" subtitle="DOHIS user directory + biometric link integrity"/>
      <div className="p-6 space-y-4">
        <div className="border-b border-slate-200">
          {[
            { k: 'list',      label: 'Employee directory' },
            { k: 'unmatched', label: 'Unmatched biometrics' },
            { k: 'orphans',   label: 'Never enrolled' },
          ].map(t => (
            <button key={t.k} onClick={() => setTab(t.k)}
              className={`px-4 py-2 -mb-px border-b-2 text-sm ${tab === t.k ? 'border-brand-500 text-brand-600 font-medium' : 'border-transparent text-slate-600 hover:text-slate-900'}`}>
              {t.label}
            </button>
          ))}
        </div>
        {tab === 'list' && <EmployeeList />}
        {tab === 'unmatched' && <UnmatchedReport />}
        {tab === 'orphans' && <OrphansReport />}
      </div>
    </>
  );
}
