'use strict';
/**
 * Lizenzverwaltung: 30-Tage-Testphase, offline prüfbare Lizenzschlüssel (Ed25519),
 * Kauflizenz (unbefristet, exp = 0). Befristete Schlüssel (z. B. Beta) mit Kulanzzeit bleiben möglich.
 *
 * Schlüsselformat:  PB1.<payload base64url>.<signatur base64url>
 * Payload (JSON):   { v:1, p:'plantboard', lid, name, email, plan, iat, exp, inst? }
 *                    exp = 0 → Kauflizenz ohne Ablauf
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { EventEmitter } = require('events');
const P = require('./product');
const E = require('./edition');
const TRIAL_DAYS = E.beta ? E.trialDays : P.trialDays;
const log = require('./log');

const DAY = 864e5;
const fromB64url = (s) => Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64');

function parseKey(raw, publicKeyB64 = P.publicKey) {
  const key = String(raw || '').replace(/\s+/g, '');
  const m = key.match(/^PB1\.([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)$/);
  if (!m) throw new Error('Ungültiges Format – der Schlüssel beginnt mit „PB1.“');
  const pub = crypto.createPublicKey({ key: Buffer.from(publicKeyB64, 'base64'), format: 'der', type: 'spki' });
  if (!crypto.verify(null, Buffer.from(m[1]), pub, fromB64url(m[2]))) {
    throw new Error('Signatur ungültig – Schlüssel ist nicht echt oder beim Kopieren beschädigt');
  }
  let payload;
  try { payload = JSON.parse(fromB64url(m[1]).toString('utf8')); } catch (_) { throw new Error('Schlüssel beschädigt'); }
  if (payload.v !== 1 || payload.p !== P.productId) throw new Error('Schlüssel gehört zu einem anderen Produkt');
  return { ...payload, key };
}

function isSimulator(conn) {
  const simPort = Number(process.env.SIM_PORT) || 5020;
  return ['127.0.0.1', 'localhost', '::1'].includes(String(conn.host).trim()) && Number(conn.port) === simPort;
}

class LicenseManager extends EventEmitter {
  constructor(dataDir) {
    super();
    this.file = path.join(dataDir, 'license.json');
    this.data = {};
    try { this.data = JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch (_) { /* neu */ }
    if (!this.data.installId) this.data.installId = crypto.randomUUID();
    if (!this.data.trialStart) this.data.trialStart = Date.now();
    this.lic = null;
    if (this.data.key) {
      try { this.lic = parseKey(this.data.key); } catch (e) { log.warn(`Gespeicherter Lizenzschlüssel ungültig: ${e.message}`); }
    }
    this.save();
    this.lastStatus = this.state().status;
  }

  save() {
    try {
      fs.writeFileSync(`${this.file}.tmp`, JSON.stringify(this.data, null, 2));
      fs.renameSync(`${this.file}.tmp`, this.file);
    } catch (e) { log.error('license.json nicht schreibbar:', e.message); }
  }

  /**
   * Gleicht Installations-ID und Teststart mit dem Projekt ab (beide Orte müssen
   * gelöscht werden, um die Testphase zurückzusetzen). Gibt true zurück, wenn das Projekt geändert wurde.
   */
  attachProject(project) {
    const s = project.settings || (project.settings = {});
    let changed = false;
    const created = Number(s.created) || 0;
    if (created && created < this.data.trialStart) { this.data.trialStart = created; this.save(); }
    if (s.created !== this.data.trialStart) { s.created = this.data.trialStart; changed = true; }
    if (s.installId !== this.data.installId) { s.installId = this.data.installId; changed = true; }
    return changed;
  }

  state() {
    const now = Date.now();
    const graceMs = P.graceDays * DAY;
    const base = { installId: this.data.installId, buyUrl: P.buyUrl, trialDays: TRIAL_DAYS, beta: !!E.beta, feedbackUrl: E.feedbackUrl, graceDays: P.graceDays, onlineRefresh: !!P.licenseServer };
    const lic = this.lic && (!this.lic.inst || this.lic.inst === this.data.installId) ? this.lic : null;
    const license = lic ? { lid: lic.lid, name: lic.name, email: lic.email, plan: lic.plan, exp: lic.exp, iat: lic.iat } : null;
    if (lic && !lic.exp) {
      return { ...base, status: 'licensed', license, lifetime: true, until: null, daysLeft: null };
    }
    if (lic && now <= lic.exp) {
      return { ...base, status: 'licensed', license, until: lic.exp, daysLeft: Math.ceil((lic.exp - now) / DAY) };
    }
    if (lic && now <= lic.exp + graceMs) {
      return { ...base, status: 'grace', license, until: lic.exp + graceMs, daysLeft: Math.ceil((lic.exp + graceMs - now) / DAY) };
    }
    const trialEnd = this.data.trialStart + TRIAL_DAYS * DAY;
    if (now < trialEnd) {
      return { ...base, status: 'trial', license, until: trialEnd, daysLeft: Math.ceil((trialEnd - now) / DAY) };
    }
    return { ...base, status: 'expired', license, until: lic ? lic.exp + graceMs : trialEnd, daysLeft: 0 };
  }

  allowsConnection(conn) {
    return this.state().status !== 'expired' || isSimulator(conn);
  }

  activate(raw) {
    const lic = parseKey(raw);
    if (lic.inst && lic.inst !== this.data.installId) throw new Error('Dieser Schlüssel ist an eine andere Installation gebunden');
    if (lic.exp && lic.exp + P.graceDays * DAY < Date.now()) throw new Error(`Schlüssel ist am ${new Date(lic.exp).toLocaleDateString('de-DE')} abgelaufen`);
    this.lic = lic;
    this.data.key = lic.key;
    this.save();
    log.info(`Lizenz aktiviert: ${lic.name || lic.email} (${lic.plan}), ${lic.exp ? `gültig bis ${new Date(lic.exp).toISOString().slice(0, 10)}` : 'unbefristet'}`);
    this.check(true);
    return this.state();
  }

  remove() {
    this.lic = null;
    delete this.data.key;
    this.save();
    this.check(true);
    return this.state();
  }

  /** Statuswechsel erkennen (z. B. Testphase läuft ab) */
  check(force) {
    const st = this.state();
    if (force || st.status !== this.lastStatus) {
      this.lastStatus = st.status;
      this.emit('change', st);
    }
    return st;
  }

  /** Neuen Schlüssel (Verlängerung) vom Lizenzserver holen */
  async refresh() {
    if (!P.licenseServer || !this.lic || !this.lic.exp) return { ok: false, message: 'Kein Lizenzserver konfiguriert oder keine Lizenz' };
    const url = `${P.licenseServer.replace(/\/$/, '')}/refresh?lid=${encodeURIComponent(this.lic.lid)}&inst=${encodeURIComponent(this.data.installId)}`;
    try {
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), 10000);
      const r = await fetch(url, { signal: ctl.signal, headers: { Accept: 'application/json' } });
      clearTimeout(t);
      if (!r.ok) return { ok: false, message: `Lizenzserver: HTTP ${r.status}` };
      const j = await r.json();
      if (!j.key) return { ok: false, message: 'Kein Schlüssel erhalten' };
      const nl = parseKey(j.key);
      if (!nl.exp || nl.exp > this.lic.exp) {
        this.activate(j.key);
        return { ok: true, message: nl.exp ? `Lizenz verlängert bis ${new Date(nl.exp).toLocaleDateString('de-DE')}` : 'Lizenz unbefristet aktiviert' };
      }
      return { ok: true, message: 'Lizenz ist aktuell' };
    } catch (e) {
      return { ok: false, message: `Lizenzserver nicht erreichbar: ${e.message}` };
    }
  }
}

module.exports = { LicenseManager, parseKey, isSimulator };
