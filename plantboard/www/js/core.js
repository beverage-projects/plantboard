// Gemeinsamer Zustand, API, Live-Daten, Dialoge
import { esc } from './symbols.js';

export const S = {
  project: null,
  info: {},
  values: {},
  status: { connections: {} },
  alarms: { active: [], log: [] },
  dirty: false,
  hist: new Map(),
  live: 'connecting',
  license: null,
  ha: {},
  haStatus: { mode: 'off' },
  haEntities: null,
};

const subs = {};
export function on(ev, fn) { (subs[ev] ||= new Set()).add(fn); return () => subs[ev].delete(fn); }
export function emit(ev, d) { (subs[ev] || []).forEach((f) => { try { f(d); } catch (e) { console.error(e); } }); }

export const uid = (p = '') => p + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4);

export async function api(method, path, body) {
  const r = await fetch(path, {
    method,
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : {},
    body: body !== undefined ? JSON.stringify(body) : undefined,
    cache: 'no-store',
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `${r.status} ${r.statusText}`);
  return j;
}

// ---------- Projekt ----------
let tagMap = new Map();
export function reindex() { tagMap = new Map((S.project?.tags || []).map((t) => [t.id, t])); }
export const tagById = (id) => tagMap.get(id);
export const connById = (id) => (S.project?.connections || []).find((c) => c.id === id);

export async function loadProject() {
  S.project = await api('GET', 'api/project');
  reindex();
  emit('project');
}

export async function saveProject(msg = 'Gespeichert') {
  const r = await api('PUT', 'api/project', S.project);
  S.project = r.project;
  reindex();
  setDirty(false);
  emit('project');
  if (msg) toast(msg, 'ok');
}

export function setDirty(d = true) { S.dirty = d; emit('dirty', d); }

// ---------- Werte ----------
/** Home-Assistant-Entitäten können überall statt einer Modbus-Variable stehen: Kennung „ha:<entity_id>“ */
export const isHa = (id) => typeof id === 'string' && id.startsWith('ha:');
const HA_ON = new Set(['on', 'open', 'opening', 'closing', 'home', 'unlocked', 'playing', 'heat', 'cool', 'true']);
/** Wert einer HA-Entität: Zahl, sonst true/false für Ein/Aus-Zustände, sonst Text */
export function haValue(id) {
  const e = S.ha[id.slice(3)];
  if (!e || ['unavailable', 'unknown', ''].includes(e.s)) return undefined;
  const num = Number(e.s);
  if (isFinite(num)) return num;
  if (HA_ON.has(e.s)) return true;
  if (['off', 'closed', 'not_home', 'locked', 'idle', 'paused', 'false', 'standby'].includes(e.s)) return false;
  return e.s;
}
export const haGood = (id) => haValue(id) !== undefined;
export function toBool(v) {
  if (typeof v === 'boolean') return v;
  if (v == null) return false;
  if (typeof v === 'string') return ['1', 'true', 'on', 'ein'].includes(v.toLowerCase());
  return Number(v) !== 0;
}

export function fmt(id, dec) {
  if (isHa(id)) return fmtHa(id.slice(3), dec);
  const t = tagById(id);
  if (!t) return '';
  const val = S.values[id];
  if (val && val.q !== 'good') return '###';
  if (!val || val.v == null) return '---';
  const v = val.v;
  if (typeof v === 'boolean') return v ? 'EIN' : 'AUS';
  if (typeof v === 'number') {
    const d = dec === '' || dec == null ? Number(t.decimals ?? 1) : Number(dec);
    return `${v.toLocaleString('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d })}${t.unit ? ` ${t.unit}` : ''}`;
  }
  return String(v);
}

function appendHist(changes) {
  for (const [id, arr] of S.hist) {
    const c = changes[id];
    if (!c || c.q !== 'good' || c.v == null) continue;
    const v = typeof c.v === 'boolean' ? (c.v ? 1 : 0) : Number(c.v);
    if (!isFinite(v)) continue;
    const last = arr[arr.length - 1];
    if (last && c.ts - last[0] < 1000) continue;
    arr.push([c.ts, v]);
    while (arr.length && arr[0][0] < Date.now() - 2 * 3600e3) arr.shift();
  }
}

const histPending = new Set();
let histTimer = null;
function appendHaHist(changes) {
  const now = Date.now();
  for (const [id, arr] of S.hist) {
    if (!isHa(id) || !(id.slice(3) in changes)) continue;
    const v = haValue(id);
    const n = typeof v === 'boolean' ? (v ? 1 : 0) : v;
    if (typeof n !== 'number' || !isFinite(n)) continue;
    const last = arr[arr.length - 1];
    if (last && now - last[0] < 1000) continue;
    arr.push([now, n]);
    while (arr.length && arr[0][0] < now - 2 * 3600e3) arr.shift();
  }
}

export function history(id) {
  if (isHa(id)) {
    if (!S.hist.has(id)) { const v = haValue(id); S.hist.set(id, typeof v === 'number' ? [[Date.now(), v]] : []); }
    return S.hist.get(id);
  }
  if (!S.hist.has(id)) {
    S.hist.set(id, []);
    histPending.add(id);
    clearTimeout(histTimer);
    histTimer = setTimeout(async () => {
      const ids = [...histPending];
      histPending.clear();
      try {
        const h = await api('GET', `api/history?tags=${ids.map(encodeURIComponent).join(',')}`);
        for (const tid of ids) {
          const cur = S.hist.get(tid) || [];
          const first = cur[0]?.[0] ?? Infinity;
          S.hist.set(tid, [...(h[tid] || []).filter((p) => p[0] < first), ...cur]);
        }
        emit('values', {});
      } catch (_) { /* egal */ }
    }, 50);
  }
  return S.hist.get(id);
}

// ---------- Live-Daten (SSE mit Polling-Fallback) ----------
let es = null;
let pollTimer = null;
let errors = 0;
let lastMsg = 0;
export function startLive() {
  if (es) es.close();
  es = new EventSource('api/stream');
  const started = Date.now();
  lastMsg = 0;
  // Watchdog: puffert ein Proxy den Stream, auf Polling umschalten
  const wd = setInterval(() => {
    const silent = lastMsg ? Date.now() - lastMsg > 30000 : Date.now() - started > 6000;
    if (silent && !pollTimer) { clearInterval(wd); es.close(); console.warn('Live-Stream stumm – wechsle auf Polling'); startPolling(); }
  }, 2000);
  es.addEventListener('ping', () => { lastMsg = Date.now(); });
  es.addEventListener('init', (m) => {
    lastMsg = Date.now();
    const d = JSON.parse(m.data);
    S.values = d.values; S.status = d.status; S.alarms = d.alarms;
    if (d.license) { S.license = d.license; emit('license', d.license); }
    if (d.ha) { S.ha = d.ha; S.haStatus = d.hastatus || S.haStatus; emit('ha', d.ha); emit('hastatus', S.haStatus); }
    errors = 0; setLive('ok');
    emit('values', d.values); emit('status', d.status); emit('alarms', d.alarms);
  });
  es.addEventListener('values', (m) => {
    lastMsg = Date.now();
    const d = JSON.parse(m.data);
    Object.assign(S.values, d);
    appendHist(d);
    emit('values', d);
  });
  es.addEventListener('status', (m) => { S.status = JSON.parse(m.data); emit('status', S.status); });
  es.addEventListener('alarms', (m) => { S.alarms = JSON.parse(m.data); emit('alarms', S.alarms); });
  es.addEventListener('license', (m) => { S.license = JSON.parse(m.data); emit('license', S.license); });
  es.addEventListener('ha', (m) => {
    lastMsg = Date.now();
    const d = JSON.parse(m.data);
    for (const k in d) { if (d[k]) S.ha[k] = d[k]; else delete S.ha[k]; }
    appendHaHist(d);
    emit('ha', d);
  });
  es.addEventListener('hastatus', (m) => { S.haStatus = JSON.parse(m.data); emit('hastatus', S.haStatus); });
  es.onerror = () => {
    errors++;
    setLive('error');
    if (errors > 4 && !pollTimer) { es.close(); startPolling(); }
  };
}

function startPolling() {
  const tick = async () => {
    try {
      const [v, st, al, li, ha] = await Promise.all([api('GET', 'api/values'), api('GET', 'api/status'), api('GET', 'api/alarms'), api('GET', 'api/license'), api('GET', 'api/ha/states').catch(() => null)]);
      if (ha) {
        const hc = {};
        for (const k in ha.states) if (JSON.stringify(S.ha[k]) !== JSON.stringify(ha.states[k])) hc[k] = ha.states[k];
        S.ha = ha.states; S.haStatus = ha.status;
        if (Object.keys(hc).length) { appendHaHist(hc); emit('ha', hc); }
      }
      if (JSON.stringify(li) !== JSON.stringify(S.license)) { S.license = li; emit('license', li); }
      const changes = {};
      for (const k in v) if (!S.values[k] || S.values[k].ts !== v[k].ts) changes[k] = v[k];
      S.values = v; S.status = st; S.alarms = al;
      appendHist(changes);
      setLive('poll');
      emit('values', changes); emit('status', st); emit('alarms', al);
    } catch (_) { setLive('error'); }
  };
  tick();
  pollTimer = setInterval(tick, 1000);
}

function setLive(s) { if (S.live !== s) { S.live = s; emit('live', s); } }

// ---------- Home Assistant ----------
/** Formatiert den Zustand einer Entität (Zahl mit Einheit, sonst Text) */
export function fmtHa(id, dec) {
  const e = S.ha[id];
  if (!e) return id ? '###' : '—';
  if (['unavailable', 'unknown'].includes(e.s)) return '—';
  const num = Number(e.s);
  const unit = e.a.unit_of_measurement ? ` ${e.a.unit_of_measurement}` : '';
  if (e.s !== '' && isFinite(num)) {
    const d = dec === '' || dec == null ? (Number.isInteger(num) ? 0 : 1) : Number(dec);
    return num.toLocaleString('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d }) + unit;
  }
  const TXT = { on: 'an', off: 'aus', open: 'offen', closed: 'zu', opening: 'öffnet …', closing: 'schließt …', home: 'zuhause', not_home: 'abwesend', locked: 'verriegelt', unlocked: 'offen' };
  return (TXT[e.s] || e.s) + (unit && TXT[e.s] ? '' : unit);
}

/** Lädt die Liste der Home-Assistant-Entitäten (für Auswahlfelder) */
export async function loadHaEntities(force) {
  if (S.haEntities && !force) return S.haEntities;
  try { const r = await api('GET', 'api/ha/entities'); S.haEntities = r.entities; S.haStatus = r.status; } catch { S.haEntities = []; }
  return S.haEntities;
}

/** Bedienung über einen Home-Assistant-Dienst (Prüfung erfolgt im Server) */
export async function haAct(entity, action, value, confirmText) {
  if (!entity) return toast('Keine Entität zugeordnet', 'err');
  if (confirmText && !(await confirmDlg(confirmText, 'Ausführen'))) return;
  try { await api('POST', 'api/ha/act', { entity, action, value }); } catch (e) { toast(e.message, 'err'); }
}

// ---------- Schreiben ----------
export async function writeTag(tagId, value, confirmText) {
  return toast('Plantboard ist nur lesend – Schreiben ist deaktiviert', 'err');
  const t = tagById(tagId);
  if (!t) return toast('Variable nicht gefunden', 'err');
  if (!t.writable) return toast(`„${t.name}“ ist nicht beschreibbar`, 'err');
  if (confirmText && !(await confirmDlg(confirmText))) return;
  try {
    await api('POST', 'api/write', { tagId, value });
    toast(`${t.name} ← ${typeof value === 'boolean' ? (value ? 'EIN' : 'AUS') : value}`, 'ok');
  } catch (e) { toast(e.message, 'err'); }
}

export async function inputTag(tagId, title) {
  return toast('Plantboard ist nur lesend – Schreiben ist deaktiviert', 'err');
  const t = tagById(tagId);
  if (!t) return;
  if (!t.writable) return toast(`„${t.name}“ ist nicht beschreibbar`, 'err');
  const cur = S.values[tagId]?.v;
  const limits = [t.min !== '' ? `min ${t.min}` : '', t.max !== '' ? `max ${t.max}` : ''].filter(Boolean).join(', ');
  const v = await modal({
    title: title || t.name,
    body: `<label class="fld"><span>Neuer Wert${t.unit ? ` (${esc(t.unit)})` : ''}${limits ? ` – ${limits}` : ''}</span>
      <input name="v" type="text" ${t.dataType === 'string' ? '' : 'inputmode="decimal"'} value="${esc(cur == null ? '' : typeof cur === 'number' ? String(cur).replace('.', ',') : cur)}" autofocus></label>`,
    buttons: [['Abbrechen', null], ['Schreiben', 'ok', 'primary']],
    onOk: (f) => {
      if (t.dataType === 'string') return f.v.value;
      const num = Number(String(f.v.value).trim().replace(',', '.'));
      if (f.v.value.trim() === '' || !isFinite(num)) throw new Error('Bitte eine Zahl eingeben');
      return num;
    },
  });
  if (v == null || v === '') return;
  await writeTag(tagId, v);
}

// ---------- UI-Helfer ----------
export function toast(msg, type = 'info') {
  let box = document.getElementById('toasts');
  if (!box) { box = document.createElement('div'); box.id = 'toasts'; document.body.appendChild(box); }
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = msg;
  box.appendChild(el);
  setTimeout(() => el.classList.add('out'), 2800);
  setTimeout(() => el.remove(), 3300);
}

/**
 * Modaler Dialog. buttons: [[Text, Wert, Klasse]], onOk(form) liefert Rückgabewert (oder wirft Error).
 */
export function modal({ title, body, buttons = [['OK', 'ok', 'primary']], onOk, wide, onMount, keepOpen = [] }) {
  return new Promise((resolve) => {
    const wrap = document.createElement('div');
    wrap.className = 'modal-wrap';
    wrap.innerHTML = `<form class="modal ${wide ? 'wide' : ''}" novalidate><div class="modal-h">${esc(title)}<button type="button" class="x" data-v="__x">×</button></div>
      <div class="modal-b">${body}</div><div class="modal-f">${buttons.map(([t, v, c]) => `<button type="${v === 'ok' ? 'submit' : 'button'}" class="btn ${c || ''}" data-v="${v ?? ''}">${esc(t)}</button>`).join('')}</div></form>`;
    document.body.appendChild(wrap);
    const form = wrap.querySelector('form');
    let closed = false;
    const close = (v) => { if (closed) return; closed = true; wrap.remove(); resolve(v); };
    form.addEventListener('submit', (ev) => {
      ev.preventDefault();
      try { close(onOk ? onOk(form.elements, form) : true); } catch (e) { toast(e.message, 'err'); }
    });
    wrap.querySelectorAll('button[type=button][data-v]').forEach((b) => b.addEventListener('click', () => {
      const v = b.dataset.v;
      if (keepOpen.includes(v)) return;
      close(v === '' || v === '__x' ? null : v);
    }));
    wrap.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') close(null); });
    if (onMount) onMount(form);
    setTimeout(() => (form.querySelector('[autofocus]') || form.querySelector('input,select,button'))?.focus(), 30);
  });
}

export function confirmDlg(text, okText = 'Ja') {
  return modal({ title: 'Bestätigen', body: `<p>${esc(text)}</p>`, buttons: [['Abbrechen', null], [okText, 'ok', 'primary']] }).then((v) => !!v);
}

export function download(name, text, type = 'application/json') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}

export function pickFile(accept) {
  return new Promise((resolve) => {
    const i = document.createElement('input');
    i.type = 'file';
    i.accept = accept;
    i.onchange = () => resolve(i.files[0] || null);
    i.click();
  });
}

export function readFile(file, asDataUrl) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = reject;
    if (asDataUrl) r.readAsDataURL(file); else r.readAsText(file);
  });
}

export function tagOptions(selected, { writableOnly } = {}) {
  const conns = S.project.connections;
  const groups = conns.map((c) => {
    const tags = S.project.tags.filter((t) => t.connectionId === c.id && (!writableOnly || t.writable));
    if (!tags.length) return '';
    return `<optgroup label="${esc(c.name)}">${tags.map((t) => `<option value="${t.id}" ${t.id === selected ? 'selected' : ''}>${esc(t.name)}${t.unit ? ` [${esc(t.unit)}]` : ''}</option>`).join('')}</optgroup>`;
  }).join('');
  const orphan = S.project.tags.filter((t) => !connById(t.connectionId));
  // Home-Assistant-Entitäten als zweite Quelle (nur Anzeige)
  let ha = '';
  if (!writableOnly) {
    const ents = S.haEntities || [];
    const sel = isHa(selected) ? selected.slice(3) : null;
    const list = sel && !ents.find((x) => x.id === sel) ? [{ id: sel, name: sel, unit: '' }, ...ents] : ents;
    if (list.length) ha = `<optgroup label="Home Assistant">${list.map((x) => `<option value="ha:${esc(x.id)}" ${`ha:${x.id}` === selected ? 'selected' : ''}>${esc(x.name)}${x.unit ? ` [${esc(x.unit)}]` : ''} · ${esc(x.id)}</option>`).join('')}</optgroup>`;
  }
  return `<option value="">— keine —</option>${groups}${orphan.map((t) => `<option value="${t.id}" ${t.id === selected ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}${ha}`;
}

export const AREAS = [['coil', 'Coil (FC1/5/15) – Bit, R/W'], ['discrete', 'Discrete Input (FC2) – Bit, R'], ['holding', 'Holding Register (FC3/6/16) – R/W'], ['input', 'Input Register (FC4) – R']];
export const AREA_SHORT = { coil: 'Coil', discrete: 'DI', holding: 'HR', input: 'IR' };
export const TYPES = [['bool', 'BOOL (Bit)'], ['int16', 'INT16'], ['uint16', 'UINT16'], ['int32', 'INT32'], ['uint32', 'UINT32'], ['float32', 'FLOAT32 (REAL)'], ['int64', 'INT64'], ['uint64', 'UINT64'], ['float64', 'FLOAT64 (LREAL)'], ['string', 'STRING']];
export const ORDERS = [['ABCD', 'ABCD – Big Endian (Standard)'], ['CDAB', 'CDAB – Wörter getauscht'], ['BADC', 'BADC – Bytes getauscht'], ['DCBA', 'DCBA – Little Endian']];

// ---------- Lizenz ----------
export async function loadLicense() { S.license = await api('GET', 'api/license'); emit('license', S.license); return S.license; }

export async function licenseDialog() {
  const res = await modal({
    title: 'Lizenzschlüssel eingeben',
    body: `<p class="muted">Den Schlüssel erhältst du nach dem Kauf per E-Mail. Er beginnt mit <code>PB1.</code> und funktioniert auch ohne Internetverbindung.</p>
      <label class="fld"><span>Lizenzschlüssel</span><textarea name="key" rows="5" placeholder="PB1.…" autofocus style="font-family:ui-monospace,monospace;font-size:12px"></textarea></label>
      <div class="muted sm">Installations-ID: <code>${esc(S.license?.installId || '')}</code></div>`,
    buttons: [['Abbrechen', null], ['Aktivieren', 'ok', 'primary']],
    onOk: (f) => { if (!f.key.value.trim()) throw new Error('Bitte Schlüssel einfügen'); return f.key.value.trim(); },
  });
  if (!res) return;
  try {
    S.license = await api('POST', 'api/license', { key: res });
    emit('license', S.license);
    toast('Lizenz aktiviert – vielen Dank!', 'ok');
  } catch (e) { toast(e.message, 'err'); }
}

export const PLAN_NAMES = { home: 'Home', pro: 'Pro', business: 'Business' };
