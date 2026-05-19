import { Routes, Route, Navigate, NavLink, Outlet, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from './lib/auth.jsx';
import {
  LayoutDashboard, Cpu, ClipboardList, Users, History, Settings as SettingsIcon, LogOut, ShieldAlert, IdCard,
} from 'lucide-react';

import Login from './pages/Login.jsx';
import Bootstrap from './pages/Bootstrap.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Devices from './pages/Devices.jsx';
import Logs from './pages/Logs.jsx';
import BiometricUsers from './pages/BiometricUsers.jsx';
import Employees from './pages/Employees.jsx';
import SyncRuns from './pages/SyncRuns.jsx';
import Settings from './pages/Settings.jsx';

function Shell() {
  const { user, logout } = useAuth();
  const nav = [
    { to: '/',          label: 'Dashboard',  icon: LayoutDashboard },
    { to: '/devices',   label: 'Devices',    icon: Cpu },
    { to: '/logs',      label: 'Attendance', icon: ClipboardList },
    { to: '/users',     label: 'Biometric users', icon: Users },
    { to: '/employees', label: 'Employees',  icon: IdCard },
    { to: '/sync-runs', label: 'Sync runs',  icon: History },
    { to: '/settings',  label: 'Settings',   icon: SettingsIcon },
  ];
  return (
    <div className="min-h-screen flex">
      <aside className="w-56 shrink-0 bg-slate-900 text-slate-100 flex flex-col">
        <div className="px-4 py-4 border-b border-slate-800">
          <div className="text-lg font-bold">zk-sync</div>
          <div className="text-xs text-slate-400">DOHIS biometrics</div>
        </div>
        <nav className="flex-1 py-2">
          {nav.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.to === '/'}
              className={({ isActive }) =>
                `flex items-center gap-2.5 px-4 py-2 text-sm ${isActive ? 'bg-slate-800 text-white' : 'text-slate-300 hover:bg-slate-800/60'}`
              }
            >
              <n.icon size={16} />
              <span>{n.label}</span>
            </NavLink>
          ))}
        </nav>
        <div className="border-t border-slate-800 p-3">
          <div className="text-xs text-slate-400 mb-1">Signed in as</div>
          <div className="text-sm font-medium">{user?.full_name || user?.username}</div>
          <div className="text-xs text-slate-400 mb-2">{user?.role}</div>
          <button onClick={logout} className="w-full inline-flex items-center justify-center gap-1 rounded-md bg-slate-800 hover:bg-slate-700 text-sm py-1.5">
            <LogOut size={14} /> Sign out
          </button>
        </div>
      </aside>
      <main className="flex-1 overflow-auto">
        <Outlet />
      </main>
    </div>
  );
}

function Private({ children, adminOnly }) {
  const { user, loading } = useAuth();
  const loc = useLocation();
  if (loading) return <div className="p-6 text-slate-500">Loading…</div>;
  if (!user) return <Navigate to="/login" state={{ from: loc.pathname }} replace />;
  if (adminOnly && user.role !== 'admin') {
    return (
      <div className="p-8">
        <div className="card max-w-md">
          <div className="card-body flex items-center gap-3 text-rose-700">
            <ShieldAlert />
            <div>
              <div className="font-semibold">Admin only</div>
              <div className="text-sm text-slate-600">You don't have permission to view this page.</div>
            </div>
          </div>
        </div>
      </div>
    );
  }
  return children;
}

export default function App() {
  return (
    <AuthProvider>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/bootstrap" element={<Bootstrap />} />
        <Route element={<Private><Shell /></Private>}>
          <Route index element={<Dashboard />} />
          <Route path="/devices" element={<Devices />} />
          <Route path="/logs" element={<Logs />} />
          <Route path="/users" element={<BiometricUsers />} />
          <Route path="/employees" element={<Employees />} />
          <Route path="/sync-runs" element={<SyncRuns />} />
          <Route path="/settings" element={<Private adminOnly><Settings /></Private>} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </AuthProvider>
  );
}
