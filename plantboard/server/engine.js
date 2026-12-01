'use strict';
/**
 * Kommunikations-Engine: pollt alle Verbindungen zyklisch, hält Prozesswerte,
 * Alarme und Kurzzeit-Historie. Nur lesend – es werden keine Schreibbefehle gesendet.
 */
const { EventEmitter } = require('events');
const { ModbusTcpClient } = require('./modbus');
const codec = require('./codec');
const log = require('./log');

const MAX_REGS = 120;
const MAX_BITS = 1960;
const GAP_REGS = 8;
const GAP_BITS = 64;
const HISTORY_INTERVAL = 2000; // ms
const HISTORY_POINTS = 3600;   // 2 h bei 2 s

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function readFn(client, area) {
  switch (area) {
    case 'coil': return client.readCoils.bind(client);
    case 'discrete': return client.readDiscreteInputs.bind(client);
    case 'holding': return client.readHoldingRegisters.bind(client);
    case 'input': return client.readInputRegisters.bind(client);
    default: throw new Error(`Unbekannter Bereich ${area}`);
  }
}

class ConnectionWorker {
  constructor(conn, engine) {
    this.conn = conn;
    this.engine = engine;
    this.tags = [];
    this.blocks = [];
    this.running = false;
    this.client = null;
    this.queue = Promise.resolve();
    this.wake = null;
    this.status = { state: 'stopped', error: null, lastPoll: null, cycleMs: null, okCount: 0, errCount: 0 };
  }

  setTags(tags) {
    this.tags = tags;
    this.blocks = buildBlocks(tags, this.conn);
  }

  unitOf(tag) {
    return tag.unitId !== '' && tag.unitId != null ? Number(tag.unitId) : Number(this.conn.unitId ?? 1);
  }

  addr(tag) {
    const a = Number(tag.address) || 0;
    return this.conn.oneBased ? Math.max(0, a - 1) : a;
  }

  /** Exklusiver Zugriff auf den Client (Polling + Schreiben serialisieren) */
  exclusive(fn) {
    const run = this.queue.then(fn, fn);
    this.queue = run.catch(() => {});
    return run;
  }

  async ensureClient() {
    if (this.client && this.client.connected) return this.client;
    if (this.client) this.client.close();
    this.client = new ModbusTcpClient({
      host: this.conn.host,
      port: Number(this.conn.port) || 502,
      timeout: Number(this.conn.timeout) || 2000,
    });
    this.status.state = 'connecting';
    this.engine.emitStatus();
    await this.client.connect();
    log.info(`Verbunden mit ${this.conn.name} (${this.conn.host}:${this.conn.port})`);
    return this.client;
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.loop();
  }

  stop() {
    this.running = false;
    if (this.wake) this.wake();
    if (this.client) this.client.close();
    this.client = null;
    this.status.state = 'stopped';
  }

  trigger() { if (this.wake) this.wake(); }

  async loop() {
    let backoff = 5000;
    while (this.running) {
      const t0 = Date.now();
      if (!this.tags.length) {
        // Ohne Variablen keine (ungenutzte) Verbindung offen halten
        if (this.client) { this.client.close(); this.client = null; }
        this.status.state = 'idle';
        this.status.error = 'Keine Variablen – es wird nicht verbunden';
        this.engine.emitStatus();
        await new Promise((resolve) => { const t = setTimeout(resolve, 2000); this.wake = () => { clearTimeout(t); resolve(); }; });
        this.wake = null;
        continue;
      }
      try {
        await this.exclusive(async () => {
          await this.ensureClient();
          try {
            await this.pollOnce();
          } finally {
            if (this.forceReconnect && this.client) { this.client.close(); this.client = null; }
            this.forceReconnect = false;
          }
        });
        this.status.state = 'ok';
        this.status.error = null;
        this.status.lastPoll = Date.now();
        this.status.cycleMs = Date.now() - t0;
        this.status.okCount++;
        this.silentCycles = 0;
        backoff = 5000;
      } catch (e) {
        this.status.errCount++;
        if (this.status.error !== e.message) log.warn(`[${this.conn.name}] ${e.message}`);
        this.status.state = 'error';
        this.status.error = e.message;
        // Verbindung nur trennen, wenn sie wirklich weg ist. Antwortet das Gerät bloß nicht,
        // bleibt die TCP-Verbindung bestehen – ständiges Neuverbinden bringt viele Regler zum Hängen.
        if (this.client && !this.client.connected) { this.client.close(); this.client = null; }
        this.engine.setBad(this.tags, e.message);
      }
      this.engine.emitStatus();
      if (!this.running) break;
      const interval = Math.max(100, Number(this.conn.pollInterval) || 1000);
      const wait = this.status.state === 'error' ? Math.max(interval, backoff) : Math.max(20, interval - (Date.now() - t0));
      if (this.status.state === 'error') backoff = Math.min(backoff * 2, 60000);
      await new Promise((resolve) => {
        const t = setTimeout(resolve, wait);
        this.wake = () => { clearTimeout(t); resolve(); };
      });
      this.wake = null;
    }
  }

  async pollOnce() {
    const client = this.client;
    const now = Date.now();
    const updates = [];
    const Q = this.engine.quarantine;
    this.suspects = this.suspects || new Set();
    let ok = 0;
    let silent = 0;
    const softTimeout = (e) => e.modbusCode == null && /Timeout/i.test(e.message) && client.connected;
    const pause = async () => { const d = Number(this.conn.interDelay) || 0; if (d > 0) await sleep(d); };
    const SKIP = 'Übersprungen – Gerät hat auf dieses Register nicht geantwortet';
    // verdächtige Register ans Ende, damit zuerst geprüft wird, ob das Gerät überhaupt antwortet
    const blocks = [...this.blocks].sort((a, b) => Number(a.tags.some((t) => this.suspects.has(t.id))) - Number(b.tags.some((t) => this.suspects.has(t.id))));

    /** Ein einzelnes Register hat nicht geantwortet. true = Zyklus abbrechen */
    const noAnswer = (tag, e) => {
      if (ok > 0) {
        // Gerät antwortet sonst – dieses Register ist das Problem: dauerhaft überspringen
        Q.set(tag.id, { name: tag.name, connectionId: this.conn.id, since: Date.now(), reason: e.message });
        this.suspects.delete(tag.id);
        log.warn(`[${this.conn.name}] „${tag.name}“ (${tag.area} ${tag.address}) antwortet nicht – wird ab jetzt übersprungen`);
        this.engine.emit('quarantine');
        updates.push([tag, null, SKIP]);
        this.forceReconnect = true; // manche Geräte bedienen die Verbindung danach nicht mehr
        return true;
      }
      this.suspects.add(tag.id);
      silent++;
      updates.push([tag, null, e.message]);
      return silent >= 2;
    };

    outer:
    for (const block of blocks) {
      const read = readFn(client, block.area);
      const live = block.tags.filter((t) => !Q.has(t.id));
      for (const t of block.tags) if (Q.has(t.id)) updates.push([t, null, SKIP]);
      if (!live.length) continue;
      if (!block.split && live.length === block.tags.length) {
        try {
          await pause();
          const data = await read(block.unit, block.start, block.count);
          ok++;
          for (const tag of block.tags) updates.push([tag, decodeFrom(tag, data, this.addr(tag) - block.start), null]);
          continue;
        } catch (e) {
          const soft = softTimeout(e);
          if (e.modbusCode == null && !soft) throw e; // Verbindung weg -> neu verbinden
          if (block.tags.length === 1) {
            if (e.modbusCode != null) { updates.push([block.tags[0], null, e.message]); continue; }
            if (noAnswer(block.tags[0], e)) break outer;
            continue;
          }
          block.split = true; // Block zu groß oder mit Lücken -> einzeln lesen
          log.info(`[${this.conn.name}] ${block.area}@${block.start} (${block.count} Reg.) wird einzeln gelesen: ${e.message}`);
          if (soft) { this.forceReconnect = true; break outer; }
        }
      }
      for (const tag of live) {
        try {
          await pause();
          const data = await read(block.unit, this.addr(tag), codec.tagSize(tag));
          ok++;
          this.suspects.delete(tag.id);
          updates.push([tag, decodeFrom(tag, data, 0), null]);
        } catch (e) {
          const soft = softTimeout(e);
          if (e.modbusCode == null && !soft) throw e;
          if (e.modbusCode != null) { updates.push([tag, null, e.message]); continue; }
          if (noAnswer(tag, e)) break outer;
        }
      }
    }
    this.engine.applyUpdates(updates, now);
    const errs = updates.filter((u) => u[2] && u[2] !== SKIP);
    this.status.tagErrors = errs.length;
    this.status.tagError = errs.length ? `${errs[0][0].name}: ${errs[0][2]}` : null;
    if (!ok && silent) {
      this.forceReconnect = true;
      throw new Error('Gerät antwortet nicht auf Leseanfragen (Timeout) – Unit-ID, Registertyp (Input/Holding) und Adressen prüfen');
    }
  }

  async write(tag, value) {
    throw new Error('Plantboard ist nur lesend – Schreiben ist deaktiviert');
    return this.exclusive(async () => {
      const client = await this.ensureClient();
      const unit = this.unitOf(tag);
      const addr = this.addr(tag);
      if (tag.area === 'coil') {
        await client.writeSingleCoil(unit, addr, codec.toBool(value));
      } else if (tag.area === 'holding') {
        if (tag.dataType === 'bool') {
          // Bit im Register: Read-Modify-Write
          const [cur] = await client.readHoldingRegisters(unit, addr, 1);
          const bit = Number(tag.bitIndex) || 0;
          const nv = codec.toBool(value) ? (cur | (1 << bit)) : (cur & ~(1 << bit));
          await client.writeSingleRegister(unit, addr, nv & 0xffff);
        } else {
          const regs = codec.encode(tag, value);
          if (regs.length === 1 && !this.conn.forceFc16) await client.writeSingleRegister(unit, addr, regs[0]);
          else await client.writeMultipleRegisters(unit, addr, regs);
        }
      } else {
        throw new Error('Dieser Bereich ist nur lesbar (Discrete Input / Input Register)');
      }
    }).then(() => this.trigger());
  }

  async readRaw(area, address, count, unitId) {
    return this.exclusive(async () => {
      const client = await this.ensureClient();
      const unit = unitId !== '' && unitId != null ? Number(unitId) : Number(this.conn.unitId ?? 1);
      return readFn(client, area)(unit, Number(address), Number(count));
    });
  }
}

function decodeFrom(tag, data, off) {
  if (codec.isBitArea(tag.area)) return data[off] === true;
  const regs = data.slice(off, off + codec.tagSize(tag));
  const raw = codec.decodeRaw(tag, regs);
  return tag.dataType === 'bool' ? raw : codec.scale(tag, raw);
}

function buildBlocks(tags, conn) {
  const unitOf = (t) => (t.unitId !== '' && t.unitId != null ? Number(t.unitId) : Number(conn.unitId ?? 1));
  const addrOf = (t) => { const a = Number(t.address) || 0; return conn.oneBased ? Math.max(0, a - 1) : a; };
  const sorted = [...tags].sort((a, b) => {
    const ka = `${unitOf(a)}|${a.area}`;
    const kb = `${unitOf(b)}|${b.area}`;
    if (ka !== kb) return ka < kb ? -1 : 1;
    return addrOf(a) - addrOf(b);
  });
  const blocks = [];
  let cur = null;
  for (const t of sorted) {
    const unit = unitOf(t);
    const start = addrOf(t);
    const end = start + codec.tagSize(t) - 1;
    const bits = codec.isBitArea(t.area);
    const maxRegs = Math.min(125, Math.max(1, Number(conn.maxRegs) || MAX_REGS));
    const max = bits ? Math.min(MAX_BITS, maxRegs * 16) : maxRegs;
    const gap = bits ? GAP_BITS : GAP_REGS;
    if (conn.noBlockRead !== true && cur && cur.unit === unit && cur.area === t.area
      && start - (cur.start + cur.count) <= gap && Math.max(end, cur.start + cur.count - 1) - cur.start + 1 <= max) {
      cur.count = Math.max(cur.count, end - cur.start + 1);
      cur.tags.push(t);
    } else {
      cur = { unit, area: t.area, start, count: end - start + 1, tags: [t], split: false };
      blocks.push(cur);
    }
  }
  return blocks;
}

class Engine extends EventEmitter {
  constructor() {
    super();
    this.workers = new Map();
    this.tags = new Map();
    this.values = new Map();      // tagId -> {v, q, ts, err}
    this.history = new Map();     // tagId -> {t:[], v:[], last}
    this.alarms = new Map();      // key -> alarm
    this.alarmLog = [];
    this.pendingChanges = {};
    this.flushTimer = null;
    this.statusTimer = null;
    this.quarantine = new Map();  // tagId -> {name, connectionId, since, reason}: Register ohne Antwort
    this.allow = () => true;      // Lizenzprüfung je Verbindung
    this.lockedReason = 'Lizenz erforderlich';
    this.project = null;
  }

  reapply() { if (this.project) this.apply(this.project); }

  apply(project) {
    this.project = project;
    const old = this.workers;
    this.workers = new Map();
    this.tags = new Map((project.tags || []).map((t) => [t.id, t]));
    for (const id of this.values.keys()) if (!this.tags.has(id)) this.values.delete(id);
    for (const id of this.history.keys()) if (!this.tags.has(id)) this.history.delete(id);
    for (const [k, a] of this.alarms) if (!this.tags.has(a.tagId)) this.alarms.delete(k);
    for (const id of this.quarantine.keys()) if (!this.tags.has(id)) this.quarantine.delete(id);
    for (const conn of project.connections || []) {
      const tags = (project.tags || []).filter((t) => t.connectionId === conn.id && t.enabled !== false);
      const allowed = this.allow(conn);
      // Nur Änderungen an den Verbindungsparametern erfordern einen Neuaufbau der TCP-Verbindung
      const sig = JSON.stringify([conn.host, conn.port, conn.unitId, conn.timeout, conn.oneBased, conn.noBlockRead, conn.maxRegs, conn.enabled, allowed]);
      let w = old.get(conn.id);
      if (w && w.sig === sig) {
        // Verbindung behalten, Variablen/Leseblöcke aktualisieren
        old.delete(conn.id);
        w.conn = conn;
        w.setTags(tags);
        w.trigger();
      } else {
        const prev = w;
        w = new ConnectionWorker(conn, this);
        w.sig = sig;
        w.setTags(tags);
        // Bestehende TCP-Verbindung übernehmen, wenn IP und Port gleich bleiben
        // (manche Regler vertragen keine häufigen Neuverbindungen)
        if (prev && prev.client && prev.client.connected && allowed && conn.enabled !== false
          && String(prev.conn.host).trim() === String(conn.host).trim() && Number(prev.conn.port) === Number(conn.port)) {
          w.client = prev.client;
          w.client.timeout = Number(conn.timeout) || 2000;
          prev.client = null;
          log.info(`[${conn.name}] Verbindung wird weiterverwendet`);
        }
        if (!allowed) {
          w.status.state = 'locked';
          w.status.error = this.lockedReason;
          this.setBad(tags, this.lockedReason);
        } else if (conn.enabled !== false) w.start();
        else w.status.state = 'disabled';
      }
      this.workers.set(conn.id, w);
    }
    for (const w of old.values()) w.stop();
    this.emitStatus();
  }

  stopAll() { for (const w of this.workers.values()) w.stop(); }

  applyUpdates(updates, ts) {
    for (const [tag, v, err] of updates) {
      if (this.tags.get(tag.id) !== tag) continue; // veralteter Worker nach Projektänderung
      const prev = this.values.get(tag.id);
      const q = err ? 'bad' : 'good';
      if (!prev || prev.v !== v || prev.q !== q) {
        const nv = { v: err ? (prev ? prev.v : null) : v, q, ts, err: err || undefined };
        this.values.set(tag.id, nv);
        this.pendingChanges[tag.id] = nv;
        this.emit('change', tag, nv);
      } else {
        prev.ts = ts;
      }
      if (!err) {
        this.recordHistory(tag, v, ts);
        this.evalAlarm(tag, v, ts);
      }
    }
    this.scheduleFlush();
  }

  setBad(tags, err) {
    const ts = Date.now();
    for (const tag of tags) {
      const prev = this.values.get(tag.id);
      if (prev && prev.q === 'bad') continue;
      const nv = { v: prev ? prev.v : null, q: 'bad', ts, err };
      this.values.set(tag.id, nv);
      this.pendingChanges[tag.id] = nv;
    }
    this.scheduleFlush();
  }

  scheduleFlush() {
    if (this.flushTimer) return;
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null;
      const ch = this.pendingChanges;
      this.pendingChanges = {};
      if (Object.keys(ch).length) this.emit('values', ch);
    }, 50);
  }

  emitStatus() {
    if (this.statusTimer) return;
    this.statusTimer = setTimeout(() => {
      this.statusTimer = null;
      this.emit('status', this.getStatus());
    }, 100);
  }

  recordHistory(tag, v, ts) {
    if (typeof v !== 'number' && typeof v !== 'boolean') return;
    let h = this.history.get(tag.id);
    if (!h) { h = { t: [], v: [], last: 0 }; this.history.set(tag.id, h); }
    if (ts - h.last < HISTORY_INTERVAL) return;
    h.last = ts;
    h.t.push(ts);
    h.v.push(typeof v === 'boolean' ? (v ? 1 : 0) : v);
    if (h.t.length > HISTORY_POINTS) { h.t.shift(); h.v.shift(); }
  }

  getHistory(ids, sinceMs) {
    const out = {};
    for (const id of ids) {
      const h = this.history.get(id);
      if (!h) { out[id] = []; continue; }
      const arr = [];
      for (let i = 0; i < h.t.length; i++) if (!sinceMs || h.t[i] >= sinceMs) arr.push([h.t[i], h.v[i]]);
      out[id] = arr;
    }
    return out;
  }

  evalAlarm(tag, v, ts) {
    const checks = [];
    if (tag.alarmOn && typeof v === 'boolean') {
      checks.push(['on', tag.alarmInvert ? !v : v, tag.alarmText || `${tag.name}: Störung`]);
    }
    if (typeof v === 'number') {
      if (tag.alarmHigh !== '' && tag.alarmHigh != null && isFinite(Number(tag.alarmHigh))) {
        checks.push(['hi', v > Number(tag.alarmHigh), `${tag.name}: Grenzwert überschritten (> ${tag.alarmHigh} ${tag.unit || ''})`.trim()]);
      }
      if (tag.alarmLow !== '' && tag.alarmLow != null && isFinite(Number(tag.alarmLow))) {
        checks.push(['lo', v < Number(tag.alarmLow), `${tag.name}: Grenzwert unterschritten (< ${tag.alarmLow} ${tag.unit || ''})`.trim()]);
      }
    }
    let changed = false;
    for (const [kind, active, text] of checks) {
      const key = `${tag.id}:${kind}`;
      const cur = this.alarms.get(key);
      if (active && !cur) {
        const a = { key, tagId: tag.id, kind, text, since: ts, acked: false, active: true, prio: tag.alarmPrio || 'alarm' };
        this.alarms.set(key, a);
        this.logAlarm('kommt', a, ts);
        changed = true;
      } else if (!active && cur && cur.active) {
        cur.active = false;
        this.logAlarm('geht', cur, ts);
        if (cur.acked) this.alarms.delete(key);
        changed = true;
      }
    }
    if (changed) this.emit('alarms', this.getAlarms());
  }

  logAlarm(event, a, ts) {
    this.alarmLog.unshift({ ts, event, text: a.text, tagId: a.tagId, kind: a.kind });
    if (this.alarmLog.length > 500) this.alarmLog.length = 500;
  }

  ackAlarm(key) {
    const list = key ? [this.alarms.get(key)].filter(Boolean) : [...this.alarms.values()];
    for (const a of list) {
      if (!a.acked) { a.acked = true; this.logAlarm('quittiert', a, Date.now()); }
      if (!a.active) this.alarms.delete(a.key);
    }
    this.emit('alarms', this.getAlarms());
  }

  getAlarms() {
    return { active: [...this.alarms.values()].sort((a, b) => b.since - a.since), log: this.alarmLog.slice(0, 200) };
  }

  getValues() {
    const out = {};
    for (const [id, v] of this.values) out[id] = v;
    return out;
  }

  resetQuarantine(connectionId) {
    for (const [id, q] of this.quarantine) if (!connectionId || q.connectionId === connectionId) this.quarantine.delete(id);
    this.emit('quarantine');
    this.emitStatus();
  }

  getStatus() {
    const conns = {};
    for (const [id, w] of this.workers) {
      const skipped = [...this.quarantine.values()].filter((q) => q.connectionId === id).map((q) => q.name);
      conns[id] = { ...w.status, blocks: w.blocks.length, tags: w.tags.length, skipped };
    }
    return { connections: conns, time: Date.now() };
  }

  async write(tagId, value) {
    throw new Error('Plantboard ist nur lesend – Schreiben ist deaktiviert');
    const tag = this.tags.get(tagId);
    if (!tag) throw new Error('Variable nicht gefunden');
    if (!tag.writable) throw new Error(`Variable "${tag.name}" ist nicht beschreibbar`);
    if (tag.dataType !== 'bool' && !codec.isBitArea(tag.area) && tag.dataType !== 'string') {
      const n = Number(value);
      if (!isFinite(n)) throw new Error('Ungültiger Zahlenwert');
      if (tag.min !== '' && tag.min != null && n < Number(tag.min)) throw new Error(`Wert unter Minimum (${tag.min})`);
      if (tag.max !== '' && tag.max != null && n > Number(tag.max)) throw new Error(`Wert über Maximum (${tag.max})`);
    }
    const w = this.workers.get(tag.connectionId);
    if (!w) throw new Error('Verbindung nicht gefunden');
    if (w.status.state === 'locked') throw new Error(this.lockedReason);
    log.info(`Schreibe ${tag.name} = ${value}`);
    await w.write(tag, value);
  }

  /** Verbindungstest – nutzt eine bestehende Verbindung, statt eine zweite zu öffnen */
  async testConnection(p) {
    // Probe: erste aktive Variable dieser Verbindung
    let probe = null;
    const conn = p.id ? { ...p } : p;
    const tags = [...this.tags.values()].filter((t) => t.connectionId === p.id && t.enabled !== false)
      .sort((a, b) => (Number(a.address) || 0) - (Number(b.address) || 0));
    if (tags.length) {
      const t = tags[0];
      const a = Number(t.address) || 0;
      probe = { name: t.name, area: t.area, address: conn.oneBased ? Math.max(0, a - 1) : a, count: codec.tagSize(t),
        unit: t.unitId !== '' && t.unitId != null ? Number(t.unitId) : Number(conn.unitId ?? 1) };
    }
    const w = [...this.workers.values()].find((x) => x.client && x.client.connected
      && String(x.conn.host).trim() === String(p.host).trim() && Number(x.conn.port) === Number(p.port || 502));
    if (!w) return testConnection({ ...p, probe });
    if (!probe) return { ok: true, message: 'Verbindung besteht bereits.' };
    try {
      await w.readRaw(probe.area, probe.address, probe.count, probe.unit);
      return { ok: true, message: `Verbindung besteht – „${probe.name}“ erfolgreich gelesen.` };
    } catch (e) {
      return { ok: e.modbusCode != null, message: `Verbindung besteht, aber „${probe.name}“: ${e.message}` };
    }
  }

  async readRaw(connId, area, address, count, unitId) {
    const w = this.workers.get(connId);
    if (!w) throw new Error('Verbindung nicht gefunden');
    if (w.status.state === 'locked') throw new Error(this.lockedReason);
    return w.readRaw(area, address, count, unitId);
  }
}

/** Einmaliger Verbindungstest ohne laufende Worker */
/**
 * Einmaliger Verbindungstest. Fragt nur ein Register ab, das als Variable angelegt ist (probe),
 * sonst wird nur die TCP-Verbindung geprüft – manche Geräte hängen sich bei unbekannten Registern auf.
 */
async function testConnection({ host, port, unitId, timeout, probe }) {
  const c = new ModbusTcpClient({ host, port: Number(port) || 502, timeout: Number(timeout) || 2000 });
  const t0 = Date.now();
  try {
    await c.connect();
    const tConnect = Date.now() - t0;
    if (!probe) return { ok: true, message: `TCP-Verbindung OK (${tConnect} ms). Zum Prüfen der Modbus-Antwort zuerst eine Variable anlegen.` };
    try {
      await readFn(c, probe.area)(probe.unit ?? Number(unitId ?? 1), probe.address, probe.count);
      return { ok: true, message: `TCP-Verbindung OK (${tConnect} ms). „${probe.name}“ erfolgreich gelesen.` };
    } catch (e) {
      return { ok: e.modbusCode != null, message: `TCP-Verbindung OK, aber „${probe.name}“: ${e.message}` };
    }
  } catch (e) {
    return { ok: false, message: e.message };
  } finally {
    c.close();
  }
}

module.exports = { Engine, testConnection, buildBlocks, sleep };
