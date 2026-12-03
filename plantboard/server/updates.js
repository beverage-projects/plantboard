'use strict';
/**
 * Prüft, ob auf GitHub eine neuere Plantboard-Version veröffentlicht ist.
 * Liest nur öffentliche Informationen (letztes Release, Changelog, Image-Verfügbarkeit) –
 * es werden keine Daten über die Installation gesendet. Installiert wird ausschließlich in Home Assistant.
 */
const log = require('./log');

const REPO = 'beverage-projects/plantboard';
const EVERY = 6 * 3600 * 1000;
const UA = { 'User-Agent': 'Plantboard-Updatecheck', Accept: 'application/vnd.github+json' };

const parse = (v) => String(v || '').replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
function newer(a, b) {
  const x = parse(a); const y = parse(b);
  for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); }
  return false;
}

async function get(url, headers = {}, method = 'GET') {
  return fetch(url, { method, headers: { ...UA, ...headers }, signal: AbortSignal.timeout(10000) });
}

/** Ist das fertige Image für diese Version schon gebaut? true / false / null (unklar) */
async function imageReady(version) {
  const arch = { x64: 'amd64', arm64: 'aarch64' }[process.arch] || 'amd64';
  const repo = `beverage-projects/${arch}-plantboard`;
  try {
    const t = await get(`https://ghcr.io/token?scope=repository:${repo}:pull`);
    if (!t.ok) return null;
    const { token } = await t.json();
    const r = await get(`https://ghcr.io/v2/${repo}/manifests/${version}`, {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.oci.image.index.v1+json, application/vnd.docker.distribution.manifest.list.v2+json, application/vnd.docker.distribution.manifest.v2+json, application/vnd.oci.image.manifest.v1+json',
    }, 'HEAD');
    if (r.status === 404) return false;
    return r.ok ? true : null;
  } catch { return null; }
}

/** Abschnitte aus dem Changelog für alle Versionen zwischen aktueller und neuester */
function notesFrom(changelog, current, latest) {
  const out = [];
  const parts = String(changelog || '').split(/^## /m).slice(1);
  for (const p of parts) {
    const [head, ...rest] = p.split('\n');
    const v = head.trim().split(/\s/)[0];
    if (newer(v, current) && !newer(v, latest)) out.push({ version: v, title: head.trim(), text: rest.join('\n').trim() });
  }
  return out;
}

class UpdateChecker {
  constructor(current, enabled) {
    this.current = current;
    this.enabled = enabled;
    this.state = { current, enabled, available: false, latest: null, notes: [], url: `https://github.com/${REPO}/releases`, checkedAt: null, error: '' };
  }

  start() {
    if (!this.enabled) return;
    setTimeout(() => this.check(), 20000);
    this.timer = setInterval(() => this.check(), EVERY);
  }

  stop() { clearInterval(this.timer); }

  async check() {
    if (!this.enabled) return this.state;
    try {
      const r = await get(`https://api.github.com/repos/${REPO}/releases/latest`);
      if (!r.ok) throw new Error(`GitHub antwortet mit ${r.status}`);
      const rel = await r.json();
      const latest = String(rel.tag_name || '').replace(/^v/i, '');
      let available = !!latest && !rel.draft && !rel.prerelease && newer(latest, this.current);
      if (available) {
        // Erst melden, wenn Home Assistant das Update auch installieren kann
        const ready = await imageReady(latest);
        const age = Date.now() - new Date(rel.published_at || 0).getTime();
        if (ready === false || (ready === null && age < 20 * 60 * 1000)) available = false;
      }
      let notes = [];
      if (available) {
        try {
          const c = await get(`https://raw.githubusercontent.com/${REPO}/main/plantboard/CHANGELOG.md`, { Accept: 'text/plain' });
          if (c.ok) notes = notesFrom(await c.text(), this.current, latest);
        } catch { /* ohne Changelog */ }
        if (!notes.length && rel.body) notes = [{ version: latest, title: latest, text: String(rel.body).slice(0, 4000) }];
        if (!this.state.available || this.state.latest !== latest) log.info(`Update verfügbar: Plantboard ${latest} (installiert: ${this.current})`);
      }
      this.state = { ...this.state, available, latest: latest || null, notes, url: rel.html_url || this.state.url, checkedAt: new Date().toISOString(), error: '' };
    } catch (e) {
      this.state = { ...this.state, checkedAt: new Date().toISOString(), error: e.message };
      log.debug?.(`Update-Prüfung: ${e.message}`);
    }
    return this.state;
  }
}

/** Link zur Infoseite der App in Home Assistant (Slug über die Supervisor-API) */
async function addonSlug() {
  if (!process.env.SUPERVISOR_TOKEN) return null;
  try {
    const r = await fetch('http://supervisor/addons/self/info', { headers: { Authorization: `Bearer ${process.env.SUPERVISOR_TOKEN}` }, signal: AbortSignal.timeout(5000) });
    if (!r.ok) return null;
    const j = await r.json();
    return j?.data?.slug || null;
  } catch { return null; }
}

module.exports = { UpdateChecker, addonSlug, newer, notesFrom };
