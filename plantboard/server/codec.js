'use strict';
/**
 * Umrechnung Modbus-Register <-> Prozesswert (Datentyp, Byte-/Wortreihenfolge, Skalierung).
 */

const REG_COUNT = {
  bool: 1, int16: 1, uint16: 1, int32: 2, uint32: 2, float32: 2, int64: 4, uint64: 4, float64: 4,
};

const BIT_AREAS = new Set(['coil', 'discrete']);

function isBitArea(area) { return BIT_AREAS.has(area); }

/** Anzahl Register (bzw. Bits) eines Tags */
function tagSize(tag) {
  if (isBitArea(tag.area)) return 1;
  if (tag.dataType === 'string') return Math.max(1, Math.ceil((Number(tag.length) || 2) / 2));
  return REG_COUNT[tag.dataType] || 1;
}

/** Wandelt Register (Array von uint16) in Bytes in der Reihenfolge ABCD.. um */
function regsToBuffer(regs, order) {
  const n = regs.length;
  const buf = Buffer.alloc(n * 2);
  regs.forEach((r, i) => buf.writeUInt16BE(r & 0xffff, i * 2));
  return reorder(buf, order, n);
}

function reorder(buf, order, n) {
  // order: ABCD (Big Endian), CDAB (Wort getauscht), BADC (Byte getauscht), DCBA (Little Endian)
  const o = (order || 'ABCD').toUpperCase();
  let out = Buffer.from(buf);
  if (n > 1 && (o === 'CDAB' || o === 'DCBA')) {
    const words = [];
    for (let i = 0; i < n; i++) words.push(out.subarray(i * 2, i * 2 + 2));
    out = Buffer.concat(words.reverse());
  }
  if (o === 'BADC' || o === 'DCBA') {
    for (let i = 0; i < n; i++) {
      const a = out[i * 2];
      out[i * 2] = out[i * 2 + 1];
      out[i * 2 + 1] = a;
    }
  }
  return out;
}

function bufferToRegs(buf, order, n) {
  // reorder ist selbstinvers
  const b = reorder(buf, order, n);
  const regs = [];
  for (let i = 0; i < n; i++) regs.push(b.readUInt16BE(i * 2));
  return regs;
}

/** Rohwert aus Registern decodieren (ohne Skalierung) */
function decodeRaw(tag, regs) {
  const t = tag.dataType;
  if (t === 'bool') {
    const bit = Number(tag.bitIndex) || 0;
    return ((regs[0] >> bit) & 1) === 1;
  }
  const n = tagSize(tag);
  const b = regsToBuffer(regs.slice(0, n), tag.wordOrder, n);
  switch (t) {
    case 'int16': return b.readInt16BE(0);
    case 'uint16': return b.readUInt16BE(0);
    case 'int32': return b.readInt32BE(0);
    case 'uint32': return b.readUInt32BE(0);
    case 'float32': return b.readFloatBE(0);
    case 'int64': return Number(b.readBigInt64BE(0));
    case 'uint64': return Number(b.readBigUInt64BE(0));
    case 'float64': return b.readDoubleBE(0);
    case 'string': {
      return b.toString('latin1').replace(/\0+$/g, '').trim();
    }
    default: return b.readUInt16BE(0);
  }
}

function scale(tag, raw) {
  if (typeof raw !== 'number') return raw;
  const s = tag.scale === '' || tag.scale == null ? 1 : Number(tag.scale);
  const o = tag.offset === '' || tag.offset == null ? 0 : Number(tag.offset);
  const v = raw * (isFinite(s) ? s : 1) + (isFinite(o) ? o : 0);
  return Number.isFinite(v) ? Math.round(v * 1e6) / 1e6 : v;
}

function unscale(tag, value) {
  const s = tag.scale === '' || tag.scale == null ? 1 : Number(tag.scale) || 1;
  const o = tag.offset === '' || tag.offset == null ? 0 : Number(tag.offset) || 0;
  return (Number(value) - o) / s;
}

/** Prozesswert -> Register für Schreibzugriff */
function encode(tag, value) {
  const t = tag.dataType;
  const n = tagSize(tag);
  const b = Buffer.alloc(n * 2);
  if (t === 'string') {
    Buffer.from(String(value), 'latin1').copy(b, 0, 0, n * 2);
    return bufferToRegs(b, tag.wordOrder, n);
  }
  const raw = unscale(tag, value);
  const int = Math.round(raw);
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  switch (t) {
    case 'int16': b.writeInt16BE(clamp(int, -32768, 32767), 0); break;
    case 'uint16': b.writeUInt16BE(clamp(int, 0, 65535), 0); break;
    case 'int32': b.writeInt32BE(clamp(int, -2147483648, 2147483647), 0); break;
    case 'uint32': b.writeUInt32BE(clamp(int, 0, 4294967295), 0); break;
    case 'float32': b.writeFloatBE(raw, 0); break;
    case 'int64': b.writeBigInt64BE(BigInt(int), 0); break;
    case 'uint64': b.writeBigUInt64BE(BigInt(Math.max(0, int)), 0); break;
    case 'float64': b.writeDoubleBE(raw, 0); break;
    default: b.writeUInt16BE(clamp(int, 0, 65535), 0);
  }
  return bufferToRegs(b, tag.wordOrder, n);
}

function toBool(v) {
  if (typeof v === 'boolean') return v;
  if (typeof v === 'string') return ['1', 'true', 'on', 'ein', 'an'].includes(v.toLowerCase());
  return Number(v) !== 0;
}

module.exports = { tagSize, decodeRaw, scale, encode, isBitArea, toBool, REG_COUNT };
