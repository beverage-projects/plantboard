'use strict';
/**
 * Eingebauter Modbus-TCP-Simulator: simuliert eine Heizungsanlage
 * (Kessel, Pufferspeicher, 2 gemischte Heizkreise, Warmwasserbereitung)
 * und eine kleine Brauerei (Sudhaus im Zeitraffer + Gär- und Lagerkeller, ab Register 200 / 100).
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

// Brauerei (nur lesen): Input-Register ab 200, Discrete Inputs ab 100
const BIR = {
  MT_T: 200, MT_L: 201, LB_L: 202, LB_RAKE: 203, LB_T: 204, WP_T: 205, WP_L: 206, WH_L: 207, WH_T: 208,
  K_WIN: 209, K_WOUT: 210, K_KIN: 211, K_KOUT: 212, SILO_L: 213,
  Z1_T: 214, Z1_L: 215, Z1_P: 216, Z2_T: 217, Z2_L: 218, Z2_P: 219, Z3_T: 220, Z3_L: 221, Z3_P: 222,
  BBT_T: 223, BBT_L: 224, BBT_P: 225, LT_T: 226, LT_L: 227, STW: 228, PH: 229, PHASE: 230,
};
const BDI = {
  MT_HEAT: 100, MT_RW: 101, LB_RW: 102, WP_BOIL: 103, WH_ROT: 104, K_RUN: 105, MILL: 106, SCREW: 107,
  Z1_K: 108, Z2_K: 109, Z2_K3: 110, Z3_K: 111, BBT_K: 112, BBT_CO2: 113, LT_K: 114, P_WUERZE: 115, P_MAISCHE: 116, P_KUEHL: 117,
};
const BREW_CYCLE = 720; // Halbsekunden-Schritte = 6 Minuten pro Sud im Zeitraffer

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const ramp = (k, a, b, v0, v1) => (k <= a ? v0 : k >= b ? v1 : v0 + ((v1 - v0) * (k - a)) / (b - a));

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
    this.br = { silo: 78, z2: 12.4, z2k: false, z2k3: false, z3: 0.6, z3k: false, bbt: 0.4, bbtk: false, bbtp: 1.2, co2: false, lt: -0.6, ltk: false, mt: 50, wp: 78, kout: 20, kkout: 20 };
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
    log.info(`Simulator (Heizung + Brauerei) läuft auf 127.0.0.1:${port}`);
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
    this.stepBrew();
  }

  /** Brauerei im Zeitraffer: Schroten → Maischen → Läutern → Kochen → Whirlpool → Kühlen */
  stepBrew() {
    const s = this.srv;
    const b = this.br;
    const k = this.st.t % BREW_CYCLE;
    const nz = () => (Math.random() - 0.5) * 0.08;
    const phase = k < 80 ? 1 : k < 300 ? 2 : k < 430 ? 3 : k < 560 ? 4 : k < 620 ? 5 : 6;
    // Schroten & Einmaischen
    const mill = k < 70;
    if (mill) b.silo -= 0.12;
    if (k === 0 && b.silo < 25) b.silo = 92; // Silo wurde nachgefüllt
    // Maischen: Rasten 52 → 63 → 72 → 78 °C
    const mtTarget = k < 110 ? 52 : k < 170 ? 63 : k < 250 ? 72 : 78;
    const mtHeat = phase === 2 && b.mt < mtTarget - 0.3;
    if (phase <= 2) b.mt += mtHeat ? 0.35 : (52 - b.mt) * 0 - 0.01;
    else b.mt += (40 - b.mt) * 0.01;
    if (k === 0) b.mt = 50;
    const mtL = k < 80 ? ramp(k, 0, 80, 0, 82) : k < 300 ? 82 : ramp(k, 300, 330, 82, 0);
    // Läutern
    const lbL = k < 300 ? 0 : k < 330 ? ramp(k, 300, 330, 0, 78) : k < 430 ? ramp(k, 330, 430, 78, 12) : ramp(k, 430, 450, 12, 0);
    const rake = k < 300 || k >= 450 ? 80 : k < 360 ? ramp(k, 300, 360, 80, 15) : k < 410 ? 15 : ramp(k, 410, 440, 15, 80);
    // Würzepfanne
    const wpL = k < 330 ? 0 : k < 430 ? ramp(k, 330, 430, 0, 86) : k < 560 ? ramp(k, 430, 560, 86, 79) : ramp(k, 560, 575, 79, 0);
    if (k === 330) b.wp = 74;
    const boil = phase === 4;
    if (boil) b.wp = Math.min(100, b.wp + 0.6); else if (phase === 5) b.wp += (96 - b.wp) * 0.05; else b.wp += (60 - b.wp) * 0.003;
    // Whirlpool & Kühlen
    const whL = k < 560 ? 0 : k < 575 ? ramp(k, 560, 575, 0, 76) : k < 620 ? 76 : ramp(k, 620, 715, 76, 0);
    const whT = k < 560 ? 30 : k < 620 ? 96 - (k - 560) * 0.05 : 93 - (k - 620) * 0.03;
    const cool = phase === 6 && k < 715;
    b.kout += ((cool ? 12 : 20) - b.kout) * 0.15;
    b.kkout += ((cool ? 78 : 20) - b.kkout) * 0.1;
    // Gär- und Lagerkeller (Thermostate mit Hysterese)
    const z1L = k >= 620 ? ramp(k, 620, 715, 0, 80) : ramp(k, 0, 620, 80, 4);
    const z1T = cool ? 11.5 + nz() : 11 + Math.sin(k / 40) * 0.3;
    if (b.z2 > 12.6) b.z2k = true; else if (b.z2 < 12.0) b.z2k = false;
    b.z2 += b.z2k ? -0.03 : 0.012;
    if (b.z2 > 12.5) b.z2k3 = true; else if (b.z2 < 12.2) b.z2k3 = false;
    if (b.z3 > 0.9) b.z3k = true; else if (b.z3 < 0.2) b.z3k = false;
    b.z3 += b.z3k ? -0.02 : 0.006;
    if (b.bbt > 0.7) b.bbtk = true; else if (b.bbt < 0.1) b.bbtk = false;
    b.bbt += b.bbtk ? -0.02 : 0.005;
    b.co2 = (k % 240) < 120;
    b.bbtp = clamp(b.bbtp + (b.co2 ? 0.004 : -0.002), 0.9, 1.8);
    if (b.lt > -0.3) b.ltk = true; else if (b.lt < -1.0) b.ltk = false;
    b.lt += b.ltk ? -0.015 : 0.004;
    // Register
    const w = (a, v, f = 10) => { s.input[a] = Math.round(v * f) & 0xffff; };
    w(BIR.MT_T, b.mt + nz()); w(BIR.MT_L, mtL); w(BIR.LB_L, lbL); w(BIR.LB_RAKE, rake); w(BIR.LB_T, lbL > 0 ? 76 + nz() : 40);
    w(BIR.WP_T, b.wp + nz()); w(BIR.WP_L, wpL); w(BIR.WH_L, whL); w(BIR.WH_T, whT + nz());
    w(BIR.K_WIN, cool ? whT : 20); w(BIR.K_WOUT, b.kout + nz()); w(BIR.K_KIN, cool ? 4 : 18); w(BIR.K_KOUT, b.kkout);
    w(BIR.SILO_L, b.silo);
    w(BIR.Z1_T, z1T); w(BIR.Z1_L, z1L); w(BIR.Z1_P, 0.12, 100);
    w(BIR.Z2_T, b.z2 + nz()); w(BIR.Z2_L, 84); w(BIR.Z2_P, 0.35 + Math.sin(k / 60) * 0.03, 100);
    w(BIR.Z3_T, b.z3 + nz()); w(BIR.Z3_L, 78); w(BIR.Z3_P, 1.25, 100);
    w(BIR.BBT_T, b.bbt + nz()); w(BIR.BBT_L, 66); w(BIR.BBT_P, b.bbtp, 100);
    w(BIR.LT_T, b.lt + nz()); w(BIR.LT_L, 58);
    w(BIR.STW, boil ? ramp(k, 430, 560, 11.6, 12.5) : 12.4, 10); w(BIR.PH, mtL > 0 ? 5.6 : 5.2, 100);
    s.input[BIR.PHASE] = phase;
    const d = (a, v) => { s.discrete[a] = v ? 1 : 0; };
    d(BDI.MT_HEAT, mtHeat); d(BDI.MT_RW, mtL > 0); d(BDI.LB_RW, lbL > 0 && k < 440); d(BDI.WP_BOIL, boil); d(BDI.WH_ROT, k >= 560 && k < 620);
    d(BDI.K_RUN, cool); d(BDI.MILL, mill); d(BDI.SCREW, mill); d(BDI.Z1_K, cool || z1T > 11.2); d(BDI.Z2_K, b.z2k); d(BDI.Z2_K3, b.z2k3);
    d(BDI.Z3_K, b.z3k); d(BDI.BBT_K, b.bbtk); d(BDI.BBT_CO2, b.co2); d(BDI.LT_K, b.ltk); d(BDI.P_WUERZE, (k >= 330 && k < 430) || (k >= 560 && k < 575));
    d(BDI.P_MAISCHE, k >= 300 && k < 330); d(BDI.P_KUEHL, cool);
  }
}

module.exports = { HeatingSimulator, C, DI, HR, IR, BIR, BDI };
