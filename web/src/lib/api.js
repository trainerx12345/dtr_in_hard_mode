const TOKEN_KEY = 'zk_sync_token';

export function getToken() { return localStorage.getItem(TOKEN_KEY); }
export function setToken(t) {
  if (t) localStorage.setItem(TOKEN_KEY, t);
  else localStorage.removeItem(TOKEN_KEY);
}

async function request(method, path, body) {
  const headers = { 'Content-Type': 'application/json' };
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(path.startsWith('/') ? path : `/api/${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });

  if (res.status === 401) {
    setToken(null);
    // Don't redirect during initial /me check
    if (!path.endsWith('/auth/me')) window.location.assign('/login');
  }

  let data = null;
  const ct = res.headers.get('content-type') || '';
  if (ct.includes('application/json')) data = await res.json().catch(() => null);

  if (!res.ok) {
    const err = new Error(data?.error || `${method} ${path} -> ${res.status}`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

export const api = {
  get:    (p)        => request('GET',    p),
  post:   (p, body)  => request('POST',   p, body),
  patch:  (p, body)  => request('PATCH',  p, body),
  put:    (p, body)  => request('PUT',    p, body),
  delete: (p)        => request('DELETE', p),

  // Convenience for CSV download
  downloadCsv: (path, filename) => {
    const token = getToken();
    return fetch(path, { headers: { Authorization: `Bearer ${token}` } })
      .then(async (r) => {
        if (!r.ok) throw new Error(`Download failed: ${r.status}`);
        const blob = await r.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url; a.download = filename || 'export.csv';
        document.body.appendChild(a); a.click(); a.remove();
        URL.revokeObjectURL(url);
      });
  },
};
