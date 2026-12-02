'use strict';
/**
 * Verbindung zu Home Assistant: liest Zustände (live per WebSocket, sonst Polling)
 * und ruft Dienste auf. Innerhalb von Home Assistant über die Supervisor-API
 * (SUPERVISOR_TOKEN), zum Testen außerhalb über HASS_URL + HASS_TOKEN.
 *
 * Bedienung erfolgt ausschließlich über normale Home-Assistant-Dienste – welche Aktionen
 * erlaubt sind, legt ACTIONS fest; die Prüfung, ob eine Entität im Projekt freigegeben ist,
 * macht server.js.
 */
const { EventEmitter } = require('events');
const log = require('./log');

const KEEP_ATTR = ['friendly_name', 'unit_of_measurement', 'device_class', 'brightness', 'current_position', 'current_tilt_position',
  'supported_features', 'temperature', 'current_temperature', 'hvac_action', 'icon', 'percentage', 'state_class'];

/** Erlaubte Aktionen: Aktion -> [Domänen] und Dienstaufruf */
const ACTIONS = {
  toggle: { domains: ['light', 'switch', 'input_boolean', 'fan'], svc: (d) => [d, 'toggle', {}] },
  on: { domains: ['light', 'switch', 'input_boolean', 'fan'], svc: (d) => [d, 'turn_on', {}] },
  off: { domains: ['light', 'switch', 'input_boolean', 'fan'], svc: (d) => [d, 'turn_off', {}] },
  brightness: {
    domains: ['light'],
    svc: (d, v) => (Number(v) > 0 ? ['light', 'turn_on', { brightness_pct: Math.round(Math.min(100, Math.max(1, Number(v)))) }] : ['light', 'turn_off', {}]),
  },
  open: { domains: ['cover'], svc: () => ['cover', 'open_cover', {}] },
  close: { domains: ['cover'], svc: () => ['cover', 'close_cover', {}] },
  stop: { domains: ['cover'], svc: () => ['cover', 'stop_cover', {}] },
  position: { domains: ['cover'], svc: (d, v) => ['cover', 'set_cover_position', { position: Math.round(Math.min(100, Math.max(0, Number(v) || 0))) }] },
};

function compact(st) {
  const a = {};
  for (const k of KEEP_ATTR) if (st.attributes && st.attributes[k] !== undefined) a[k] = st.attributes[k];
  return { s: st.state, a, t: st.last_changed };
}

class HassClient extends EventEmitter {
  constructor({ url, wsUrl, token }) {
    super();
    this.url = url.replace(/\/$/, '');
    this.wsUrl = wsUrl;
    this.token = token;
    this.states = new Map();
    this.status = { mode: 'connecting', error: '' };
    this.msgId = 1;
    this.stopped = false;
  }

  async start() {
    try { await this.refreshAll(); } catch (e) { this.setStatus('error', e.message); }
    this.connectWs();
  }

  stop() {
    this.stopped = true;
    clearInterval(this.pollTimer);
    clearTimeout(this.reconnectTimer);
    try { this.ws?.close(); } catch { /* egal */ }
  }

  setStatus(mode, error = '') {
    if (this.status.mode === mode && this.status.error === error) return;
    this.status = { mode, error };
    if (mode === 'error') log.warn(`Home Assistant: ${error}`);
    this.emit('status', this.status);
  }

  async rest(method, path, body) {
    const r = await fetch(`${this.url}/api${path}`, {
      method,
      headers: { Authorization: `Bearer ${this.token}`, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) throw new Error(`HTTP ${r.status} bei ${path}`);
    const txt = await r.text();
    return txt ? JSON.parse(txt) : null;
  }

  async refreshAll() {
    const list = await this.rest('GET', '/states');
    const changes = {};
    const seen = new Set();
    for (const st of list) {
      seen.add(st.entity_id);
      const c = compact(st);
      const old = this.states.get(st.entity_id);
      if (!old || old.s !== c.s || JSON.stringify(old.a) !== JSON.stringify(c.a)) { this.states.set(st.entity_id, c); changes[st.entity_id] = c; }
    }
    for (const id of [...this.states.keys()]) if (!seen.has(id)) { this.states.delete(id); changes[id] = null; }
    if (Object.keys(changes).length) this.emit('changes', changes);
    if (this.status.mode !== 'ws') this.setStatus('poll');
  }

  async refreshOne(id) {
    try {
      const st = await this.rest('GET', `/states/${encodeURIComponent(id)}`);
      const c = compact(st);
      this.states.set(id, c);
      this.emit('changes', { [id]: c });
    } catch { /* nächster Zyklus */ }
  }

  startPolling() {
    if (this.pollTimer || this.stopped) return;
    this.pollTimer = setInterval(() => this.refreshAll().catch((e) => this.setStatus('error', e.message)), 3000);
  }

  stopPolling() { clearInterval(this.pollTimer); this.pollTimer = null; }

  connectWs() {
    if (this.stopped) return;
    if (typeof WebSocket !== 'function' || !this.wsUrl) { this.startPolling(); return; }
    let ws;
    try { ws = new WebSocket(this.wsUrl); } catch (e) { log.warn(`HA-WebSocket: ${e.message}`); this.startPolling(); return; }
    this.ws = ws;
    let authed = false;
    const retry = () => {
      if (this.stopped) return;
      this.startPolling();
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = setTimeout(() => this.connectWs(), 15000);
    };
    ws.onmessage = (ev) => {
      let m;
      try { m = JSON.parse(typeof ev.data === 'string' ? ev.data : Buffer.from(ev.data).toString()); } catch { return; }
      if (m.type === 'auth_required') ws.send(JSON.stringify({ type: 'auth', access_token: this.token }));
      else if (m.type === 'auth_ok') {
        authed = true;
        ws.send(JSON.stringify({ id: this.msgId++, type: 'subscribe_events', event_type: 'state_changed' }));
        this.stopPolling();
        this.setStatus('ws');
        this.refreshAll().catch(() => {});
      } else if (m.type === 'auth_invalid') { this.setStatus('error', 'Anmeldung an Home Assistant abgelehnt'); ws.close(); }
      else if (m.type === 'event' && m.event?.event_type === 'state_changed') {
        const { entity_id: id, new_state: ns } = m.event.data || {};
        if (!id) return;
        if (!ns) { this.states.delete(id); this.emit('changes', { [id]: null }); return; }
        const c = compact(ns);
        this.states.set(id, c);
        this.emit('changes', { [id]: c });
      }
    };
    ws.onerror = () => {};
    ws.onclose = () => {
      if (this.stopped) return;
      if (authed) log.warn('HA-WebSocket getrennt – Polling bis zur Wiederverbindung');
      this.setStatus(this.states.size ? 'poll' : 'error', this.states.size ? '' : 'Home Assistant nicht erreichbar');
      retry();
    };
  }

  entities() {
    return [...this.states.entries()].map(([id, c]) => ({
      id, domain: id.split('.')[0], name: c.a.friendly_name || id, state: c.s, unit: c.a.unit_of_measurement || '', dc: c.a.device_class || '',
    })).sort((a, b) => a.id.localeCompare(b.id));
  }

  snapshot() { return Object.fromEntries(this.states); }

  /** Führt eine erlaubte Aktion aus. Wirft bei unbekannter Aktion oder falscher Domäne. */
  async act(entityId, action, value) {
    const def = ACTIONS[action];
    const domain = String(entityId).split('.')[0];
    if (!def || !def.domains.includes(domain)) throw new Error(`Aktion „${action}“ ist für ${domain} nicht erlaubt`);
    const [d, svc, data] = def.svc(domain, value);
    await this.rest('POST', `/services/${d}/${svc}`, { entity_id: entityId, ...data });
    if (this.status.mode !== 'ws') { setTimeout(() => this.refreshOne(entityId), 400); setTimeout(() => this.refreshOne(entityId), 1500); }
    return { domain: d, service: svc };
  }
}

/** Verbindungsdaten: in Home Assistant über den Supervisor, sonst über Umgebungsvariablen */
function hassConfig() {
  if (process.env.HASS_URL && process.env.HASS_TOKEN) {
    const url = process.env.HASS_URL.replace(/\/$/, '');
    return { url, wsUrl: process.env.HASS_WS_URL || `${url.replace(/^http/, 'ws')}/api/websocket`, token: process.env.HASS_TOKEN };
  }
  if (process.env.SUPERVISOR_TOKEN) return { url: 'http://supervisor/core', wsUrl: 'ws://supervisor/core/websocket', token: process.env.SUPERVISOR_TOKEN };
  return null;
}

module.exports = { HassClient, hassConfig, ACTIONS };
