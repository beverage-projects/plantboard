// Übersichtliche Auswahl einer Datenquelle: Modbus-Variable oder Home-Assistant-Entität
import { S, fmt, fmtHa, connById, loadHaEntities, AREA_SHORT } from './core.js';
import { esc } from './symbols.js';

// ---------- Einordnung von Entitäten ----------
const CATS = [
  { k: 'temp', i: '🌡️', l: 'Temperatur', m: (e) => e.dc === 'temperature' },
  { k: 'hum', i: '💧', l: 'Feuchte', m: (e) => ['humidity', 'moisture'].includes(e.dc) },
  { k: 'power', i: '⚡', l: 'Leistung & Strom', m: (e) => ['power', 'current', 'voltage', 'apparent_power', 'reactive_power', 'power_factor', 'frequency'].includes(e.dc) },
  { k: 'energy', i: '📈', l: 'Energie & Verbrauch', m: (e) => ['energy', 'energy_storage', 'gas', 'water', 'volume_storage', 'monetary'].includes(e.dc) },
  { k: 'battery', i: '🔋', l: 'Batterie', m: (e) => e.dc === 'battery' },
  { k: 'light', i: '💡', l: 'Licht', m: (e) => e.domain === 'light' },
  { k: 'switch', i: '🔌', l: 'Schalter', m: (e) => ['switch', 'input_boolean', 'fan'].includes(e.domain) },
  { k: 'cover', i: '🪟', l: 'Jalousie & Tor', m: (e) => e.domain === 'cover' },
  { k: 'contact', i: '🚪', l: 'Kontakt & Bewegung', m: (e) => e.domain === 'binary_sensor' || e.domain === 'lock' },
  { k: 'climate', i: '♨️', l: 'Heizung & Klima', m: (e) => ['climate', 'water_heater'].includes(e.domain) },
  { k: 'measure', i: '📏', l: 'Weitere Messwerte', m: (e) => isNum(e) },
  { k: 'other', i: '•', l: 'Sonstige', m: () => true },
];
const ICON_DC = { pressure: '⏲️', atmospheric_pressure: '⏲️', volume_flow_rate: '〰️', illuminance: '🔆', co2: '🫧', carbon_dioxide: '🫧', motion: '🏃', occupancy: '🏃', presence: '🏃', window: '🪟', door: '🚪', garage_door: '🚘', smoke: '🔥', moisture: '💧', distance: '📐', speed: '🌀', wind_speed: '🌬️', precipitation: '🌧️' };
const ICON_DOM = { person: '👤', device_tracker: '📍', weather: '⛅', media_player: '🎵', sun: '☀️', vacuum: '🧹', lock: '🔒', number: '🔢', input_number: '🔢', select: '☰', input_select: '☰', counter: '🔢', timer: '⏱️' };
/** Systemeinträge, die standardmäßig ausgeblendet werden */
const NOISE = new Set(['update', 'button', 'input_button', 'scene', 'script', 'automation', 'zone', 'persistent_notification', 'event', 'image', 'camera',
  'tts', 'stt', 'conversation', 'todo', 'calendar', 'sun', 'notify', 'wake_word', 'assist_satellite', 'ai_task', 'text', 'input_text', 'siren']);

const isNum = (e) => (e.state !== '' && e.state != null && isFinite(Number(e.state))) || !!e.unit;
const isBin = (e) => ['binary_sensor', 'switch', 'light', 'input_boolean', 'fan', 'cover', 'lock'].includes(e.domain) || ['on', 'off'].includes(e.state);
export const catOf = (e) => CATS.find((c) => c.m(e));
export const iconOf = (e) => ICON_DC[e.dc] || ICON_DOM[e.domain] || catOf(e).i;
const isNoise = (e) => NOISE.has(e.domain) || !!e.cat || e.hidden;

/** Messstellen-Kennung passend zum Sensortyp */
export function prefixFor(dc) {
  if (dc === 'temperature') return 'TI';
  if (['pressure', 'atmospheric_pressure'].includes(dc)) return 'PI';
  if (dc === 'volume_flow_rate') return 'FI';
  if (['humidity', 'moisture'].includes(dc)) return 'MI';
  if (['power', 'energy', 'current', 'voltage', 'apparent_power'].includes(dc)) return 'JI';
  if (['ph', 'co2', 'carbon_dioxide', 'carbon_monoxide', 'pm25', 'pm10', 'volatile_organic_compounds', 'aqi', 'nitrogen_dioxide'].includes(dc)) return 'QI';
  if (['speed', 'frequency', 'wind_speed'].includes(dc)) return 'SI';
  if (dc === 'distance') return 'LI';
  return '';
}

/** Wie gut passt eine Entität zum Wunsch des Feldes? 2 = genau, 1 = Art passt, 0 = nein */
function fit(e, want) {
  if (!want) return 0;
  if (want.dc?.length && want.dc.includes(e.dc)) return 2;
  if (want.dc?.length) return 0;
  if (want.kind === 'num') return isNum(e) && e.domain !== 'binary_sensor' ? 1 : 0;
  if (want.kind === 'bin') return isBin(e) ? 1 : 0;
  return 0;
}

// ---------- Zuletzt benutzt ----------
const RKEY = 'pb.recentHa';
function recent() { try { return JSON.parse(localStorage.getItem(RKEY) || '[]'); } catch { return []; } }
export function rememberHa(id) {
  try { localStorage.setItem(RKEY, JSON.stringify([id, ...recent().filter((x) => x !== id)].slice(0, 12))); } catch { /* egal */ }
}
function usedInProject() {
  const out = new Set();
  for (const pg of S.project?.pages || []) for (const el of pg.elements) for (const [k, v] of Object.entries(el.p || {})) {
    if (typeof v !== 'string' || !v) continue;
    if (v.startsWith('ha:')) out.add(v.slice(3));
    else if (/ntity$/.test(k)) out.add(v);
  }
  return out;
}

// ---------- Kurzbeschreibung für das Eigenschaftsfeld ----------
export function sourceSummary(value, { entityField } = {}) {
  if (!value) return `<span class="src-ico">＋</span><span class="src-t"><b class="muted">Nicht verknüpft</b><small>Tippen zum Auswählen</small></span>`;
  const haId = entityField ? value : value.startsWith('ha:') ? value.slice(3) : null;
  if (haId) {
    const e = (S.haEntities || []).find((x) => x.id === haId);
    const sub = [e?.area, e?.device && e.device !== e?.name ? e.device : '', haId].filter(Boolean).join(' · ');
    return `<span class="src-ico">${e ? iconOf(e) : '🏠'}</span><span class="src-t"><b>${esc(e?.name || haId)}</b><small>${esc(sub)}</small></span>
      <span class="src-v" data-live="ha:${esc(haId)}">${esc(fmtHa(haId))}</span>`;
  }
  const t = S.project.tags.find((x) => x.id === value);
  if (!t) return `<span class="src-ico">⚠️</span><span class="src-t"><b>Unbekannte Variable</b><small>${esc(value)}</small></span>`;
  const c = connById(t.connectionId);
  return `<span class="src-ico">🔗</span><span class="src-t"><b>${esc(t.name)}</b><small>${esc([c?.name, t.description].filter(Boolean).join(' · '))}</small></span>
    <span class="src-v" data-live="${esc(t.id)}">${esc(fmt(t.id))}</span>`;
}

/** Aktualisiert Live-Werte in einem Container (Elemente mit data-live) */
export function refreshLive(root) {
  root.querySelectorAll('[data-live]').forEach((n) => {
    const id = n.dataset.live;
    const txt = id.startsWith('ha:') ? fmtHa(id.slice(3)) : fmt(id);
    if (n.textContent !== txt) n.textContent = txt;
  });
}

/**
 * Öffnet das Auswahlfenster.
 * opts: value (aktueller Wert), title, modbus (Modbus-Reiter anbieten), domains (nur diese HA-Domänen), want ({dc:[], kind}), entityField (Wert ohne "ha:")
 * Ergebnis: null = abgebrochen, '' = Verknüpfung entfernen, sonst neuer Wert
 */
export async function pickSource(opts = {}) {
  const { value = '', title = 'Quelle wählen', modbus = true, domains = null, want = null, entityField = false, onPick = null, hint = '' } = opts;
  await loadHaEntities(true);
  const haMode = S.haStatus?.mode || 'off';
  const allEnts = (S.haEntities || []).filter((e) => !domains || domains.includes(e.domain));
  const curHa = entityField ? value : value.startsWith('ha:') ? value.slice(3) : '';
  const st = {
    tab: !modbus ? 'ha' : curHa || !S.project.tags.length ? 'ha' : value ? 'mb' : (allEnts.length ? 'ha' : 'mb'),
    q: '', area: '', cat: '', noise: false,
  };
  if (!modbus && !allEnts.length) st.tab = 'ha';

  return new Promise((resolve) => {
    const wrap = document.createElement('div');
    wrap.className = 'modal-wrap';
    wrap.innerHTML = `<div class="modal wide picker" role="dialog">
      <div class="modal-h">${esc(title)}<button type="button" class="x" data-x>×</button></div>
      ${modbus ? `<div class="pk-tabs"><button type="button" data-tab="ha">🏠 Home Assistant</button><button type="button" data-tab="mb">🔗 Modbus</button></div>` : ''}
      <div class="pk-tools"><input type="search" class="pk-q" placeholder="Suchen: Name, Raum, Gerät oder ID …" autocomplete="off"></div>
      ${hint ? `<div class="pk-hint muted sm">${esc(hint)}</div>` : ''}
      <div class="pk-chips" data-r="areas"></div><div class="pk-chips" data-r="cats"></div>
      <div class="modal-b pk-list" data-r="list"></div>
      <div class="modal-f"><span class="pk-foot muted sm" data-r="foot"></span><span class="grow"></span>
        ${value ? '<button type="button" class="btn" data-clear>Verknüpfung entfernen</button>' : ''}<button type="button" class="btn" data-x>${onPick ? 'Fertig' : 'Abbrechen'}</button></div>
    </div>`;
    document.body.appendChild(wrap);
    const $ = (s) => wrap.querySelector(s);
    const listEl = $('[data-r=list]');
    let closed = false;
    const timer = setInterval(() => refreshLive(listEl), 1000);
    const close = (v) => { if (closed) return; closed = true; clearInterval(timer); wrap.remove(); document.removeEventListener('keydown', onKey); resolve(v); };
    const onKey = (ev) => { if (ev.key === 'Escape') close(null); };
    document.addEventListener('keydown', onKey);
    wrap.addEventListener('click', (ev) => { if (ev.target === wrap) close(null); });
    wrap.querySelectorAll('[data-x]').forEach((b) => b.addEventListener('click', () => close(null)));
    $('[data-clear]')?.addEventListener('click', () => close(''));
    wrap.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => { st.tab = b.dataset.tab; st.area = ''; st.cat = ''; render(); }));
    const q = $('.pk-q');
    q.addEventListener('input', () => { st.q = q.value.trim().toLowerCase(); renderList(); });

    const words = () => st.q.split(/\s+/).filter(Boolean);
    const hay = (e) => `${e.name} ${e.id} ${e.area} ${e.device} ${catOf(e).l}`.toLowerCase();

    function haBase() {
      return allEnts.filter((e) => (st.noise || !isNoise(e) || e.id === curHa));
    }
    function haFiltered() {
      const w = words();
      return haBase().filter((e) => (!st.area || (e.area || '—') === st.area) && (!st.cat || catOf(e).k === st.cat) && w.every((x) => hay(e).includes(x)));
    }

    function chips() {
      const areasEl = $('[data-r=areas]');
      const catsEl = $('[data-r=cats]');
      if (st.tab !== 'ha') { areasEl.innerHTML = ''; catsEl.innerHTML = ''; return; }
      const base = haBase();
      const areas = [...new Set(base.map((e) => e.area || '—'))].sort((a, b) => (a === '—') - (b === '—') || a.localeCompare(b, 'de'));
      areasEl.innerHTML = areas.length > 1 || (areas.length === 1 && areas[0] !== '—')
        ? `<span class="pk-cl">Raum</span><button type="button" class="chip ${!st.area ? 'on' : ''}" data-area="">Alle</button>${areas.map((a) => `<button type="button" class="chip ${st.area === a ? 'on' : ''}" data-area="${esc(a)}">${a === '—' ? 'Ohne Raum' : esc(a)}</button>`).join('')}`
        : '';
      const counts = {};
      base.forEach((e) => { const k = catOf(e).k; counts[k] = (counts[k] || 0) + 1; });
      const cats = CATS.filter((c) => counts[c.k]);
      catsEl.innerHTML = cats.length > 1 ? `<span class="pk-cl">Typ</span><button type="button" class="chip ${!st.cat ? 'on' : ''}" data-cat="">Alle</button>${cats.map((c) => `<button type="button" class="chip ${st.cat === c.k ? 'on' : ''}" data-cat="${c.k}">${c.i} ${esc(c.l)} <small>${counts[c.k]}</small></button>`).join('')}` : '';
      areasEl.querySelectorAll('[data-area]').forEach((b) => b.addEventListener('click', () => { st.area = b.dataset.area; chips(); renderList(); }));
      catsEl.querySelectorAll('[data-cat]').forEach((b) => b.addEventListener('click', () => { st.cat = b.dataset.cat; chips(); renderList(); }));
    }

    const haRow = (e) => {
      const sub = [e.area, e.device && e.device !== e.name ? e.device : '', e.id].filter(Boolean).join(' · ');
      const bad = ['unavailable', 'unknown'].includes(e.state);
      return `<button type="button" class="pk-row ${e.id === curHa ? 'cur' : ''}" data-ha="${esc(e.id)}">
        <span class="pk-ico">${iconOf(e)}</span>
        <span class="pk-t"><b>${esc(e.name)}</b><small>${esc(sub)}</small></span>
        <span class="pk-v ${bad ? 'bad' : ''}" data-live="ha:${esc(e.id)}">${esc(fmtHa(e.id))}</span></button>`;
    };
    const sec = (t, rows) => (rows.length ? `<div class="pk-sec">${esc(t)}</div>${rows.join('')}` : '');

    function renderHa() {
      if (haMode === 'off') return `<div class="pk-empty">Home Assistant ist nicht verbunden.<br><small>Die Entitäten stehen zur Verfügung, wenn Plantboard als App in Home Assistant läuft.</small></div>`;
      if (!allEnts.length) {
        const why = haMode === 'error' ? `Fehler: ${S.haStatus?.error || 'unbekannt'}` : haMode === 'connecting' ? 'Verbindung wird gerade aufgebaut – bitte in ein paar Sekunden erneut öffnen.' : 'Home Assistant hat keine Entitäten geliefert.';
        return `<div class="pk-empty">Keine Entitäten von Home Assistant erhalten.<br><small>${esc(why)}<br>Details im Protokoll der App (Einstellungen → Apps → Plantboard → Protokoll).</small></div>`;
      }
      const list = haFiltered();
      if (!list.length) return `<div class="pk-empty">Keine passende Entität gefunden.${!st.noise ? '<br><small>Tipp: unten „Systemeinträge zeigen“ einschalten.</small>' : ''}</div>`;
      const browsing = !st.q && !st.area && !st.cat;
      const used = new Set();
      const take = (arr) => arr.filter((e) => !used.has(e.id) && used.add(e.id));
      let html = '';
      if (curHa && browsing) html += sec('Aktuell verknüpft', take(list.filter((e) => e.id === curHa)).map(haRow));
      if (browsing) {
        const inProj = usedInProject();
        const rec = recent();
        const recList = list.filter((e) => rec.includes(e.id) || inProj.has(e.id)).sort((a, b) => (rec.indexOf(a.id) + 1 || 99) - (rec.indexOf(b.id) + 1 || 99));
        const rOk = want ? recList.filter((e) => fit(e, want) > 0) : recList;
        html += sec('Zuletzt benutzt & im Projekt', take(rOk.slice(0, 8)).map(haRow));
      }
      if (want) {
        const good = list.filter((e) => fit(e, want) > 0).sort((a, b) => fit(b, want) - fit(a, want));
        html += sec(`Passend: ${want.label || 'für dieses Feld'}`, take(good).map(haRow));
        html += sec('Weitere Entitäten', take(list).map(haRow));
      } else {
        html += sec(browsing ? 'Alle Entitäten' : `${list.length} Treffer`, take(list).map(haRow));
      }
      return html;
    }

    function renderMb() {
      const w = words();
      const tags0 = S.project.tags.filter((t) => w.every((x) => `${t.name} ${t.description || ''} ${t.unit || ''} ${connById(t.connectionId)?.name || ''}`.toLowerCase().includes(x)));
      const isB = (t) => t.dataType === 'bool' || ['coil', 'discrete'].includes(t.area);
      const tags = want?.kind || want?.dc ? [...tags0].sort((a, b) => (want.kind === 'bin' ? isB(b) - isB(a) : isB(a) - isB(b))) : tags0;
      if (!S.project.tags.length) return '<div class="pk-empty">Noch keine Modbus-Variablen angelegt.<br><small>Variablen legst du unter „Variablen“ an.</small></div>';
      if (!tags.length) return '<div class="pk-empty">Keine passende Variable gefunden.</div>';
      const groups = new Map();
      tags.forEach((t) => { const k = t.connectionId; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(t); });
      return [...groups.entries()].map(([cid, ts]) => sec(connById(cid)?.name || 'Ohne Verbindung', ts.map((t) => `
        <button type="button" class="pk-row ${t.id === value ? 'cur' : ''}" data-mb="${esc(t.id)}">
          <span class="pk-ico">${t.dataType === 'bool' || ['coil', 'discrete'].includes(t.area) ? '◐' : '🔢'}</span>
          <span class="pk-t"><b>${esc(t.name)}</b><small>${esc([t.description, `${AREA_SHORT[t.area] || t.area} ${t.address}`, t.unit].filter(Boolean).join(' · '))}</small></span>
          <span class="pk-v" data-live="${esc(t.id)}">${esc(fmt(t.id))}</span></button>`))).join('');
    }

    function renderList() {
      listEl.innerHTML = st.tab === 'ha' ? renderHa() : renderMb();
      listEl.querySelectorAll('[data-ha]').forEach((b) => b.addEventListener('click', () => {
        rememberHa(b.dataset.ha);
        if (onPick) { onPick(b.dataset.ha); b.classList.add('added'); return; }
        close(entityField ? b.dataset.ha : `ha:${b.dataset.ha}`);
      }));
      listEl.querySelectorAll('[data-mb]').forEach((b) => b.addEventListener('click', () => close(b.dataset.mb)));
      const foot = $('[data-r=foot]');
      if (st.tab === 'ha' && haMode !== 'off') {
        const hiddenN = allEnts.filter(isNoise).length;
        foot.innerHTML = hiddenN ? `<label class="chk"><input type="checkbox" ${st.noise ? 'checked' : ''}> Systemeinträge zeigen (${hiddenN})</label>` : '';
        foot.querySelector('input')?.addEventListener('change', (ev) => { st.noise = ev.target.checked; chips(); renderList(); });
      } else foot.innerHTML = '';
    }

    function render() {
      wrap.querySelectorAll('[data-tab]').forEach((b) => b.classList.toggle('on', b.dataset.tab === st.tab));
      q.placeholder = st.tab === 'ha' ? 'Suchen: Name, Raum, Gerät oder ID …' : 'Suchen: Name, Beschreibung, Einheit …';
      chips();
      renderList();
    }
    render();
    setTimeout(() => { if (window.matchMedia('(pointer:fine)').matches) q.focus(); }, 30);
  });
}
