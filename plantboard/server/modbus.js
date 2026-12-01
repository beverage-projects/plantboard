'use strict';
/**
 * Abhängigkeitsfreier Modbus-TCP-Client und -Server (für den Simulator).
 * Unterstützte Funktionscodes: 1, 2, 3, 4, 5, 6, 15, 16
 */
const net = require('net');
const { EventEmitter } = require('events');

const EXCEPTIONS = {
  1: 'Illegal Function',
  2: 'Illegal Data Address',
  3: 'Illegal Data Value',
  4: 'Slave Device Failure',
  5: 'Acknowledge',
  6: 'Slave Device Busy',
  8: 'Memory Parity Error',
  10: 'Gateway Path Unavailable',
  11: 'Gateway Target Device Failed to Respond',
};

class ModbusError extends Error {
  constructor(message, code) {
    super(message);
    this.modbusCode = code;
  }
}

class ModbusTcpClient extends EventEmitter {
  constructor({ host, port = 502, timeout = 2000 }) {
    super();
    this.host = host;
    this.port = port;
    this.timeout = timeout;
    this.tid = 0;
    this.pending = new Map();
    this.buf = Buffer.alloc(0);
    this.socket = null;
    this.connected = false;
  }

  connect() {
    if (this.connected) return Promise.resolve();
    return new Promise((resolve, reject) => {
      let settled = false;
      const s = net.createConnection({ host: this.host, port: this.port });
      this.socket = s;
      s.setNoDelay(true);
      s.setKeepAlive(true, 10000);
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        s.destroy();
        reject(new Error(`Verbindungs-Timeout zu ${this.host}:${this.port}`));
      }, this.timeout);
      s.once('connect', () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        this.connected = true;
        resolve();
      });
      s.on('data', (d) => this._onData(d));
      s.on('error', (err) => {
        clearTimeout(timer);
        if (!settled) {
          settled = true;
          reject(err);
        }
        this._failAll(err);
      });
      s.on('close', () => {
        this.connected = false;
        this._failAll(new Error('Verbindung geschlossen'));
        this.emit('close');
      });
    });
  }

  close() {
    this.connected = false;
    if (this.socket) {
      const sock = this.socket;
      sock.removeAllListeners('data');
      try { sock.end(); } catch (_) { /* egal */ }
      setTimeout(() => sock.destroy(), 1000).unref();
      this.socket = null;
    }
    this._failAll(new Error('Verbindung getrennt'));
  }

  _failAll(err) {
    for (const p of this.pending.values()) {
      clearTimeout(p.timer);
      p.reject(err);
    }
    this.pending.clear();
    this.buf = Buffer.alloc(0);
  }

  _onData(d) {
    this.buf = this.buf.length ? Buffer.concat([this.buf, d]) : d;
    while (this.buf.length >= 8) {
      const len = this.buf.readUInt16BE(4);
      const total = 6 + len;
      if (len < 2 || len > 260) { // ungültiger Frame -> Puffer verwerfen
        this.buf = Buffer.alloc(0);
        return;
      }
      if (this.buf.length < total) break;
      const frame = this.buf.subarray(0, total);
      this.buf = this.buf.subarray(total);
      const id = frame.readUInt16BE(0);
      const p = this.pending.get(id);
      if (!p) continue;
      this.pending.delete(id);
      clearTimeout(p.timer);
      const fc = frame[7];
      if (fc & 0x80) {
        const code = frame[8];
        p.reject(new ModbusError(`Modbus-Exception ${code}: ${EXCEPTIONS[code] || 'Unbekannt'}`, code));
      } else if (fc !== p.fc) {
        p.reject(new Error(`Unerwarteter Funktionscode ${fc}`));
      } else {
        p.resolve(Buffer.from(frame.subarray(7)));
      }
    }
  }

  _request(unitId, pdu) {
    if (!this.connected || !this.socket) return Promise.reject(new Error('Nicht verbunden'));
    this.tid = (this.tid + 1) & 0xffff;
    const id = this.tid;
    const head = Buffer.alloc(7);
    head.writeUInt16BE(id, 0);
    head.writeUInt16BE(0, 2);
    head.writeUInt16BE(pdu.length + 1, 4);
    head[6] = unitId & 0xff;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error('Timeout – keine Antwort vom Gerät'));
      }, this.timeout);
      this.pending.set(id, { resolve, reject, timer, fc: pdu[0] });
      this.socket.write(Buffer.concat([head, pdu]));
    });
  }

  async _readBits(fc, unitId, address, qty) {
    const pdu = Buffer.alloc(5);
    pdu[0] = fc;
    pdu.writeUInt16BE(address, 1);
    pdu.writeUInt16BE(qty, 3);
    const res = await this._request(unitId, pdu);
    const out = new Array(qty);
    for (let i = 0; i < qty; i++) out[i] = (res[2 + (i >> 3)] >> (i & 7)) & 1 ? true : false;
    return out;
  }

  async _readRegs(fc, unitId, address, qty) {
    const pdu = Buffer.alloc(5);
    pdu[0] = fc;
    pdu.writeUInt16BE(address, 1);
    pdu.writeUInt16BE(qty, 3);
    const res = await this._request(unitId, pdu);
    const bc = res[1];
    if (bc < qty * 2) throw new Error('Antwort zu kurz');
    const out = new Array(qty);
    for (let i = 0; i < qty; i++) out[i] = res.readUInt16BE(2 + i * 2);
    return out;
  }

  readCoils(unitId, address, qty) { return this._readBits(1, unitId, address, qty); }
  readDiscreteInputs(unitId, address, qty) { return this._readBits(2, unitId, address, qty); }
  readHoldingRegisters(unitId, address, qty) { return this._readRegs(3, unitId, address, qty); }
  readInputRegisters(unitId, address, qty) { return this._readRegs(4, unitId, address, qty); }

  async writeSingleCoil(unitId, address, value) {
    throw new Error('Plantboard ist nur lesend – Schreibbefehle (FC5/6/15/16) sind deaktiviert');
    const pdu = Buffer.alloc(5);
    pdu[0] = 5;
    pdu.writeUInt16BE(address, 1);
    pdu.writeUInt16BE(value ? 0xff00 : 0x0000, 3);
    await this._request(unitId, pdu);
  }

  async writeSingleRegister(unitId, address, value) {
    throw new Error('Plantboard ist nur lesend – Schreibbefehle (FC5/6/15/16) sind deaktiviert');
    const pdu = Buffer.alloc(5);
    pdu[0] = 6;
    pdu.writeUInt16BE(address, 1);
    pdu.writeUInt16BE(value & 0xffff, 3);
    await this._request(unitId, pdu);
  }

  async writeMultipleRegisters(unitId, address, values) {
    throw new Error('Plantboard ist nur lesend – Schreibbefehle (FC5/6/15/16) sind deaktiviert');
    const pdu = Buffer.alloc(6 + values.length * 2);
    pdu[0] = 16;
    pdu.writeUInt16BE(address, 1);
    pdu.writeUInt16BE(values.length, 3);
    pdu[5] = values.length * 2;
    values.forEach((v, i) => pdu.writeUInt16BE(v & 0xffff, 6 + i * 2));
    await this._request(unitId, pdu);
  }

  async writeMultipleCoils(unitId, address, values) {
    throw new Error('Plantboard ist nur lesend – Schreibbefehle (FC5/6/15/16) sind deaktiviert');
    const bytes = Math.ceil(values.length / 8);
    const pdu = Buffer.alloc(6 + bytes);
    pdu[0] = 15;
    pdu.writeUInt16BE(address, 1);
    pdu.writeUInt16BE(values.length, 3);
    pdu[5] = bytes;
    values.forEach((v, i) => { if (v) pdu[6 + (i >> 3)] |= 1 << (i & 7); });
    await this._request(unitId, pdu);
  }
}

/**
 * Einfacher Modbus-TCP-Server (für den eingebauten Simulator und Tests).
 */
class ModbusTcpServer extends EventEmitter {
  constructor({ size = 10000 } = {}) {
    super();
    this.coils = new Uint8Array(size);
    this.discrete = new Uint8Array(size);
    this.holding = new Uint16Array(size);
    this.input = new Uint16Array(size);
    this.size = size;
    this.server = net.createServer((sock) => this._onClient(sock));
  }

  listen(port, host = '0.0.0.0') {
    return new Promise((resolve, reject) => {
      this.server.once('error', reject);
      this.server.listen(port, host, () => resolve());
    });
  }

  close() { this.server.close(); }

  _onClient(sock) {
    let buf = Buffer.alloc(0);
    sock.on('error', () => {});
    sock.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      while (buf.length >= 8) {
        const len = buf.readUInt16BE(4);
        if (buf.length < 6 + len) break;
        const frame = buf.subarray(0, 6 + len);
        buf = buf.subarray(6 + len);
        const pdu = frame.subarray(7);
        let res;
        try { res = this._handle(pdu); } catch (e) { res = Buffer.from([pdu[0] | 0x80, e.code || 4]); }
        const head = Buffer.alloc(7);
        frame.copy(head, 0, 0, 4);
        head.writeUInt16BE(res.length + 1, 4);
        head[6] = frame[6];
        sock.write(Buffer.concat([head, res]));
      }
    });
  }

  _check(addr, qty) {
    if (addr + qty > this.size) { const e = new Error('addr'); e.code = 2; throw e; }
  }

  _handle(pdu) {
    const fc = pdu[0];
    const addr = pdu.readUInt16BE(1);
    switch (fc) {
      case 1: case 2: {
        const qty = pdu.readUInt16BE(3);
        this._check(addr, qty);
        const src = fc === 1 ? this.coils : this.discrete;
        const bytes = Math.ceil(qty / 8);
        const out = Buffer.alloc(2 + bytes);
        out[0] = fc; out[1] = bytes;
        for (let i = 0; i < qty; i++) if (src[addr + i]) out[2 + (i >> 3)] |= 1 << (i & 7);
        return out;
      }
      case 3: case 4: {
        const qty = pdu.readUInt16BE(3);
        if (qty < 1 || qty > 125) { const e = new Error('qty'); e.code = 3; throw e; }
        this._check(addr, qty);
        const src = fc === 3 ? this.holding : this.input;
        const out = Buffer.alloc(2 + qty * 2);
        out[0] = fc; out[1] = qty * 2;
        for (let i = 0; i < qty; i++) out.writeUInt16BE(src[addr + i], 2 + i * 2);
        return out;
      }
      case 5: {
        this._check(addr, 1);
        this.coils[addr] = pdu.readUInt16BE(3) === 0xff00 ? 1 : 0;
        this.emit('write', { area: 'coil', address: addr });
        return Buffer.from(pdu.subarray(0, 5));
      }
      case 6: {
        this._check(addr, 1);
        this.holding[addr] = pdu.readUInt16BE(3);
        this.emit('write', { area: 'holding', address: addr });
        return Buffer.from(pdu.subarray(0, 5));
      }
      case 15: {
        const qty = pdu.readUInt16BE(3);
        this._check(addr, qty);
        for (let i = 0; i < qty; i++) this.coils[addr + i] = (pdu[6 + (i >> 3)] >> (i & 7)) & 1;
        this.emit('write', { area: 'coil', address: addr });
        return Buffer.from(pdu.subarray(0, 5));
      }
      case 16: {
        const qty = pdu.readUInt16BE(3);
        this._check(addr, qty);
        for (let i = 0; i < qty; i++) this.holding[addr + i] = pdu.readUInt16BE(6 + i * 2);
        this.emit('write', { area: 'holding', address: addr });
        return Buffer.from(pdu.subarray(0, 5));
      }
      default: { const e = new Error('fc'); e.code = 1; throw e; }
    }
  }
}

module.exports = { ModbusTcpClient, ModbusTcpServer, ModbusError };
