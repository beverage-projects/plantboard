'use strict';
/**
 * Eingebauter Modbus-TCP-Simulator: simuliert eine Heizungsanlage
 * (Kessel, Pufferspeicher, 2 gemischte Heizkreise, Warmwasserbereitung).
 * Registerbelegung siehe DOCS.md bzw. demo.js.
 */
const { ModbusTcpServer } = require('./modbus');
const log = require('./log');

const C = { ANLAGE: 0, P1: 1, P2: 2, P3: 3, P4: 4, QUIT: 5, V1: 6 };
const DI = { BRENNER: 0, P1: 1, P2: 2, P3: 3, P4: 4, V1: 5, SAMMEL: 6, ST_BRENNER: 7, ST_P2: 8 };
const HR = { KSOLL: 0, HK1SOLL: 1, HK2SOLL: 2, WWSOLL: 3, MODE: 4, SIM_FAULT: 5, PMAX: 10 };
const IR = {
  TK: 0, TA: 1, PO: 2, PM: 3, PU: 4, VL1: 5, RL1: 6, VL2: 7, RL2: 8, TWW: 9, M1: 10, M2: 11, MOD: 12, ABGAS: 13,
  FLOW1: 20, FLOW2: 22, POWER: 24, HOURS: 26, STARTS: 28,
};

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

class HeatingSimulator {
  constructor() {
    this.srv = new ModbusTcpServer({ size: 1000 });
    const s = this.srv;
    [C.ANLAGE, C.P1, C.P2, C.P3, C.P4, C.V1].forEach((a) => { s.coils[a] = 1; });
    s.holding[HR.KSOLL] = 700;
    s.holding[HR.HK1SOLL] = 550;
    s.holding[HR.HK2SOLL] = 350;
    s.holding[HR.WWSOLL] = 520;
    s.holding[HR.MODE] = 1;
    this.writeFloat(s.holding, HR.PMAX, 24);
    this.st = {
      t: 0, tk: 45, po: 48, pm: 40, pu: 32, vl1: 30, rl1: 28, vl2: 28, rl2: 26, tww: 47,
      m1: 40, m2: 30, burner: false, mod: 0, abgas: 40, fault: false, starts: 1287, minutes: 412345 * 1, wwCharge: false,
    };
  }

  writeFloat(arr, addr, v) {
    const b = Buffer.alloc(4);
    b.writeFloatBE(v, 0);
    arr[addr] = b.readUInt16BE(0);
    arr[addr + 1] = b.readUInt16BE(2);
  }

  readFloat(arr, addr) {
    const b = Buffer.alloc(4);
    b.writeUInt16BE(arr[addr], 0);
    b.writeUInt16BE(arr[addr + 1], 2);
    return b.readFloatBE(0);
  }

  async start(port = 5020) {
    await this.srv.listen(port, '127.0.0.1');
    log.info(`Simulator (Heizungsanlage) läuft auf 127.0.0.1:${port}`);
    this.timer = setInterval(() => this.step(), 500);
    this.step();
  }

  stop() { clearInterval(this.timer); this.srv.close(); }

  step() {
    const s = this.srv;
    const st = this.st;
    st.t += 1;
    const on = s.coils[C.ANLAGE] === 1 && s.holding[HR.MODE] !== 0;
    const noise = () => (Math.random() - 0.5) * 0.15;
    const ta = 4 + 7 * Math.sin(st.t / 900) + noise();

    // Störungen
    if (s.holding[HR.SIM_FAULT] === 1) { st.fault = true; s.holding[HR.SIM_FAULT] = 0; }
    if (s.coils[C.QUIT] === 1) { st.fault = false; s.coils[C.QUIT] = 0; }

    // Kessel
    const ksoll = s.holding[HR.KSOLL] / 10;
    const v1 = s.coils[C.V1] === 1;
    const p1 = on && s.coils[C.P1] === 1;
    const wasBurner = st.burner;
    if (!on || st.fault) st.burner = false;
    else if (st.tk < ksoll - 4) st.burner = true;
    else if (st.tk > ksoll + 3) st.burner = false;
    if (st.burner && !wasBurner) st.starts++;
    if (st.burner) st.minutes += 0.5 / 60 * 20; // Zeitraffer
    st.mod = st.burner ? clamp(((ksoll + 3 - st.tk) / 8) * 100, 30, 100) : 0;
    const pmax = this.readFloat(s.holding, HR.PMAX) || 24;
    st.tk += st.burner ? (st.mod / 100) * 0.9 * (pmax / 24) : 0;
    if (p1 && v1) {
      const q = (st.tk - st.pu) * 0.03;
      st.tk -= q;
      st.po += (st.tk - st.po) * 0.03;
    }
    st.tk -= (st.tk - 20) * 0.002;
    st.abgas += ((st.burner ? 70 + st.mod * 0.9 : st.tk) - st.abgas) * 0.1;

    // Heizkreise
    const demand = ta < 18;
    const p2 = on && s.coils[C.P2] === 1 && demand && !(st.fault && false);
    const p3 = on && s.coils[C.P3] === 1 && demand;
    const s1 = s.holding[HR.HK1SOLL] / 10;
    const s2 = s.holding[HR.HK2SOLL] / 10;
    const dT1 = 6 + (18 - ta) * 0.35;
    const dT2 = 3 + (18 - ta) * 0.15;
    if (p2) {
      st.m1 = clamp(st.m1 + (s1 - st.vl1) * 0.6, 0, 100);
      const mix = st.rl1 + (st.po - st.rl1) * (st.m1 / 100);
      st.vl1 += (mix - st.vl1) * 0.15;
      st.rl1 += ((st.vl1 - dT1) - st.rl1) * 0.1;
      st.po -= (st.vl1 - st.rl1) * (st.m1 / 100) * 0.006;
      st.pu += (st.rl1 - st.pu) * 0.01;
    } else {
      st.vl1 += (22 - st.vl1) * 0.01; st.rl1 += (21 - st.rl1) * 0.01;
      st.m1 = clamp(st.m1 - 1, 0, 100);
    }
    if (p3) {
      st.m2 = clamp(st.m2 + (s2 - st.vl2) * 0.6, 0, 100);
      const mix = st.rl2 + (st.po - st.rl2) * (st.m2 / 100);
      st.vl2 += (mix - st.vl2) * 0.15;
      st.rl2 += ((st.vl2 - dT2) - st.rl2) * 0.1;
      st.po -= (st.vl2 - st.rl2) * (st.m2 / 100) * 0.006;
      st.pu += (st.rl2 - st.pu) * 0.01;
    } else {
      st.vl2 += (22 - st.vl2) * 0.01; st.rl2 += (21 - st.rl2) * 0.01;
      st.m2 = clamp(st.m2 - 1, 0, 100);
    }

    // Warmwasser
    const wws = s.holding[HR.WWSOLL] / 10;
    if (!on || s.coils[C.P4] !== 1) st.wwCharge = false;
    else if (st.tww < wws - 5) st.wwCharge = true;
    else if (st.tww >= wws) st.wwCharge = false;
    if (st.wwCharge) { st.tww += (st.po - st.tww) * 0.02; st.po -= 0.03; }
    st.tww -= 0.008 + (Math.random() < 0.02 ? 0.6 : 0);

    // Schichtung Puffer
    st.pm += ((st.po + st.pu) / 2 - st.pm) * 0.05;
    st.po -= (st.po - 20) * 0.0005;
    st.pu -= (st.pu - 20) * 0.0005;
    if (st.pu > st.pm) st.pu = st.pm - 0.5;

    // Register schreiben
    const w = (addr, v) => { s.input[addr] = Math.round(v * 10) & 0xffff; };
    w(IR.TK, st.tk + noise());
    w(IR.TA, ta);
    w(IR.PO, st.po + noise());
    w(IR.PM, st.pm + noise());
    w(IR.PU, st.pu + noise());
    w(IR.VL1, st.vl1 + noise());
    w(IR.RL1, st.rl1 + noise());
    w(IR.VL2, st.vl2 + noise());
    w(IR.RL2, st.rl2 + noise());
    w(IR.TWW, st.tww + noise());
    w(IR.ABGAS, st.abgas);
    s.input[IR.M1] = Math.round(st.m1);
    s.input[IR.M2] = Math.round(st.m2);
    s.input[IR.MOD] = Math.round(st.mod);
    const f1 = p2 ? 0.62 + st.m1 / 400 + noise() * 0.1 : 0;
    const f2 = p3 ? 1.1 + noise() * 0.1 : 0;
    this.writeFloat(s.input, IR.FLOW1, f1);
    this.writeFloat(s.input, IR.FLOW2, f2);
    this.writeFloat(s.input, IR.POWER, (f1 * (st.vl1 - st.rl1) + f2 * (st.vl2 - st.rl2)) * 1.163);
    const mins = Math.floor(st.minutes);
    s.input[IR.HOURS] = (mins >>> 16) & 0xffff;
    s.input[IR.HOURS + 1] = mins & 0xffff;
    s.input[IR.STARTS] = (st.starts >>> 16) & 0xffff;
    s.input[IR.STARTS + 1] = st.starts & 0xffff;

    s.discrete[DI.BRENNER] = st.burner ? 1 : 0;
    s.discrete[DI.P1] = p1 ? 1 : 0;
    s.discrete[DI.P2] = p2 ? 1 : 0;
    s.discrete[DI.P3] = p3 ? 1 : 0;
    s.discrete[DI.P4] = st.wwCharge ? 1 : 0;
    s.discrete[DI.V1] = v1 ? 1 : 0;
    s.discrete[DI.ST_BRENNER] = st.fault ? 1 : 0;
    s.discrete[DI.ST_P2] = 0;
    s.discrete[DI.SAMMEL] = st.fault ? 1 : 0;
  }
}

module.exports = { HeatingSimulator, C, DI, HR, IR };
