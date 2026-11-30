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
    { k: 'always', l: 'Immer animieren', t: 'bool', d: false },
    { k: 'reverse', l: 'Flussrichtung umkehren', t: 'bool', d: false },
    { k: 'speed', l: 'Animationsdauer (s)', t: 'num', d: 0.9 },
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
    if (e.p.flowTag) {
      const v = ctx.v(e.p.flowTag);
      on = ctx.good(e.p.flowTag) && (typeof v === 'boolean' ? v : n(v) > n(e.p.flowMin, 0));
    }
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
  props: [P.label('Kessel'), { k: 'burnerTag', l: 'Brenner EIN', t: 'tag' }, { k: 'modTag', l: 'Modulation %', t: 'tag' }, { k: 'tempTag', l: 'Kesseltemperatur', t: 'tag' }, P.fault, P.cmd, P.confirm],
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
  click: toggleCmd,
});

// ---------------------------------------------------------------- Wärmepumpe
def({
  type: 'heatpump', name: 'Wärmepumpe', cat: 'Wärmeerzeuger', w: 130, h: 110,
  props: [P.label('Wärmepumpe'), P.run, P.fault, { k: 'tempTag', l: 'Temperatur', t: 'tag' }, P.cmd, P.confirm],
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
  click: toggleCmd,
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
  type: 'pump', name: 'Pumpe', cat: 'Aggregate', w: 56, h: 56,
  props: [P.label('P1'), P.run, P.fault, P.cmd, P.confirm],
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
  click: toggleCmd,
});

// ---------------------------------------------------------------- Lüfter
def({
  type: 'fan', name: 'Lüfter', cat: 'Aggregate', w: 60, h: 60,
  props: [P.label('Lüfter'), P.run, P.fault, P.cmd, P.confirm],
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
  click: toggleCmd,
});

// ---------------------------------------------------------------- Ventil (2-Wege)
def({
  type: 'valve', name: 'Ventil', cat: 'Armaturen', w: 56, h: 48,
  props: [P.label('V1'), { k: 'openTag', l: 'Rückmeldung offen / Stellung %', t: 'tag' }, P.fault, P.cmd, P.confirm,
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
  click: toggleCmd,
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
  type: 'sensor', name: 'Fühler', cat: 'Anzeigen', w: 130, h: 34,
  props: [{ k: 'tag', l: 'Variable', t: 'tag' }, { k: 'prefix', l: 'Kennbuchstaben', t: 'text', d: 'TI' }, { k: 'dec', l: 'Nachkommastellen (leer = Variable)', t: 'num', d: '' }],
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
  type: 'button', name: 'Schaltfläche', cat: 'Bedienung', w: 150, h: 44,
  props: [P.label('Taster'), { k: 'action', l: 'Aktion', t: 'sel', d: 'toggle', o: [['toggle', 'Umschalten (EIN/AUS)'], ['set', 'Wert schreiben'], ['momentary', 'Tippbetrieb (solange gedrückt)'], ['page', 'Seite wechseln']] },
    { k: 'tag', l: 'Variable', t: 'tag' }, { k: 'value', l: 'Wert (bei „Wert schreiben“)', t: 'text', d: '1' }, { k: 'page', l: 'Zielseite', t: 'page' },
    { k: 'color', l: 'Farbe', t: 'color', d: '#2563eb' }, { k: 'colorOn', l: 'Farbe aktiv', t: 'color', d: '#16a34a' }, { k: 'confirm', l: 'Bestätigung abfragen', t: 'bool', d: false }],
  render(e) {
    return `<rect data-r="btn" x="0" y="0" width="${e.w}" height="${e.h}" rx="8" class="btn" fill="${esc(e.p.color)}"/>
      <text x="${e.w / 2}" y="${e.h / 2 + 5}" text-anchor="middle" class="btn-t">${esc(e.p.label)}</text>`;
  },
  update(g, e, ctx) {
    const active = (e.p.action === 'toggle' || e.p.action === 'momentary') && e.p.tag && ctx.b(e.p.tag);
    g.querySelector('[data-r=btn]').setAttribute('fill', active ? e.p.colorOn : e.p.color);
  },
  momentary: (e) => e.p.action === 'momentary',
  click(e, ctx) {
    if (e.p.action === 'page') return ctx.nav(e.p.page);
    if (!e.p.tag) return;
    const msg = e.p.confirm ? `${e.p.label}: Aktion ausführen?` : null;
    if (e.p.action === 'toggle') ctx.write(e.p.tag, !ctx.b(e.p.tag), msg);
    else if (e.p.action === 'set') ctx.write(e.p.tag, e.p.value, msg);
  },
});

// ---------------------------------------------------------------- Sollwert
def({
  type: 'setpoint', name: 'Sollwert-Eingabe', cat: 'Bedienung', w: 160, h: 44,
  props: [{ k: 'tag', l: 'Variable (beschreibbar)', t: 'tag' }, P.label('Sollwert'), { k: 'dec', l: 'Nachkommastellen (leer = Variable)', t: 'num', d: '' }],
  render(e) {
    const { w, h } = e;
    return `<rect x="0" y="0" width="${w}" height="${h}" rx="6" class="setbox"/>
      <text data-r="val" x="${w - 30}" y="${h / 2 + 6}" text-anchor="end" class="sym-value"></text>
      <path d="M${w - 22},${h / 2 + 7} l2,-6 l9,-9 l4,4 l-9,9 z" class="pencil"/>${label(e, 'top')}`;
  },
  update(g, e, ctx) { g.querySelector('[data-r=val]').textContent = e.p.tag ? ctx.f(e.p.tag, e.p.dec) : '—'; },
  click(e, ctx) { if (e.p.tag) ctx.input(e.p.tag, e.p.label); },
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
    const leg = series.filter((s) => s.id).map((s, i) => `<rect x="${w - 8 - (series.filter((x) => x.id).length - i) * 165 + 4}" y="9" width="10" height="10" rx="2" fill="${esc(s.c)}"/><text x="${w - 8 - (series.filter((x) => x.id).length - i) * 165 + 18}" y="18" class="sym-cap">${esc((ctx.tag(s.id)?.name || '').slice(0, 14))}: ${esc(ctx.f(s.id))}</text>`).join('');
    g.querySelector('[data-r=legend]').innerHTML = leg;
  },
});

/** Gemeinsame Eigenschaften aller Symbole */
export const COMMON_PROPS = [
  { k: 'visTag', l: 'Nur sichtbar wenn Variable EIN', t: 'tag' },
  { k: 'visInvert', l: 'Sichtbarkeit invertieren', t: 'bool', d: false },
];

export const CATEGORIES = ['Rohre', 'Behälter', 'Wärmeerzeuger', 'Aggregate', 'Armaturen', 'Verbraucher', 'Anzeigen', 'Bedienung', 'Grafik'];

export function defaults(type) {
  const s = SYMBOLS[type];
  const p = {};
  [...s.props, ...COMMON_PROPS].forEach((d) => { p[d.k] = d.d ?? ''; });
  return p;
}

/** Vorschau-Icon für die Palette */
export function previewSvg(type) {
  const s = SYMBOLS[type];
  if (s.isPipe) return '<svg viewBox="0 0 60 40"><polyline points="4,30 30,30 30,10 56,10" class="pipe-wall" stroke-width="10"/><polyline points="4,30 30,30 30,10 56,10" class="pipe-fill" stroke="#d9534f" stroke-width="6"/></svg>';
  const e = { id: `pv-${type}`, type, w: s.w, h: s.h, p: { ...defaults(type), label: '' } };
  if (type === 'text') e.p.text = 'Abc';
  if (type === 'rect') e.p.title = '';
  const pad = 6;
  return `<svg viewBox="${-pad} ${-pad} ${s.w + pad * 2} ${s.h + pad * 2}" class="pv st-stop">${s.render(e)}</svg>`;
}
