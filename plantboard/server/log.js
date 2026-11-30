'use strict';
const LEVELS = { debug: 10, info: 20, warning: 30, warn: 30, error: 40 };
let level = LEVELS.info;
function ts() { return new Date().toISOString().replace('T', ' ').slice(0, 19); }
function out(lvl, tag, args) {
  if (LEVELS[lvl] < level) return;
  const line = `[${ts()}] ${tag} ${args.map((a) => (a instanceof Error ? a.stack : typeof a === 'object' ? JSON.stringify(a) : a)).join(' ')}`;
  (LEVELS[lvl] >= 30 ? console.error : console.log)(line);
}
module.exports = {
  setLevel(l) { level = LEVELS[l] || LEVELS.info; },
  debug: (...a) => out('debug', 'DEBUG', a),
  info: (...a) => out('info', 'INFO ', a),
  warn: (...a) => out('warn', 'WARN ', a),
  error: (...a) => out('error', 'ERROR', a),
};
