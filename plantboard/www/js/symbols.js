// Symbolbibliothek der HMI. Jedes Symbol zeichnet sich in lokalen Koordinaten (0..w, 0..h).
// render(e) -> SVG-String (statisch), update(g, e, ctx) -> dynamische Zustände setzen.

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const n = (v, d = 0) => (v === '' || v == null || !isFinite(Number(v)) ? d : Number(v));
const r1 = (v) => Math.round(v * 10) / 10;

/** Temperatur -> Farbe (blau = kalt, rot = heiß) */
export function tempColor(t, min = 20, max = 80) {
  if (t == null || !isFinite(t)) return '#64748b';
  const p = Math.min(1, Math.max(0, (t - min) / ((max - min) || 1)));
  // kalt = blau -> violett -> karmin -> heiß = rot
  const stops = [[0, [47, 111, 224]], [0.4, [118, 82, 214]], [0.68, [205, 52, 98]], [1, [232, 52, 38]]];
  let i = 1;
  while (i < stops.length - 1 && p > stops[i][0]) i++;
  const [p0, c0] = stops[i - 1];
  const [p1, c1] = stops[i];
  const f = (p - p0) / (p1 - p0 || 1);
  return `rgb(${c0.map((c, k) => Math.round(c + (c1[k] - c) * f)).join(',')})`;
}

const COL = {
  run: '#22c55e', runFill: '#123d24', stop: '#64748b', stopFill: '#263140', fault: '#ef4444', faultFill: '#4a1717',
  stroke: '#94a3b8', text: '#e2e8f0', dim: '#94a3b8', body: '#334155',
};

function label(e, pos = 'bottom') {
  const t = e.p.label;
  if (!t) return '';
  if (pos === 'tr') return `<text class="sym-label tr" x="${e.w / 2 + 14}" y="10" text-anchor="start">${esc(t)}</text>`;
  const y = pos === 'top' ? -8 : e.h + 16;
  return `<text class="sym-label" x="${e.w / 2}" y="${y}" text-anchor="middle">${esc(t)}</text>`;
}

/** Status Lauf/Stopp/Störung für Aggregate */
function aggState(e, ctx) {
  if (e.p.faultTag && ctx.b(e.p.faultTag)) return 'fault';
  if (e.p.runTag) {
    if (!ctx.good(e.p.runTag)) return 'unknown';
    return ctx.b(e.p.runTag) ? 'run' : 'stop';
  }
  return 'stop';
}

function applyAgg(g, st) {
  g.classList.toggle('st-run', st === 'run');
  g.classList.toggle('st-stop', st === 'stop');
  g.classList.toggle('st-fault', st === 'fault');
  g.classList.toggle('st-unknown', st === 'unknown');
}

function toggleCmd(e, ctx) {
  const tag = e.p.cmdTag;
  if (!tag) return;
  const cur = ctx.b(tag);
  ctx.write(tag, !cur, e.p.confirm ? `${e.p.label || 'Aggregat'} ${cur ? 'AUS' : 'EIN'}schalten?` : null);
}

const P = {
  label: (d = '') => ({ k: 'label', l: 'Beschriftung', t: 'text', d }),
  run: { k: 'runTag', l: 'Rückmeldung „läuft“', t: 'tag' },
  fault: { k: 'faultTag', l: 'Störung', t: 'tag' },
  cmd: { k: 'cmdTag', l: 'Befehl (Klick schaltet um)', t: 'tag' },
  confirm: { k: 'confirm', l: 'Schalten bestätigen', t: 'bool', d: true },
};

export const SYMBOLS = {};
function def(s) { SYMBOLS[s.type] = s; }

// ---------------------------------------------------------------- Rohrleitung
def({
  type: 'pipe', name: 'Rohrleitung', cat: 'Rohre', icon: 'M2 12h20', isPipe: true,
  props: [
    { k: 'width', l: 'Rohrdurchmesser', t: 'num', d: 8 },
    { k: 'tempTag', l: 'Temperatur-Variable (färbt das Rohr blau → rot)', t: 'tag' },
    { k: 'color', l: 'Feste Farbe (ohne Temperatur-Variable)', t: 'color', d: '#d9534f' },
    { k: 'tMin', l: 'Temp. kalt (blau)', t: 'num', d: 20 },
    { k: 'tMax', l: 'Temp. heiß (rot)', t: 'num', d: 75 },
    { k: 'flowTag', l: 'Durchfluss aktiv (Variable)', t: 'tag' },
    { k: 'flowMin', l: 'Durchfluss ab Wert >', t: 'num', d: 0 },
    { k: 'flowScale', l: 'Geschwindigkeit folgt dem Wert (wenig = langsam, viel = schnell)', t: 'bool', d: false },
    { k: 'flowMax', l: 'Wert für volle Geschwindigkeit', t: 'num', d: 100 },
    { k: 'always', l: 'Immer animieren', t: 'bool', d: false },
    { k: 'reverse', l: 'Flussrichtung umkehren', t: 'bool', d: false },
    { k: 'speed', l: 'Animationsdauer (s) – bei voller Geschwindigkeit', t: 'num', d: 0.9 },
  ],
  render(e) {
    const pts = (e.points || []).map((p) => `${p[0]},${p[1]}`).join(' ');
    const w = n(e.p.width, 8);
    return `<polyline class="pipe-hit" points="${pts}" stroke-width="${Math.max(w + 12, 16)}"/>
      <polyline class="pipe-wall" points="${pts}" stroke-width="${w + 4}"/>
      <polyline data-r="fill" class="pipe-fill" points="${pts}" stroke="${esc(e.p.color)}" stroke-width="${w}"/>
      <polyline data-r="flow" class="pipe-flow" points="${pts}" stroke-width="${Math.max(2, w * 0.38)}" style="animation-duration:${n(e.p.speed, 0.9)}s"/>`;
  },
  update(g, e, ctx) {
    const fill = g.querySelector('[data-r=fill]');
    const flow = g.querySelector('[data-r=flow]');
    // Mit Temperatur-Variable immer nach Temperatur färben
    if (e.p.tempTag) fill.setAttribute('stroke', tempColor(ctx.good(e.p.tempTag) ? ctx.v(e.p.tempTag) : null, n(e.p.tMin, 20), n(e.p.tMax, 75)));
    else fill.setAttribute('stroke', e.p.color || '#d9534f');
    let on = !!e.p.always;
    let dur = n(e.p.speed, 0.9);
    if (e.p.flowTag) {
      const v = ctx.v(e.p.flowTag);
      on = ctx.good(e.p.flowTag) && (typeof v === 'boolean' ? v : n(v) > n(e.p.flowMin, 0));
      // Geschwindigkeit proportional zum Wert: volle Geschwindigkeit bei „Wert für volle Geschwindigkeit“,
      // höchstens 8-mal langsamer bei kleinen Werten
      if (on && e.p.flowScale && typeof v !== 'boolean') {
        const frac = Math.min(1, Math.max(0.125, Math.abs(n(v)) / Math.max(1e-6, n(e.p.flowMax, 100))));
        dur = n(e.p.speed, 0.9) / frac;
      }
    }
    // Nur bei spürbarer Änderung setzen, damit die Animation nicht ständig springt
    const curDur = parseFloat(flow.style.animationDuration) || 0;
    if (Math.abs(curDur - dur) > dur * 0.08) flow.style.animationDuration = `${dur.toFixed(2)}s`;
    flow.classList.toggle('on', on);
    flow.classList.toggle('rev', !!e.p.reverse);
  },
});

// ---------------------------------------------------------------- Behälter
def({
  type: 'tank', name: 'Behälter', cat: 'Behälter', w: 100, h: 160,
  props: [P.label('Behälter'), { k: 'levelTag', l: 'Füllstand-Variable', t: 'tag' }, { k: 'min', l: 'Min', t: 'num', d: 0 }, { k: 'max', l: 'Max', t: 'num', d: 100 },
    { k: 'color', l: 'Füllfarbe', t: 'color', d: '#3b82f6' }, { k: 'showValue', l: 'Wert anzeigen', t: 'bool', d: true }],
  render(e) {
    const { w, h } = e;
    const ry = Math.min(w * 0.18, h * 0.2);
    const id = `clip-${e.id}`;
    const ticks = [0.25, 0.5, 0.75].map((f) => `<line x1="4" x2="12" y1="${h - f * h}" y2="${h - f * h}" class="tick"/>`).join('');
    return `<defs><clipPath id="${id}"><rect x="2" y="2" width="${w - 4}" height="${h - 4}" rx="${w / 2 - 2}" ry="${ry}"/></clipPath></defs>
      <rect x="0" y="0" width="${w}" height="${h}" rx="${w / 2}" ry="${ry}" class="vessel"/>
      <g clip-path="url(#${id})"><rect data-r="lvl" class="lvl" x="0" y="0" width="${w}" height="${h}" fill="${esc(e.p.color)}" opacity=".85" style="transform:scaleY(0)"/>
      <rect x="${w * 0.12}" y="0" width="${w * 0.1}" height="${h}" fill="#fff" opacity=".07"/></g>
      <rect x="0" y="0" width="${w}" height="${h}" rx="${w / 2}" ry="${ry}" class="vessel-line"/>${ticks}
      <text data-r="val" class="sym-value" x="${w / 2}" y="${h / 2 + 6}" text-anchor="middle"></text>${label(e, 'top')}`;
  },
  update(g, e, ctx) {
    const v = ctx.v(e.p.levelTag);
    const p = Math.min(1, Math.max(0, (n(v) - n(e.p.min)) / ((n(e.p.max, 100) - n(e.p.min)) || 1)));
    g.querySelector('[data-r=lvl]').style.transform = `scaleY(${e.p.levelTag ? p : 0})`;
    g.querySelector('[data-r=val]').textContent = e.p.showValue && e.p.levelTag ? ctx.f(e.p.levelTag) : '';
  },
});

// ---------------------------------------------------------------- Pufferspeicher (Schichtung)
def({
  type: 'buffer', name: 'Pufferspeicher', cat: 'Behälter', w: 110, h: 220,
  props: [P.label('Pufferspeicher'), { k: 'tTop', l: 'Temperatur oben', t: 'tag' }, { k: 'tMid', l: 'Temperatur Mitte', t: 'tag' }, { k: 'tBot', l: 'Temperatur unten', t: 'tag' },
    { k: 'tMin', l: 'Temp. kalt', t: 'num', d: 20 }, { k: 'tMax', l: 'Temp. heiß', t: 'num', d: 75 }, { k: 'showValue', l: 'Werte anzeigen', t: 'bool', d: true }],
  render(e) {
    const { w, h } = e;
    const ry = Math.min(w * 0.22, h * 0.15);
    const gid = `grad-${e.id}`;
    const txt = (y, r) => `<text data-r="${r}" class="sym-value sm" x="${w / 2}" y="${y}" text-anchor="middle"></text>`;
    return `<defs><linearGradient id="${gid}" x1="0" y1="0" x2="0" y2="1">
        <stop data-r="s0" offset="5%" stop-color="#64748b"/><stop data-r="s1" offset="50%" stop-color="#64748b"/><stop data-r="s2" offset="95%" stop-color="#64748b"/></linearGradient></defs>
      <rect x="0" y="0" width="${w}" height="${h}" rx="${w / 2}" ry="${ry}" fill="url(#${gid})" class="vessel-line" style="fill:url(#${gid})"/>
      <rect x="${w * 0.12}" y="${ry}" width="${w * 0.1}" height="${h - 2 * ry}" fill="#fff" opacity=".1"/>
      ${txt(h * 0.2, 'v0')}${txt(h * 0.52, 'v1')}${txt(h * 0.84, 'v2')}${label(e, 'top')}`;
  },
  update(g, e, ctx) {
    const keys = ['tTop', 'tMid', 'tBot'];
    keys.forEach((k, i) => {
      const id = e.p[k];
      const fallback = e.p[keys[i === 1 ? 0 : 1]] || e.p.tTop;
      g.querySelector(`[data-r=s${i}]`).setAttribute('stop-color', tempColor(ctx.v(id || fallback), n(e.p.tMin, 20), n(e.p.tMax, 75)));
      g.querySelector(`[data-r=v${i}]`).textContent = e.p.showValue && id ? ctx.f(id) : '';
    });
  },
});

// ---------------------------------------------------------------- Kessel / Wärmeerzeuger
def({
  type: 'boiler', name: 'Heizkessel', cat: 'Wärmeerzeuger', w: 120, h: 170,
  props: [P.label('Kessel'), { k: 'burnerTag', l: 'Brenner EIN', t: 'tag' }, { k: 'modTag', l: 'Modulation %', t: 'tag' }, { k: 'tempTag', l: 'Kesseltemperatur', t: 'tag' }, P.fault],
  render(e) {
    const { w, h } = e;
    const fx = w / 2;
    const base = h - 16;
    const fh = h * 0.3;
    const flame = (s, cls) => {
      const H = fh * s;
      const W = H * 0.55;
      return `<path class="${cls}" d="M${fx},${base - H} C${fx + W},${base - H * 0.45} ${fx + W * 0.9},${base} ${fx},${base} C${fx - W * 0.9},${base} ${fx - W},${base - H * 0.45} ${fx},${base - H} Z"/>`;
    };
    return `<rect x="0" y="0" width="${w}" height="${h}" rx="10" class="agg-body"/>
      <rect x="${w * 0.12}" y="${h * 0.08}" width="${w * 0.76}" height="${h * 0.24}" rx="4" class="display"/>
      <text data-r="temp" class="sym-value" x="${w / 2}" y="${h * 0.08 + h * 0.12 + 6}" text-anchor="middle"></text>
      <rect x="${w * 0.18}" y="${h * 0.42}" width="${w * 0.64}" height="${h * 0.5}" rx="6" class="firebox"/>
      <g data-r="flame" class="flame-g"><g class="flame">${flame(1, 'fl-o')}${flame(0.62, 'fl-i')}</g></g>
      <line x1="${w * 0.22}" x2="${w * 0.78}" y1="${base + 2}" y2="${base + 2}" class="burner-bar"/>
      ${label(e, 'top')}`;
  },
  update(g, e, ctx) {
    const on = e.p.burnerTag ? ctx.b(e.p.burnerTag) : false;
    const st = e.p.faultTag && ctx.b(e.p.faultTag) ? 'fault' : on ? 'run' : 'stop';
    applyAgg(g, st);
    const fl = g.querySelector('[data-r=flame]');
    const mod = e.p.modTag ? n(ctx.v(e.p.modTag), 100) : 100;
    const s = on ? 0.45 + 0.55 * Math.min(1, Math.max(0, mod / 100)) : 0;
    fl.style.transform = `scale(${s})`;
    fl.style.opacity = on ? 1 : 0;
    g.querySelector('[data-r=temp]').textContent = e.p.tempTag ? ctx.f(e.p.tempTag) : '';
  },
});

// ---------------------------------------------------------------- Wärmepumpe
def({
  type: 'heatpump', name: 'Wärmepumpe', cat: 'Wärmeerzeuger', w: 130, h: 110,
  props: [P.label('Wärmepumpe'), P.run, P.fault, { k: 'tempTag', l: 'Temperatur', t: 'tag' }],
  render(e) {
    const { w, h } = e;
    const r = Math.min(h * 0.32, w * 0.2);
    const cx = w - r - 12;
    const cy = h / 2;
    const blades = [0, 90, 180, 270].map((a) => `<path d="M0,0 C${r * 0.3},${-r * 0.2} ${r * 0.55},${-r * 0.2} ${r * 0.85},0 C${r * 0.55},${r * 0.15} ${r * 0.3},${r * 0.1} 0,0Z" transform="rotate(${a})"/>`).join('');
    return `<rect x="0" y="0" width="${w}" height="${h}" rx="8" class="agg-body"/>
      <circle cx="${cx}" cy="${cy}" r="${r}" class="fan-ring"/>
      <g transform="translate(${cx},${cy})"><g class="spin-el blades">${blades}</g></g>
      <text x="14" y="${h * 0.38}" class="sym-title">WP</text>
      <text data-r="temp" class="sym-value sm" x="14" y="${h * 0.72}"></text>${label(e, 'top')}`;
  },
  update(g, e, ctx) {
    const st = aggState(e, ctx);
    applyAgg(g, st);
    g.querySelector('.spin-el').classList.toggle('spin', st === 'run');
    g.querySelector('[data-r=temp]').textContent = e.p.tempTag ? ctx.f(e.p.tempTag) : '';
  },
});

// ---------------------------------------------------------------- Solarkollektor
def({
  type: 'solar', name: 'Solarkollektor', cat: 'Wärmeerzeuger', w: 150, h: 80,
  props: [P.label('Solar'), { k: 'tempTag', l: 'Kollektortemperatur', t: 'tag' }, { k: 'activeTag', l: 'Aktiv (Pumpe)', t: 'tag' }],
  render(e) {
    const { w, h } = e;
    const sk = w * 0.18;
    const lines = [];
    for (let i = 1; i < 6; i++) { const x = (w - sk) * (i / 6); lines.push(`<line x1="${x + sk}" y1="2" x2="${x}" y2="${h - 2}"/>`); }
    return `<path d="M${sk},0 H${w} L${w - sk},${h} H0 Z" class="solar"/>
      <g class="solar-lines">${lines.join('')}<line x1="${sk / 2}" y1="${h / 2}" x2="${w - sk / 2}" y2="${h / 2}"/></g>
      <text data-r="temp" class="sym-value sm" x="${w / 2}" y="${h + 18}" text-anchor="middle"></text>${label(e, 'top')}`;
  },
  update(g, e, ctx) {
    g.classList.toggle('st-run', e.p.activeTag ? ctx.b(e.p.activeTag) : false);
    g.querySelector('[data-r=temp]').textContent = e.p.tempTag ? ctx.f(e.p.tempTag) : '';
  },
});

// ---------------------------------------------------------------- Pumpe
def({
  type: 'pump', name: 'Pumpe', kw: 'aktor motor', cat: 'Aggregate', w: 56, h: 56,
  props: [P.label('P1'), P.run, P.fault],
  render(e) {
    const r = Math.min(e.w, e.h) / 2 - 2;
    const cx = e.w / 2;
    const cy = e.h / 2;
    const tri = `${cx + r},${cy} ${cx - r * 0.5},${cy - r * 0.866} ${cx - r * 0.5},${cy + r * 0.866}`;
    const imp = [0, 120, 240].map((a) => `<path d="M0,0 Q${r * 0.25},${-r * 0.45} ${r * 0.05},${-r * 0.7}" transform="rotate(${a})"/>`).join('');
    return `<circle cx="${cx}" cy="${cy}" r="${r}" class="agg-body"/>
      <g transform="translate(${cx},${cy})"><g class="spin-el impeller">${imp}<circle r="${r * 0.12}"/></g></g>
      <polygon points="${tri}" class="pump-tri"/>${label(e)}`;
  },
  update(g, e, ctx) {
    const st = aggState(e, ctx);
    applyAgg(g, st);
    g.querySelector('.spin-el').classList.toggle('spin', st === 'run');
  },
});

// ---------------------------------------------------------------- Lüfter
def({
  type: 'fan', name: 'Lüfter', cat: 'Aggregate', w: 60, h: 60,
  props: [P.label('Lüfter'), P.run, P.fault],
  render(e) {
    const r = Math.min(e.w, e.h) / 2 - 2;
    const blades = [0, 90, 180, 270].map((a) => `<path d="M0,0 C${r * 0.3},${-r * 0.25} ${r * 0.55},${-r * 0.25} ${r * 0.85},0 C${r * 0.55},${r * 0.15} ${r * 0.3},${r * 0.1} 0,0Z" transform="rotate(${a})"/>`).join('');
    return `<circle cx="${e.w / 2}" cy="${e.h / 2}" r="${r}" class="agg-body"/>
      <g transform="translate(${e.w / 2},${e.h / 2})"><g class="spin-el blades">${blades}</g></g>${label(e)}`;
  },
  update(g, e, ctx) {
    const st = aggState(e, ctx);
    applyAgg(g, st);
    g.querySelector('.spin-el').classList.toggle('spin', st === 'run');
  },
});

// ---------------------------------------------------------------- Ventil (2-Wege)
def({
  type: 'valve', name: 'Ventil', kw: 'aktor klappe', cat: 'Armaturen', w: 56, h: 48,
  props: [P.label('V1'), { k: 'openTag', l: 'Rückmeldung offen / Stellung %', t: 'tag' }, P.fault,
    { k: 'actuator', l: 'Antrieb zeichnen', t: 'bool', d: true }, { k: 'showPos', l: 'Stellung in % anzeigen', t: 'bool', d: false }],
  render(e) {
    const { w, h } = e;
    const top = e.p.actuator ? h * 0.4 : 0;
    const cy = top + (h - top) / 2;
    const act = e.p.actuator
      ? `<line x1="${w / 2}" y1="${top * 0.7}" x2="${w / 2}" y2="${cy}" class="stem"/><rect x="${w * 0.3}" y="0" width="${w * 0.4}" height="${top * 0.7}" rx="3" class="actuator"/>`
      : '';
    return `${act}<polygon data-r="body" class="valve-body" points="0,${top} ${w / 2},${cy} 0,${h}"/>
      <polygon class="valve-body" points="${w},${top} ${w / 2},${cy} ${w},${h}"/>
      <text data-r="pos" class="sym-value sm" x="${w + 4}" y="${cy + 5}"></text>${label(e)}`;
  },
  update(g, e, ctx) {
    let st = 'unknown';
    let pos = '';
    if (e.p.faultTag && ctx.b(e.p.faultTag)) st = 'fault';
    else if (e.p.openTag && ctx.good(e.p.openTag)) {
      const v = ctx.v(e.p.openTag);
      st = (typeof v === 'boolean' ? v : n(v) > 0.5) ? 'run' : 'stop';
      if (typeof v === 'number' && e.p.showPos) pos = `${Math.round(v)} %`;
    } else if (!e.p.openTag) st = 'stop';
    applyAgg(g, st);
    g.querySelector('[data-r=pos]').textContent = pos;
  },
});

// ---------------------------------------------------------------- 3-Wege-Mischer
def({
  type: 'valve3', name: '3-Wege-Mischer', cat: 'Armaturen', w: 60, h: 60,
  props: [P.label('M1'), { k: 'posTag', l: 'Stellung % (Weg A)', t: 'tag' }, { k: 'actuator', l: 'Antrieb zeichnen', t: 'bool', d: true }],
  render(e) {
    const { w, h } = e;
    const top = e.p.actuator ? h * 0.28 : 0;
    const cx = w / 2;
    const cy = top + (h - top) * 0.36;
    const t = Math.min((h - top) * 0.36, w * 0.25);
    const act = e.p.actuator ? `<line x1="${cx}" y1="${top * 0.7}" x2="${cx}" y2="${cy}" class="stem"/><circle cx="${cx}" cy="${top * 0.45}" r="${top * 0.42}" class="actuator"/><text x="${cx}" y="${top * 0.45 + 4}" text-anchor="middle" class="act-m">M</text>` : '';
    return `${act}<polygon data-r="a" class="valve-body" points="0,${cy - t} 0,${cy + t} ${cx},${cy}"/>
      <polygon class="valve-body st-ab" points="${w},${cy - t} ${w},${cy + t} ${cx},${cy}"/>
      <polygon data-r="b" class="valve-body" points="${cx - t},${h} ${cx + t},${h} ${cx},${cy}"/>
      <text data-r="pos" class="sym-value sm" x="${w + 4}" y="${h - 4}"></text>${label(e, e.p.actuator ? 'tr' : 'bottom')}`;
  },
  update(g, e, ctx) {
    const v = n(ctx.v(e.p.posTag), NaN);
    const has = e.p.posTag && isFinite(v);
    const p = has ? Math.min(1, Math.max(0, v / 100)) : 0.5;
    g.querySelector('[data-r=a]').style.fillOpacity = 0.15 + 0.85 * p;
    g.querySelector('[data-r=b]').style.fillOpacity = 0.15 + 0.85 * (1 - p);
    g.querySelector('[data-r=pos]').textContent = has ? `${Math.round(v)} %` : '';
  },
});

// ---------------------------------------------------------------- Wärmetauscher
def({
  type: 'hex', name: 'Wärmetauscher', cat: 'Armaturen', w: 60, h: 120,
  props: [P.label('WT'), { k: 'activeTag', l: 'Aktiv', t: 'tag' }],
  render(e) {
    const { w, h } = e;
    const pts = [];
    const steps = 8;
    for (let i = 0; i <= steps; i++) pts.push(`${i % 2 ? w * 0.8 : w * 0.2},${h * 0.08 + (h * 0.84 * i) / steps}`);
    return `<rect x="0" y="0" width="${w}" height="${h}" rx="6" class="agg-body"/><polyline points="${pts.join(' ')}" class="hex-line"/>${label(e)}`;
  },
  update(g, e, ctx) { g.classList.toggle('st-run', e.p.activeTag ? ctx.b(e.p.activeTag) : false); },
});

// ---------------------------------------------------------------- Heizkörper / Verbraucher
def({
  type: 'radiator', name: 'Heizkörper', cat: 'Verbraucher', w: 110, h: 64,
  props: [P.label('Heizkreis'), { k: 'tempTag', l: 'Vorlauftemperatur', t: 'tag' }, { k: 'tMin', l: 'Temp. kalt', t: 'num', d: 20 }, { k: 'tMax', l: 'Temp. heiß', t: 'num', d: 70 }],
  render(e) {
    const { w, h } = e;
    const cnt = Math.max(3, Math.floor(w / 13));
    const rw = w / cnt;
    let ribs = '';
    for (let i = 0; i < cnt; i++) ribs += `<rect x="${i * rw + 1.5}" y="0" width="${rw - 3}" height="${h}" rx="${(rw - 3) / 2}"/>`;
    return `<g data-r="ribs" class="ribs">${ribs}</g>
      <rect x="0" y="${h * 0.12}" width="${w}" height="4" class="rib-bar"/><rect x="0" y="${h * 0.88 - 4}" width="${w}" height="4" class="rib-bar"/>${label(e)}`;
  },
  update(g, e, ctx) {
    g.querySelector('[data-r=ribs]').style.fill = e.p.tempTag ? tempColor(ctx.v(e.p.tempTag), n(e.p.tMin, 20), n(e.p.tMax, 70)) : '';
  },
});

// ---------------------------------------------------------------- Fühler
def({
  type: 'sensor', name: 'Messstelle', kw: 'fühler sensor temperatur druck durchfluss füllstand ph ti pi fi li qi', cat: 'Anzeigen', w: 130, h: 34,
  props: [{ k: 'tag', l: 'Variable', t: 'tag' }, { k: 'prefix', l: 'Messgröße', t: 'sel', d: 'TI', o: [['TI', 'TI – Temperatur'], ['PI', 'PI – Druck'], ['FI', 'FI – Durchfluss'], ['LI', 'LI – Füllstand'], ['QI', 'QI – Qualität (pH, °P, O₂, CO₂)'], ['MI', 'MI – Feuchte'], ['JI', 'JI – Leistung / Energie'], ['SI', 'SI – Drehzahl'], ['TIA', 'TIA – Temperatur mit Alarm'], ['PIA', 'PIA – Druck mit Alarm'], ['XI', 'XI – Sonstiges']] }, { k: 'dec', l: 'Nachkommastellen (leer = Variable)', t: 'num', d: '' }],
  render(e) {
    const { w, h } = e;
    const r = h / 2 - 1;
    return `<circle cx="${r + 1}" cy="${h / 2}" r="${r}" class="bubble"/><text x="${r + 1}" y="${h / 2 + 4}" text-anchor="middle" class="bubble-t">${esc(e.p.prefix)}</text>
      <line x1="${2 * r + 1}" y1="${h / 2}" x2="${2 * r + 8}" y2="${h / 2}" class="stem"/>
      <rect data-r="box" x="${2 * r + 8}" y="2" width="${w - 2 * r - 9}" height="${h - 4}" rx="4" class="valbox"/>
      <text data-r="val" x="${w - 8}" y="${h / 2 + 5}" text-anchor="end" class="sym-value"></text>`;
  },
  update(g, e, ctx) {
    g.querySelector('[data-r=val]').textContent = e.p.tag ? ctx.f(e.p.tag, e.p.dec) : '—';
    g.classList.toggle('alarm', !!(e.p.tag && ctx.alarm(e.p.tag)));
    g.classList.toggle('bad', !!(e.p.tag && !ctx.good(e.p.tag)));
  },
});

// ---------------------------------------------------------------- Wertanzeige
def({
  type: 'value', name: 'Wertanzeige', cat: 'Anzeigen', w: 150, h: 58,
  props: [{ k: 'tag', l: 'Variable', t: 'tag' }, P.label('Wert'), { k: 'dec', l: 'Nachkommastellen (leer = Variable)', t: 'num', d: '' },
    { k: 'bg', l: 'Hintergrund', t: 'color', d: '#0f172a' }, { k: 'color', l: 'Textfarbe', t: 'color', d: '#e2e8f0' }],
  render(e) {
    const { w, h } = e;
    const fs = Math.max(12, Math.min(h * 0.42, w / 6));
    return `<rect data-r="box" x="0" y="0" width="${w}" height="${h}" rx="6" fill="${esc(e.p.bg)}" class="valbox"/>
      <text x="8" y="${Math.min(16, h * 0.3)}" class="sym-cap">${esc(e.p.label)}</text>
      <text data-r="val" x="${w - 8}" y="${h - h * 0.18}" text-anchor="end" fill="${esc(e.p.color)}" style="font-size:${fs}px" class="sym-big"></text>`;
  },
  update(g, e, ctx) {
    g.querySelector('[data-r=val]').textContent = e.p.tag ? ctx.f(e.p.tag, e.p.dec) : '—';
    g.classList.toggle('alarm', !!(e.p.tag && ctx.alarm(e.p.tag)));
    g.classList.toggle('bad', !!(e.p.tag && !ctx.good(e.p.tag)));
  },
});

// ---------------------------------------------------------------- Zustandstext
def({
  type: 'state', name: 'Zustandstext', cat: 'Anzeigen', w: 150, h: 40,
  props: [{ k: 'tag', l: 'Variable', t: 'tag' }, P.label(''), { k: 'map', l: 'Texte (Wert=Text, je Zeile)', t: 'area', d: '0=Aus\n1=Automatik\n2=Hand' },
    { k: 'colors', l: 'Farben (Wert=Farbe, je Zeile)', t: 'area', d: '0=#64748b\n1=#16a34a\n2=#d97706' }],
  render(e) {
    return `<rect data-r="box" x="0" y="0" width="${e.w}" height="${e.h}" rx="${e.h / 2}" class="statebox"/>
      <text data-r="val" x="${e.w / 2}" y="${e.h / 2 + 5}" text-anchor="middle" class="sym-value"></text>${label(e, 'top')}`;
  },
  update(g, e, ctx) {
    const parse = (s) => Object.fromEntries(String(s || '').split(/[\n;]/).map((l) => l.split('=')).filter((a) => a.length >= 2).map(([k, ...v]) => [k.trim().toLowerCase(), v.join('=').trim()]));
    const v = ctx.v(e.p.tag);
    const key = typeof v === 'boolean' ? (v ? '1' : '0') : String(v == null ? '' : Math.round(Number(v) * 1000) / 1000).toLowerCase();
    const alt = typeof v === 'boolean' ? (v ? 'true' : 'false') : key;
    const tm = parse(e.p.map);
    const cm = parse(e.p.colors);
    g.querySelector('[data-r=val]').textContent = !e.p.tag ? '—' : !ctx.good(e.p.tag) ? '###' : (tm[key] ?? tm[alt] ?? String(v));
    g.querySelector('[data-r=box]').style.fill = cm[key] ?? cm[alt] ?? '#334155';
  },
});

// ---------------------------------------------------------------- Balken
def({
  type: 'bar', name: 'Balkenanzeige', cat: 'Anzeigen', w: 40, h: 160,
  props: [{ k: 'tag', l: 'Variable', t: 'tag' }, P.label(''), { k: 'min', l: 'Min', t: 'num', d: 0 }, { k: 'max', l: 'Max', t: 'num', d: 100 },
    { k: 'color', l: 'Farbe', t: 'color', d: '#22c55e' }, { k: 'horizontal', l: 'Horizontal', t: 'bool', d: false }],
  render(e) {
    const { w, h } = e;
    const hz = e.p.horizontal;
    return `<rect x="0" y="0" width="${w}" height="${h}" rx="4" class="bar-bg"/>
      <rect data-r="fill" x="2" y="2" width="${w - 4}" height="${h - 4}" rx="3" fill="${esc(e.p.color)}" class="lvl ${hz ? 'hz' : ''}" style="transform:scale${hz ? 'X' : 'Y'}(0)"/>
      <text data-r="val" x="${w / 2}" y="${h + 16}" text-anchor="middle" class="sym-value sm"></text>${label(e, 'top')}`;
  },
  update(g, e, ctx) {
    const p = Math.min(1, Math.max(0, (n(ctx.v(e.p.tag)) - n(e.p.min)) / ((n(e.p.max, 100) - n(e.p.min)) || 1)));
    g.querySelector('[data-r=fill]').style.transform = `scale${e.p.horizontal ? 'X' : 'Y'}(${e.p.tag ? p : 0})`;
    g.querySelector('[data-r=val]').textContent = e.p.tag ? ctx.f(e.p.tag) : '';
  },
});

// ---------------------------------------------------------------- Rundinstrument
def({
  type: 'gauge', name: 'Rundinstrument', cat: 'Anzeigen', w: 150, h: 150,
  props: [{ k: 'tag', l: 'Variable', t: 'tag' }, P.label(''), { k: 'min', l: 'Min', t: 'num', d: 0 }, { k: 'max', l: 'Max', t: 'num', d: 100 }, { k: 'color', l: 'Farbe', t: 'color', d: '#38bdf8' }],
  render(e) {
    const s = Math.min(e.w, e.h);
    const cx = e.w / 2;
    const cy = e.h / 2;
    const r = s / 2 - 10;
    const a0 = 135;
    const a1 = 405;
    const pt = (a) => [cx + r * Math.cos((a * Math.PI) / 180), cy + r * Math.sin((a * Math.PI) / 180)];
    const [x0, y0] = pt(a0);
    const [x1, y1] = pt(a1);
    const d = `M${r1(x0)},${r1(y0)} A${r},${r} 0 1 1 ${r1(x1)},${r1(y1)}`;
    return `<path d="${d}" class="gauge-bg" stroke-width="${s * 0.08}"/>
      <path data-r="arc" d="${d}" pathLength="100" stroke="${esc(e.p.color)}" stroke-width="${s * 0.08}" class="gauge-arc" stroke-dasharray="0 100"/>
      <g transform="translate(${cx},${cy})"><g data-r="needle" class="needle"><line x1="0" y1="0" x2="${r * 0.78}" y2="0"/></g><circle r="${s * 0.04}" class="needle-hub"/></g>
      <text data-r="val" x="${cx}" y="${cy + r * 0.55}" text-anchor="middle" class="sym-value"></text>
      <text x="${r1(x0) + 4}" y="${r1(y0) + 14}" class="sym-cap" text-anchor="middle">${esc(e.p.min)}</text>
      <text x="${r1(x1) - 4}" y="${r1(y1) + 14}" class="sym-cap" text-anchor="middle">${esc(e.p.max)}</text>${label(e)}`;
  },
  update(g, e, ctx) {
    const p = Math.min(1, Math.max(0, (n(ctx.v(e.p.tag)) - n(e.p.min)) / ((n(e.p.max, 100) - n(e.p.min)) || 1)));
    const pp = e.p.tag ? p : 0;
    g.querySelector('[data-r=arc]').setAttribute('stroke-dasharray', `${(pp * 100).toFixed(2)} 100`);
    g.querySelector('[data-r=needle]').style.transform = `rotate(${135 + pp * 270}deg)`;
    g.querySelector('[data-r=val]').textContent = e.p.tag ? ctx.f(e.p.tag) : '';
  },
});

// ---------------------------------------------------------------- Meldeleuchte
def({
  type: 'lamp', name: 'Meldeleuchte', cat: 'Anzeigen', w: 150, h: 30,
  props: [{ k: 'tag', l: 'Variable', t: 'tag' }, P.label('Meldung'), { k: 'colorOn', l: 'Farbe EIN', t: 'color', d: '#22c55e' }, { k: 'colorOff', l: 'Farbe AUS', t: 'color', d: '#334155' },
    { k: 'blink', l: 'Blinken wenn EIN', t: 'bool', d: false }, { k: 'invert', l: 'Invertieren', t: 'bool', d: false }],
  render(e) {
    const r = e.h / 2 - 2;
    return `<circle data-r="lamp" cx="${r + 2}" cy="${e.h / 2}" r="${r}" class="lamp"/><circle cx="${r * 0.7 + 2}" cy="${e.h / 2 - r * 0.35}" r="${r * 0.3}" fill="#fff" opacity=".25"/>
      <text x="${2 * r + 10}" y="${e.h / 2 + 5}" class="sym-text">${esc(e.p.label)}</text>`;
  },
  update(g, e, ctx) {
    let on = e.p.tag ? ctx.b(e.p.tag) : false;
    if (e.p.invert) on = !on;
    const l = g.querySelector('[data-r=lamp]');
    l.style.fill = on ? e.p.colorOn : e.p.colorOff;
    l.style.filter = on ? `drop-shadow(0 0 6px ${e.p.colorOn})` : '';
    l.classList.toggle('blink', on && !!e.p.blink);
  },
});

// ---------------------------------------------------------------- Schaltfläche
def({
  type: 'button', name: 'Navigations-Schaltfläche', cat: 'Navigation', w: 150, h: 44,
  props: [P.label('Zur Seite'), { k: 'page', l: 'Zielseite', t: 'page' }, { k: 'color', l: 'Farbe', t: 'color', d: '#2563eb' }],
  render(e) {
    return `<rect data-r="btn" x="0" y="0" width="${e.w}" height="${e.h}" rx="8" class="btn" fill="${esc(e.p.color)}"/>
      <text x="${e.w / 2}" y="${e.h / 2 + 5}" text-anchor="middle" class="btn-t">${esc(e.p.label)}</text>`;
  },
  // Nur lesend: Schaltflächen wechseln ausschließlich die Seite
  click(e, ctx) { if (e.p.page) ctx.nav(e.p.page); },
});

// ---------------------------------------------------------------- Sollwert
def({
  type: 'setpoint', name: 'Sollwert-Anzeige', cat: 'Anzeigen', w: 160, h: 44,
  props: [{ k: 'tag', l: 'Variable', t: 'tag' }, P.label('Sollwert'), { k: 'dec', l: 'Nachkommastellen (leer = Variable)', t: 'num', d: '' }],
  render(e) {
    const { w, h } = e;
    return `<rect x="0" y="0" width="${w}" height="${h}" rx="6" class="setbox"/>
      <text data-r="val" x="${w - 12}" y="${h / 2 + 6}" text-anchor="end" class="sym-value"></text>${label(e, 'top')}`;
  },
  update(g, e, ctx) { g.querySelector('[data-r=val]').textContent = e.p.tag ? ctx.f(e.p.tag, e.p.dec) : '—'; },
});

// ---------------------------------------------------------------- Text
def({
  type: 'text', name: 'Text', cat: 'Grafik', w: 220, h: 32,
  props: [{ k: 'text', l: 'Text', t: 'text', d: 'Beschriftung' }, { k: 'size', l: 'Schriftgröße', t: 'num', d: 18 }, { k: 'color', l: 'Farbe', t: 'color', d: '#e2e8f0' },
    { k: 'bold', l: 'Fett', t: 'bool', d: false }, { k: 'align', l: 'Ausrichtung', t: 'sel', d: 'start', o: [['start', 'Links'], ['middle', 'Mitte'], ['end', 'Rechts']] },
    { k: 'tag', l: 'Variable anhängen (optional)', t: 'tag' }],
  render(e) {
    const x = e.p.align === 'middle' ? e.w / 2 : e.p.align === 'end' ? e.w : 0;
    return `<text data-r="t" x="${x}" y="${e.h / 2 + n(e.p.size, 18) * 0.35}" text-anchor="${esc(e.p.align)}" fill="${esc(e.p.color)}" style="font-size:${n(e.p.size, 18)}px;font-weight:${e.p.bold ? 700 : 400}">${esc(e.p.text)}</text>`;
  },
  update(g, e, ctx) { if (e.p.tag) g.querySelector('[data-r=t]').textContent = `${e.p.text} ${ctx.f(e.p.tag)}`; },
});

// ---------------------------------------------------------------- Rahmen
def({
  type: 'rect', name: 'Rahmen / Bereich', cat: 'Grafik', w: 320, h: 220, back: true,
  props: [{ k: 'title', l: 'Titel', t: 'text', d: 'Bereich' }, { k: 'stroke', l: 'Rahmenfarbe', t: 'color', d: '#475569' }, { k: 'fill', l: 'Füllung', t: 'color', d: '#1e293b' },
    { k: 'opacity', l: 'Deckkraft Füllung (0–1)', t: 'num', d: 0.5 }, { k: 'dashed', l: 'Gestrichelt', t: 'bool', d: false }, { k: 'radius', l: 'Eckenradius', t: 'num', d: 10 }],
  render(e) {
    return `<rect x="0" y="0" width="${e.w}" height="${e.h}" rx="${n(e.p.radius, 10)}" fill="${esc(e.p.fill)}" fill-opacity="${n(e.p.opacity, 0.5)}" stroke="${esc(e.p.stroke)}" stroke-width="1.5" ${e.p.dashed ? 'stroke-dasharray="6 5"' : ''}/>
      ${e.p.title ? `<text x="12" y="22" class="frame-title">${esc(e.p.title)}</text>` : ''}`;
  },
});

// ---------------------------------------------------------------- Bild
def({
  type: 'image', name: 'Bild', cat: 'Grafik', w: 200, h: 150, back: true,
  props: [{ k: 'src', l: 'Bild (URL oder Datei)', t: 'image', d: '' }, { k: 'fit', l: 'Seitenverhältnis', t: 'sel', d: 'xMidYMid meet', o: [['xMidYMid meet', 'Einpassen'], ['xMidYMid slice', 'Füllen'], ['none', 'Strecken']] }],
  render(e) {
    if (!e.p.src) return `<rect width="${e.w}" height="${e.h}" class="img-ph"/><text x="${e.w / 2}" y="${e.h / 2}" text-anchor="middle" class="sym-cap">Bild wählen</text>`;
    return `<image href="${esc(e.p.src)}" width="${e.w}" height="${e.h}" preserveAspectRatio="${esc(e.p.fit)}"/>`;
  },
});

// ---------------------------------------------------------------- Trend
def({
  type: 'trend', name: 'Trendkurve', cat: 'Anzeigen', w: 420, h: 200, trend: true,
  props: [P.label('Trend'), { k: 'tag1', l: 'Variable 1', t: 'tag' }, { k: 'c1', l: 'Farbe 1', t: 'color', d: '#f97316' },
    { k: 'tag2', l: 'Variable 2', t: 'tag' }, { k: 'c2', l: 'Farbe 2', t: 'color', d: '#38bdf8' },
    { k: 'tag3', l: 'Variable 3', t: 'tag' }, { k: 'c3', l: 'Farbe 3', t: 'color', d: '#a3e635' },
    { k: 'span', l: 'Zeitraum (Minuten)', t: 'num', d: 10 }, { k: 'min', l: 'Y-Min (leer = auto)', t: 'num', d: '' }, { k: 'max', l: 'Y-Max (leer = auto)', t: 'num', d: '' }],
  render(e) {
    const { w, h } = e;
    const grid = [0.25, 0.5, 0.75].map((f) => `<line x1="40" x2="${w - 8}" y1="${28 + (h - 50) * f}" y2="${28 + (h - 50) * f}"/>`).join('');
    return `<rect width="${w}" height="${h}" rx="6" class="trend-bg"/><g class="trend-grid">${grid}</g>
      <rect x="40" y="28" width="${w - 48}" height="${h - 50}" class="trend-area"/>
      <text x="10" y="18" class="sym-cap">${esc(e.p.label)}</text><g data-r="legend"></g>
      <text data-r="ymax" x="36" y="34" text-anchor="end" class="sym-cap"></text><text data-r="ymin" x="36" y="${h - 22}" text-anchor="end" class="sym-cap"></text>
      <text x="40" y="${h - 6}" class="sym-cap">−${esc(e.p.span)} min</text><text x="${w - 8}" y="${h - 6}" text-anchor="end" class="sym-cap">jetzt</text>
      <polyline data-r="l1" class="trend-line"/><polyline data-r="l2" class="trend-line"/><polyline data-r="l3" class="trend-line"/>`;
  },
  update(g, e, ctx) {
    const { w, h } = e;
    const span = n(e.p.span, 10) * 60000;
    const now = Date.now();
    const series = [1, 2, 3].map((i) => ({ id: e.p[`tag${i}`], c: e.p[`c${i}`] })).map((s) => ({ ...s, data: s.id ? ctx.history(s.id).filter((p) => p[0] >= now - span) : [] }));
    let lo = Infinity;
    let hi = -Infinity;
    series.forEach((s) => s.data.forEach((p) => { lo = Math.min(lo, p[1]); hi = Math.max(hi, p[1]); }));
    if (e.p.min !== '' && e.p.min != null) lo = n(e.p.min);
    if (e.p.max !== '' && e.p.max != null) hi = n(e.p.max);
    if (!isFinite(lo) || !isFinite(hi)) { lo = 0; hi = 1; }
    if (hi - lo < 1e-6) { hi += 1; lo -= 1; }
    const pad = (hi - lo) * 0.05;
    if (e.p.min === '' || e.p.min == null) lo -= pad;
    if (e.p.max === '' || e.p.max == null) hi += pad;
    const X = (t) => 40 + ((t - (now - span)) / span) * (w - 48);
    const Y = (v) => 28 + (h - 50) * (1 - (v - lo) / (hi - lo));
    series.forEach((s, i) => {
      const pl = g.querySelector(`[data-r=l${i + 1}]`);
      pl.setAttribute('stroke', s.c || '#fff');
      pl.setAttribute('points', s.data.map((p) => `${X(p[0]).toFixed(1)},${Y(p[1]).toFixed(1)}`).join(' '));
    });
    g.querySelector('[data-r=ymax]').textContent = Number(hi.toFixed(1));
    g.querySelector('[data-r=ymin]').textContent = Number(lo.toFixed(1));
    const leg = series.filter((s) => s.id).map((s, i) => `<rect x="${w - 8 - (series.filter((x) => x.id).length - i) * 165 + 4}" y="9" width="10" height="10" rx="2" fill="${esc(s.c)}"/><text x="${w - 8 - (series.filter((x) => x.id).length - i) * 165 + 18}" y="18" class="sym-cap">${esc((ctx.tag(s.id)?.name || (String(s.id).startsWith('ha:') ? ctx.ha(s.id.slice(3))?.a?.friendly_name || s.id.slice(3) : '')).slice(0, 14))}: ${esc(ctx.f(s.id))}</text>`).join('');
    g.querySelector('[data-r=legend]').innerHTML = leg;
  },
});

// =================================================================== Brauerei & Prozess
const MEDIA = [['wuerze', 'Würze'], ['bier', 'Bier'], ['maische', 'Maische'], ['wasser', 'Wasser'], ['malz', 'Malz / Schrot'], ['hefe', 'Hefe'], ['cip', 'CIP-Lauge'], ['leer', 'leer']];
const MCOL = { wuerze: '#d9a441', bier: '#e8b84a', maische: '#a16207', wasser: '#3b82f6', malz: '#d6b370', hefe: '#e7dcc0', cip: '#8b5cf6', leer: '#000000' };
const mcol = (e) => MCOL[e.p.medium] || '#d9a441';
const PB = {
  level: { k: 'levelTag', l: 'Füllstand-Variable', t: 'tag' },
  min: { k: 'min', l: 'Füllstand Min', t: 'num', d: 0 },
  max: { k: 'max', l: 'Füllstand Max', t: 'num', d: 100 },
  medium: (d) => ({ k: 'medium', l: 'Medium (Füllfarbe)', t: 'sel', d, o: MEDIA }),
  temp: { k: 'tempTag', l: 'Temperatur', t: 'tag' },
  press: { k: 'pTag', l: 'Druck (Manometer)', t: 'tag' },
  pMax: { k: 'pMax', l: 'Manometer Endwert', t: 'num', d: 3 },
  motor: (l = 'Rührwerk läuft') => ({ k: 'runTag', l, t: 'tag' }),
  show: { k: 'showValue', l: 'Werte anzeigen', t: 'bool', d: true },
};

function levelLayer(e, d, y0, y1) {
  const id = `clip-${e.id}`;
  const show = e.p.medium !== 'leer';
  return `<defs><clipPath id="${id}"><path d="${d}"/></clipPath></defs>
    <path d="${d}" class="vessel"/>
    <g clip-path="url(#${id})">${show ? `<rect data-r="lvl" class="lvl" x="0" y="${y0}" width="${e.w}" height="${y1 - y0}" fill="${mcol(e)}" opacity=".85" style="transform:scaleY(0)"/>` : ''}
    <rect x="${e.w * 0.18}" y="0" width="${e.w * 0.07}" height="${e.h}" fill="#fff" opacity=".06"/></g>`;
}
const outline = (d) => `<path d="${d}" class="vessel-line"/>`;
const motorSym = (cx, cy, r) => `<g data-r="mot"><circle cx="${cx}" cy="${cy}" r="${r}" class="agg-body"/><text x="${cx}" y="${cy + 3.5}" text-anchor="middle" class="act-m">M</text></g>`;
const gaugeSym = (cx, cy, r) => `<circle cx="${cx}" cy="${cy}" r="${r}" class="gauge-face"/><line data-r="needle" data-c="${cx} ${cy}" x1="${cx}" y1="${cy}" x2="${cx}" y2="${cy - r * 0.78}" class="gauge-needle" transform="rotate(-120 ${cx} ${cy})"/><circle cx="${cx}" cy="${cy}" r="1.6" fill="#e2e8f0"/>`;
const zone = (key, kind, x, y, w, h) => `<rect data-z="${key}" class="zone ${kind}" x="${x}" y="${y}" width="${w}" height="${h}" rx="2"/>`;
const stub = (x1, y1, x2, y2, cls = 'stub') => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" class="${cls}"/>`;
const valTexts = (cx, y) => `<text data-r="val" class="sym-value" x="${cx}" y="${y}" text-anchor="middle"></text><text data-r="lv" class="sym-value sm" x="${cx}" y="${y + 18}" text-anchor="middle"></text>`;

/** Gemeinsame Aktualisierung für Prozessbehälter */
function vesselUpdate(g, e, ctx) {
  const lvl = g.querySelector('[data-r=lvl]');
  if (lvl) {
    const v = ctx.v(e.p.levelTag);
    const p = Math.min(1, Math.max(0, (n(v) - n(e.p.min)) / ((n(e.p.max, 100) - n(e.p.min)) || 1)));
    lvl.style.transform = `scaleY(${e.p.levelTag && ctx.good(e.p.levelTag) ? p : 0})`;
  }
  const val = g.querySelector('[data-r=val]');
  if (val) val.textContent = e.p.showValue && e.p.tempTag ? ctx.f(e.p.tempTag) : '';
  const lv = g.querySelector('[data-r=lv]');
  if (lv) lv.textContent = e.p.showValue && e.p.levelTag ? ctx.f(e.p.levelTag) : '';
  g.querySelectorAll('[data-z]').forEach((z) => { const k = e.p[z.dataset.z]; z.classList.toggle('on', !!k && ctx.b(k)); });
  const needle = g.querySelector('[data-r=needle]');
  if (needle) {
    const pv = n(ctx.v(e.p.pTag), 0);
    const f = Math.min(1, Math.max(0, pv / (n(e.p.pMax, 3) || 1)));
    needle.setAttribute('transform', `rotate(${-120 + 240 * (e.p.pTag ? f : 0)} ${needle.dataset.c})`);
  }
  const pt = g.querySelector('[data-r=pv]');
  if (pt) pt.textContent = e.p.showValue && e.p.pTag ? ctx.f(e.p.pTag) : '';
  let st = 'stop';
  if (e.p.faultTag && ctx.b(e.p.faultTag)) st = 'fault';
  else if (e.p.runTag) st = !ctx.good(e.p.runTag) ? 'unknown' : ctx.b(e.p.runTag) ? 'run' : 'stop';
  applyAgg(g, st);
  g.querySelectorAll('[data-r=stir]').forEach((s) => s.classList.toggle('stir-on', st === 'run'));
  g.querySelectorAll('.spin-el').forEach((s) => s.classList.toggle('spin', st === 'run'));
  const scr = g.querySelector('[data-r=scr]');
  if (scr) scr.classList.toggle('on', st === 'run');
  const act = (k) => !!e.p[k] && ctx.b(e.p[k]);
  g.classList.toggle('boil', act('heatTag') && !!g.querySelector('.bubbles'));
  g.classList.toggle('swirl-on', act('flowTag'));
  g.classList.toggle('co2-on', act('co2Tag'));
}

// ---------------------------------------------------------------- Zylindrokonischer Gärtank
def({
  type: 'cct', name: 'Gärtank (ZKG)', kw: 'zylindrokonisch zkg gärung tank', w: 110, h: 260,
  props: [P.label('ZKG 1'), PB.level, PB.min, PB.max, PB.medium('bier'), PB.temp, PB.press, PB.pMax,
    { k: 'cool1Tag', l: 'Kühlzone oben aktiv', t: 'tag' }, { k: 'cool2Tag', l: 'Kühlzone Mitte aktiv', t: 'tag' }, { k: 'cool3Tag', l: 'Kühlzone Konus aktiv', t: 'tag' }, PB.show],
  render(e) {
    const { w, h } = e;
    const x1 = w * 0.1, x2 = w * 0.9, cx = w / 2, yt = h * 0.14, dome = h * 0.06, yc = h * 0.7, ytip = h * 0.9;
    const d = `M${x1},${yt} Q${cx},${yt - dome * 2} ${x2},${yt} V${yc} L${cx},${ytip} L${x1},${yc} Z`;
    const xc = (y) => x1 + (cx - x1) * ((y - yc) / (ytip - yc));
    const c1 = yc + (ytip - yc) * 0.18, c2 = yc + (ytip - yc) * 0.45;
    const r = Math.min(9, w * 0.09);
    return `${levelLayer(e, d, yt - dome, ytip)}${outline(d)}
      ${zone('cool1Tag', 'cool', x1 - 3, h * 0.2, x2 - x1 + 6, h * 0.06)}${zone('cool2Tag', 'cool', x1 - 3, h * 0.46, x2 - x1 + 6, h * 0.06)}
      <path data-z="cool3Tag" class="zone cool" d="M${xc(c1) - 3},${c1} H${w - xc(c1) + 3} L${w - xc(c2) + 3},${c2} H${xc(c2) - 3} Z"/>
      ${stub(cx, ytip, cx, h)}${stub(cx, r * 2 + 1, cx, yt - dome)}${gaugeSym(cx, r + 1, r)}
      <text data-r="pv" class="sym-value sm" x="${cx + r + 4}" y="${r + 5}"></text>
      ${valTexts(cx, h * 0.37)}${e.p.label ? `<text class="sym-label" x="${cx + 8}" y="${h - 2}" text-anchor="start">${esc(e.p.label)}</text>` : ''}`;
  },
  update: vesselUpdate,
});

// ---------------------------------------------------------------- Drucktank (BBT)
def({
  type: 'bbt', name: 'Drucktank (BBT)', w: 100, h: 220,
  props: [P.label('BBT 1'), PB.level, PB.min, PB.max, PB.medium('bier'), PB.temp, PB.press, PB.pMax,
    { k: 'coolTag', l: 'Kühlung aktiv', t: 'tag' }, { k: 'co2Tag', l: 'Karbonisierung aktiv (CO₂-Bläschen)', t: 'tag' }, PB.show],
  render(e) {
    const { w, h } = e;
    const x1 = w * 0.1, x2 = w * 0.9, cx = w / 2, yt = h * 0.12, yb = h * 0.9, ry = Math.min((x2 - x1) * 0.45, h * 0.1);
    const d = `M${x1},${yt + ry} Q${x1},${yt} ${cx},${yt} Q${x2},${yt} ${x2},${yt + ry} V${yb - ry} Q${x2},${yb} ${cx},${yb} Q${x1},${yb} ${x1},${yb - ry} Z`;
    const r = Math.min(9, w * 0.09);
    const bub = [0.3, 0.45, 0.6, 0.7, 0.38, 0.55].map((f, i) => `<circle cx="${x1 + (x2 - x1) * f}" cy="${yb - ry * 0.6 - (i % 3) * 6}" r="${1.6 + (i % 2)}" style="animation-delay:${i * 0.27}s;--rise:-${(yb - yt) * 0.5}px"/>`).join('');
    return `${levelLayer(e, d, yt, yb)}<g class="bubbles co2">${bub}</g>${outline(d)}
      ${zone('coolTag', 'cool', x1 - 3, h * 0.42, x2 - x1 + 6, h * 0.06)}
      ${stub(x1 + (x2 - x1) * 0.2, yb - 2, x1, h)}${stub(x2 - (x2 - x1) * 0.2, yb - 2, x2, h)}${stub(cx, r * 2 + 1, cx, yt)}${gaugeSym(cx, r + 1, r)}
      <text data-r="pv" class="sym-value sm" x="${cx + r + 4}" y="${r + 5}"></text>
      ${valTexts(cx, h * 0.3)}${label(e, 'bottom')}`;
  },
  update: vesselUpdate,
});

// ---------------------------------------------------------------- Lagertank liegend
def({
  type: 'htank', name: 'Lagertank liegend', w: 240, h: 110,
  props: [P.label('Lagertank'), PB.level, PB.min, PB.max, PB.medium('bier'), PB.temp, PB.press, PB.pMax, { k: 'coolTag', l: 'Kühlung aktiv', t: 'tag' }, PB.show],
  render(e) {
    const { w, h } = e;
    const x1 = w * 0.03, x2 = w * 0.97, y1 = h * 0.2, y2 = h * 0.8, cx = w / 2, rx = Math.min((y2 - y1) / 2, w * 0.14);
    const d = `M${x1 + rx},${y1} H${x2 - rx} Q${x2},${y1} ${x2},${(y1 + y2) / 2} Q${x2},${y2} ${x2 - rx},${y2} H${x1 + rx} Q${x1},${y2} ${x1},${(y1 + y2) / 2} Q${x1},${y1} ${x1 + rx},${y1} Z`;
    const r = Math.min(8, h * 0.08);
    return `${levelLayer(e, d, y1, y2)}${outline(d)}
      ${zone('coolTag', 'cool', w * 0.3, y1 - 4, w * 0.4, 7)}
      ${stub(w * 0.22, y2, w * 0.22, h)}${stub(w * 0.78, y2, w * 0.78, h)}${stub(w * 0.85, r * 2 + 1, w * 0.85, y1)}${gaugeSym(w * 0.85, r + 1, r)}
      <text data-r="pv" class="sym-value sm" x="${w * 0.85 - r - 4}" y="${r + 5}" text-anchor="end"></text>
      ${valTexts(cx, (y1 + y2) / 2 - 2)}${label(e, 'top')}`;
  },
  update: vesselUpdate,
});

// ---------------------------------------------------------------- Maischbottich
def({
  type: 'mashtun', name: 'Maischbottich', w: 170, h: 170,
  props: [P.label('Maischbottich'), PB.level, PB.min, PB.max, PB.medium('maische'), PB.temp, { k: 'heatTag', l: 'Heizmantel aktiv', t: 'tag' }, PB.motor('Rührwerk läuft'), P.fault, PB.show],
  render(e) {
    const { w, h } = e;
    const x1 = w * 0.1, x2 = w * 0.9, cx = w / 2, yt = h * 0.28, yb = h * 0.78, ybot = h * 0.94;
    const d = `M${x1},${yt} Q${cx},${yt - h * 0.14} ${x2},${yt} V${yb} Q${cx},${ybot + (ybot - yb) * 0.6} ${x1},${yb} Z`;
    const mr = Math.min(11, w * 0.07);
    const pw = (x2 - x1) * 0.62;
    return `${levelLayer(e, d, yt - h * 0.07, ybot)}${outline(d)}
      ${zone('heatTag', 'heat', x1 - 7, h * 0.46, 6, yb - h * 0.46)}${zone('heatTag', 'heat', x2 + 1, h * 0.46, 6, yb - h * 0.46)}
      ${stub(cx, mr * 2 + 2, cx, h * 0.86, 'shaft')}${motorSym(cx, mr + 1, mr)}
      <g transform="translate(${cx},${h * 0.8})"><g data-r="stir" class="stirrer"><path d="M${-pw / 2},-6 Q0,8 ${pw / 2},-6" class="paddle"/></g></g>
      <g transform="translate(${cx},${h * 0.67})"><g data-r="stir" class="stirrer"><line x1="${-pw * 0.32}" y1="0" x2="${pw * 0.32}" y2="0" class="paddle"/></g></g>
      ${stub(cx, ybot, cx, h)}${valTexts(x1 + (cx - x1) * 0.5, h * 0.47)}${label(e, 'top')}`;
  },
  update: vesselUpdate,
});

// ---------------------------------------------------------------- Läuterbottich
def({
  type: 'lauter', name: 'Läuterbottich', w: 210, h: 160,
  props: [P.label('Läuterbottich'), { k: 'levelTag', l: 'Würzespiegel (Füllstand)', t: 'tag' }, PB.min, PB.max, PB.medium('wuerze'), PB.temp,
    PB.motor('Hackwerk läuft'), { k: 'rakeTag', l: 'Hackwerk-Höhe % (0 = unten)', t: 'tag' }, P.fault, PB.show],
  render(e) {
    const { w, h } = e;
    const x1 = w * 0.06, x2 = w * 0.94, cx = w / 2, yt = h * 0.34, yb = h * 0.82, yf = h * 0.76, yg = h * 0.52;
    const d = `M${x1},${yt} Q${cx},${yt - h * 0.2} ${x2},${yt} V${yb} H${x1} Z`;
    const mr = Math.min(11, h * 0.07);
    const knives = Array.from({ length: 7 }, (_, i) => { const x = -((x2 - x1) * 0.4) + i * ((x2 - x1) * 0.8) / 6; return `<line x1="${x}" y1="0" x2="${x}" y2="${h * 0.07}" class="knife"/>`; }).join('');
    return `${levelLayer(e, d, yt - h * 0.1, yb)}
      <rect data-r="grain" x="${x1 + 1}" y="${yg}" width="${x2 - x1 - 2}" height="${yf - yg}" class="grain"/>
      <line x1="${x1}" y1="${yf}" x2="${x2}" y2="${yf}" class="falsebottom"/>${outline(d)}
      ${stub(cx, mr * 2 + 2, cx, yf - 4, 'shaft')}${motorSym(cx, mr + 1, mr)}
      <g data-r="rake" style="transition:transform .8s"><g transform="translate(${cx},${yf - h * 0.1})"><g data-r="stir" class="stirrer"><line x1="${-(x2 - x1) * 0.42}" y1="0" x2="${(x2 - x1) * 0.42}" y2="0" class="paddle"/>${knives}</g></g></g>
      ${stub(w * 0.25, yb, w * 0.25, h * 0.94)}${stub(cx, yb, cx, h * 0.94)}${stub(w * 0.75, yb, w * 0.75, h * 0.94)}${stub(w * 0.25, h * 0.94, w, h * 0.94)}
      <text data-r="val" class="sym-value" x="${x1 + (cx - x1) * 0.5}" y="${h * 0.45}" text-anchor="middle"></text><text data-r="lv" class="sym-value sm" x="${x2 - 6}" y="${h * 0.45}" text-anchor="end"></text>
      ${label(e, 'top')}`;
  },
  update(g, e, ctx) {
    vesselUpdate(g, e, ctx);
    const rk = g.querySelector('[data-r=rake]');
    const pct = Math.min(1, Math.max(0, n(ctx.v(e.p.rakeTag), 0) / 100));
    rk.style.transform = `translateY(${-(e.p.rakeTag ? pct : 0) * e.h * 0.18}px)`;
    const lvl = n(ctx.v(e.p.levelTag), 0);
    g.querySelector('[data-r=grain]').style.opacity = !e.p.levelTag || lvl > n(e.p.min) + 1 ? 0.95 : 0.25;
  },
});

// ---------------------------------------------------------------- Würzepfanne
def({
  type: 'kettle', name: 'Würzepfanne', w: 160, h: 200,
  props: [P.label('Würzepfanne'), PB.level, PB.min, PB.max, PB.medium('wuerze'), PB.temp, { k: 'heatTag', l: 'Innenkocher heizt / Kochen', t: 'tag' }, PB.show],
  render(e) {
    const { w, h } = e;
    const x1 = w * 0.12, x2 = w * 0.88, cx = w / 2, yt = h * 0.32, yb = h * 0.8, ybot = h * 0.95, cw = w * 0.09;
    const d = `M${x1},${yt} Q${cx},${h * 0.08} ${x2},${yt} V${yb} Q${cx},${ybot + (ybot - yb) * 0.5} ${x1},${yb} Z`;
    const bub = [-0.6, 0.6, -0.2, 0.3, -0.45, 0.5].map((f, i) => `<circle cx="${cx + f * cw * 1.8}" cy="${h * 0.48}" r="${1.8 + (i % 2)}" style="animation-delay:${i * 0.25}s;--rise:-${h * 0.12}px"/>`).join('');
    const steam = [-1, 0, 1].map((k, i) => `<path class="steam" d="M${cx + k * 5},${h * 0.04} q4,-4 0,-8" style="animation-delay:${i * 0.4}s"/>`).join('');
    return `<rect x="${cx - w * 0.07}" y="0" width="${w * 0.14}" height="${h * 0.2}" class="vessel"/><rect x="${cx - w * 0.07}" y="0" width="${w * 0.14}" height="${h * 0.2}" class="vessel-line"/>
      ${levelLayer(e, d, h * 0.2, ybot)}${outline(d)}
      <path data-z="heatTag" class="zone heat" d="M${cx - cw},${h * 0.5} H${cx + cw} V${yb} H${cx - cw} Z"/>
      <path d="M${cx - cw * 0.4},${h * 0.5} V${yb} M${cx},${h * 0.5} V${yb} M${cx + cw * 0.4},${h * 0.5} V${yb}" class="tubes"/>
      <path d="M${cx - cw * 1.5},${h * 0.48} H${cx + cw * 1.5} L${cx},${h * 0.42} Z" class="spreader"/>
      <g class="bubbles">${bub}</g><g class="steams">${steam}</g>
      ${stub(cx, ybot, cx, h)}<text data-r="val" class="sym-value" x="${cx}" y="${h * 0.37}" text-anchor="middle"></text><text data-r="lv" class="sym-value sm" x="${x2 - 4}" y="${h * 0.72}" text-anchor="end"></text>
      ${label(e, 'top')}`;
  },
  update: vesselUpdate,
});

// ---------------------------------------------------------------- Whirlpool
def({
  type: 'whirlpool', name: 'Whirlpool', w: 180, h: 140,
  props: [P.label('Whirlpool'), PB.level, PB.min, PB.max, PB.medium('wuerze'), PB.temp, { k: 'flowTag', l: 'Rotation / Einlauf aktiv', t: 'tag' }, PB.show],
  render(e) {
    const { w, h } = e;
    const x1 = w * 0.12, x2 = w * 0.94, cx = (x1 + x2) / 2, yt = h * 0.3, yb = h * 0.86;
    const d = `M${x1},${yt} Q${cx},${yt - h * 0.18} ${x2},${yt} V${yb} H${x1} Z`;
    return `${levelLayer(e, d, yt - h * 0.09, yb)}
      <ellipse cx="${cx}" cy="${h * 0.58}" rx="${(x2 - x1) * 0.36}" ry="${h * 0.06}" class="swirl"/>
      <ellipse cx="${cx}" cy="${h * 0.7}" rx="${(x2 - x1) * 0.22}" ry="${h * 0.04}" class="swirl"/>
      <path d="M${cx - (x2 - x1) * 0.18},${yb} H${cx + (x2 - x1) * 0.18} L${cx},${yb - h * 0.13} Z" class="trub"/>${outline(d)}
      ${stub(0, h * 0.74, x1, h * 0.74)}<path d="M${x1 * 0.3},${h * 0.66} l${x1 * 0.45},0 l-4,-3 m4,3 l-4,3" class="inlet-arrow"/>
      ${stub(x2 - w * 0.1, yb, x2 - w * 0.1, h)}
      <text data-r="val" class="sym-value" x="${cx}" y="${h * 0.44}" text-anchor="middle"></text><text data-r="lv" class="sym-value sm" x="${x2 - 6}" y="${yb - 8}" text-anchor="end"></text>${label(e, 'top')}`;
  },
  update: vesselUpdate,
});

// ---------------------------------------------------------------- Silo
def({
  type: 'silo', name: 'Silo', w: 100, h: 230,
  props: [P.label('Malzsilo'), PB.level, PB.min, PB.max, PB.medium('malz'), PB.show],
  render(e) {
    const { w, h } = e;
    const x1 = w * 0.14, x2 = w * 0.86, cx = w / 2, yr = h * 0.1, yc = h * 0.68, ytip = h * 0.84;
    const d = `M${x1},${yr} L${cx},${h * 0.02} L${x2},${yr} V${yc} L${cx},${ytip} L${x1},${yc} Z`;
    return `${levelLayer(e, d, h * 0.02, ytip)}${outline(d)}
      ${stub(x1 + 3, yc, w * 0.04, h, 'leg')}${stub(x2 - 3, yc, w * 0.96, h, 'leg')}${stub(cx, ytip, cx, h * 0.94)}
      <text data-r="lv" class="sym-value" x="${cx}" y="${h * 0.42}" text-anchor="middle"></text>${label(e, 'top')}`;
  },
  update: vesselUpdate,
});

// ---------------------------------------------------------------- Rührwerksbehälter mit Heizspirale
def({
  type: 'agitank', name: 'Rührwerksbehälter', kw: 'rührwerk heizspirale behälter', w: 130, h: 170,
  props: [P.label('Behälter'), PB.level, PB.min, PB.max, PB.medium('wasser'), PB.temp, PB.motor('Rührwerk läuft'), P.fault,
    { k: 'coil', l: 'Heizspirale zeichnen', t: 'bool', d: true }, { k: 'heatTag', l: 'Heizspirale / Heizung aktiv', t: 'tag' }, { k: 'agitator', l: 'Rührwerk zeichnen', t: 'bool', d: true }, PB.show],
  render(e) {
    const { w, h } = e;
    const x1 = w * 0.12, x2 = w * 0.88, cx = w / 2, yt = h * 0.22, yb = h * 0.8, ybot = h * 0.94;
    const d = `M${x1},${yt} Q${cx},${yt - h * 0.12} ${x2},${yt} V${yb} Q${cx},${ybot + (ybot - yb) * 0.6} ${x1},${yb} Z`;
    const mr = Math.min(10, w * 0.08);
    const rx = (x2 - x1) / 2 - 7;
    const coil = e.p.coil ? `${[0.48, 0.57, 0.66, 0.75].map((f) => `<ellipse data-z="heatTag" cx="${cx}" cy="${h * f}" rx="${rx}" ry="${h * 0.022}" class="coil"/>`).join('')}
      ${stub(cx + rx, h * 0.48, w, h * 0.48, 'stub hot')}${stub(cx + rx, h * 0.75, w, h * 0.75, 'stub hot')}` : '';
    const ag = e.p.agitator ? `${stub(cx, mr * 2 + 2, cx, h * 0.86, 'shaft')}${motorSym(cx, mr + 1, mr)}
      <g transform="translate(${cx},${h * 0.85})"><g data-r="stir" class="stirrer"><ellipse cx="-9" cy="0" rx="9" ry="3" class="prop"/><ellipse cx="9" cy="0" rx="9" ry="3" class="prop"/></g></g>` : '';
    return `${levelLayer(e, d, yt - h * 0.06, ybot)}${outline(d)}${coil}${ag}${stub(cx, ybot, cx, h)}
      ${valTexts(cx, h * 0.36)}${label(e, 'top')}`;
  },
  update: vesselUpdate,
});

// ---------------------------------------------------------------- Plattenwärmetauscher / Würzekühler
def({
  type: 'pwt', name: 'Würzekühler', kw: 'plattenwärmetauscher pwt kühler', w: 100, h: 140,
  props: [P.label('Würzekühler'), { k: 'runTag', l: 'in Betrieb', t: 'tag' },
    { k: 't1Tag', l: 'Würze ein (heiß)', t: 'tag' }, { k: 't2Tag', l: 'Würze aus (kalt)', t: 'tag' }, { k: 't3Tag', l: 'Kühlwasser ein', t: 'tag' }, { k: 't4Tag', l: 'Kühlwasser aus', t: 'tag' },
    { k: 'tMin', l: 'Temp. kalt (blau)', t: 'num', d: 0 }, { k: 'tMax', l: 'Temp. heiß (rot)', t: 'num', d: 100 }],
  render(e) {
    const { w, h } = e;
    const a = w * 0.14, b = w * 0.86, y1 = h * 0.12, y2 = h * 0.94;
    const plates = Array.from({ length: 9 }, (_, i) => { const x = w * 0.3 + i * (w * 0.4) / 8; return `<line x1="${x}" y1="${y1 + 4}" x2="${x}" y2="${y2 - 2}"/>`; }).join('');
    return `<line x1="${w * 0.05}" y1="${y1}" x2="${w * 0.95}" y2="${y1}" class="stub"/>
      <rect x="${a}" y="${y1}" width="${w * 0.1}" height="${y2 - y1}" class="agg-body"/><rect x="${b - w * 0.1}" y="${y1}" width="${w * 0.1}" height="${y2 - y1}" class="agg-body"/>
      <g class="plates">${plates}</g>
      <line data-s="t1Tag" x1="0" y1="${h * 0.26}" x2="${a}" y2="${h * 0.26}" class="port" stroke="#ef4444"/>
      <line data-s="t3Tag" x1="0" y1="${h * 0.84}" x2="${a}" y2="${h * 0.84}" class="port" stroke="#3b82f6"/>
      <line data-s="t2Tag" x1="${b}" y1="${h * 0.84}" x2="${w}" y2="${h * 0.84}" class="port" stroke="#60a5fa"/>
      <line data-s="t4Tag" x1="${b}" y1="${h * 0.26}" x2="${w}" y2="${h * 0.26}" class="port" stroke="#f97316"/>${label(e, 'top')}`;
  },
  update(g, e, ctx) {
    vesselUpdate(g, e, ctx);
    g.querySelectorAll('[data-s]').forEach((l) => { const k = e.p[l.dataset.s]; if (k) l.setAttribute('stroke', tempColor(ctx.good(k) ? ctx.v(k) : null, n(e.p.tMin, 0), n(e.p.tMax, 100))); });
  },
});

// ---------------------------------------------------------------- Schrotmühle
def({
  type: 'mill', name: 'Schrotmühle', w: 110, h: 140,
  props: [P.label('Schrotmühle'), PB.motor('Mühle läuft'), P.fault],
  render(e) {
    const { w, h } = e;
    const r = Math.min(w * 0.14, h * 0.13);
    const roll = (cx, ccw) => `<g transform="translate(${cx},${h * 0.56})"><g class="spin-el${ccw ? ' ccw' : ''}"><circle r="${r}" class="roller"/><path d="M${-r * 0.8},0 H${r * 0.8} M0,${-r * 0.8} V${r * 0.8}" class="spoke"/></g></g>`;
    return `<path d="M${w * 0.14},${h * 0.02} H${w * 0.86} L${w * 0.68},${h * 0.3} H${w * 0.32} Z" class="hopper"/>
      <rect x="${w * 0.14}" y="${h * 0.3}" width="${w * 0.72}" height="${h * 0.5}" rx="4" class="agg-body"/>
      ${roll(w * 0.36, false)}${roll(w * 0.64, true)}
      <path d="M${w * 0.34},${h * 0.8} H${w * 0.66} L${w * 0.58},${h * 0.96} H${w * 0.42} Z" class="vessel-line"/>${label(e, 'bottom')}`;
  },
  update: vesselUpdate,
});

// ---------------------------------------------------------------- Förderschnecke
def({
  type: 'screw', name: 'Förderschnecke', w: 230, h: 70,
  props: [P.label('Förderschnecke'), PB.motor('Schnecke läuft'), P.fault, { k: 'reverse', l: 'Förderrichtung umkehren', t: 'bool', d: false }],
  render(e) {
    const { w, h } = e;
    const y1 = h * 0.3, y2 = h * 0.82, x1 = w * 0.03, x2 = w * 0.97, pitch = Math.round((y2 - y1) * 0.8);
    const id = `clip-${e.id}`;
    let helix = '';
    for (let x = x1 - pitch * 2; x < x2 + pitch; x += pitch) helix += `M${x},${y1 + 2} L${x + pitch / 2},${y2 - 2} `;
    return `<defs><clipPath id="${id}"><rect x="${x1}" y="${y1}" width="${x2 - x1}" height="${y2 - y1}" rx="5"/></clipPath></defs>
      <path d="M${w * 0.06},0 H${w * 0.2} L${w * 0.17},${y1} H${w * 0.09} Z" class="hopper"/>
      <rect x="${x1}" y="${y1}" width="${x2 - x1}" height="${y2 - y1}" rx="5" class="agg-body"/>
      <g clip-path="url(#${id})"><path data-r="scr" class="screw${e.p.reverse ? ' rev' : ''}" d="${helix}" style="--pitch:${pitch}px"/>
      <line x1="${x1}" y1="${(y1 + y2) / 2}" x2="${x2}" y2="${(y1 + y2) / 2}" class="shaft"/></g>
      ${stub(w * 0.9, y2, w * 0.9, h)}${label(e, 'top')}`;
  },
  update: vesselUpdate,
});

// =================================================================== Zuhause: Grundriss & Smart Home
const ON_STATES = new Set(['on', 'open', 'opening', 'closing', 'home', 'unlocked', 'playing', 'heat', 'cool']);
const ent = (l, dom, k = 'entity') => ({ k, l, t: 'entity', dom });
const PH = {
  control: { k: 'control', l: 'Bedienung erlauben (Tippen)', t: 'bool', d: true },
  gap: { k: 'gap', l: 'Hintergrundfarbe (Wandöffnung)', t: 'color', d: '#151e2d' },
};
const haOn = (ctx, id) => !!id && ON_STATES.has(ctx.ha(id)?.s);
const haBad = (ctx, id) => !!id && (!ctx.ha(id) || ['unavailable', 'unknown'].includes(ctx.ha(id).s));

// ---------------------------------------------------------------- Raum
def({
  type: 'room', name: 'Raum', back: true, w: 260, h: 180,
  props: [{ k: 'name', l: 'Raumname', t: 'text', d: 'Wohnzimmer' }, { k: 'floor', l: 'Bodenfarbe', t: 'color', d: '#1b2638' },
    { k: 'floorOp', l: 'Deckkraft Boden % (0 = durchsichtig, z. B. über einem Grundriss-Bild)', t: 'num', d: 100 },
    { k: 'wall', l: 'Wandfarbe', t: 'color', d: '#cbd5e1' }, { k: 'ww', l: 'Wandstärke', t: 'num', d: 6 },
    ent('Temperatur (optional)', ['sensor'], 'tempEntity'), ent('Luftfeuchte (optional)', ['sensor'], 'humEntity')],
  render(e) {
    const ww = n(e.p.ww, 6);
    return `<rect x="0" y="0" width="${e.w}" height="${e.h}" fill="${esc(e.p.floor)}" fill-opacity="${Math.min(100, Math.max(0, n(e.p.floorOp, 100))) / 100}" stroke="${esc(e.p.wall)}" stroke-width="${ww}" stroke-linejoin="miter"/>
      <text x="${ww + 8}" y="${ww + 20}" class="room-name">${esc(e.p.name)}</text><text data-r="vals" x="${ww + 8}" y="${ww + 38}" class="room-vals"></text>`;
  },
  update(g, e, ctx) {
    const v = [e.p.tempEntity, e.p.humEntity].filter(Boolean).map((id) => ctx.fh(id)).join(' · ');
    g.querySelector('[data-r=vals]').textContent = v;
  },
});

// ---------------------------------------------------------------- Wand (wird gezeichnet wie ein Rohr)
def({
  type: 'wall', name: 'Wand', isPipe: true, drawHint: 'Wand zeichnen',
  props: [{ k: 'width', l: 'Wandstärke', t: 'num', d: 8 }, { k: 'color', l: 'Farbe', t: 'color', d: '#cbd5e1' }],
  render(e) {
    const pts = (e.points || []).map((p) => `${p[0]},${p[1]}`).join(' ');
    const w = n(e.p.width, 8);
    return `<polyline class="pipe-hit" points="${pts}" stroke-width="${Math.max(w + 12, 16)}"/>
      <polyline points="${pts}" fill="none" stroke="${esc(e.p.color)}" stroke-width="${w}" stroke-linecap="square" stroke-linejoin="miter"/>`;
  },
});

// ---------------------------------------------------------------- Tür
def({
  type: 'door', name: 'Tür', w: 50, h: 50, kw: 'türkontakt öffnung',
  props: [P.label(''), ent('Türkontakt (optional)', ['binary_sensor']), { k: 'mirror', l: 'Anschlag spiegeln', t: 'bool', d: false }, PH.gap, { k: 'ww', l: 'Wandstärke', t: 'num', d: 8 }],
  render(e) {
    const { w, h } = e;
    const ww = n(e.p.ww, 8);
    const m = e.p.mirror ? `transform="translate(${w},0) scale(-1,1)"` : '';
    return `<rect x="-1" y="${h - ww / 2 - 1}" width="${w + 2}" height="${ww + 2}" fill="${esc(e.p.gap)}"/>
      <g ${m}><path d="M0,0 A${w},${h} 0 0 1 ${w},${h}" class="door-arc"/><line x1="1" y1="${h}" x2="1" y2="0" class="door-leaf"/></g>
${label(e)}`;
  },
  update(g, e, ctx) { g.classList.toggle('is-open', haOn(ctx, e.p.entity)); },
});

// ---------------------------------------------------------------- Fenster
def({
  type: 'window', name: 'Fenster', w: 90, h: 12, kw: 'fensterkontakt',
  props: [P.label(''), ent('Fensterkontakt (optional)', ['binary_sensor']), PH.gap],
  render(e) {
    const { w, h } = e;
    return `<rect x="0" y="0" width="${w}" height="${h}" fill="${esc(e.p.gap)}"/><rect x="0" y="0" width="${w}" height="${h}" class="win-frame"/>
      <line x1="2" y1="${h / 2}" x2="${w - 2}" y2="${h / 2}" class="win-glass"/>
${label(e)}`;
  },
  update(g, e, ctx) { g.classList.toggle('is-open', haOn(ctx, e.p.entity)); },
});

// ---------------------------------------------------------------- Lampe
def({
  type: 'ha_light', name: 'Lampe', ha: true, dialog: 'light', w: 44, h: 44, kw: 'licht leuchte',
  props: [ent('Licht / Schalter', ['light', 'switch', 'input_boolean']), P.label(''), { k: 'color', l: 'Lichtfarbe', t: 'color', d: '#fde047' }, { k: 'showPct', l: 'Helligkeit % anzeigen', t: 'bool', d: false }, PH.control],
  render(e) {
    const { w, h } = e;
    const r = Math.min(w, h) * 0.3;
    const c = esc(e.p.color);
    return `<circle data-r="glow" cx="${w / 2}" cy="${h / 2}" r="${Math.min(w, h) * 1.1}" fill="${c}" class="glow"/>
      <circle cx="${w / 2}" cy="${h / 2}" r="${r}" class="bulb" style="--on:${c}"/>
      <path d="M${w / 2 - r * 0.6},${h / 2 - r * 0.6} L${w / 2 + r * 0.6},${h / 2 + r * 0.6} M${w / 2 + r * 0.6},${h / 2 - r * 0.6} L${w / 2 - r * 0.6},${h / 2 + r * 0.6}" class="bulb-x"/>
      <text data-r="pct" class="sym-value sm" x="${w / 2}" y="${h + 30}" text-anchor="middle"></text>${label(e)}`;
  },
  update(g, e, ctx) {
    const st = ctx.ha(e.p.entity);
    const on = haOn(ctx, e.p.entity);
    const b = st?.a?.brightness;
    g.classList.toggle('is-on', on);
    g.classList.toggle('bad', haBad(ctx, e.p.entity));
    g.querySelector('[data-r=glow]').style.opacity = on ? (b != null ? 0.12 + 0.33 * (b / 255) : 0.35) : 0;
    g.querySelector('[data-r=pct]').textContent = e.p.showPct && on && b != null ? `${Math.round(b / 2.55)} %` : '';
  },
  click(e, ctx) { ctx.act(e.p.entity, 'toggle'); },
});

// ---------------------------------------------------------------- Schalter / Steckdose
def({
  type: 'ha_switch', name: 'Schalter / Steckdose', ha: true, w: 40, h: 40, kw: 'steckdose schalter relais',
  props: [ent('Schalter', ['switch', 'input_boolean', 'light', 'fan']), P.label(''), { k: 'kind', l: 'Darstellung', t: 'sel', d: 'socket', o: [['socket', 'Steckdose'], ['switch', 'Schalter']] },
    ent('Leistung (optional)', ['sensor'], 'powerEntity'), PH.control],
  render(e) {
    const { w, h } = e;
    const inner = e.p.kind === 'switch'
      ? `<rect x="${w * 0.32}" y="${h * 0.2}" width="${w * 0.36}" height="${h * 0.6}" rx="3" class="sw-rocker"/><rect data-r="knob" x="${w * 0.36}" y="${h * 0.24}" width="${w * 0.28}" height="${h * 0.26}" rx="2" class="sw-knob"/>`
      : `<circle cx="${w / 2}" cy="${h / 2}" r="${Math.min(w, h) * 0.3}" class="sw-rocker"/><circle cx="${w * 0.4}" cy="${h / 2}" r="${Math.min(w, h) * 0.05}" class="sw-hole"/><circle cx="${w * 0.6}" cy="${h / 2}" r="${Math.min(w, h) * 0.05}" class="sw-hole"/>`;
    return `<rect x="0" y="0" width="${w}" height="${h}" rx="6" class="agg-body"/>${inner}
      <text data-r="pw" class="sym-value sm" x="${w + 5}" y="${h / 2 + 4}"></text>${label(e)}`;
  },
  update(g, e, ctx) {
    const on = haOn(ctx, e.p.entity);
    applyAgg(g, !e.p.entity || haBad(ctx, e.p.entity) ? 'unknown' : on ? 'run' : 'stop');
    const k = g.querySelector('[data-r=knob]');
    if (k) k.setAttribute('y', on ? e.h * 0.24 : e.h * 0.5);
    g.querySelector('[data-r=pw]').textContent = e.p.powerEntity ? ctx.fh(e.p.powerEntity) : '';
  },
  click(e, ctx) { ctx.act(e.p.entity, 'toggle'); },
});

// ---------------------------------------------------------------- Jalousie / Rollladen
def({
  type: 'ha_cover', name: 'Jalousie / Rollladen', ha: true, dialog: 'cover', w: 100, h: 30, kw: 'rollo rollladen raffstore markise cover',
  props: [ent('Jalousie / Rollladen', ['cover']), P.label(''), { k: 'showPct', l: 'Position % anzeigen', t: 'bool', d: true }, PH.control],
  render(e) {
    const { w, h } = e;
    const id = `clip-${e.id}`;
    const slats = Array.from({ length: 8 }, (_, i) => `<line x1="0" y1="${(i + 1) * (h / 9)}" x2="${w}" y2="${(i + 1) * (h / 9)}"/>`).join('');
    return `<defs><clipPath id="${id}"><rect x="0" y="0" width="${w}" height="${h}"/></clipPath></defs>
      <rect x="0" y="0" width="${w}" height="${h}" class="cover-glass"/>
      <g clip-path="url(#${id})"><g data-r="blind" class="cover-blind" style="transition:transform .6s"><rect x="0" y="0" width="${w}" height="${h}" class="cover-fill"/><g class="cover-slats">${slats}</g></g></g>
      <rect x="0" y="0" width="${w}" height="${h}" class="cover-frame"/>
      <text data-r="pos" class="sym-value sm" x="${w + 6}" y="${h / 2 + 4}"></text>${label(e)}`;
  },
  update(g, e, ctx) {
    const st = ctx.ha(e.p.entity);
    let pos = st?.a?.current_position;
    if (pos == null) pos = st ? (['open', 'opening'].includes(st.s) ? 100 : 0) : 100;
    const closed = 1 - Math.min(100, Math.max(0, pos)) / 100;
    g.querySelector('[data-r=blind]').style.transform = `translateY(${-(1 - closed) * e.h}px)`;
    g.classList.toggle('moving', !!st && ['opening', 'closing'].includes(st.s));
    g.classList.toggle('bad', haBad(ctx, e.p.entity));
    const arrow = st?.s === 'opening' ? '▲ ' : st?.s === 'closing' ? '▼ ' : '';
    g.querySelector('[data-r=pos]').textContent = e.p.showPct && st ? `${arrow}${Math.round(pos)} %` : '';
  },
  click() { /* öffnet den Dialog (siehe hmi.js) */ },
});

// ---------------------------------------------------------------- Kontakt / Melder
const CONTACT = {
  door: ['offen', 'zu', 'warn'], window: ['offen', 'zu', 'warn'], garage_door: ['offen', 'zu', 'warn'], opening: ['offen', 'zu', 'warn'],
  motion: ['Bewegung', 'ruhig', 'info'], occupancy: ['belegt', 'frei', 'info'], presence: ['anwesend', 'abwesend', 'info'],
  smoke: ['RAUCH!', 'ok', 'alarm'], moisture: ['WASSER!', 'trocken', 'alarm'], gas: ['GAS!', 'ok', 'alarm'], problem: ['Störung', 'ok', 'alarm'], safety: ['unsicher', 'sicher', 'alarm'],
};
def({
  type: 'ha_contact', name: 'Kontakt / Melder', ha: true, w: 150, h: 30, kw: 'tür fenster bewegung rauch wasser binary sensor',
  props: [ent('Binärsensor', ['binary_sensor', 'input_boolean', 'switch']), P.label('Haustür')],
  render(e) {
    const { w, h } = e;
    return `<rect x="0" y="0" width="${w}" height="${h}" rx="${h / 2}" class="statebox"/>
      <circle data-r="dot" cx="${h / 2}" cy="${h / 2}" r="${h * 0.22}" class="contact-dot"/>
      <text x="${h}" y="${h / 2 + 4.5}" class="contact-l">${esc(e.p.label)}</text>
      <text data-r="st" x="${w - 10}" y="${h / 2 + 4.5}" text-anchor="end" class="contact-s"></text>`;
  },
  update(g, e, ctx) {
    const st = ctx.ha(e.p.entity);
    const [tOn, tOff, kind] = CONTACT[st?.a?.device_class] || ['an', 'aus', 'info'];
    const on = haOn(ctx, e.p.entity);
    g.classList.remove('c-warn', 'c-info', 'c-alarm');
    if (on) g.classList.add(`c-${kind}`);
    g.classList.toggle('bad', haBad(ctx, e.p.entity));
    g.querySelector('[data-r=st]').textContent = !st ? '—' : haBad(ctx, e.p.entity) ? '—' : on ? tOn : tOff;
  },
});

// ---------------------------------------------------------------- Entitätswert
def({
  type: 'ha_value', name: 'Entitätswert', ha: true, w: 150, h: 58, kw: 'sensor wert temperatur leistung batterie home assistant',
  props: [ent('Entität', null), P.label('Wert'), { k: 'dec', l: 'Nachkommastellen (leer = auto)', t: 'num', d: '' },
    { k: 'bg', l: 'Hintergrund', t: 'color', d: '#0f172a' }, { k: 'color', l: 'Textfarbe', t: 'color', d: '#e2e8f0' }],
  render(e) {
    const { w, h } = e;
    return `<rect x="0" y="0" width="${w}" height="${h}" rx="8" fill="${esc(e.p.bg)}" class="valcard"/>
      <text x="10" y="18" class="sym-cap">${esc(e.p.label)}</text>
      <text data-r="val" x="${w - 10}" y="${h - 14}" text-anchor="end" class="sym-big" fill="${esc(e.p.color)}" style="font-size:${Math.min(26, h * 0.42)}px"></text>`;
  },
  update(g, e, ctx) {
    g.querySelector('[data-r=val]').textContent = e.p.entity ? ctx.fh(e.p.entity, e.p.dec) : '—';
    g.classList.toggle('bad', haBad(ctx, e.p.entity));
  },
});


// =================================================================== Energie: PV, Batterie, Netz, Wallbox, Haus
/** Leistung als Zahl in Watt (Einheit W/kW/MW wird erkannt; ohne Einheit: Wert wie geliefert) */
function watts(ctx, id) {
  if (!id || !ctx.good(id)) return null;
  const v = Number(ctx.v(id));
  if (!isFinite(v)) return null;
  const u = String(ctx.unit(id) || '').trim();
  if (/^kw$/i.test(u)) return v * 1000;
  if (/^mw$/i.test(u)) return v * 1e6;
  return v;
}
/** Leistung anzeigen: ab 1000 W in kW */
function fmtW(w, unitHint = 'W') {
  if (w == null) return '—';
  const a = Math.abs(w);
  if (unitHint !== 'W') return `${a.toLocaleString('de-DE', { maximumFractionDigits: 2 })} ${unitHint}`;
  if (a >= 1000) return `${(a / 1000).toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} kW`;
  return `${Math.round(a).toLocaleString('de-DE')} W`;
}
/** Einheit für die Anzeige: W/kW → Watt-Logik, sonst Originaleinheit */
const unitHint = (ctx, id) => { const u = String(ctx.unit(id) || '').trim(); return !u || /^(k|m)?w$/i.test(u) ? 'W' : u; };
const pw = (ctx, id) => fmtW(watts(ctx, id), unitHint(ctx, id));
const EN = {
  power: (l = 'Leistung') => ({ k: 'powerTag', l, t: 'tag' }),
  inv: (l) => ({ k: 'invert', l, t: 'bool', d: false }),
  threshold: { k: 'minW', l: 'Aktiv ab (W)', t: 'num', d: 20 },
};

// ---------------------------------------------------------------- PV-Anlage
def({
  type: 'pv', name: 'PV-Anlage', w: 150, h: 84, kw: 'photovoltaik solar strom modul wechselrichter leistung energie',
  props: [P.label('PV'), EN.power('Leistung (W/kW)'), { k: 'energyTag', l: 'Ertrag heute (optional)', t: 'tag' }, { k: 'peak', l: 'Spitzenleistung kWp (für die Anzeige)', t: 'num', d: 10 }, EN.threshold],
  render(e) {
    const { w, h } = e;
    const ph = h * 0.7;
    const sk = w * 0.14;
    const cells = [];
    for (let r = 1; r < 3; r++) cells.push(`<line x1="${sk * (1 - r / 3)}" y1="${(ph * r) / 3}" x2="${w - sk * (r / 3)}" y2="${(ph * r) / 3}"/>`);
    for (let c = 1; c < 6; c++) { const x = (w - sk) * (c / 6); cells.push(`<line x1="${x + sk}" y1="0" x2="${x}" y2="${ph}"/>`); }
    return `<path d="M${sk},0 H${w} L${w - sk},${ph} H0 Z" class="en-pv"/>
      <g class="en-pv-cells">${cells.join('')}</g>
      <path d="M${sk},0 H${w} L${w - sk},${ph} H0 Z" data-r="shine" class="en-pv-shine"/>
      <rect x="0" y="${ph + 4}" width="${w}" height="6" rx="3" class="en-bar-bg"/><rect data-r="bar" x="0" y="${ph + 4}" width="0" height="6" rx="3" class="en-bar-pv"/>
      <text data-r="pw" class="sym-value" x="${w / 2}" y="${h + 12}" text-anchor="middle"></text>
      <text data-r="en" class="sym-value sm" x="${w / 2}" y="${h + 28}" text-anchor="middle"></text>${label(e, 'top')}`;
  },
  update(g, e, ctx) {
    const W = watts(ctx, e.p.powerTag);
    const frac = W == null ? 0 : Math.min(1, Math.max(0, W / (n(e.p.peak, 10) * 1000 || 1)));
    g.classList.toggle('en-on', W != null && W > n(e.p.minW, 20));
    g.classList.toggle('bad', !!e.p.powerTag && W == null);
    g.querySelector('[data-r=bar]').setAttribute('width', e.w * frac);
    g.querySelector('[data-r=shine]').style.opacity = (0.08 + frac * 0.55).toFixed(2);
    g.querySelector('[data-r=pw]').textContent = e.p.powerTag ? pw(ctx, e.p.powerTag) : '';
    g.querySelector('[data-r=en]').textContent = e.p.energyTag ? `heute ${ctx.f(e.p.energyTag)}` : '';
  },
});

// ---------------------------------------------------------------- Batteriespeicher
def({
  type: 'battery', name: 'Batteriespeicher', w: 70, h: 110, kw: 'akku speicher hausspeicher ladestand soc energie',
  props: [P.label('Batterie'), { k: 'socTag', l: 'Ladestand %', t: 'tag' }, EN.power('Leistung (W/kW)'), EN.inv('Vorzeichen umkehren (Standard: + = Laden, − = Entladen)'), EN.threshold],
  render(e) {
    const { w, h } = e;
    const cap = Math.min(10, h * 0.08);
    return `<rect x="${w * 0.32}" y="0" width="${w * 0.36}" height="${cap + 2}" rx="2" class="en-batt-cap"/>
      <rect x="0" y="${cap}" width="${w}" height="${h - cap}" rx="7" class="en-batt"/>
      <rect data-r="lvl" x="4" y="${h - 4}" width="${w - 8}" height="0" rx="4" class="en-batt-lvl"/>
      <text data-r="soc" class="en-batt-soc" x="${w / 2}" y="${cap + (h - cap) / 2 + 6}" text-anchor="middle"></text>
      <text data-r="pw" class="sym-value sm" x="${w / 2}" y="${h + 16}" text-anchor="middle"></text>${label(e, 'top')}`;
  },
  update(g, e, ctx) {
    const cap = Math.min(10, e.h * 0.08);
    const soc = e.p.socTag && ctx.good(e.p.socTag) ? Math.min(100, Math.max(0, n(ctx.v(e.p.socTag)))) : null;
    const inner = e.h - cap - 8;
    const lh = soc == null ? 0 : (inner * soc) / 100;
    const lvl = g.querySelector('[data-r=lvl]');
    lvl.setAttribute('y', e.h - 4 - lh); lvl.setAttribute('height', lh);
    g.classList.toggle('en-low', soc != null && soc < 20);
    g.classList.toggle('en-mid', soc != null && soc >= 20 && soc < 50);
    g.querySelector('[data-r=soc]').textContent = soc == null ? '' : `${Math.round(soc)} %`;
    let W = watts(ctx, e.p.powerTag);
    if (W != null && e.p.invert) W = -W;
    const act = W != null && Math.abs(W) > n(e.p.minW, 20);
    g.classList.toggle('en-charge', act && W > 0);
    g.classList.toggle('en-discharge', act && W < 0);
    g.querySelector('[data-r=pw]').textContent = !e.p.powerTag ? '' : !act ? (W == null ? '—' : 'Standby') : `${W > 0 ? '▲ lädt' : '▼ entlädt'} ${pw(ctx, e.p.powerTag)}`;
    g.classList.toggle('bad', (!!e.p.socTag && soc == null));
  },
});

// ---------------------------------------------------------------- Netzanschluss
def({
  type: 'grid', name: 'Stromnetz', w: 70, h: 90, kw: 'netz zähler bezug einspeisung strommast hausanschluss energie',
  props: [P.label('Netz'), EN.power('Leistung am Zähler (W/kW)'), EN.inv('Vorzeichen umkehren (Standard: + = Bezug, − = Einspeisung)'), EN.threshold],
  render(e) {
    const { w, h } = e;
    const cx = w / 2;
    return `<g class="en-mast"><path d="M${cx - w * 0.28},${h} L${cx},${h * 0.05} L${cx + w * 0.28},${h}"/>
      <path d="M${cx - w * 0.42},${h * 0.22} H${cx + w * 0.42} M${cx - w * 0.32},${h * 0.42} H${cx + w * 0.32}"/>
      <path d="M${cx - w * 0.18},${h * 0.58} L${cx + w * 0.22},${h * 0.78} M${cx + w * 0.18},${h * 0.58} L${cx - w * 0.22},${h * 0.78}"/></g>
      <text data-r="st" class="sym-value sm" x="${cx}" y="${h + 15}" text-anchor="middle"></text>
      <text data-r="pw" class="sym-value" x="${cx}" y="${h + 31}" text-anchor="middle"></text>${label(e, 'top')}`;
  },
  update(g, e, ctx) {
    let W = watts(ctx, e.p.powerTag);
    if (W != null && e.p.invert) W = -W;
    const act = W != null && Math.abs(W) > n(e.p.minW, 20);
    g.classList.toggle('en-import', act && W > 0);
    g.classList.toggle('en-export', act && W < 0);
    g.classList.toggle('bad', !!e.p.powerTag && W == null);
    g.querySelector('[data-r=st]').textContent = !e.p.powerTag ? '' : !act ? (W == null ? '' : 'ausgeglichen') : W > 0 ? 'Bezug' : 'Einspeisung';
    g.querySelector('[data-r=pw]').textContent = e.p.powerTag ? pw(ctx, e.p.powerTag) : '';
  },
});

// ---------------------------------------------------------------- Wallbox
def({
  type: 'wallbox', name: 'Wallbox', w: 60, h: 90, kw: 'laden auto elektroauto ladestation e-auto energie',
  props: [P.label('Wallbox'), EN.power('Ladeleistung (W/kW)'), { k: 'plugTag', l: 'Auto angesteckt (optional)', t: 'tag' }, { k: 'carSocTag', l: 'Ladestand Auto % (optional)', t: 'tag' }, EN.threshold],
  render(e) {
    const { w, h } = e;
    const bw = w * 0.72;
    return `<rect x="0" y="0" width="${bw}" height="${h * 0.62}" rx="7" class="en-wb"/>
      <rect x="${bw * 0.2}" y="${h * 0.1}" width="${bw * 0.6}" height="${h * 0.16}" rx="2" class="en-wb-disp"/>
      <path d="M${bw * 0.55},${h * 0.32} L${bw * 0.38},${h * 0.47} H${bw * 0.52} L${bw * 0.45},${h * 0.58} L${bw * 0.66},${h * 0.42} H${bw * 0.52} Z" class="en-bolt"/>
      <path d="M${bw},${h * 0.45} C${w * 1.02},${h * 0.5} ${w},${h * 0.78} ${w * 0.78},${h * 0.86}" class="en-cable"/>
      <rect x="${w * 0.6}" y="${h * 0.82}" width="${w * 0.28}" height="${h * 0.12}" rx="2" class="en-wb-plug"/>
      <text data-r="pw" class="sym-value sm" x="${w / 2}" y="${h + 14}" text-anchor="middle"></text>
      <text data-r="soc" class="sym-value sm" x="${w / 2}" y="${h + 29}" text-anchor="middle"></text>${label(e, 'top')}`;
  },
  update(g, e, ctx) {
    const W = watts(ctx, e.p.powerTag);
    const charging = W != null && W > n(e.p.minW, 20);
    const plugged = e.p.plugTag ? ctx.b(e.p.plugTag) : charging;
    g.classList.toggle('en-on', charging);
    g.classList.toggle('en-plugged', plugged);
    g.querySelector('[data-r=pw]').textContent = !e.p.powerTag ? '' : charging ? pw(ctx, e.p.powerTag) : plugged ? 'angesteckt' : 'frei';
    g.querySelector('[data-r=soc]').textContent = e.p.carSocTag && ctx.good(e.p.carSocTag) ? `🚗 ${ctx.f(e.p.carSocTag)}` : '';
  },
});

// ---------------------------------------------------------------- Hausverbrauch
def({
  type: 'house', name: 'Hausverbrauch', w: 80, h: 76, kw: 'haus verbrauch last strom energie',
  props: [P.label('Haus'), EN.power('Verbrauch (W/kW)'), { k: 'energyTag', l: 'Verbrauch heute (optional)', t: 'tag' }],
  render(e) {
    const { w, h } = e;
    return `<path d="M${w * 0.06},${h * 0.44} L${w / 2},${h * 0.04} L${w * 0.94},${h * 0.44}" class="en-roof"/>
      <rect x="${w * 0.16}" y="${h * 0.4}" width="${w * 0.68}" height="${h * 0.58}" class="en-house"/>
      <rect x="${w * 0.42}" y="${h * 0.66}" width="${w * 0.16}" height="${h * 0.32}" class="en-house-door"/>
      <text data-r="pw" class="sym-value" x="${w / 2}" y="${h + 16}" text-anchor="middle"></text>
      <text data-r="en" class="sym-value sm" x="${w / 2}" y="${h + 32}" text-anchor="middle"></text>${label(e, 'top')}`;
  },
  update(g, e, ctx) {
    g.querySelector('[data-r=pw]').textContent = e.p.powerTag ? pw(ctx, e.p.powerTag) : '';
    g.querySelector('[data-r=en]').textContent = e.p.energyTag ? `heute ${ctx.f(e.p.energyTag)}` : '';
  },
});

// ---------------------------------------------------------------- Wechselrichter
def({
  type: 'inverter', name: 'Wechselrichter', w: 70, h: 80, kw: 'inverter wr hybrid strom energie',
  props: [P.label('Wechselrichter'), EN.power('Leistung AC (W/kW)'), { k: 'faultTag', l: 'Störung (optional)', t: 'tag' }, EN.threshold],
  render(e) {
    const { w, h } = e;
    return `<rect x="0" y="0" width="${w}" height="${h}" rx="8" class="en-inv"/>
      <line x1="${w * 0.15}" y1="${h * 0.85}" x2="${w * 0.85}" y2="${h * 0.15}" class="en-inv-diag"/>
      <text x="${w * 0.3}" y="${h * 0.38}" text-anchor="middle" class="en-inv-t">=</text>
      <path d="M${w * 0.52},${h * 0.7} q${w * 0.06},-${h * 0.12} ${w * 0.12},0 t${w * 0.12},0" class="en-inv-ac"/>
      <text data-r="pw" class="sym-value sm" x="${w / 2}" y="${h + 15}" text-anchor="middle"></text>${label(e, 'top')}`;
  },
  update(g, e, ctx) {
    const W = watts(ctx, e.p.powerTag);
    const fault = e.p.faultTag && ctx.b(e.p.faultTag);
    g.classList.toggle('en-on', !fault && W != null && Math.abs(W) > n(e.p.minW, 20));
    g.classList.toggle('st-fault', !!fault);
    g.querySelector('[data-r=pw]').textContent = e.p.powerTag ? pw(ctx, e.p.powerTag) : '';
  },
});

// ---------------------------------------------------------------- Stromleitung (gezeichnet wie ein Rohr)
def({
  type: 'cable', name: 'Stromleitung', isPipe: true, drawHint: 'Stromleitung zeichnen', kw: 'kabel leitung strom energiefluss',
  props: [
    { k: 'width', l: 'Stärke', t: 'num', d: 4 },
    { k: 'color', l: 'Farbe', t: 'color', d: '#facc15' },
    { k: 'flowTag', l: 'Leistung (Variable) – Fluss läuft, wenn Wert über der Schwelle', t: 'tag' },
    { k: 'minW', l: 'Aktiv ab (W)', t: 'num', d: 20 },
    { k: 'signDir', l: 'Richtung nach Vorzeichen (negativ = rückwärts)', t: 'bool', d: true },
    { k: 'reverse', l: 'Richtung umkehren', t: 'bool', d: false },
    { k: 'flowMax', l: 'Leistung für volle Geschwindigkeit (W)', t: 'num', d: 5000 },
    { k: 'speed', l: 'Animationsdauer (s) – bei voller Geschwindigkeit', t: 'num', d: 0.7 },
    { k: 'showVal', l: 'Leistung an der Leitung anzeigen', t: 'bool', d: false },
  ],
  render(e) {
    const pts = (e.points || []).map((p) => `${p[0]},${p[1]}`).join(' ');
    const w = n(e.p.width, 4);
    const [a, b] = [e.points?.[0] || [0, 0], e.points?.[1] || [0, 0]];
    return `<polyline class="pipe-hit" points="${pts}" stroke-width="${Math.max(w + 12, 16)}"/>
      <polyline class="en-line" points="${pts}" stroke="${esc(e.p.color)}" stroke-width="${w}"/>
      <polyline data-r="flow" class="en-flow" points="${pts}" stroke="${esc(e.p.color)}" stroke-width="${w + 3}" style="animation-duration:${n(e.p.speed, 0.7)}s"/>
      <text data-r="val" class="sym-value sm en-lineval" x="${(a[0] + b[0]) / 2}" y="${(a[1] + b[1]) / 2 - w - 4}" text-anchor="middle"></text>`;
  },
  update(g, e, ctx) {
    const flow = g.querySelector('[data-r=flow]');
    const W = watts(ctx, e.p.flowTag);
    const on = !!e.p.flowTag && W != null && Math.abs(W) > n(e.p.minW, 20);
    let rev = !!e.p.reverse;
    if (e.p.signDir && W != null && W < 0) rev = !rev;
    const frac = W == null ? 1 : Math.min(1, Math.max(0.125, Math.abs(W) / Math.max(1, n(e.p.flowMax, 5000))));
    const dur = n(e.p.speed, 0.7) / frac;
    const cur = parseFloat(flow.style.animationDuration) || 0;
    if (Math.abs(cur - dur) > dur * 0.08) flow.style.animationDuration = `${dur.toFixed(2)}s`;
    flow.classList.toggle('on', on);
    flow.classList.toggle('rev', rev);
    g.querySelector('[data-r=val]').textContent = e.p.showVal && e.p.flowTag ? pw(ctx, e.p.flowTag) : '';
  },
});

// ---------------------------------------------------------------- Energiefluss-Übersicht
def({
  type: 'energyflow', name: 'Energiefluss', w: 360, h: 300, kw: 'energie fluss übersicht pv batterie netz haus wallbox verteilung',
  props: [
    { k: 'pvTag', l: 'PV-Leistung', t: 'tag' },
    { k: 'gridTag', l: 'Netz-Leistung (+ Bezug / − Einspeisung)', t: 'tag' },
    { k: 'gridInv', l: 'Netz: Vorzeichen umkehren', t: 'bool', d: false },
    { k: 'battTag', l: 'Batterie-Leistung (+ Laden / − Entladen)', t: 'tag' },
    { k: 'battInv', l: 'Batterie: Vorzeichen umkehren', t: 'bool', d: false },
    { k: 'socTag', l: 'Batterie-Ladestand %', t: 'tag' },
    { k: 'homeTag', l: 'Hausverbrauch (leer = berechnet)', t: 'tag' },
    { k: 'wbTag', l: 'Wallbox-Leistung (optional)', t: 'tag' },
    { k: 'minW', l: 'Fluss ab (W)', t: 'num', d: 20 },
    { k: 'bg', l: 'Hintergrund', t: 'color', d: '#0f172a' },
  ],
  render(e) {
    const { w, h } = e;
    const r = Math.max(22, Math.min(w, h) * 0.12);
    const N = efNodes(w, h, !!e.p.wbTag);
    const node = (k, cls, ico, name) => (k === 'pv' ? `<g class="ef-node ${cls}" data-n="${k}" transform="translate(${N[k][0]},${N[k][1]})">
        <circle r="${r}" class="ef-ring"/><text y="${-r * 0.18}" text-anchor="middle" class="ef-ico" style="font-size:${r * 0.62}px">${ico}</text>
        <text data-r="v" y="${r * 0.5}" text-anchor="middle" class="ef-val" style="font-size:${Math.max(10, r * 0.36)}px"></text>
        <text x="${r + 8}" y="-4" class="ef-name">${name}</text><text data-r="s" x="${r + 8}" y="10" class="ef-sub"></text></g>` : `<g class="ef-node ${cls}" data-n="${k}" transform="translate(${N[k][0]},${N[k][1]})">
        <circle r="${r}" class="ef-ring"/><text y="${-r * 0.18}" text-anchor="middle" class="ef-ico" style="font-size:${r * 0.62}px">${ico}</text>
        <text data-r="v" y="${r * 0.5}" text-anchor="middle" class="ef-val" style="font-size:${Math.max(10, r * 0.36)}px"></text>
        <text y="${r + 14}" text-anchor="middle" class="ef-name">${name}</text><text data-r="s" y="${r + 28}" text-anchor="middle" class="ef-sub"></text></g>`);
    const line = (k, a, b) => {
      const [x1, y1] = N[a]; const [x2, y2] = N[b];
      const d = Math.hypot(x2 - x1, y2 - y1) || 1;
      const ux = (x2 - x1) / d; const uy = (y2 - y1) / d;
      const p = `M${x1 + ux * r},${y1 + uy * r} L${x2 - ux * r},${y2 - uy * r}`;
      return `<path d="${p}" class="ef-line ef-${k}"/><path data-f="${k}" d="${p}" class="ef-flow ef-${k}"/>`;
    };
    const lines = EF_LINES.filter(([, a, b]) => N[a] && N[b]).map(([k, a, b]) => line(k, a, b)).join('');
    return `<rect x="0" y="0" width="${w}" height="${h}" rx="12" fill="${esc(e.p.bg)}" class="ef-card"/>${lines}
      ${node('pv', 'ef-pv', '☀', 'PV')}${node('grid', 'ef-grid', '⚡', 'Netz')}${node('batt', 'ef-batt', '🔋', 'Batterie')}${node('home', 'ef-home', '🏠', 'Haus')}
      ${N.wb ? node('wb', 'ef-wb', '🚗', 'Wallbox') : ''}`;
  },
  update(g, e, ctx) {
    const minW = n(e.p.minW, 20);
    const pv = Math.max(0, watts(ctx, e.p.pvTag) ?? 0);
    let grid = watts(ctx, e.p.gridTag) ?? 0; if (e.p.gridInv) grid = -grid;
    let batt = watts(ctx, e.p.battTag) ?? 0; if (e.p.battInv) batt = -batt;
    const wb = Math.max(0, watts(ctx, e.p.wbTag) ?? 0);
    const imp = Math.max(0, grid); const exp = Math.max(0, -grid);
    const chg = Math.max(0, batt); const dis = Math.max(0, -batt);
    // Hausverbrauch inkl. Wallbox: gemessen oder aus der Bilanz
    const homeMeas = watts(ctx, e.p.homeTag);
    const load = homeMeas != null ? Math.max(0, homeMeas) + (e.p.wbTag ? wb : 0) : Math.max(0, pv + imp + dis - exp - chg);
    // Verteilung: PV zuerst ins Haus, dann in die Batterie, Rest ins Netz
    const pvHome = Math.min(pv, load);
    const pvBatt = Math.min(pv - pvHome, chg);
    const pvGrid = Math.max(0, Math.min(pv - pvHome - pvBatt, exp));
    const battHome = Math.min(dis, load - pvHome);
    const battGrid = Math.max(0, Math.min(dis - battHome, exp - pvGrid));
    const gridHome = Math.max(0, load - pvHome - battHome);
    const gridBatt = Math.max(0, chg - pvBatt);
    const F = { pv_home: pvHome, pv_batt: pvBatt, pv_grid: pvGrid, batt_home: battHome, grid_home: gridHome, grid_batt: gridBatt, batt_grid: battGrid, home_wb: e.p.wbTag ? wb : 0 };
    const max = Math.max(1, ...Object.values(F));
    g.querySelectorAll('[data-f]').forEach((p) => {
      const k = p.dataset.f;
      const v = F[k] || 0;
      const on = v > minW;
      // Leitungen sind in der Richtung von → nach gezeichnet; Rückflüsse (z. B. Batterie → Netz) haben eigene Linien
      p.classList.toggle('on', on);
      p.previousElementSibling.classList.toggle('on', on);
      if (on) {
        const dur = 0.6 + 2.4 * (1 - Math.sqrt(v / max));
        const cur = parseFloat(p.style.animationDuration) || 0;
        if (Math.abs(cur - dur) > dur * 0.1) p.style.animationDuration = `${dur.toFixed(2)}s`;
      }
    });
    const set = (k, v, s) => { const nd = g.querySelector(`[data-n=${k}]`); if (!nd) return; nd.querySelector('[data-r=v]').textContent = v; nd.querySelector('[data-r=s]').textContent = s || ''; };
    const has = (t) => !!t && watts(ctx, t) != null;
    set('pv', e.p.pvTag ? (has(e.p.pvTag) ? fmtW(pv) : '—') : '');
    set('grid', e.p.gridTag ? (has(e.p.gridTag) ? fmtW(Math.abs(grid)) : '—') : '', imp > minW ? 'Bezug' : exp > minW ? 'Einspeisung' : '');
    const soc = e.p.socTag && ctx.good(e.p.socTag) ? `${Math.round(n(ctx.v(e.p.socTag)))} %` : '';
    set('batt', e.p.battTag ? (has(e.p.battTag) ? fmtW(Math.abs(batt)) : '—') : soc, [chg > minW ? 'lädt' : dis > minW ? 'entlädt' : '', e.p.battTag ? soc : ''].filter(Boolean).join(' · '));
    set('home', fmtW(load), homeMeas == null && !e.p.homeTag ? 'berechnet' : '');
    if (e.p.wbTag) set('wb', has(e.p.wbTag) ? fmtW(wb) : '—', wb > minW ? 'lädt' : '');
    g.querySelector('.ef-pv')?.classList.toggle('on', pv > minW);
    g.querySelector('.ef-grid')?.classList.toggle('on', imp > minW || exp > minW);
    g.querySelector('.ef-batt')?.classList.toggle('on', chg > minW || dis > minW);
    g.querySelector('.ef-wb')?.classList.toggle('on', wb > minW);
  },
});
const EF_LINES = [['pv_home', 'pv', 'home'], ['pv_batt', 'pv', 'batt'], ['pv_grid', 'pv', 'grid'], ['grid_home', 'grid', 'home'], ['batt_home', 'batt', 'home'],
  ['grid_batt', 'grid', 'batt'], ['batt_grid', 'batt', 'grid'], ['home_wb', 'home', 'wb']];
function efNodes(w, h, wb) {
  const m = Math.max(30, Math.min(w, h) * 0.17);
  const N = { pv: [w / 2, m], grid: [m, h * 0.5], batt: [w / 2, h - m - 18], home: [w - m, h * 0.5] };
  if (wb) { N.home = [w - m, h * 0.36]; N.wb = [w - m, h - m - 18]; }
  return N;
}

/** Bereich und Gruppe je Symbol für die Palette */
export const AREAS = [['all', 'Alle Bereiche'], ['zuhause', 'Zuhause (Grundriss)'], ['heizung', 'Heizungsanlage'], ['brauerei', 'Brauerei'], ['allg', 'Nur allgemeine Symbole']];
const AREA_GROUPS = { zuhause: ['Grundriss', 'Smart Home', 'Energie'], heizung: ['Wärmeerzeuger', 'Speicher & Verbraucher', 'Strom & Energie'], brauerei: ['Sudhaus', 'Gär- & Lagerkeller', 'Rohstoffe'] };
const COMMON_GROUPS = ['Behälter & Rohre', 'Aktoren', 'Sensoren', 'Anzeigen', 'Navigation & Grafik'];
const PLACE = {
  boiler: ['heizung', 'Wärmeerzeuger'], heatpump: ['heizung', 'Wärmeerzeuger'], solar: ['heizung', 'Wärmeerzeuger'],
  buffer: ['heizung', 'Speicher & Verbraucher'], radiator: ['heizung', 'Speicher & Verbraucher'],
  mill: ['brauerei', 'Sudhaus'], mashtun: ['brauerei', 'Sudhaus'], lauter: ['brauerei', 'Sudhaus'], kettle: ['brauerei', 'Sudhaus'], whirlpool: ['brauerei', 'Sudhaus'], pwt: ['brauerei', 'Sudhaus'],
  cct: ['brauerei', 'Gär- & Lagerkeller'], bbt: ['brauerei', 'Gär- & Lagerkeller'], htank: ['brauerei', 'Gär- & Lagerkeller'],
  room: ['zuhause', 'Grundriss'], wall: ['zuhause', 'Grundriss'], door: ['zuhause', 'Grundriss'], window: ['zuhause', 'Grundriss'],
  ha_light: ['zuhause', 'Smart Home'], ha_switch: ['zuhause', 'Smart Home'], ha_cover: ['zuhause', 'Smart Home'], ha_contact: ['zuhause', 'Smart Home'], ha_value: ['zuhause', 'Smart Home'],
  silo: ['brauerei', 'Rohstoffe'], screw: ['brauerei', 'Rohstoffe'],
  energyflow: [['zuhause', 'Energie'], ['heizung', 'Strom & Energie']], pv: [['zuhause', 'Energie'], ['heizung', 'Strom & Energie']],
  battery: [['zuhause', 'Energie'], ['heizung', 'Strom & Energie']], grid: [['zuhause', 'Energie'], ['heizung', 'Strom & Energie']],
  wallbox: [['zuhause', 'Energie']], house: [['zuhause', 'Energie']], inverter: [['zuhause', 'Energie'], ['heizung', 'Strom & Energie']],
  cable: [['zuhause', 'Energie'], ['heizung', 'Strom & Energie']],
  pipe: ['allg', 'Behälter & Rohre'], tank: ['allg', 'Behälter & Rohre'], agitank: ['allg', 'Behälter & Rohre'], hex: ['allg', 'Behälter & Rohre'],
  pump: ['allg', 'Aktoren'], fan: ['allg', 'Aktoren'], valve: ['allg', 'Aktoren'], valve3: ['allg', 'Aktoren'],
  sensor: ['allg', 'Sensoren'], lamp: ['allg', 'Sensoren'],
  value: ['allg', 'Anzeigen'], state: ['allg', 'Anzeigen'], bar: ['allg', 'Anzeigen'], gauge: ['allg', 'Anzeigen'], trend: ['allg', 'Anzeigen'], setpoint: ['allg', 'Anzeigen'],
  button: ['allg', 'Navigation & Grafik'], text: ['allg', 'Navigation & Grafik'], rect: ['allg', 'Navigation & Grafik'], image: ['allg', 'Navigation & Grafik'],
};

/** Palettengruppen für einen Bereich und Suchbegriff: [[Gruppenname, [Symbole]]] */
export function paletteGroups(area = 'all', query = '') {
  const q = query.trim().toLowerCase();
  const match = (s) => !q || `${s.name} ${s.type} ${s.kw || ''}`.toLowerCase().includes(q);
  const groups = [];
  const areas = area === 'all' ? Object.keys(AREA_GROUPS) : AREA_GROUPS[area] ? [area] : [];
  // PLACE[t] ist [Bereich, Gruppe] oder eine Liste davon (Symbol in mehreren Bereichen)
  const places = (t) => (!PLACE[t] ? [] : Array.isArray(PLACE[t][0]) ? PLACE[t] : [PLACE[t]]);
  const inGroup = (t, a, gname) => places(t).some(([pa, pg]) => pa === a && pg === gname);
  const seen = new Set();
  areas.forEach((a) => AREA_GROUPS[a].forEach((gname) => groups.push([gname, (t) => !seen.has(t) && inGroup(t, a, gname)])));
  COMMON_GROUPS.forEach((gname) => groups.push([gname, (t) => inGroup(t, 'allg', gname)]));
  groups.push(['Weitere', (t) => !PLACE[t]]);
  return groups.map(([gname, f]) => { const items = Object.values(SYMBOLS).filter((s) => f(s.type) && match(s)); items.forEach((s) => seen.add(s.type)); return [gname, items]; }).filter(([, items]) => items.length);
}

/** Gemeinsame Eigenschaften aller Symbole */
export const COMMON_PROPS = [
  { k: 'visTag', l: 'Nur sichtbar wenn Variable EIN', t: 'tag' },
  { k: 'visInvert', l: 'Sichtbarkeit invertieren', t: 'bool', d: false },
];

export const CATEGORIES = ['Rohre', 'Behälter', 'Wärmeerzeuger', 'Aggregate', 'Armaturen', 'Verbraucher', 'Anzeigen', 'Navigation', 'Grafik'];

export function defaults(type) {
  const s = SYMBOLS[type];
  const p = {};
  [...s.props, ...COMMON_PROPS].forEach((d) => { p[d.k] = d.d ?? ''; });
  return p;
}

/** Vorschau-Icon für die Palette */
export function previewSvg(type) {
  const s = SYMBOLS[type];
  if (type === 'wall') return '<svg viewBox="0 0 60 40"><polyline points="6,34 6,6 54,6" fill="none" stroke="#cbd5e1" stroke-width="6"/></svg>';
  if (type === 'cable') return '<svg viewBox="0 0 60 40"><polyline points="4,30 30,30 30,10 56,10" fill="none" stroke="#facc15" stroke-width="4" stroke-dasharray="7 5"/></svg>';
  if (s.isPipe) return '<svg viewBox="0 0 60 40"><polyline points="4,30 30,30 30,10 56,10" class="pipe-wall" stroke-width="10"/><polyline points="4,30 30,30 30,10 56,10" class="pipe-fill" stroke="#d9534f" stroke-width="6"/></svg>';
  const e = { id: `pv-${type}`, type, w: s.w, h: s.h, p: { ...defaults(type), label: '' } };
  if (type === 'text') e.p.text = 'Abc';
  if (type === 'rect') e.p.title = '';
  const pad = 6;
  return `<svg viewBox="${-pad} ${-pad} ${s.w + pad * 2} ${s.h + pad * 2}" class="pv st-stop">${s.render(e)}</svg>`;
}
