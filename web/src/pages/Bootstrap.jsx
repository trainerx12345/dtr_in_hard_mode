import { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { api } from '../lib/api';

export default function Bootstrap() {
  const [form, setForm] = useState({ username: 'admin', password: '', full_name: 'Administrator' });
  const [error, setError] = useState(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const nav = useNavigate();

  async function submit(e) {
    e.preventDefault();
    setError(null); setBusy(true);
    try {
      await api.post('/api/auth/bootstrap', form);
      setDone(true);
      setTimeout(() => nav('/login'), 2000);
    } catch (err) {
      setError(err.message);
    } finally { setBusy(false); }
  }

  return (
    <div className="min-h-screen grid place-items-center bg-gradient-to-br from-slate-100 to-slate-200">
      <div className="card w-full max-w-md shadow-lg">
        <div className="card-body">
          <div className="text-center mb-5">
            <div className="text-2xl font-bold text-brand-600">Initial setup</div>
            <div className="text-sm text-slate-500">Create the first admin user. This screen disables itself after one user exists.</div>
          </div>
          {done ? (
            <div className="text-emerald-700 bg-emerald-50 border border-emerald-200 rounded p-3 text-sm">
              Admin created. Redirecting to login…
            </div>
          ) : (
            <form onSubmit={submit} className="space-y-3">
              <div>
                <label className="label">Username</label>
                <input className="input" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} />
              </div>
              <div>
                <label className="label">Full name</label>
                <input className="input" value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} />
              </div>
              <div>
                <label className="label">Password (min 8 chars)</label>
                <input type="password" className="input" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
              </div>
              {error && <div className="text-sm text-rose-600">{error}</div>}
              <button type="submit" className="btn-primary w-full justify-center" disabled={busy}>
                {busy ? 'Creating…' : 'Create admin'}
              </button>
              <div className="text-center text-xs text-slate-500">
                <Link to="/login" className="hover:underline">Back to login</Link>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
