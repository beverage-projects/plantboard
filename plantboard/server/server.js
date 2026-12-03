'use strict';
/**
 * Plantboard – Home Assistant App
 * HTTP-Server (Ingress), REST-API, Server-Sent-Events für Live-Daten.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');
const log = require('./log');
const { Store, normalize } = require('./store');
const { Engine, testConnection } = require('./engine');
const { HaPublisher } = require('./ha');
const { HassClient, hassConfig } = require('./hass');
const { UpdateChecker, addonSlug } = require('./updates');
const { HeatingSimulator } = require('./simulator');
const { demoProject, breweryProject } = require('./demo');
const { LicenseManager } = require('./license');
const PRODUCT = require('./product');

const VERSION = '1.7.0';
const DATA_DIR = process.env.DATA_DIR || '/data';
const PORT = Number(process.env.PORT) || 8099;
const WWW = path.resolve(__dirname, '..', 'www');

function readOptions() {
  const defaults = { log_level: 'info', simulator: true, publish_to_ha: false, ha_entity_prefix: 'plantboard', update_check: true };
  try {
    return { ...defaults, ...JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'options.json'), 'utf8')) };
  } catch (_) {
    return { ...defaults, simulator: process.env.SIMULATOR !== '0' };
  }
}

const options = readOptions();
log.setLevel(options.log_level);

const store = new Store(DATA_DIR);
const updates = new UpdateChecker(VERSION, options.update_check !== false);
const slugP = process.env.SUPERVISOR_TOKEN ? addonSlug() : null;
const engine = new Engine();
const lic = new LicenseManager(DATA_DIR);
let project;
if (store.exists()) project = store.load();
else {
  project = normalize(demoProject());
  log.info('Neues Projekt mit Demo-Heizungsanlage angelegt');
}
lic.attachProject(project);
store.save(project);

// Register ohne Antwort dauerhaft merken (überlebt Neustarts)
const QFILE = path.join(DATA_DIR, 'quarantine.json');
try { for (const [k, v] of Object.entries(JSON.parse(fs.readFileSync(QFILE, 'utf8')))) engine.quarantine.set(k, v); } catch (_) { /* keine */ }
engine.on('quarantine', () => {
  try { fs.writeFileSync(QFILE, JSON.stringify(Object.fromEntries(engine.quarantine), null, 2)); } catch (e) { log.warn('quarantine.json:', e.message); }
  engine.emitStatus();
});

engine.allow = (conn) => lic.allowsConnection(conn);
engine.lockedReason = 'Testphase/Lizenz abgelaufen – nur der Simulator ist aktiv. Bitte Lizenz eingeben.';
lic.on('change', (st) => {
  log.info(`Lizenzstatus: ${st.status}`);
  engine.reapply();
  broadcast('license', st);
});
setInterval(() => lic.check(), 60 * 1000);
// Automatische Verlängerung beim Lizenzserver (täglich, falls konfiguriert)
setTimeout(function tick() {
  lic.refresh().then((r) => { if (r.ok) log.info(r.message); }).catch(() => {});
  setTimeout(tick, 24 * 3600 * 1000);
}, 60 * 1000);

let simulator = null;
let ha = null;
if (options.publish_to_ha && process.env.SUPERVISOR_TOKEN) {
  ha = new HaPublisher({ token: process.env.SUPERVISOR_TOKEN, prefix: options.ha_entity_prefix });
  engine.on('change', (tag, v) => ha.queue(tag, v));
  log.info('Veröffentlichung nach Home Assistant aktiv');
}

// ---------- SSE ----------
const clients = new Set();
function broadcast(event, data) {
  const msg = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of clients) res.write(msg);
}
engine.on('values', (v) => broadcast('values', v));
engine.on('status', (s) => broadcast('status', s));
engine.on('alarms', (a) => broadcast('alarms', a));

// ---------- Home Assistant (Zustände lesen, Dienste aufrufen) ----------
const HA_CONTROL_TYPES = new Set(['ha_light', 'ha_switch', 'ha_cover']);
let hass = null;
const hcfg = hassConfig();
if (hcfg) {
  hass = new HassClient(hcfg);
  hass.on('changes', (c) => broadcast('ha', c));
  hass.on('status', (st) => broadcast('hastatus', st));
  log.info(`Home Assistant: verbinde über ${hcfg.url}`);
} else log.warn('Home Assistant: kein Zugang (SUPERVISOR_TOKEN fehlt) – Grundriss-Symbole ohne Daten');
// ---------- Dashboard-Karte (Lovelace-Ressource) ----------
const CARD_PREFIX = 'https://cdn.jsdelivr.net/gh/beverage-projects/plantboard@';
const CARD_URL = `${CARD_PREFIX}v${VERSION}/card/plantboard-card.js`;
async function lovelaceResources() {
  if (!hass) throw new Error('Keine Verbindung zu Home Assistant');
  return (await hass.wsCmd('lovelace/resources')) || [];
}
async function cardStatus() {
  const out = { url: CARD_URL, registered: false, current: false, error: '', available: !!hass };
  if (!hass) return { ...out, error: 'Nur verfügbar, wenn Plantboard als App in Home Assistant läuft' };
  try {
    const list = await lovelaceResources();
    const mine = list.find((r) => String(r.url || '').startsWith(CARD_PREFIX) || /plantboard-card\.js/.test(String(r.url || '')));
    return { ...out, registered: !!mine, current: mine?.url === CARD_URL, resUrl: mine?.url || '' };
  } catch (e) { return { ...out, error: e.message }; }
}
/** Ressource anlegen oder auf diese Version aktualisieren (nur nach Klick des Nutzers bzw. für die eigene Ressource) */
async function installCard() {
  const list = await lovelaceResources();
  const mine = list.find((r) => String(r.url || '').startsWith(CARD_PREFIX));
  if (mine) {
    if (mine.url !== CARD_URL) await hass.wsCmd('lovelace/resources/update', { resource_id: mine.id, res_type: 'module', url: CARD_URL });
  } else {
    try { await hass.wsCmd('lovelace/resources/create', { res_type: 'module', url: CARD_URL }); } catch (e) {
      throw new Error(`Home Assistant hat die Ressource nicht angenommen (${e.message}). Bei Dashboards im YAML-Modus bitte manuell eintragen.`);
    }
  }
  log.info(`Dashboard-Karte registriert: ${CARD_URL}`);
  return { ok: true, ...(await cardStatus()) };
}
/** Beim Start: bereits eingerichtete Plantboard-Karte auf die passende Version heben */
async function refreshCardResource() {
  try {
    const list = await lovelaceResources();
    const mine = list.find((r) => String(r.url || '').startsWith(CARD_PREFIX));
    if (mine && mine.url !== CARD_URL) {
      await hass.wsCmd('lovelace/resources/update', { resource_id: mine.id, res_type: 'module', url: CARD_URL });
      log.info(`Dashboard-Karte auf ${VERSION} aktualisiert`);
    }
  } catch { /* YAML-Modus oder keine Rechte – egal */ }
}
if (hass) hass.once('registry', () => refreshCardResource());

/** Darf diese Entität bedient werden? Nur wenn Bedienung erlaubt ist und ein bedienbares Symbol sie im Projekt nutzt */
function controlAllowed(entityId) {
  if (project.settings.allowControl === false) return 'Bedienung ist in den Projekteinstellungen ausgeschaltet';
  const used = project.pages.some((pg) => pg.elements.some((e) => HA_CONTROL_TYPES.has(e.type) && e.p?.entity === entityId && e.p?.control !== false));
  return used ? '' : 'Diese Entität ist im Projekt nicht zur Bedienung freigegeben';
}
setInterval(() => { for (const res of clients) res.write(`event: ping\ndata: ${Date.now()}\n\n`); }, 10000);

// ---------- Helfer ----------
function send(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body);
}

function readBody(req, limit = 20 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(new Error('Anfrage zu groß')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw) return resolve({});
      try { resolve(JSON.parse(raw)); } catch (e) { reject(new Error('Ungültiges JSON')); }
    });
    req.on('error', reject);
  });
}

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.ico': 'image/x-icon', '.woff2': 'font/woff2',
};

function serveStatic(req, res, pathname) {
  let p = decodeURIComponent(pathname);
  if (p === '/' || p === '') p = '/index.html';
  const file = path.normalize(path.join(WWW, p));
  if (!file.startsWith(WWW)) { res.writeHead(403); return res.end(); }
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) {
      // SPA-Fallback
      if (!path.extname(p)) return serveStatic(req, res, '/index.html');
      res.writeHead(404); return res.end('Not found');
    }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    fs.createReadStream(file).pipe(res);
  });
}

function applyProject(p) {
  project = normalize(p);
  lic.attachProject(project);
  store.save(project);
  engine.apply(project);
}

// ---------- Routen ----------
async function handleApi(req, res, url) {
  const route = `${req.method} ${url.pathname.replace(/\/+$/, '')}`;
  switch (route) {
    case 'GET /api/info':
      return send(res, 200, { version: VERSION, product: PRODUCT.name, simulator: !!simulator, haPublish: !!ha, haPrefix: options.ha_entity_prefix, hass: !!hass });
    case 'GET /api/update':
      if (updates.state.available && slugP) updates.state.slug = await slugP;
      return send(res, 200, updates.state);
    case 'POST /api/update/check':
      await updates.check();
      if (slugP) updates.state.slug = await slugP;
      return send(res, 200, updates.state);
    case 'GET /api/card':
      return send(res, 200, await cardStatus());
    case 'POST /api/card/install': {
      try { return send(res, 200, await installCard()); } catch (e) { return send(res, 400, { error: e.message }); }
    }
    case 'GET /api/license':
      return send(res, 200, lic.check());
    case 'POST /api/license': {
      const body = await readBody(req);
      try { return send(res, 200, lic.activate(body.key)); } catch (e) { return send(res, 400, { error: e.message }); }
    }
    case 'DELETE /api/license':
      return send(res, 200, lic.remove());
    case 'POST /api/license/refresh': {
      const r = await lic.refresh();
      return send(res, r.ok ? 200 : 400, r.ok ? { ...r, state: lic.state() } : { error: r.message });
    }
    case 'GET /api/project':
      return send(res, 200, project);
    case 'PUT /api/project': {
      const body = await readBody(req);
      if (!body || !Array.isArray(body.pages)) return send(res, 400, { error: 'Ungültiges Projekt' });
      applyProject(body);
      return send(res, 200, { ok: true, project });
    }
    case 'POST /api/demo': {
      const kind = (await readBody(req).catch(() => ({})))?.kind;
      applyProject(kind === 'brauerei' ? breweryProject() : demoProject());
      return send(res, 200, { ok: true, project });
    }
    case 'GET /api/ha/states':
      return send(res, 200, { states: hass ? hass.snapshot() : {}, status: hass ? hass.status : { mode: 'off' } });
    case 'GET /api/ha/entities':
      return send(res, 200, { entities: hass ? hass.entities() : [], status: hass ? hass.status : { mode: 'off' }, registry: !!hass?.reg.ok });
    case 'POST /api/ha/act': {
      if (!hass) return send(res, 503, { error: 'Keine Verbindung zu Home Assistant' });
      const body = await readBody(req);
      const why = controlAllowed(body.entity);
      if (why) return send(res, 403, { error: why });
      try {
        const r = await hass.act(body.entity, body.action, body.value);
        log.info(`Bedienung: ${r.domain}.${r.service} → ${body.entity}${body.value !== undefined ? ` (${body.value})` : ''}`);
        return send(res, 200, { ok: true });
      } catch (e) {
        return send(res, 400, { error: e.message });
      }
    }
    case 'GET /api/values':
      return send(res, 200, engine.getValues());
    case 'GET /api/status':
      return send(res, 200, engine.getStatus());
    case 'GET /api/alarms':
      return send(res, 200, engine.getAlarms());
    case 'POST /api/quarantine/reset': {
      const body = await readBody(req);
      engine.resetQuarantine(body.connectionId);
      return send(res, 200, { ok: true });
    }
    case 'POST /api/alarms/ack': {
      const body = await readBody(req);
      engine.ackAlarm(body.key);
      return send(res, 200, { ok: true });
    }
    case 'GET /api/history': {
      const ids = (url.searchParams.get('tags') || '').split(',').filter(Boolean);
      const since = Number(url.searchParams.get('since')) || 0;
      return send(res, 200, engine.getHistory(ids, since));
    }
    case 'POST /api/write':
      return send(res, 403, { error: 'Plantboard ist nur lesend – Schreiben ist deaktiviert' });
    case 'POST /api/test-connection': {
      const body = await readBody(req);
      return send(res, 200, await engine.testConnection(body));
    }
    case 'POST /api/read-raw': {
      const body = await readBody(req);
      try {
        const count = Math.min(Number(body.count) || 1, ['coil', 'discrete'].includes(body.area) ? 2000 : 125);
        const data = await engine.readRaw(body.connectionId, body.area, Number(body.address) || 0, count, body.unitId);
        return send(res, 200, { ok: true, data });
      } catch (e) {
        return send(res, 400, { error: e.message });
      }
    }
    case 'GET /api/stream': {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      });
      res.write('retry: 2000\n\n');
      res.write(`event: init\ndata: ${JSON.stringify({ values: engine.getValues(), status: engine.getStatus(), alarms: engine.getAlarms(), license: lic.state(), ha: hass ? hass.snapshot() : {}, hastatus: hass ? hass.status : { mode: 'off' } })}\n\n`);
      clients.add(res);
      req.on('close', () => clients.delete(res));
      return undefined;
    }
    default:
      return send(res, 404, { error: 'Unbekannter API-Pfad' });
  }
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname.startsWith('/api/')) return await handleApi(req, res, url);
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); return res.end(); }
    return serveStatic(req, res, url.pathname);
  } catch (e) {
    log.error(e);
    if (!res.headersSent) send(res, 500, { error: e.message });
    else res.end();
  }
});

async function main() {
  if (options.simulator) {
    simulator = new HeatingSimulator();
    try { await simulator.start(Number(process.env.SIM_PORT) || 5020); } catch (e) { log.error('Simulator-Start fehlgeschlagen:', e.message); simulator = null; }
  }
  engine.apply(project);
  if (hass) hass.start();
  updates.start();
  server.listen(PORT, () => log.info(`Plantboard ${VERSION} läuft auf Port ${PORT}`));
}

function shutdown() {
  log.info('Beende …');
  engine.stopAll();
  if (simulator) simulator.stop();
  if (ha) ha.stop();
  if (hass) hass.stop();
  server.close();
  setTimeout(() => process.exit(0), 300);
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

main();
