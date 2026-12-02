'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const log = require('./log');

const uid = (p = '') => p + crypto.randomBytes(5).toString('hex');

function emptyProject() {
  const pageId = uid('p_');
  return {
    version: 1,
    settings: { title: 'Prozessvisualisierung', startPage: pageId, allowControl: true },
    connections: [],
    tags: [],
    pages: [{ id: pageId, name: 'Übersicht', width: 1600, height: 900, background: '#1b2330', grid: 10, elements: [] }],
  };
}

const CONN_DEFAULTS = { name: 'Verbindung', host: '192.168.1.10', port: 502, unitId: 1, pollInterval: 1000, timeout: 2000, maxRegs: 120, interDelay: 0, enabled: true, oneBased: false, forceFc16: false, noBlockRead: false };
const TAG_DEFAULTS = {
  name: 'Variable', description: '', connectionId: '', area: 'holding', address: 0, unitId: '',
  dataType: 'uint16', wordOrder: 'ABCD', bitIndex: 0, length: 10, scale: 1, offset: 0, unit: '', decimals: 1,
  writable: false, min: '', max: '', alarmHigh: '', alarmLow: '', alarmOn: false, alarmInvert: false, alarmText: '',
  publishHa: false, enabled: true,
};

/** Bereinigt/vervollständigt ein Projekt (z.B. nach Import) */
function normalize(p) {
  const out = { ...emptyProject(), ...p };
  out.settings = { ...emptyProject().settings, ...(p.settings || {}) };
  out.connections = (p.connections || []).map((c) => ({ ...CONN_DEFAULTS, ...c, id: c.id || uid('c_') }));
  // Nur lesend: Schreibrecht wird grundsätzlich entfernt
  out.tags = (p.tags || []).map((t) => ({ ...TAG_DEFAULTS, ...t, writable: false, id: t.id || uid('t_') }));
  out.pages = (p.pages && p.pages.length ? p.pages : emptyProject().pages).map((pg) => ({
    width: 1600, height: 900, background: '#1b2330', grid: 10, ...pg, id: pg.id || uid('p_'), elements: pg.elements || [],
  }));
  if (!out.pages.find((pg) => pg.id === out.settings.startPage)) out.settings.startPage = out.pages[0].id;
  return out;
}

class Store {
  constructor(dir) {
    this.dir = dir;
    this.file = path.join(dir, 'project.json');
    fs.mkdirSync(dir, { recursive: true });
  }

  exists() { return fs.existsSync(this.file); }

  load() {
    try {
      return normalize(JSON.parse(fs.readFileSync(this.file, 'utf8')));
    } catch (e) {
      if (this.exists()) {
        log.error('project.json konnte nicht gelesen werden, Sicherung angelegt:', e.message);
        fs.copyFileSync(this.file, `${this.file}.defekt-${Date.now()}`);
      }
      return emptyProject();
    }
  }

  save(project) {
    const data = JSON.stringify(normalize(project), null, 2);
    // Sicherung der vorherigen Version
    if (this.exists()) {
      try { fs.copyFileSync(this.file, path.join(this.dir, 'project.backup.json')); } catch (_) { /* egal */ }
    }
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, data);
    fs.renameSync(tmp, this.file);
  }
}

module.exports = { Store, normalize, emptyProject, uid, TAG_DEFAULTS, CONN_DEFAULTS };
