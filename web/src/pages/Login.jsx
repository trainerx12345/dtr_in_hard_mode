import { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { useAuth } from '../lib/auth.jsx';
import { LogIn } from 'lucide-react';

export default function Login() {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const { login } = useAuth();
  const nav = useNavigate();

  async function submit(e) {
    e.preventDefault();
    setError(null); setBusy(true);
    try {
      await login(username, password);
      nav('/', { replace: true });
    } catch (err) {
      setError(err.message);
    } finally { setBusy(false); }
  }

  return (
    <div className="min-h-screen grid place-items-center bg-gradient-to-br from-slate-100 to-slate-200">
      <div className="card w-full max-w-sm shadow-lg">
        <div className="card-body">
          <div className="text-center mb-5">
            <div className="text-2xl font-bold text-brand-600">zk-sync</div>
            <div className="text-sm text-slate-500">DOHIS biometrics management</div>
          </div>
          <form onSubmit={submit} className="space-y-3">
            <div>
              <label className="label">Username</label>
              <input className="input" value={username} onChange={(e) => setUsername(e.target.value)} autoFocus />
            </div>
            <div>
              <label className="label">Password</label>
              <input type="password" className="input" value={password} onChange={(e) => setPassword(e.target.value)} />
            </div>
            {error && <div className="text-sm text-rose-600">{error}</div>}
            <button type="submit" className="btn-primary w-full justify-center" disabled={busy}>
              <LogIn size={16} /> {busy ? 'Signing in…' : 'Sign in'}
            </button>
          </form>
          <div className="mt-4 text-xs text-slate-500 text-center">
            First time setup? <Link to="/bootstrap" className="text-brand-600 hover:underline">Create first admin</Link>
          </div>
        </div>
      </div>
    </div>
  );
}
