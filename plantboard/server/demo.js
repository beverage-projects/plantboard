'use strict';
/**
 * Demo-Projekt: Heizzentrale, passend zum eingebauten Simulator (127.0.0.1:5020).
 */

function demoProject() {
  const conn = { id: 'c_sim', name: 'Simulator Heizung', host: '127.0.0.1', port: 5020, unitId: 1, pollInterval: 1000, timeout: 1500, enabled: true, oneBased: false };
  const tags = [];
  const T = (name, area, address, o = {}) => {
    tags.push({
      id: `t_${name}`, name, description: o.d || '', connectionId: conn.id, area, address, unitId: '',
      dataType: o.type || (['coil', 'discrete'].includes(area) ? 'bool' : 'int16'), wordOrder: 'ABCD', bitIndex: 0,
      scale: o.scale ?? 1, offset: 0, unit: o.unit || '', decimals: o.dec ?? 1, writable: false, min: o.min ?? '', max: o.max ?? '',
      alarmHigh: o.hi ?? '', alarmLow: o.lo ?? '', alarmOn: !!o.alarm, alarmInvert: false, alarmText: o.at || '', publishHa: !!o.ha, enabled: true,
    });
  };
  const t01 = { scale: 0.1, unit: '°C' };
  // Coils (Befehle)
  T('Anlage_EIN', 'coil', 0, { w: true, d: 'Anlage Ein/Aus' });
  T('P1_Freigabe', 'coil', 1, { w: true, d: 'Kesselkreispumpe Freigabe' });
  T('P2_Freigabe', 'coil', 2, { w: true, d: 'Heizkreispumpe HK1 Freigabe' });
  T('P3_Freigabe', 'coil', 3, { w: true, d: 'Heizkreispumpe HK2 Freigabe' });
  T('P4_Freigabe', 'coil', 4, { w: true, d: 'WW-Ladepumpe Freigabe' });
  T('Stoerung_Quit', 'coil', 5, { w: true, d: 'Störung quittieren' });
  T('V1_Befehl', 'coil', 6, { w: true, d: 'Absperrventil Kesselkreis' });
  // Discrete Inputs (Rückmeldungen)
  T('Brenner_EIN', 'discrete', 0, { d: 'Brenner in Betrieb', ha: true });
  T('P1_laeuft', 'discrete', 1, { d: 'Kesselkreispumpe läuft' });
  T('P2_laeuft', 'discrete', 2, { d: 'Heizkreispumpe HK1 läuft' });
  T('P3_laeuft', 'discrete', 3, { d: 'Heizkreispumpe HK2 läuft' });
  T('P4_laeuft', 'discrete', 4, { d: 'WW-Ladepumpe läuft' });
  T('V1_offen', 'discrete', 5, { d: 'Absperrventil offen' });
  T('Sammelstoerung', 'discrete', 6, { d: 'Sammelstörung' });
  T('Stoerung_Brenner', 'discrete', 7, { d: 'Störung Brenner', alarm: true, at: 'Brennerstörung – bitte quittieren' });
  // Holding Register (Sollwerte)
  T('Kessel_Soll', 'holding', 0, { ...t01, w: true, min: 40, max: 85, d: 'Kesselsolltemperatur' });
  T('HK1_VL_Soll', 'holding', 1, { ...t01, w: true, min: 25, max: 75, d: 'Vorlaufsoll Heizkreis 1' });
  T('HK2_VL_Soll', 'holding', 2, { ...t01, w: true, min: 20, max: 50, d: 'Vorlaufsoll Heizkreis 2' });
  T('WW_Soll', 'holding', 3, { ...t01, w: true, min: 40, max: 65, d: 'Warmwassersolltemperatur' });
  T('Betriebsart', 'holding', 4, { type: 'uint16', dec: 0, w: true, min: 0, max: 2, d: '0=Aus 1=Auto 2=Hand' });
  T('Sim_Stoerung', 'holding', 5, { type: 'uint16', dec: 0, w: true, d: 'Simulation: 1 = Brennerstörung auslösen' });
  T('Kessel_Pmax', 'holding', 10, { type: 'float32', unit: 'kW', w: true, min: 5, max: 50, d: 'Kesselleistung (FLOAT32)' });
  // Input Register (Messwerte)
  T('Kessel_T', 'input', 0, { ...t01, hi: 88, d: 'Kesseltemperatur', ha: true });
  T('Aussen_T', 'input', 1, { ...t01, d: 'Außentemperatur', ha: true });
  T('Puffer_oben', 'input', 2, { ...t01, d: 'Puffer oben' });
  T('Puffer_mitte', 'input', 3, { ...t01, d: 'Puffer Mitte' });
  T('Puffer_unten', 'input', 4, { ...t01, d: 'Puffer unten' });
  T('HK1_VL', 'input', 5, { ...t01, d: 'HK1 Vorlauf' });
  T('HK1_RL', 'input', 6, { ...t01, d: 'HK1 Rücklauf' });
  T('HK2_VL', 'input', 7, { ...t01, d: 'HK2 Vorlauf' });
  T('HK2_RL', 'input', 8, { ...t01, d: 'HK2 Rücklauf' });
  T('WW_T', 'input', 9, { ...t01, lo: 42, d: 'Warmwassertemperatur', ha: true });
  T('M1_Stellung', 'input', 10, { type: 'uint16', unit: '%', dec: 0, d: 'Mischer HK1' });
  T('M2_Stellung', 'input', 11, { type: 'uint16', unit: '%', dec: 0, d: 'Mischer HK2' });
  T('Modulation', 'input', 12, { type: 'uint16', unit: '%', dec: 0, d: 'Brennermodulation' });
  T('Abgas_T', 'input', 13, { ...t01, hi: 180, d: 'Abgastemperatur' });
  T('Durchfluss_HK1', 'input', 20, { type: 'float32', unit: 'm³/h', dec: 2, d: 'Durchfluss HK1 (FLOAT32)' });
  T('Durchfluss_HK2', 'input', 22, { type: 'float32', unit: 'm³/h', dec: 2, d: 'Durchfluss HK2 (FLOAT32)' });
  T('Waermeleistung', 'input', 24, { type: 'float32', unit: 'kW', dec: 1, d: 'Wärmeleistung Heizkreise', ha: true });
  T('Betriebsstunden', 'input', 26, { type: 'uint32', scale: 1 / 60, unit: 'h', dec: 0, d: 'Brenner-Betriebsstunden (UINT32)' });
  T('Brennerstarts', 'input', 28, { type: 'uint32', dec: 0, d: 'Brennerstarts (UINT32)' });

  let n = 0;
  const E = (type, x, y, w, h, p = {}, extra = {}) => ({ id: `e${++n}`, type, x, y, w, h, rot: 0, p, ...extra });
  const pipe = (points, p) => ({ id: `e${++n}`, type: 'pipe', x: 0, y: 0, w: 0, h: 0, rot: 0, points, p: { width: 8, mode: 'temp', tMin: 20, tMax: 75, flowMin: 0, speed: 0.9, color: '#d9534f', ...p } });
  const id = (name) => `t_${name}`;
  const sensor = (x, y, tag, prefix = 'TI') => E('sensor', x, y, 130, 34, { tag: id(tag), prefix, dec: '' });

  const main = [
    // Bereiche
    E('rect', 780, 240, 620, 240, { title: 'Heizkreis 1 – Heizkörper', stroke: '#334155', fill: '#111a2b', opacity: 0.6, radius: 10 }),
    E('rect', 780, 490, 620, 245, { title: 'Heizkreis 2 – Fußbodenheizung', stroke: '#334155', fill: '#111a2b', opacity: 0.6, radius: 10 }),
    E('rect', 1420, 40, 170, 840, { title: 'Sollwerte & Status', stroke: '#334155', fill: '#0f172a', opacity: 0.8, radius: 10 }),
    // Rohrleitungen
    pipe([[240, 360], [560, 360]], { tempTag: id('Kessel_T'), flowTag: id('P1_laeuft') }),
    pipe([[560, 580], [180, 580], [180, 500]], { tempTag: id('Puffer_unten'), flowTag: id('P1_laeuft') }),
    pipe([[680, 330], [800, 330]], { tempTag: id('Puffer_oben'), flowTag: id('P2_laeuft') }),
    pipe([[860, 330], [1180, 330]], { tempTag: id('HK1_VL'), flowTag: id('P2_laeuft') }),
    pipe([[1320, 340], [1360, 340], [1360, 430], [760, 430], [760, 520], [680, 520]], { tempTag: id('HK1_RL'), flowTag: id('P2_laeuft') }),
    pipe([[830, 430], [830, 360]], { tempTag: id('HK1_RL'), flowTag: id('P2_laeuft'), width: 6 }),
    pipe([[680, 370], [720, 370], [720, 580], [800, 580]], { tempTag: id('Puffer_oben'), flowTag: id('P3_laeuft') }),
    pipe([[860, 580], [1180, 580]], { tempTag: id('HK2_VL'), flowTag: id('P3_laeuft') }),
    pipe([[1320, 590], [1360, 590], [1360, 680], [700, 680], [700, 560], [680, 560]], { tempTag: id('HK2_RL'), flowTag: id('P3_laeuft') }),
    pipe([[830, 680], [830, 610]], { tempTag: id('HK2_RL'), flowTag: id('P3_laeuft'), width: 6 }),
    pipe([[560, 460], [470, 460], [470, 690], [430, 690]], { tempTag: id('Puffer_oben'), flowTag: id('P4_laeuft') }),
    pipe([[430, 800], [600, 800], [600, 600]], { tempTag: id('Puffer_unten'), flowTag: id('P4_laeuft') }),
    pipe([[250, 820], [330, 820]], { mode: 'fixed', color: '#3b82f6', width: 6 }),
    pipe([[330, 670], [250, 670]], { tempTag: id('WW_T'), width: 6 }),
    // Wärmeerzeugung
    E('text', 30, 24, 520, 40, { text: 'Heizzentrale', size: 28, bold: true, color: '#e2e8f0', align: 'start' }),
    E('text', 30, 64, 620, 26, { text: 'Live-Daten über Modbus TCP · Demo mit eingebautem Simulator', size: 14, color: '#94a3b8', align: 'start' }),
    E('boiler', 120, 330, 120, 170, { label: 'Heizkessel', burnerTag: id('Brenner_EIN'), modTag: id('Modulation'), tempTag: id('Kessel_T'), faultTag: id('Stoerung_Brenner') }),
    E('bar', 70, 330, 30, 170, { tag: id('Modulation'), label: 'Mod.', min: 0, max: 100, color: '#f97316' }),
    sensor(20, 540, 'Abgas_T', 'TIA'),
    E('pump', 344, 332, 56, 56, { label: 'P1 Kessel', runTag: id('P1_laeuft'), cmdTag: id('P1_Freigabe'), confirm: true }),
    E('valve', 450, 326, 56, 48, { label: 'V1', openTag: id('V1_offen'), cmdTag: id('V1_Befehl'), actuator: true, confirm: true }),
    E('buffer', 560, 280, 120, 320, { label: 'Pufferspeicher', tTop: id('Puffer_oben'), tMid: id('Puffer_mitte'), tBot: id('Puffer_unten'), tMin: 20, tMax: 75, showValue: true }),
    // Heizkreis 1
    E('valve3', 800, 298, 60, 60, { label: 'M1', posTag: id('M1_Stellung'), actuator: true }),
    E('pump', 960, 302, 56, 56, { label: 'P2 HK1', runTag: id('P2_laeuft'), cmdTag: id('P2_Freigabe'), confirm: true }),
    E('radiator', 1180, 290, 140, 64, { label: 'Heizkörper', tempTag: id('HK1_VL'), tMin: 20, tMax: 70 }),
    sensor(1040, 274, 'HK1_VL'),
    sensor(1040, 372, 'Durchfluss_HK1', 'FI'),
    sensor(1040, 440, 'HK1_RL'),
    // Heizkreis 2
    E('valve3', 800, 548, 60, 60, { label: 'M2', posTag: id('M2_Stellung'), actuator: true }),
    E('pump', 960, 552, 56, 56, { label: 'P3 HK2', runTag: id('P3_laeuft'), cmdTag: id('P3_Freigabe'), confirm: true }),
    E('radiator', 1180, 540, 140, 64, { label: 'Fußbodenheizung', tempTag: id('HK2_VL'), tMin: 20, tMax: 50 }),
    sensor(1040, 524, 'HK2_VL'),
    sensor(1040, 622, 'Durchfluss_HK2', 'FI'),
    sensor(1040, 690, 'HK2_RL'),
    // Warmwasser
    E('pump', 442, 490, 56, 56, { label: 'P4 WW', runTag: id('P4_laeuft'), cmdTag: id('P4_Freigabe'), confirm: true }, { rot: 90 }),
    E('buffer', 330, 640, 100, 200, { label: 'Warmwasserspeicher', tTop: id('WW_T'), tMid: '', tBot: '', tMin: 15, tMax: 65, showValue: true }),
    E('text', 140, 656, 104, 26, { text: 'Warmwasser', size: 13, color: '#cbd5e1', align: 'end' }),
    E('text', 140, 806, 104, 26, { text: 'Kaltwasser', size: 13, color: '#93c5fd', align: 'end' }),
    // Kopfzeile
    E('gauge', 880, 40, 170, 170, { tag: id('Waermeleistung'), label: 'Wärmeleistung', min: 0, max: 30, color: '#f97316' }),
    E('value', 1200, 50, 190, 60, { tag: id('Aussen_T'), label: 'Außentemperatur', dec: '', bg: '#0f172a', color: '#7dd3fc' }),
    E('value', 1200, 130, 190, 60, { tag: id('Kessel_T'), label: 'Kesseltemperatur', dec: '', bg: '#0f172a', color: '#fdba74' }),
    // Sollwerte & Status (nur Anzeige)
    E('state', 1430, 100, 150, 36, { tag: id('Betriebsart'), label: 'Betriebsart', map: '0=Aus\n1=Automatik\n2=Hand', colors: '0=#475569\n1=#15803d\n2=#b45309' }),
    E('lamp', 1430, 205, 150, 26, { tag: id('Brenner_EIN'), label: 'Brenner', colorOn: '#f97316', colorOff: '#334155' }),
    E('lamp', 1430, 237, 150, 26, { tag: id('Sammelstoerung'), label: 'Sammelstörung', colorOn: '#ef4444', colorOff: '#334155', blink: true }),
    E('setpoint', 1430, 296, 150, 40, { tag: id('Kessel_Soll'), label: 'Kessel-Soll', dec: '' }),
    E('setpoint', 1430, 362, 150, 40, { tag: id('HK1_VL_Soll'), label: 'HK1 Vorlauf-Soll', dec: '' }),
    E('setpoint', 1430, 428, 150, 40, { tag: id('HK2_VL_Soll'), label: 'HK2 Vorlauf-Soll', dec: '' }),
    E('setpoint', 1430, 494, 150, 40, { tag: id('WW_Soll'), label: 'Warmwasser-Soll', dec: '' }),
    E('value', 1430, 556, 150, 54, { tag: id('Betriebsstunden'), label: 'Betriebsstunden', dec: '', bg: '#0b1220', color: '#e2e8f0' }),
    E('value', 1430, 618, 150, 54, { tag: id('Brennerstarts'), label: 'Brennerstarts', dec: '', bg: '#0b1220', color: '#e2e8f0' }),
    E('button', 1430, 820, 150, 40, { label: 'Trends ▶', action: 'page', page: 'p_trend', color: '#334155', colorOn: '#334155' }),
  ];

  n = 100;
  const trends = [
    E('text', 40, 14, 600, 40, { text: 'Trends & Kennwerte', size: 26, bold: true, color: '#e2e8f0' }),
    E('trend', 40, 70, 740, 360, { label: 'Wärmeerzeugung', tag1: id('Kessel_T'), c1: '#f97316', tag2: id('Puffer_oben'), c2: '#ef4444', tag3: id('Puffer_unten'), c3: '#38bdf8', span: 10, min: '', max: '' }),
    E('trend', 820, 70, 740, 360, { label: 'Heizkreise', tag1: id('HK1_VL'), c1: '#f43f5e', tag2: id('HK1_RL'), c2: '#a78bfa', tag3: id('HK2_VL'), c3: '#22d3ee', span: 10, min: '', max: '' }),
    E('trend', 40, 470, 740, 360, { label: 'Warmwasser & Außen', tag1: id('WW_T'), c1: '#facc15', tag2: id('Aussen_T'), c2: '#7dd3fc', tag3: id('Puffer_mitte'), c3: '#a3e635', span: 10, min: '', max: '' }),
    E('gauge', 830, 480, 160, 160, { tag: id('Modulation'), label: 'Brennermodulation', min: 0, max: 100, color: '#f97316' }),
    E('gauge', 1010, 480, 160, 160, { tag: id('M1_Stellung'), label: 'Mischer M1', min: 0, max: 100, color: '#38bdf8' }),
    E('gauge', 1190, 480, 160, 160, { tag: id('M2_Stellung'), label: 'Mischer M2', min: 0, max: 100, color: '#22d3ee' }),
    E('setpoint', 1390, 500, 170, 42, { tag: id('Kessel_Pmax'), label: 'Kesselleistung (FLOAT32)', dec: '' }),
    E('value', 1390, 570, 170, 56, { tag: id('Abgas_T'), label: 'Abgastemperatur', dec: '', bg: '#0f172a', color: '#fdba74' }),
    E('bar', 840, 720, 330, 34, { tag: id('Waermeleistung'), label: 'Wärmeleistung', min: 0, max: 30, color: '#f97316', horizontal: true }),
    E('button', 1390, 790, 170, 42, { label: '◀ Heizzentrale', action: 'page', page: 'p_main', color: '#334155', colorOn: '#334155' }),
  ];

  return {
    version: 1,
    settings: { title: 'Heizzentrale (Demo)', startPage: 'p_main' },
    connections: [conn],
    tags,
    pages: [
      { id: 'p_main', name: 'Heizzentrale', width: 1600, height: 900, background: '#151e2d', grid: 10, elements: main },
      { id: 'p_trend', name: 'Trends', width: 1600, height: 900, background: '#151e2d', grid: 10, elements: trends },
    ],
  };
}

/**
 * Demo-Projekt: Brauerei (Sudhaus + Gär- und Lagerkeller), passend zum Simulator (Register ab 200 / 100).
 */
function breweryProject() {
  const conn = { id: 'c_brew', name: 'Simulator Brauerei', host: '127.0.0.1', port: 5020, unitId: 1, pollInterval: 1000, timeout: 1500, enabled: true, oneBased: false };
  const tags = [];
  const T = (name, area, address, o = {}) => {
    tags.push({
      id: `t_${name}`, name, description: o.d || '', connectionId: conn.id, area, address, unitId: '',
      dataType: o.type || (area === 'discrete' ? 'bool' : 'int16'), wordOrder: 'ABCD', bitIndex: 0,
      scale: o.scale ?? 0.1, offset: 0, unit: o.unit ?? '', decimals: o.dec ?? 1, writable: false, min: '', max: '',
      alarmHigh: o.hi ?? '', alarmLow: o.lo ?? '', alarmOn: false, alarmInvert: false, alarmText: '', publishHa: false, enabled: true,
    });
  };
  const C = { unit: '°C' };
  const L = { unit: '%', dec: 0 };
  const B = { unit: 'bar', scale: 0.01, dec: 2 };
  T('Maische_T', 'input', 200, { ...C, d: 'Maischetemperatur' });
  T('Maische_Fuellstand', 'input', 201, { ...L, d: 'Füllstand Maischbottich' });
  T('Laeuter_Fuellstand', 'input', 202, { ...L, d: 'Würzespiegel Läuterbottich' });
  T('Hackwerk_Hoehe', 'input', 203, { ...L, d: 'Hackwerk-Höhe' });
  T('Laeuter_T', 'input', 204, { ...C, d: 'Temperatur Läuterbottich' });
  T('Pfanne_T', 'input', 205, { ...C, d: 'Temperatur Würzepfanne' });
  T('Pfanne_Fuellstand', 'input', 206, { ...L, d: 'Füllstand Würzepfanne' });
  T('Whirlpool_Fuellstand', 'input', 207, { ...L, d: 'Füllstand Whirlpool' });
  T('Whirlpool_T', 'input', 208, { ...C, d: 'Temperatur Whirlpool' });
  T('Kuehler_Wuerze_ein', 'input', 209, { ...C, d: 'Würzekühler: Würze ein' });
  T('Kuehler_Wuerze_aus', 'input', 210, { ...C, d: 'Würzekühler: Würze aus (Anstelltemperatur)' });
  T('Kuehler_KW_ein', 'input', 211, { ...C, d: 'Würzekühler: Eiswasser ein' });
  T('Kuehler_KW_aus', 'input', 212, { ...C, d: 'Würzekühler: Warmwasser aus' });
  T('Silo_Fuellstand', 'input', 213, { ...L, d: 'Füllstand Malzsilo' });
  T('ZKG1_T', 'input', 214, { ...C, d: 'ZKG 1 Temperatur' });
  T('ZKG1_Fuellstand', 'input', 215, { ...L, d: 'ZKG 1 Füllstand' });
  T('ZKG1_Druck', 'input', 216, { ...B, d: 'ZKG 1 Druck' });
  T('ZKG2_T', 'input', 217, { ...C, hi: 13.5, d: 'ZKG 2 Temperatur (Hauptgärung)' });
  T('ZKG2_Fuellstand', 'input', 218, { ...L, d: 'ZKG 2 Füllstand' });
  T('ZKG2_Druck', 'input', 219, { ...B, d: 'ZKG 2 Druck' });
  T('ZKG3_T', 'input', 220, { ...C, d: 'ZKG 3 Temperatur (Reifung)' });
  T('ZKG3_Fuellstand', 'input', 221, { ...L, d: 'ZKG 3 Füllstand' });
  T('ZKG3_Druck', 'input', 222, { ...B, d: 'ZKG 3 Druck' });
  T('BBT_T', 'input', 223, { ...C, d: 'Drucktank Temperatur' });
  T('BBT_Fuellstand', 'input', 224, { ...L, d: 'Drucktank Füllstand' });
  T('BBT_Druck', 'input', 225, { ...B, d: 'Drucktank Druck' });
  T('Lagertank_T', 'input', 226, { ...C, d: 'Lagertank Temperatur' });
  T('Lagertank_Fuellstand', 'input', 227, { ...L, d: 'Lagertank Füllstand' });
  T('Stammwuerze', 'input', 228, { unit: '°P', d: 'Stammwürze' });
  T('pH_Wert', 'input', 229, { unit: 'pH', scale: 0.01, dec: 2, d: 'pH-Wert' });
  T('Sudphase', 'input', 230, { type: 'uint16', scale: 1, dec: 0, d: 'Sudphase 1–6' });
  const D = (name, a, d) => T(name, 'discrete', a, { scale: 1, d });
  D('Maische_Heizung', 100, 'Heizmantel Maischbottich'); D('Maische_Ruehrwerk', 101, 'Rührwerk Maischbottich'); D('Hackwerk_laeuft', 102, 'Hackwerk Läuterbottich');
  D('Pfanne_kocht', 103, 'Würzepfanne kocht'); D('Whirlpool_Rotation', 104, 'Whirlpool Einlauf/Rotation'); D('Kuehler_Betrieb', 105, 'Würzekühler in Betrieb');
  D('Muehle_laeuft', 106, 'Schrotmühle läuft'); D('Schnecke_laeuft', 107, 'Förderschnecke läuft'); D('ZKG1_Kuehlung', 108, 'ZKG 1 Kühlung');
  D('ZKG2_Kuehlung', 109, 'ZKG 2 Kühlzonen Mantel'); D('ZKG2_Konus', 110, 'ZKG 2 Kühlzone Konus'); D('ZKG3_Kuehlung', 111, 'ZKG 3 Kühlung');
  D('BBT_Kuehlung', 112, 'Drucktank Kühlung'); D('BBT_Karbonisierung', 113, 'Drucktank Karbonisierung'); D('Lagertank_Kuehlung', 114, 'Lagertank Kühlung');
  D('Wuerzepumpe', 115, 'Würzepumpe läuft'); D('Maischepumpe', 116, 'Maischepumpe läuft'); D('Kuehlwasserpumpe', 117, 'Eiswasserpumpe läuft');

  let n = 0;
  const E = (type, x, y, w, h, p = {}) => ({ id: `b${++n}`, type, x, y, w, h, rot: 0, p });
  const id = (name) => `t_${name}`;
  const pipe = (points, p) => ({ id: `b${++n}`, type: 'pipe', x: 0, y: 0, w: 0, h: 0, rot: 0, points, p: { width: 8, tMin: 10, tMax: 100, flowMin: 0, speed: 0.9, color: '#94a3b8', ...p } });
  const ms = (x, y, tag, prefix = 'TI') => E('sensor', x, y, 130, 34, { tag: id(tag), prefix, dec: '' });
  const title = (t, sub) => [E('text', 30, 24, 620, 40, { text: t, size: 28, bold: true, color: '#e2e8f0', align: 'start' }), E('text', 30, 64, 720, 26, { text: sub, size: 14, color: '#94a3b8', align: 'start' })];

  const sud = [
    E('rect', 1380, 110, 200, 300, { title: 'Sud-Kennwerte', stroke: '#334155', fill: '#0f172a', opacity: 0.8, radius: 10 }),
    // Rohrleitungen
    pipe([[247, 614], [247, 650], [315, 650], [315, 240], [482, 240], [482, 302]], { color: '#d6b370', flowTag: id('Muehle_laeuft'), width: 7 }),
    pipe([[425, 438], [425, 720], [560, 720], [560, 260], [640, 260], [640, 312]], { tempTag: id('Maische_T'), flowTag: id('Maischepumpe') }),
    pipe([[790, 440], [830, 440], [830, 720], [940, 720], [940, 330], [998, 330]], { tempTag: id('Laeuter_T'), flowTag: id('Wuerzepumpe') }),
    pipe([[1060, 428], [1060, 760], [1130, 760], [1130, 404], [1170, 404]], { tempTag: id('Pfanne_T'), flowTag: id('Wuerzepumpe') }),
    pipe([[1321, 440], [1321, 516], [1400, 516]], { tempTag: id('Whirlpool_T'), flowTag: id('Kuehler_Betrieb') }),
    pipe([[1500, 598], [1560, 598], [1560, 840]], { tempTag: id('Kuehler_Wuerze_aus'), flowTag: id('Kuehler_Betrieb') }),
    pipe([[1340, 660], [1340, 598], [1400, 598]], { tempTag: id('Kuehler_KW_ein'), flowTag: id('Kuehlwasserpumpe'), width: 6 }),
    pipe([[1500, 516], [1540, 516], [1540, 470]], { tempTag: id('Kuehler_KW_aus'), flowTag: id('Kuehlwasserpumpe'), width: 6 }),
    ...title('Sudhaus', 'Live-Daten über Modbus TCP · Demo-Brauerei mit eingebautem Simulator (ein Sud alle 6 Minuten)'),
    E('silo', 40, 140, 100, 230, { label: 'Malzsilo', levelTag: id('Silo_Fuellstand'), min: 0, max: 100, medium: 'malz', showValue: true }),
    E('screw', 40, 400, 230, 70, { label: '', runTag: id('Schnecke_laeuft') }),
    E('text', 40, 474, 150, 22, { text: 'Förderschnecke', size: 13, color: '#cbd5e1', align: 'start', bold: true }),
    E('mill', 192, 480, 110, 140, { label: '', runTag: id('Muehle_laeuft') }),
    E('text', 108, 560, 80, 22, { text: 'Schrotmühle', size: 13, color: '#cbd5e1', align: 'end', bold: true }),
    E('mashtun', 340, 270, 170, 170, { label: 'Maischbottich', levelTag: id('Maische_Fuellstand'), min: 0, max: 100, medium: 'maische', tempTag: id('Maische_T'), heatTag: id('Maische_Heizung'), runTag: id('Maische_Ruehrwerk'), showValue: true }),
    E('lauter', 580, 290, 210, 160, { label: 'Läuterbottich', levelTag: id('Laeuter_Fuellstand'), min: 0, max: 100, medium: 'wuerze', tempTag: id('Laeuter_T'), runTag: id('Hackwerk_laeuft'), rakeTag: id('Hackwerk_Hoehe'), showValue: true }),
    E('kettle', 980, 230, 160, 200, { label: 'Würzepfanne', levelTag: id('Pfanne_Fuellstand'), min: 0, max: 100, medium: 'wuerze', tempTag: id('Pfanne_T'), heatTag: id('Pfanne_kocht'), showValue: true }),
    E('whirlpool', 1170, 300, 180, 140, { label: 'Whirlpool', levelTag: id('Whirlpool_Fuellstand'), min: 0, max: 100, medium: 'wuerze', tempTag: id('Whirlpool_T'), flowTag: id('Whirlpool_Rotation'), showValue: true }),
    E('pwt', 1400, 480, 100, 140, { label: 'Würzekühler', runTag: id('Kuehler_Betrieb'), t1Tag: id('Kuehler_Wuerze_ein'), t2Tag: id('Kuehler_Wuerze_aus'), t3Tag: id('Kuehler_KW_ein'), t4Tag: id('Kuehler_KW_aus'), tMin: 0, tMax: 100 }),
    E('pump', 470, 692, 56, 56, { label: 'Maischepumpe', runTag: id('Maischepumpe') }),
    E('pump', 860, 692, 56, 56, { label: 'Würzepumpe', runTag: id('Wuerzepumpe') }),
    ms(1395, 650, 'Kuehler_Wuerze_aus', 'TI'),
    E('text', 1395, 690, 180, 24, { text: 'Anstelltemperatur', size: 12, color: '#94a3b8', align: 'start' }),
    E('text', 1450, 846, 140, 24, { text: '→ Gärkeller', size: 13, color: '#94a3b8', align: 'start' }),
    E('state', 1395, 160, 170, 40, { tag: id('Sudphase'), label: 'Sudphase', map: '1=Einmaischen\n2=Maischen\n3=Läutern\n4=Kochen\n5=Whirlpool\n6=Kühlen', colors: '1=#a16207\n2=#b45309\n3=#ca8a04\n4=#dc2626\n5=#7c3aed\n6=#2563eb' }),
    ms(1395, 220, 'Stammwuerze', 'QI'),
    ms(1395, 264, 'pH_Wert', 'QI'),
    ms(1395, 308, 'Hackwerk_Hoehe', 'XI'),
    E('lamp', 1395, 356, 170, 30, { tag: id('Pfanne_kocht'), label: 'Würze kocht', colorOn: '#ef4444' }),
    E('button', 1400, 30, 170, 44, { label: 'Gärkeller ▶', page: 'b_keller', color: '#334155' }),
  ];

  const cct = (x, nr, cool3 = `ZKG${nr}_Kuehlung`) => E('cct', x, 190, 110, 260, { label: `ZKG ${nr}`, levelTag: id(`ZKG${nr}_Fuellstand`), min: 0, max: 100, medium: nr === 1 ? 'wuerze' : 'bier', tempTag: id(`ZKG${nr}_T`), pTag: id(`ZKG${nr}_Druck`), pMax: 3, cool1Tag: id(`ZKG${nr}_Kuehlung`), cool2Tag: id(`ZKG${nr}_Kuehlung`), cool3Tag: id(cool3), showValue: true });
  const keller = [
    E('rect', 60, 120, 640, 400, { title: 'Gärkeller', stroke: '#334155', fill: '#111a2b', opacity: 0.6, radius: 10 }),
    E('rect', 740, 120, 600, 400, { title: 'Lagerkeller', stroke: '#334155', fill: '#111a2b', opacity: 0.6, radius: 10 }),
    pipe([[30, 600], [175, 600], [175, 452]], { tempTag: id('Kuehler_Wuerze_aus'), flowTag: id('Kuehler_Betrieb'), tMin: 0, tMax: 30 }),
    ...title('Gär- & Lagerkeller', 'Kühlzonen, Temperaturen, Drücke und Füllstände je Tank'),
    cct(120, 1), cct(340, 2, 'ZKG2_Konus'), cct(560, 3),
    E('bbt', 800, 220, 100, 230, { label: 'Drucktank (BBT)', levelTag: id('BBT_Fuellstand'), min: 0, max: 100, medium: 'bier', tempTag: id('BBT_T'), pTag: id('BBT_Druck'), pMax: 3, coolTag: id('BBT_Kuehlung'), co2Tag: id('BBT_Karbonisierung'), showValue: true }),
    E('htank', 990, 300, 260, 120, { label: 'Lagertank', levelTag: id('Lagertank_Fuellstand'), min: 0, max: 100, medium: 'bier', tempTag: id('Lagertank_T'), coolTag: id('Lagertank_Kuehlung'), showValue: true }),
    E('text', 30, 612, 200, 24, { text: 'vom Würzekühler', size: 12, color: '#94a3b8', align: 'start' }),
    E('trend', 260, 570, 700, 280, { label: 'Gärtemperaturen', tag1: id('ZKG1_T'), c1: '#facc15', tag2: id('ZKG2_T'), c2: '#f97316', tag3: id('ZKG3_T'), c3: '#38bdf8', span: 10, min: '', max: '' }),
    E('gauge', 1010, 590, 160, 160, { tag: id('BBT_Druck'), label: 'CO₂-Druck BBT', min: 0, max: 3, color: '#38bdf8' }),
    E('lamp', 1200, 600, 200, 30, { tag: id('BBT_Karbonisierung'), label: 'Karbonisierung aktiv', colorOn: '#38bdf8' }),
    E('lamp', 1200, 640, 200, 30, { tag: id('ZKG2_Kuehlung'), label: 'ZKG 2 kühlt', colorOn: '#3b82f6' }),
    E('button', 1400, 30, 170, 44, { label: '◀ Sudhaus', page: 'b_sud', color: '#334155' }),
  ];

  return {
    version: 1,
    settings: { title: 'Brauerei (Demo)', startPage: 'b_sud', paletteArea: 'brauerei' },
    connections: [conn],
    tags,
    pages: [
      { id: 'b_sud', name: 'Sudhaus', width: 1600, height: 900, background: '#151e2d', grid: 10, elements: sud },
      { id: 'b_keller', name: 'Gär- & Lagerkeller', width: 1600, height: 900, background: '#151e2d', grid: 10, elements: keller },
    ],
  };
}

module.exports = { demoProject, breweryProject };
