'use strict';
/**
 * Veröffentlicht ausgewählte Variablen als Entitäten in Home Assistant
 * (sensor.<prefix>_<name> bzw. binary_sensor.<prefix>_<name>) über die Supervisor-API.
 */
const http = require('http');
const log = require('./log');

function slug(s) {
  return String(s).toLowerCase()
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'tag';
}

class HaPublisher {
  constructor({ token, prefix = 'plantboard' }) {
    this.token = token;
    this.prefix = slug(prefix);
    this.dirty = new Map();
    this.timer = setInterval(() => this.flush(), 1000);
    this.failures = 0;
  }

  queue(tag, value) {
    if (!tag.publishHa) return;
    this.dirty.set(tag.id, { tag, value });
  }

  flush() {
    if (!this.dirty.size) return;
    const items = [...this.dirty.values()];
    this.dirty.clear();
    for (const { tag, value } of items) this.send(tag, value);
  }

  send(tag, val) {
    const isBool = typeof val.v === 'boolean';
    const entity = `${isBool ? 'binary_sensor' : 'sensor'}.${this.prefix}_${slug(tag.name)}`;
    const attributes = { friendly_name: tag.description || tag.name, source: 'Plantboard' };
    if (!isBool && tag.unit) attributes.unit_of_measurement = tag.unit;
    if (!isBool && typeof val.v === 'number') attributes.state_class = 'measurement';
    let state;
    if (val.q !== 'good' || val.v == null) state = 'unavailable';
    else if (isBool) state = val.v ? 'on' : 'off';
    else state = typeof val.v === 'number' ? Number(val.v.toFixed(Math.max(0, Number(tag.decimals) || 0))) : String(val.v);
    const body = JSON.stringify({ state, attributes });
    const req = http.request({
      host: 'supervisor', path: `/core/api/states/${entity}`, method: 'POST',
      headers: { Authorization: `Bearer ${this.token}`, 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) },
      timeout: 5000,
    }, (res) => {
      res.resume();
      if (res.statusCode >= 300) {
        if (this.failures++ < 5) log.warn(`HA-API ${entity}: HTTP ${res.statusCode}`);
      } else this.failures = 0;
    });
    req.on('error', (e) => { if (this.failures++ < 5) log.warn(`HA-API nicht erreichbar: ${e.message}`); });
    req.on('timeout', () => req.destroy());
    req.end(body);
  }

  stop() { clearInterval(this.timer); }
}

module.exports = { HaPublisher, slug };
