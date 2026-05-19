const LEVELS = { error: 0, warn: 1, info: 2, debug: 3 };
const current = LEVELS[(process.env.LOG_LEVEL || 'info').toLowerCase()] ?? LEVELS.info;

function ts() {
  return new Date().toISOString();
}

function fmt(level, scope, msg, extra) {
  const base = `[${ts()}] [${level.toUpperCase()}]${scope ? ` [${scope}]` : ''} ${msg}`;
  if (extra !== undefined) {
    if (extra instanceof Error) return `${base}\n    ${extra.stack || extra.message}`;
    return `${base} ${typeof extra === 'object' ? JSON.stringify(extra) : extra}`;
  }
  return base;
}

function make(scope) {
  return {
    error: (m, e) => current >= LEVELS.error && console.error(fmt('error', scope, m, e)),
    warn:  (m, e) => current >= LEVELS.warn  && console.warn (fmt('warn',  scope, m, e)),
    info:  (m, e) => current >= LEVELS.info  && console.log  (fmt('info',  scope, m, e)),
    debug: (m, e) => current >= LEVELS.debug && console.log  (fmt('debug', scope, m, e)),
    scope: (sub) => make(scope ? `${scope}/${sub}` : sub),
  };
}

module.exports = make();
module.exports.make = make;
