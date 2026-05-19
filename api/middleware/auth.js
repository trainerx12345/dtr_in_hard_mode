const jwt = require('jsonwebtoken');

function getSecret() {
  const s = process.env.JWT_SECRET;
  if (!s || s === 'change_me_to_a_long_random_string') {
    throw Object.assign(new Error('JWT_SECRET is not set'), { status: 500 });
  }
  return s;
}

function sign(payload, opts = {}) {
  return jwt.sign(payload, getSecret(), {
    expiresIn: process.env.JWT_EXPIRES_IN || '8h',
    ...opts,
  });
}

function authRequired(req, res, next) {
  const header = req.headers.authorization || '';
  const m = header.match(/^Bearer\s+(.+)$/i);
  if (!m) return res.status(401).json({ error: 'Missing or malformed Authorization header' });

  try {
    const decoded = jwt.verify(m[1], getSecret());
    req.user = decoded;
    next();
  } catch (e) {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }
}

function adminRequired(req, res, next) {
  authRequired(req, res, (err) => {
    if (err) return next(err);
    if (req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Admin role required' });
    }
    next();
  });
}

module.exports = { sign, authRequired, adminRequired };
