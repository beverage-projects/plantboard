// HMI: Laufzeitansicht und grafischer Editor
import { SYMBOLS, COMMON_PROPS, AREAS, paletteGroups, defaults, previewSvg, esc } from './symbols.js';
import {
  S, on, uid, fmt, toBool, tagById, writeTag, inputTag, history, setDirty, saveProject, toast, modal, confirmDlg,
  tagOptions, pickFile, readFile, api, fmtHa, haAct, loadHaEntities, isHa, haValue, haGood,
} from './core.js';
import { pickSource, sourceSummary, refreshLive, prefixFor } from './picker.js';

const SVGNS = 'http://www.w3.org/2000/svg';

export function mountHmi(root, opts = {}) {
  const st = {
    mode: 'run',
    pageId: opts.page || S.project.settings.startPage,
    sel: new Set(),
    zoom: 1,
    fit: true,
    showGrid: true,
    undo: [],
    redo: [],
    draw: null,      // Rohr zeichnen: {points:[]}
    drag: null,
    clipboard: null,
  };
  const kiosk = !!opts.kiosk;
  const vz = { view: null, ptrs: new Map(), downAt: null, moved: false, suppressClick: false, lastTap: 0 };

  root.innerHTML = `<div class="hmi ${kiosk ? 'kiosk' : ''}">
    <div class="hmi-bar">
      <div class="page-tabs"></div>
      <div class="edit-tools">
        <button class="ib" data-a="undo" title="Rückgängig (Strg+Z)">↶</button>
        <button class="ib" data-a="redo" title="Wiederholen (Strg+Y)">↷</button>
        <span class="sep"></span>
        <button class="ib" data-a="zout" title="Verkleinern">−</button>
        <button class="ib zl" data-a="zfit" title="Einpassen">100%</button>
        <button class="ib" data-a="zin" title="Vergrößern">+</button>
        <button class="ib" data-a="grid" title="Raster ein/aus">#</button>
        <span class="sep"></span>
        <button class="btn sm" data-a="pages">Seiten…</button>
        <button class="btn sm primary" data-a="save">Speichern</button>
      </div>
      <div class="hint"></div>
      <span class="grow"></span>
      ${kiosk ? '' : '<button class="btn sm kbtn" data-a="kiosk" title="Menü ausblenden, Vollbild">⛶ Kiosk</button><button class="btn sm" data-a="mode">✎ Bearbeiten</button>'}
    </div>
    <div class="hmi-body">
      <aside class="palette"></aside>
      <div class="canvas-wrap"><svg class="cv" xmlns="${SVGNS}"></svg>
        <div class="zoombar">
          <button class="zb" data-z="in" title="Vergrößern (Mausrad / zwei Finger)">+</button>
          <button class="zb" data-z="out" title="Verkleinern">−</button>
          <button class="zb" data-z="reset" title="Ganze Anlage zeigen (Doppelklick)">⤢</button>
          <button class="zb" data-z="kiosk" title="Vollbild / Kiosk-Ansicht ein/aus">⛶</button>
        </div>
      </div>
      <aside class="props"></aside>
    </div>
  </div>`;

  const $ = (s) => root.querySelector(s);
  const hmiEl = $('.hmi');
  const svg = $('.cv');
  const wrap = $('.canvas-wrap');
  const propsEl = $('.props');
  const hintEl = $('.hint');

  const page = () => S.project.pages.find((p) => p.id === st.pageId) || S.project.pages[0];
  const elById = (id) => page().elements.find((e) => e.id === id);
  const edit = () => st.mode === 'edit';
  const grid = () => Number(page().grid) || 10;
  const snap = (v) => Math.round(v / grid()) * grid();

  // ---------------- Kontext für Symbole ----------------
  let alarmTags = new Set();
  const ctx = {
    v: (id) => (!id ? undefined : isHa(id) ? haValue(id) : S.values[id]?.v),
    b: (id) => (!id ? false : isHa(id) ? toBool(haValue(id) ?? false) : toBool(S.values[id]?.v)),
    good: (id) => !!id && (isHa(id) ? haGood(id) : S.values[id]?.q === 'good'),
    f: (id, dec) => fmt(id, dec),
    tag: tagById,
    alarm: (id) => alarmTags.has(id),
    write: () => {},
    input: () => {},
    nav: (pid) => { if (pid) showPage(pid); },
    history,
    ha: (id) => (id ? S.ha[id] : undefined),
    fh: (id, dec) => fmtHa(id, dec),
    unit: (id) => (!id ? '' : isHa(id) ? S.ha[id.slice(3)]?.a?.unit_of_measurement || '' : tagById(id)?.unit || ''),
    act: (entity, action, value, confirmText) => { if (!edit() && controlOk()) haAct(entity, action, value, confirmText); },
  };
  const controlOk = () => S.project.settings.allowControl !== false;
  const canControl = (e) => !!SYMBOLS[e.type]?.ha && !!e.p.entity && e.p.control !== false && controlOk() && (SYMBOLS[e.type].click || SYMBOLS[e.type].dialog);

  // ---------------- Rendern ----------------
  function elHtml(e) {
    const s = SYMBOLS[e.type];
    if (!s) return '';
    e.p = { ...defaults(e.type), ...(e.p || {}) };
    if (s.isPipe) return `<g class="el el-pipe el-${e.type}" data-id="${e.id}">${s.render(e)}</g>`;
    const rot = Number(e.rot) || 0;
    const clickable = s.ha ? canControl(e) : !!s.click && (e.p.cmdTag || e.p.tag || e.p.action === 'page');
    return `<g class="el el-${e.type} ${clickable ? 'clickable' : ''}" data-id="${e.id}" transform="translate(${e.x},${e.y})">
      <g class="rot" ${rot ? `transform="rotate(${rot} ${e.w / 2} ${e.h / 2})"` : ''}>${s.render(e)}</g>
      <rect class="hit" x="0" y="0" width="${e.w}" height="${e.h}"/></g>`;
  }

  /** Beschriftungen aus gedrehten Gruppen herausziehen (damit Text lesbar bleibt) */
  function fixLabels(g, e) {
    const rot = Number(e.rot) || 0;
    if (!rot || SYMBOLS[e.type]?.isPipe) return;
    const a = (rot * Math.PI) / 180;
    const hh = Math.abs((e.w / 2) * Math.sin(a)) + Math.abs((e.h / 2) * Math.cos(a));
    const hw = Math.abs((e.w / 2) * Math.cos(a)) + Math.abs((e.h / 2) * Math.sin(a));
    const vertical = rot % 180 !== 0;
    g.querySelectorAll('.rot .sym-label').forEach((t) => {
      if (vertical) {
        // bei senkrechter Lage Beschriftung rechts daneben
        t.setAttribute('x', e.w / 2 + hw + 6);
        t.setAttribute('y', e.h / 2 + 5);
        t.setAttribute('text-anchor', 'start');
      } else {
        const top = Number(t.getAttribute('y')) < 0;
        t.setAttribute('y', top ? e.h / 2 - hh - 8 : e.h / 2 + hh + 16);
      }
      g.insertBefore(t, g.querySelector('.hit'));
    });
  }

  function renderCanvas() {
    const pg = page();
    svg.setAttribute('viewBox', `0 0 ${pg.width} ${pg.height}`);
    const gs = grid();
    svg.innerHTML = `<defs><pattern id="gridp" width="${gs}" height="${gs}" patternUnits="userSpaceOnUse"><path d="M${gs} 0H0V${gs}" class="gridline"/></pattern>
      <pattern id="gridP" width="${gs * 10}" height="${gs * 10}" patternUnits="userSpaceOnUse"><rect width="${gs * 10}" height="${gs * 10}" fill="url(#gridp)"/><path d="M${gs * 10} 0H0V${gs * 10}" class="gridline major"/></pattern></defs>
      <rect class="page-bg" width="${pg.width}" height="${pg.height}" fill="${esc(pg.background || '#1b2330')}"/>
      ${pg.bgImage ? `<image class="page-img" href="${esc(pg.bgImage)}" x="0" y="0" width="${pg.width}" height="${pg.height}" preserveAspectRatio="xMidYMid meet" opacity="${Math.min(100, Math.max(5, Number(pg.bgOpacity ?? 100))) / 100}" ${pg.bgInvert ? 'style="filter:invert(1) hue-rotate(180deg)"' : ''} pointer-events="none"/>` : ''}
      ${edit() && st.showGrid ? `<rect width="${pg.width}" height="${pg.height}" fill="url(#gridP)" pointer-events="none"/>` : ''}
      <g class="layer">${pg.elements.map(elHtml).join('')}</g><g class="overlay"></g>`;
    svg.querySelectorAll('.layer > .el').forEach((g) => fixLabels(g, elById(g.dataset.id)));
    applyZoom();
    updateValues();
    drawOverlay();
  }

  function rerenderEl(e) {
    const old = svg.querySelector(`.layer > [data-id="${e.id}"]`);
    if (!old) return renderCanvas();
    const tmp = document.createElementNS(SVGNS, 'g');
    tmp.innerHTML = elHtml(e);
    const g = tmp.firstElementChild;
    old.replaceWith(g);
    fixLabels(g, e);
    updateOne(g, e);
  }

  function updateOne(g, e) {
    const s = SYMBOLS[e.type];
    if (!s || !e) return;
    try { if (s.update) s.update(g, e, ctx); } catch (err) { console.warn(e.type, err); }
    if (e.p.visTag) {
      let vis = ctx.b(e.p.visTag);
      if (e.p.visInvert) vis = !vis;
      g.classList.toggle('hidden', !vis && !edit());
      g.classList.toggle('ghost', !vis && edit());
    } else g.classList.remove('hidden', 'ghost');
  }

  let raf = null;
  function updateValues() {
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = null;
      alarmTags = new Set((S.alarms.active || []).filter((a) => a.active).map((a) => a.tagId));
      const map = new Map(page().elements.map((e) => [e.id, e]));
      svg.querySelectorAll('.layer > .el').forEach((g) => updateOne(g, map.get(g.dataset.id)));
      if (edit()) refreshLive(propsEl);
    });
  }

  function applyZoom() {
    const pg = page();
    if (!edit()) {
      svg.removeAttribute('width'); svg.removeAttribute('height');
      svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
      svg.classList.add('fitall');
      setView(vz.view);
      return;
    }
    vz.view = null; hmiEl.classList.remove('zoomed');
    svg.classList.remove('fitall');
    if (st.fit) {
      const r = wrap.getBoundingClientRect();
      st.zoom = Math.max(0.1, Math.min((r.width - 24) / pg.width, (r.height - 24) / pg.height));
    }
    svg.setAttribute('width', Math.round(pg.width * st.zoom));
    svg.setAttribute('height', Math.round(pg.height * st.zoom));
    root.querySelector('.zl').textContent = `${Math.round(st.zoom * 100)}%`;
  }

  // ---------------- Seiten ----------------
  function renderTabs() {
    const tabs = $('.page-tabs');
    const pages = S.project.pages;
    tabs.innerHTML = pages.length > 1 || edit()
      ? pages.map((p) => `<button class="ptab ${p.id === st.pageId ? 'on' : ''}" data-p="${p.id}">${esc(p.name)}</button>`).join('')
      : `<span class="ptitle">${esc(pages[0].name)}</span>`;
    tabs.querySelectorAll('[data-p]').forEach((b) => b.addEventListener('click', () => showPage(b.dataset.p)));
  }

  function showPage(id) {
    if (!S.project.pages.find((p) => p.id === id)) return;
    st.pageId = id;
    vz.view = null;
    st.sel.clear();
    cancelDraw();
    renderTabs();
    renderCanvas();
    renderProps();
    if (!kiosk && opts.onPage) opts.onPage(id);
  }

  // ---------------- Modus ----------------
  function setMode(m) {
    st.mode = m;
    hmiEl.classList.toggle('editing', m === 'edit');
    const mb = root.querySelector('[data-a=mode]');
    if (mb) mb.textContent = m === 'edit' ? '✓ Fertig' : '✎ Bearbeiten';
    st.sel.clear();
    cancelDraw();
    if (m === 'edit') { renderPalette(); loadHaEntities(true).then(() => { if (edit()) { renderPaletteList(); renderProps(); } }); }
    renderTabs();
    renderCanvas();
    renderProps();
  }

  // ---------------- Palette ----------------
  // Bereich der Palette: pro Projekt im Browser gemerkt, Vorgabe aus den Projekteinstellungen
  const areaKey = () => `pb-area-${S.project.settings.title || 'projekt'}`;
  function palArea() {
    let a = null;
    try { a = localStorage.getItem(areaKey()); } catch { /* ohne Speicher */ }
    return a || S.project.settings.paletteArea || 'all';
  }
  let palQuery = '';
  function renderPalette() {
    const pal = $('.palette');
    const area = palArea();
    pal.innerHTML = `<div class="pal-top">
        <select data-pal="area" title="Bereich">${AREAS.map(([k, l]) => `<option value="${k}" ${k === area ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>
        <input data-pal="q" type="search" placeholder="Symbol suchen…" value="${esc(palQuery)}">
      </div><div class="pal-list"></div>`;
    pal.querySelector('[data-pal=area]').addEventListener('change', (ev) => {
      try { localStorage.setItem(areaKey(), ev.target.value); } catch { /* ohne Speicher */ }
      renderPaletteList();
    });
    pal.querySelector('[data-pal=q]').addEventListener('input', (ev) => { palQuery = ev.target.value; renderPaletteList(); });
    renderPaletteList();
  }
  function renderPaletteList() {
    const list = $('.palette .pal-list');
    const groups = paletteGroups(palArea(), palQuery);
    const area = palArea();
    const haBtn = area === 'zuhause' || area === 'all' ? '<button class="btn sm pal-ha" data-pal="addent">+ Aus Home Assistant hinzufügen</button>' : '';
    list.innerHTML = haBtn + (groups.length ? groups.map(([gname, items]) => `<div class="pcat">${esc(gname)}</div><div class="pgrid">${items.map((s) => `<div class="pitem" draggable="${!s.isPipe}" data-t="${s.type}" title="${esc(s.name)}">${previewSvg(s.type)}<span>${esc(s.name)}</span></div>`).join('')}</div>`).join('')
      : '<div class="pal-empty">Kein Symbol gefunden.</div>');
    list.querySelector('[data-pal=addent]')?.addEventListener('click', addFromHa);
    list.querySelectorAll('.pitem').forEach((it) => {
      it.addEventListener('click', () => {
        const t = it.dataset.t;
        if (SYMBOLS[t].isPipe) return startDraw(t);
        const r = wrap.getBoundingClientRect();
        const p = toSvg(r.left + r.width / 2, r.top + r.height / 2);
        addElement(t, p.x - SYMBOLS[t].w / 2, p.y - SYMBOLS[t].h / 2);
      });
      it.addEventListener('dragstart', (ev) => ev.dataTransfer.setData('text/hmi-type', it.dataset.t));
    });
  }

  wrap.addEventListener('dragover', (ev) => { if (edit()) ev.preventDefault(); });
  wrap.addEventListener('drop', (ev) => {
    const t = ev.dataTransfer.getData('text/hmi-type');
    if (!t || !SYMBOLS[t]) return;
    ev.preventDefault();
    const p = toSvg(ev.clientX, ev.clientY);
    addElement(t, p.x - SYMBOLS[t].w / 2, p.y - SYMBOLS[t].h / 2);
  });

  function addElement(type, x, y, extra = {}) {
    const s = SYMBOLS[type];
    pushUndo();
    const pg = page();
    const e = { id: uid('e'), type, x: snap(Math.max(0, Math.min(pg.width - s.w, x))), y: snap(Math.max(0, Math.min(pg.height - s.h, y))), w: s.w, h: s.h, rot: 0, p: { ...defaults(type), ...extra } };
    if (s.back) pg.elements.unshift(e); else pg.elements.push(e);
    st.sel = new Set([e.id]);
    changed(true);
    return e;
  }

  /** Symbol passend zur Entität wählen */
  function symbolFor(x) {
    if (x.domain === 'light') return 'ha_light';
    if (['switch', 'input_boolean', 'fan'].includes(x.domain)) return 'ha_switch';
    if (x.domain === 'cover') return 'ha_cover';
    if (x.domain === 'binary_sensor') return 'ha_contact';
    return 'ha_value';
  }

  async function addFromHa() {
    await pickSource({
      title: 'Entität aus Home Assistant hinzufügen', modbus: false, entityField: true,
      hint: 'Tippen fügt die Entität mit passendem Symbol ein (Licht → Lampe, Schalter → Steckdose, Rollladen → Jalousie, Kontakt → Melder, sonst Wert). Mehrere nacheinander möglich.',
      onPick(id) {
        const x = (S.haEntities || []).find((y) => y.id === id);
        if (!x) return;
        const t = symbolFor(x);
        const r = wrap.getBoundingClientRect();
        const p = toSvg(r.left + r.width / 2, r.top + r.height / 2);
        addElement(t, p.x - SYMBOLS[t].w / 2 + (Math.random() - 0.5) * 80, p.y - SYMBOLS[t].h / 2 + (Math.random() - 0.5) * 80, { entity: x.id, label: x.name });
        toast(`${x.name} hinzugefügt`, 'ok');
      },
    });
  }

  // ---------------- Undo ----------------
  function snapshot() { return { pageId: st.pageId, json: JSON.stringify(page().elements) }; }
  function pushUndo() { st.undo.push(snapshot()); if (st.undo.length > 100) st.undo.shift(); st.redo = []; }
  function restore(from, to) {
    const snap0 = from.pop();
    if (!snap0) return;
    const pg = S.project.pages.find((p) => p.id === snap0.pageId);
    if (!pg) return;
    if (st.pageId !== pg.id) showPage(pg.id);
    to.push(snapshot());
    pg.elements = JSON.parse(snap0.json);
    st.sel = new Set([...st.sel].filter((id) => elById(id)));
    changed(true);
  }

  function changed(full) {
    setDirty(true);
    if (full) renderCanvas(); else drawOverlay();
    renderProps();
  }

  // ---------------- Koordinaten ----------------
  function toSvg(cx, cy) {
    const pt = svg.createSVGPoint();
    pt.x = cx; pt.y = cy;
    const m = svg.getScreenCTM();
    return m ? pt.matrixTransform(m.inverse()) : { x: 0, y: 0 };
  }

  function bbox(e) {
    if (SYMBOLS[e.type]?.isPipe) {
      const xs = e.points.map((p) => p[0]);
      const ys = e.points.map((p) => p[1]);
      const w = (Number(e.p.width) || 8) / 2 + 4;
      return { x: Math.min(...xs) - w, y: Math.min(...ys) - w, w: Math.max(...xs) - Math.min(...xs) + 2 * w, h: Math.max(...ys) - Math.min(...ys) + 2 * w };
    }
    const rot = ((Number(e.rot) || 0) * Math.PI) / 180;
    const bw = Math.abs(e.w * Math.cos(rot)) + Math.abs(e.h * Math.sin(rot));
    const bh = Math.abs(e.w * Math.sin(rot)) + Math.abs(e.h * Math.cos(rot));
    return { x: e.x + e.w / 2 - bw / 2, y: e.y + e.h / 2 - bh / 2, w: bw, h: bh };
  }

  // ---------------- Overlay (Auswahl, Griffe) ----------------
  function drawOverlay() {
    const ov = svg.querySelector('.overlay');
    if (!ov) return;
    if (!edit()) { ov.innerHTML = ''; return; }
    const hs = 10 / st.zoom;
    let html = '';
    const sel = [...st.sel].map(elById).filter(Boolean);
    for (const e of sel) {
      const b = bbox(e);
      html += `<rect class="selbox" x="${b.x - 3}" y="${b.y - 3}" width="${b.w + 6}" height="${b.h + 6}" style="stroke-width:${1.5 / st.zoom}px"/>`;
    }
    if (sel.length === 1) {
      const e = sel[0];
      if (SYMBOLS[e.type].isPipe) {
        e.points.forEach((p, i) => { html += `<rect class="handle vtx" data-h="v${i}" x="${p[0] - hs / 2}" y="${p[1] - hs / 2}" width="${hs}" height="${hs}"/>`; });
      } else {
        html += `<rect class="handle rs" data-h="rs" x="${e.x + e.w - hs / 2}" y="${e.y + e.h - hs / 2}" width="${hs}" height="${hs}"/>`;
      }
    }
    if (st.draw) {
      const pts = [...st.draw.points, st.draw.cursor].filter(Boolean);
      html += `<polyline class="draw-prev" points="${pts.map((p) => p.join(',')).join(' ')}" style="stroke-width:${Math.max(4, 8)}px"/>`;
      pts.forEach((p) => { html += `<circle class="draw-pt" cx="${p[0]}" cy="${p[1]}" r="${4 / st.zoom}"/>`; });
    }
    if (st.band) {
      const b = st.band;
      html += `<rect class="band" x="${Math.min(b.x0, b.x1)}" y="${Math.min(b.y0, b.y1)}" width="${Math.abs(b.x1 - b.x0)}" height="${Math.abs(b.y1 - b.y0)}"/>`;
    }
    ov.innerHTML = html;
  }

  // ---------------- Rohr zeichnen ----------------
  function startDraw(type = 'pipe') {
    st.sel.clear();
    st.draw = { points: [], cursor: null, type };
    hintEl.textContent = `${SYMBOLS[type]?.drawHint || 'Rohr zeichnen'}: Klicken = Punkt setzen · Doppelklick/Enter = fertig · Esc = abbrechen · Shift = schräg`;
    hmiEl.classList.add('drawing');
    renderProps();
    drawOverlay();
  }

  function cancelDraw() {
    st.draw = null;
    hintEl.textContent = '';
    hmiEl.classList.remove('drawing');
  }

  function drawPoint(p, ev) {
    const pts = st.draw.points;
    let x = snap(p.x);
    let y = snap(p.y);
    const last = pts[pts.length - 1];
    if (last && !ev.shiftKey) {
      if (Math.abs(x - last[0]) >= Math.abs(y - last[1])) y = last[1]; else x = last[0];
    }
    return [x, y];
  }

  function finishDraw() {
    const pts = st.draw.points.filter((p, i, a) => i === 0 || p[0] !== a[i - 1][0] || p[1] !== a[i - 1][1]);
    const dtype = st.draw.type || 'pipe';
    cancelDraw();
    if (pts.length >= 2) {
      pushUndo();
      const prev = page().elements.filter((e) => e.type === dtype).pop();
      const e = { id: uid('e'), type: dtype, x: 0, y: 0, w: 0, h: 0, rot: 0, points: pts, p: prev ? { ...prev.p } : defaults(dtype) };
      // Rohre hinter Aggregate legen
      const els = page().elements;
      const idx = els.findIndex((x) => !SYMBOLS[x.type]?.back && !SYMBOLS[x.type]?.isPipe);
      if (idx < 0) els.push(e); else els.splice(idx, 0, e);
      st.sel = new Set([e.id]);
      changed(true);
    } else drawOverlay();
  }

  // ---------------- Zeiger-Interaktion ----------------
  svg.addEventListener('pointerdown', (ev) => {
    if (ev.button > 0 && !st.draw) return;
    const p = toSvg(ev.clientX, ev.clientY);
    const gEl = ev.target.closest('.layer > .el');
    const e = gEl ? elById(gEl.dataset.id) : null;

    if (!edit()) {
      if (!e) return;
      const s = SYMBOLS[e.type];
      if (false && s.momentary && s.momentary(e) && e.p.tag) {
        writeTag(e.p.tag, true);
        const up = () => { writeTag(e.p.tag, false); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); };
        window.addEventListener('pointerup', up);
        window.addEventListener('pointercancel', up);
      }
      return;
    }

    if (st.draw) {
      if (ev.button === 2) { finishDraw(); return; }
      st.draw.points.push(drawPoint(p, ev));
      drawOverlay();
      return;
    }

    const h = ev.target.closest('.handle');
    if (h) {
      const e1 = elById([...st.sel][0]);
      st.drag = { kind: h.dataset.h, e: e1, x0: p.x, y0: p.y, orig: JSON.parse(JSON.stringify(e1)), moved: false, before: snapshot() };
      svg.setPointerCapture(ev.pointerId);
      return;
    }

    if (e) {
      if (ev.shiftKey || ev.ctrlKey || ev.metaKey) {
        if (st.sel.has(e.id)) st.sel.delete(e.id); else st.sel.add(e.id);
      } else if (!st.sel.has(e.id)) st.sel = new Set([e.id]);
      const items = [...st.sel].map(elById).filter(Boolean).map((x) => ({ e: x, orig: JSON.parse(JSON.stringify(x)) }));
      st.drag = { kind: 'move', items, x0: p.x, y0: p.y, moved: false, before: snapshot() };
      svg.setPointerCapture(ev.pointerId);
      drawOverlay();
      renderProps();
    } else {
      if (!ev.shiftKey) st.sel.clear();
      st.band = { x0: p.x, y0: p.y, x1: p.x, y1: p.y };
      svg.setPointerCapture(ev.pointerId);
      drawOverlay();
      renderProps();
    }
  });

  svg.addEventListener('pointermove', (ev) => {
    if (!edit()) return;
    const p = toSvg(ev.clientX, ev.clientY);
    if (st.draw) {
      st.draw.cursor = st.draw.points.length ? drawPoint(p, ev) : [snap(p.x), snap(p.y)];
      drawOverlay();
      return;
    }
    if (st.band) {
      st.band.x1 = p.x; st.band.y1 = p.y;
      drawOverlay();
      return;
    }
    const d = st.drag;
    if (!d) return;
    const dx = p.x - d.x0;
    const dy = p.y - d.y0;
    if (!d.moved && Math.hypot(dx, dy) < 3) return;
    d.moved = true;
    if (d.kind === 'move') {
      const sdx = snap(dx);
      const sdy = snap(dy);
      for (const it of d.items) {
        if (it.e.points) it.e.points = it.orig.points.map((q) => [q[0] + sdx, q[1] + sdy]);
        else { it.e.x = it.orig.x + sdx; it.e.y = it.orig.y + sdy; }
        const g = svg.querySelector(`.layer > [data-id="${it.e.id}"]`);
        if (it.e.points) rerenderEl(it.e);
        else if (g) g.setAttribute('transform', `translate(${it.e.x},${it.e.y})`);
      }
    } else if (d.kind === 'rs') {
      d.e.w = Math.max(grid(), snap(d.orig.w + dx));
      d.e.h = Math.max(grid(), snap(d.orig.h + dy));
      if (ev.shiftKey) { const r = d.orig.h / d.orig.w; d.e.h = Math.max(grid(), snap(d.e.w * r)); }
      rerenderEl(d.e);
    } else if (d.kind.startsWith('v')) {
      const i = Number(d.kind.slice(1));
      d.e.points[i] = [snap(d.orig.points[i][0] + dx), snap(d.orig.points[i][1] + dy)];
      rerenderEl(d.e);
    }
    drawOverlay();
  });

  const endPointer = () => {
    if (st.band) {
      const b = st.band;
      const x0 = Math.min(b.x0, b.x1); const x1 = Math.max(b.x0, b.x1);
      const y0 = Math.min(b.y0, b.y1); const y1 = Math.max(b.y0, b.y1);
      if (x1 - x0 > 4 || y1 - y0 > 4) {
        for (const e of page().elements) {
          const bb = bbox(e);
          if (bb.x >= x0 && bb.y >= y0 && bb.x + bb.w <= x1 && bb.y + bb.h <= y1) st.sel.add(e.id);
        }
      }
      st.band = null;
      drawOverlay();
      renderProps();
    }
    const d = st.drag;
    st.drag = null;
    if (d && d.moved) {
      st.undo.push(d.before); st.redo = [];
      setDirty(true);
      renderProps();
      drawOverlay();
    }
  };
  svg.addEventListener('pointerup', endPointer);
  svg.addEventListener('pointercancel', endPointer);

  svg.addEventListener('click', (ev) => {
    if (edit()) return;
    if (vz.suppressClick) return;
    const gEl = ev.target.closest('.layer > .el');
    if (!gEl) return;
    const e = elById(gEl.dataset.id);
    const s = e && SYMBOLS[e.type];
    if (!s) return;
    if (s.ha) {
      if (!canControl(e)) return;
      if (s.type === 'ha_cover') return haDialog(e);
      return s.click(e, ctx);
    }
    if (s.click && !(s.momentary && s.momentary(e))) s.click(e, ctx);
  });

  // Langes Drücken auf Lampe/Jalousie öffnet den Bedien-Dialog (Dimmen, Position)
  let lpTimer = null;
  svg.addEventListener('pointerdown', (ev) => {
    if (edit()) return;
    const gEl = ev.target.closest('.layer > .el');
    const e = gEl && elById(gEl.dataset.id);
    if (!e || !SYMBOLS[e.type]?.dialog || !canControl(e)) return;
    const x0 = ev.clientX; const y0 = ev.clientY;
    clearTimeout(lpTimer);
    lpTimer = setTimeout(() => { lpTimer = null; vz.suppressClick = true; setTimeout(() => { vz.suppressClick = false; }, 500); haDialog(e); }, 550);
    const cancel = (e2) => {
      if (e2.type === 'pointermove' && Math.hypot(e2.clientX - x0, e2.clientY - y0) < 8) return;
      clearTimeout(lpTimer); lpTimer = null;
      window.removeEventListener('pointermove', cancel); window.removeEventListener('pointerup', cancel); window.removeEventListener('pointercancel', cancel);
    };
    window.addEventListener('pointermove', cancel); window.addEventListener('pointerup', cancel); window.addEventListener('pointercancel', cancel);
  });
  svg.addEventListener('contextmenu', (ev) => { if (!edit() && ev.target.closest('.layer > .el.clickable')) ev.preventDefault(); });

  function haDialog(e) {
    const id = e.p.entity;
    const name = e.p.label || S.ha[id]?.a?.friendly_name || id;
    if (e.type === 'ha_cover') {
      const pos = () => Math.round(S.ha[id]?.a?.current_position ?? (S.ha[id]?.s === 'open' ? 100 : 0));
      modal({
        title: name,
        body: `<div class="ha-dlg"><div class="btnrow ha-btns"><button type="button" class="btn" data-v="open">▲ Auf</button><button type="button" class="btn" data-v="stop">■ Stopp</button><button type="button" class="btn" data-v="close">▼ Ab</button></div>
          <label class="fld"><span>Position: <b data-pv>${pos()} %</b> offen</span><input type="range" min="0" max="100" step="5" value="${pos()}" data-pos></label></div>`,
        buttons: [['Schließen', null]],
        keepOpen: ['open', 'stop', 'close'],
        onMount(f) {
          f.querySelectorAll('.ha-btns [data-v]').forEach((b) => b.addEventListener('click', () => haAct(id, b.dataset.v)));
          const r = f.querySelector('[data-pos]');
          r.addEventListener('input', () => { f.querySelector('[data-pv]').textContent = `${r.value} %`; });
          r.addEventListener('change', () => haAct(id, 'position', Number(r.value)));
        },
      });
      return;
    }
    const isLight = id.startsWith('light.');
    const br = () => (S.ha[id]?.s === 'on' ? Math.round((S.ha[id]?.a?.brightness ?? 255) / 2.55) : 0);
    modal({
      title: name,
      body: `<div class="ha-dlg"><div class="btnrow ha-btns"><button type="button" class="btn primary" data-v="on">Ein</button><button type="button" class="btn" data-v="off">Aus</button></div>
        ${isLight ? `<label class="fld"><span>Helligkeit: <b data-pv>${br()} %</b></span><input type="range" min="0" max="100" step="5" value="${br()}" data-br></label>` : ''}</div>`,
      buttons: [['Schließen', null]],
      keepOpen: ['on', 'off'],
      onMount(f) {
        f.querySelectorAll('.ha-btns [data-v]').forEach((b) => b.addEventListener('click', () => haAct(id, b.dataset.v)));
        const r = f.querySelector('[data-br]');
        if (r) {
          r.addEventListener('input', () => { f.querySelector('[data-pv]').textContent = `${r.value} %`; });
          r.addEventListener('change', () => haAct(id, 'brightness', Number(r.value)));
        }
      },
    });
  }

  svg.addEventListener('dblclick', (ev) => {
    if (!edit()) { setView(null); return; }
    if (st.draw) { st.draw.points.pop(); finishDraw(); return; }
    const p = toSvg(ev.clientX, ev.clientY);
    const h = ev.target.closest('.handle.vtx');
    const e = elById([...st.sel][0]);
    if (h && e && e.points.length > 2) {
      pushUndo();
      e.points.splice(Number(h.dataset.h.slice(1)), 1);
      rerenderEl(e); changed(false);
      return;
    }
    const gEl = ev.target.closest('.layer > .el-pipe');
    if (gEl) {
      const pe = elById(gEl.dataset.id);
      // nächstes Segment finden und Punkt einfügen
      let best = 0; let bd = Infinity;
      for (let i = 0; i < pe.points.length - 1; i++) {
        const d = segDist(p, pe.points[i], pe.points[i + 1]);
        if (d < bd) { bd = d; best = i; }
      }
      pushUndo();
      pe.points.splice(best + 1, 0, [snap(p.x), snap(p.y)]);
      st.sel = new Set([pe.id]);
      rerenderEl(pe); changed(false);
    }
  });

  svg.addEventListener('contextmenu', (ev) => { if (edit()) ev.preventDefault(); });

  function segDist(p, a, b) {
    const dx = b[0] - a[0]; const dy = b[1] - a[1];
    const l = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((p.x - a[0]) * dx + (p.y - a[1]) * dy) / l));
    return Math.hypot(p.x - (a[0] + t * dx), p.y - (a[1] + t * dy));
  }

  // ---------------- Tastatur ----------------
  const onKey = (ev) => {
    if (!edit() || !root.isConnected) return;
    const inInput = /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName) || document.querySelector('.modal-wrap');
    const k = ev.key;
    const mod = ev.ctrlKey || ev.metaKey;
    if (mod && k.toLowerCase() === 's') { ev.preventDefault(); save(); return; }
    if (inInput) return;
    if (st.draw) {
      if (k === 'Enter') finishDraw();
      if (k === 'Escape') { cancelDraw(); drawOverlay(); }
      return;
    }
    if (mod && k.toLowerCase() === 'z' && !ev.shiftKey) { ev.preventDefault(); restore(st.undo, st.redo); return; }
    if (mod && (k.toLowerCase() === 'y' || (k.toLowerCase() === 'z' && ev.shiftKey))) { ev.preventDefault(); restore(st.redo, st.undo); return; }
    if (mod && k.toLowerCase() === 'a') { ev.preventDefault(); st.sel = new Set(page().elements.map((e) => e.id)); drawOverlay(); renderProps(); return; }
    if (!st.sel.size) return;
    if (k === 'Delete' || k === 'Backspace') { ev.preventDefault(); removeSel(); return; }
    if (k === 'Escape') { st.sel.clear(); drawOverlay(); renderProps(); return; }
    if (mod && k.toLowerCase() === 'c') { st.clipboard = [...st.sel].map(elById).map((e) => JSON.parse(JSON.stringify(e))); return; }
    if (mod && k.toLowerCase() === 'v' && st.clipboard) { ev.preventDefault(); paste(st.clipboard); return; }
    if (mod && k.toLowerCase() === 'd') { ev.preventDefault(); paste([...st.sel].map(elById).map((e) => JSON.parse(JSON.stringify(e)))); return; }
    const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    if (arrows[k]) {
      ev.preventDefault();
      pushUndo();
      const step = ev.shiftKey ? 1 : grid();
      const [dx, dy] = arrows[k].map((v) => v * step);
      for (const e of [...st.sel].map(elById)) {
        if (e.points) e.points = e.points.map((q) => [q[0] + dx, q[1] + dy]);
        else { e.x += dx; e.y += dy; }
        rerenderEl(e);
      }
      changed(false);
    }
  };
  document.addEventListener('keydown', onKey);

  function paste(items) {
    pushUndo();
    const off = grid() * 2;
    const ids = [];
    for (const src of items) {
      const e = { ...JSON.parse(JSON.stringify(src)), id: uid('e') };
      if (e.points) e.points = e.points.map((q) => [q[0] + off, q[1] + off]);
      else { e.x += off; e.y += off; }
      page().elements.push(e);
      ids.push(e.id);
    }
    st.sel = new Set(ids);
    st.clipboard = items.map((e) => { const c = JSON.parse(JSON.stringify(e)); if (c.points) c.points = c.points.map((q) => [q[0] + off, q[1] + off]); else { c.x += off; c.y += off; } return c; });
    changed(true);
  }

  function removeSel() {
    pushUndo();
    page().elements = page().elements.filter((e) => !st.sel.has(e.id));
    st.sel.clear();
    changed(true);
  }

  function reorder(dir) {
    pushUndo();
    const els = page().elements;
    const sel = els.filter((e) => st.sel.has(e.id));
    const rest = els.filter((e) => !st.sel.has(e.id));
    page().elements = dir > 0 ? [...rest, ...sel] : [...sel, ...rest];
    changed(true);
  }

  function align(how) {
    const sel = [...st.sel].map(elById).filter((e) => !e.points);
    if (sel.length < 2) return;
    pushUndo();
    const bs = sel.map(bbox);
    const minX = Math.min(...bs.map((b) => b.x)); const maxX = Math.max(...bs.map((b) => b.x + b.w));
    const minY = Math.min(...bs.map((b) => b.y)); const maxY = Math.max(...bs.map((b) => b.y + b.h));
    sel.forEach((e) => {
      if (how === 'left') e.x = minX;
      if (how === 'right') e.x = maxX - e.w;
      if (how === 'top') e.y = minY;
      if (how === 'bottom') e.y = maxY - e.h;
      if (how === 'hc') e.x = Math.round((minX + maxX) / 2 - e.w / 2);
      if (how === 'vc') e.y = Math.round((minY + maxY) / 2 - e.h / 2);
    });
    if (how === 'dh' || how === 'dv') {
      const k = how === 'dh' ? 'x' : 'y';
      const s = [...sel].sort((a, b) => a[k] - b[k]);
      const first = s[0][k]; const last = s[s.length - 1][k];
      s.forEach((e, i) => { e[k] = Math.round(first + ((last - first) * i) / (s.length - 1)); });
    }
    changed(true);
  }

  // ---------------- Eigenschaften ----------------
  function field(d, val) {
    const id = `f_${d.k}`;
    const v = val ?? '';
    let input;
    switch (d.t) {
      case 'tag': case 'entity':
        return `<div class="fld"><span>${esc(d.l)}</span><div class="srcrow"><button type="button" class="srcbtn" data-pick="${d.k}">${sourceSummary(v, { entityField: d.t === 'entity' })}</button></div></div>`;
      case 'page': input = `<select id="${id}" data-k="${d.k}"><option value="">—</option>${S.project.pages.map((p) => `<option value="${p.id}" ${p.id === v ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select>`; break;
      case 'sel': input = `<select id="${id}" data-k="${d.k}">${d.o.map(([o, l]) => `<option value="${esc(o)}" ${o === v ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`; break;
      case 'bool': return `<label class="chk"><input type="checkbox" data-k="${d.k}" ${v ? 'checked' : ''}> ${esc(d.l)}</label>`;
      case 'color': input = `<div class="colrow"><input type="color" data-k="${d.k}" value="${esc(/^#[0-9a-f]{6}$/i.test(v) ? v : '#000000')}"><input type="text" data-k="${d.k}" value="${esc(v)}"></div>`; break;
      case 'num': input = `<input id="${id}" type="number" step="any" data-k="${d.k}" value="${esc(v)}">`; break;
      case 'area': input = `<textarea id="${id}" rows="4" data-k="${d.k}">${esc(v)}</textarea>`; break;
      case 'image': input = `<div class="colrow"><input type="text" data-k="${d.k}" value="${esc(String(v).startsWith('data:') ? '(eingebettete Datei)' : v)}" placeholder="https://… oder Datei"><button type="button" class="btn sm" data-upload="${d.k}">Datei…</button></div>`; break;
      default: input = `<input id="${id}" type="text" data-k="${d.k}" value="${esc(v)}">`;
    }
    return `<label class="fld"><span>${esc(d.l)}</span>${input}</label>`;
  }

  function renderProps() {
    if (!edit()) { propsEl.innerHTML = ''; return; }
    const sel = [...st.sel].map(elById).filter(Boolean);
    if (!sel.length) {
      const pg = page();
      propsEl.innerHTML = `<div class="ph">Seite „${esc(pg.name)}“</div>
        <p class="muted">Symbol aus der Palette anklicken oder auf die Zeichenfläche ziehen. „Rohrleitung“ oder „Wand“ wählen, um per Klick zu zeichnen. Im Bereich „Zuhause“ fügt „+ Aus Home Assistant“ Entitäten mit passendem Symbol ein.</p>
        <div class="kbd-help"><b>Tastatur</b><br>Entf – löschen · Strg+D – duplizieren<br>Strg+C/V – kopieren/einfügen · Pfeile – verschieben<br>Strg+Z/Y – rückgängig/wiederholen · Strg+S – speichern<br>Shift+Klick / Rahmen ziehen – Mehrfachauswahl<br>Doppelklick auf Rohr – Knick einfügen · auf Punkt – Punkt löschen</div>
        <div class="stats">${pg.elements.length} Elemente · ${pg.width}×${pg.height} px</div>`;
      return;
    }
    if (sel.length > 1) {
      propsEl.innerHTML = `<div class="ph">${sel.length} Elemente ausgewählt</div>
        <div class="btngrid">
          <button class="btn sm" data-al="left">⇤ Links</button><button class="btn sm" data-al="hc">↔ Mitte</button><button class="btn sm" data-al="right">Rechts ⇥</button>
          <button class="btn sm" data-al="top">⤒ Oben</button><button class="btn sm" data-al="vc">↕ Mitte</button><button class="btn sm" data-al="bottom">Unten ⤓</button>
          <button class="btn sm" data-al="dh">Horiz. verteilen</button><button class="btn sm" data-al="dv">Vert. verteilen</button>
        </div>
        <div class="btnrow"><button class="btn sm" data-op="front">Nach vorne</button><button class="btn sm" data-op="back">Nach hinten</button><button class="btn sm danger" data-op="del">Löschen</button></div>`;
      propsEl.querySelectorAll('[data-al]').forEach((b) => b.addEventListener('click', () => align(b.dataset.al)));
      bindOps();
      return;
    }
    const e = sel[0];
    const s = SYMBOLS[e.type];
    const geo = s.isPipe ? `<div class="muted">${e.points.length} Punkte · Punkte mit Griffen verschieben</div>` : `<div class="geo">
      <label class="fld"><span>X</span><input type="number" data-g="x" value="${e.x}"></label><label class="fld"><span>Y</span><input type="number" data-g="y" value="${e.y}"></label>
      <label class="fld"><span>Breite</span><input type="number" data-g="w" value="${e.w}"></label><label class="fld"><span>Höhe</span><input type="number" data-g="h" value="${e.h}"></label>
      <label class="fld"><span>Drehung °</span><select data-g="rot">${[0, 90, 180, 270].map((r) => `<option ${Number(e.rot) === r ? 'selected' : ''}>${r}</option>`).join('')}</select></label></div>`;
    propsEl.innerHTML = `<div class="ph">${esc(s.name)}</div>
      <div class="btnrow"><button class="btn sm" data-op="dup">Duplizieren</button><button class="btn sm" data-op="front">Vorne</button><button class="btn sm" data-op="back">Hinten</button><button class="btn sm danger" data-op="del">Löschen</button></div>
      ${geo}<div class="psec">Eigenschaften</div>${s.props.map((d) => field(d, e.p[d.k])).join('')}
      <div class="psec">Sichtbarkeit</div>${COMMON_PROPS.map((d) => field(d, e.p[d.k])).join('')}`;
    propsEl.querySelectorAll('[data-g]').forEach((inp) => inp.addEventListener('change', () => {
      pushUndo();
      const k = inp.dataset.g;
      e[k] = Number(inp.value) || 0;
      if (k === 'w' || k === 'h') e[k] = Math.max(4, e[k]);
      rerenderEl(e); changed(false);
    }));
    propsEl.querySelectorAll('[data-k]').forEach((inp) => {
      const evName = inp.type === 'color' ? 'input' : 'change';
      inp.addEventListener(evName, () => {
        const k = inp.dataset.k;
        const d = [...s.props, ...COMMON_PROPS].find((x) => x.k === k);
        if (d.t === 'image' && inp.value === '(eingebettete Datei)') return;
        if (evName === 'change') pushUndo();
        e.p[k] = d.t === 'bool' ? inp.checked : d.t === 'num' ? (inp.value === '' ? '' : Number(inp.value)) : inp.value;
        if (d.t === 'color') propsEl.querySelectorAll(`[data-k="${k}"]`).forEach((o) => { if (o !== inp) o.value = inp.value; });
        rerenderEl(e);
        setDirty(true);
        drawOverlay();
      });
    });
    propsEl.querySelectorAll('[data-pick]').forEach((b) => b.addEventListener('click', () => pickFor(e, s, b.dataset.pick)));
    propsEl.querySelectorAll('[data-upload]').forEach((b) => b.addEventListener('click', async () => {
      const f = await pickFile('image/*');
      if (!f) return;
      if (f.size > 3e6) return toast('Bild zu groß (max. 3 MB)', 'err');
      pushUndo();
      e.p[b.dataset.upload] = await readFile(f, true);
      rerenderEl(e); changed(false);
    }));
    bindOps(e);
  }

  /** Was passt zu diesem Feld? (für „Passend“ in der Auswahl) */
  function wantFor(e, s, d) {
    const PFX = { TI: ['temperature'], TIA: ['temperature'], PI: ['pressure', 'atmospheric_pressure'], PIA: ['pressure', 'atmospheric_pressure'], FI: ['volume_flow_rate'], MI: ['humidity', 'moisture'], JI: ['power', 'energy', 'current', 'voltage'] };
    const PFXL = { TI: 'Temperatur', TIA: 'Temperatur', PI: 'Druck', PIA: 'Druck', FI: 'Durchfluss', MI: 'Feuchte', JI: 'Leistung & Energie' };
    if (s.type === 'sensor') return PFX[e.p.prefix] ? { dc: PFX[e.p.prefix], label: PFXL[e.p.prefix] } : { kind: 'num', label: 'Messwerte' };
    const l = d.l.toLowerCase();
    if (/temperatur/.test(l)) return { dc: ['temperature'], label: 'Temperatur' };
    if (/feuchte/.test(l)) return { dc: ['humidity', 'moisture'], label: 'Feuchte' };
    if (/leistung/.test(l)) return { dc: ['power'], label: 'Leistung' };
    if (/druck/.test(l)) return { dc: ['pressure', 'atmospheric_pressure'], label: 'Druck' };
    if (/kontakt|binär/.test(l)) return { kind: 'bin', label: 'Kontakte & Schalter' };
    if (d.t === 'entity') return null;
    if (['value', 'bar', 'gauge', 'trend', 'setpoint'].includes(s.type) || /füllstand|stellung|modulation|%|spiegel|höhe/.test(l)) return { kind: 'num', label: 'Messwerte' };
    if (s.type === 'lamp' || /läuft|störung|aktiv|ein\b|befehl|rückmeldung|sichtbar|betrieb|heizt|kocht|meldung/.test(l)) return { kind: 'bin', label: 'Ein/Aus-Zustände' };
    return null;
  }

  async function pickFor(e, s, k) {
    const d = [...s.props, ...COMMON_PROPS].find((x) => x.k === k);
    const isEnt = d.t === 'entity';
    const v = await pickSource({
      value: e.p[k] || '', title: `${s.name}: ${d.l}`, modbus: !isEnt, domains: isEnt ? d.dom : null, want: wantFor(e, s, d), entityField: isEnt,
    });
    if (v === null || v === (e.p[k] || '')) return;
    pushUndo();
    e.p[k] = v;
    // Vorschläge aus Home Assistant: Beschriftung und Messstellen-Kennung
    const haId = isEnt ? v : String(v).startsWith('ha:') ? v.slice(3) : '';
    const ent = haId && (S.haEntities || []).find((x) => x.id === haId);
    const first = s.props.find((x) => x.t === 'tag' || x.t === 'entity');
    const notes = [];
    if (ent && first?.k === k && s.type !== 'trend') {
      const lp = s.props.find((x) => x.k === 'label');
      if (lp && (!e.p.label || e.p.label === lp.d)) { e.p.label = ent.name; notes.push('Beschriftung'); }
    }
    if (ent && s.type === 'sensor' && k === 'tag') {
      const pf = prefixFor(ent.dc);
      if (pf && !String(e.p.prefix || '').startsWith(pf)) { e.p.prefix = pf; notes.push(`Kennung ${pf}`); }
    }
    rerenderEl(e); setDirty(true); drawOverlay(); renderProps();
    if (notes.length) toast(`Übernommen aus Home Assistant: ${notes.join(' und ')}`);
  }

  function bindOps(e) {
    propsEl.querySelectorAll('[data-op]').forEach((b) => b.addEventListener('click', () => {
      const op = b.dataset.op;
      if (op === 'del') removeSel();
      if (op === 'dup') paste([JSON.parse(JSON.stringify(e))]);
      if (op === 'front') reorder(1);
      if (op === 'back') reorder(-1);
    }));
  }

  // ---------------- Seiten-Dialog ----------------
  async function pagesDialog() {
    const pg = page();
    const bg = { img: pg.bgImage || '', ratio: null };
    const res = await modal({
      title: 'Seiten verwalten',
      wide: true,
      body: `<div class="psec">Aktuelle Seite</div>
        <div class="grid2">
          <label class="fld"><span>Name</span><input name="name" value="${esc(pg.name)}"></label>
          <label class="fld"><span>Hintergrundfarbe</span><input name="bg" type="color" value="${esc(pg.background || '#1b2330')}"></label>
          <label class="fld"><span>Breite (px)</span><input name="width" type="number" value="${pg.width}"></label>
          <label class="fld"><span>Höhe (px)</span><input name="height" type="number" value="${pg.height}"></label>
          <label class="fld"><span>Rastergröße</span><input name="grid" type="number" value="${pg.grid || 10}"></label>
          <label class="chk"><input name="start" type="checkbox" ${S.project.settings.startPage === pg.id ? 'checked' : ''}> Startseite</label>
        </div>
        <div class="psec">Hintergrundbild (z. B. Grundriss)</div>
        <div class="bgimg-row"><div class="bgimg-prev" data-r="prev"></div>
          <div class="bgimg-ctl">
            <div class="btnrow"><button type="button" class="btn sm" data-r="pick">Bild wählen …</button><button type="button" class="btn sm" data-r="rm">Entfernen</button></div>
            <label class="fld"><span>Deckkraft: <b data-r="opv">${Number(pg.bgOpacity ?? 100)} %</b></span><input name="bgop" type="range" min="10" max="100" step="5" value="${Number(pg.bgOpacity ?? 100)}"></label>
            <label class="chk"><input name="bginv" type="checkbox" ${pg.bgInvert ? 'checked' : ''}> Farben umkehren (helle Pläne dunkel darstellen)</label>
            <label class="chk"><input name="bgfit" type="checkbox"> Seitenhöhe an das Bild anpassen</label>
            <small class="muted">JPG oder PNG, z. B. Foto oder Screenshot vom Bauplan. Große Bilder werden automatisch verkleinert. PDF bitte vorher als Bild speichern.</small>
          </div></div>
        <div class="btnrow"><button type="button" class="btn sm" data-v="add">+ Neue Seite</button><button type="button" class="btn sm" data-v="copy">Seite duplizieren</button>
        <button type="button" class="btn sm" data-v="left">◀ Nach links</button><button type="button" class="btn sm" data-v="right">Nach rechts ▶</button>
        <button type="button" class="btn sm danger" data-v="del">Seite löschen</button></div>`,
      buttons: [['Abbrechen', null], ['Übernehmen', 'ok', 'primary']],
      onMount(f) {
        const prev = f.querySelector('[data-r=prev]');
        const show = () => {
          prev.innerHTML = bg.img ? `<img src="${bg.img}" alt="" style="opacity:${f.bgop.value / 100};${f.bginv.checked ? 'filter:invert(1) hue-rotate(180deg)' : ''}">` : '<span class="muted sm">kein Bild</span>';
          f.querySelector('[data-r=rm]').disabled = !bg.img;
          f.querySelector('[data-r=opv]').textContent = `${f.bgop.value} %`;
        };
        f.bgop.addEventListener('input', show);
        f.bginv.addEventListener('change', show);
        f.querySelector('[data-r=rm]').addEventListener('click', () => { bg.img = ''; show(); });
        f.querySelector('[data-r=pick]').addEventListener('click', async () => {
          const file = await pickFile('image/*');
          if (!file) return;
          try {
            const r = await compressImage(file);
            bg.img = r.data; bg.ratio = r.h / r.w;
            f.bgfit.checked = true;
            // Helle Pläne (überwiegend weiß) gleich dunkel darstellen
            if (r.bright > 0.6) { f.bginv.checked = true; f.bgop.value = 60; }
            show();
          } catch (err) { toast(err.message, 'err'); }
        });
        show();
      },
      onOk: (f) => ({ name: f.name.value, bg: f.bg.value, width: Number(f.width.value), height: Number(f.height.value), grid: Number(f.grid.value), start: f.start.checked,
        bgop: Number(f.bgop.value), bginv: f.bginv.checked, bgfit: f.bgfit.checked }),
    });
    if (!res) return;
    const pages = S.project.pages;
    const i = pages.indexOf(pg);
    if (typeof res === 'object') {
      pg.name = res.name || pg.name; pg.background = res.bg;
      pg.width = Math.max(200, res.width || 1600); pg.height = Math.max(200, res.height || 900); pg.grid = Math.max(1, res.grid || 10);
      if (res.start) S.project.settings.startPage = pg.id;
      if (bg.img) { pg.bgImage = bg.img; pg.bgOpacity = res.bgop; pg.bgInvert = res.bginv; } else { delete pg.bgImage; delete pg.bgOpacity; delete pg.bgInvert; }
      if (bg.img && res.bgfit) {
        let ratio = bg.ratio;
        if (!ratio) ratio = await imageRatio(bg.img);
        if (ratio) pg.height = Math.max(200, Math.round(pg.width * ratio));
      }
    } else if (res === 'add' || res === 'copy') {
      const np = res === 'copy' ? { ...JSON.parse(JSON.stringify(pg)), id: uid('p_'), name: `${pg.name} (Kopie)` } : { id: uid('p_'), name: `Seite ${pages.length + 1}`, width: pg.width, height: pg.height, background: pg.background, grid: pg.grid, elements: [] };
      if (res === 'copy') np.elements.forEach((e) => { e.id = uid('e'); });
      pages.splice(i + 1, 0, np);
      st.pageId = np.id;
    } else if (res === 'del') {
      if (pages.length < 2) return toast('Die letzte Seite kann nicht gelöscht werden', 'err');
      if (!(await confirmDlg(`Seite „${pg.name}“ mit ${pg.elements.length} Elementen löschen?`, 'Löschen'))) return;
      pages.splice(i, 1);
      st.pageId = pages[Math.max(0, i - 1)].id;
      if (S.project.settings.startPage === pg.id) S.project.settings.startPage = pages[0].id;
    } else if (res === 'left' && i > 0) { pages.splice(i, 1); pages.splice(i - 1, 0, pg); }
    else if (res === 'right' && i < pages.length - 1) { pages.splice(i, 1); pages.splice(i + 1, 0, pg); }
    setDirty(true);
    st.fit = true;
    showPage(st.pageId);
  }

  /** Bild verkleinern (max. 2400 px) und als JPEG einbetten; liefert auch die Helligkeit (0..1) */
  async function compressImage(file, maxSide = 2400) {
    if (file.size > 30e6) throw new Error('Bild zu groß (max. 30 MB)');
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('Bild konnte nicht gelesen werden (JPG oder PNG verwenden)')); i.src = url; });
      const sc = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
      const w = Math.max(1, Math.round(img.naturalWidth * sc)); const h = Math.max(1, Math.round(img.naturalHeight * sc));
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      const g = c.getContext('2d');
      g.fillStyle = '#ffffff'; g.fillRect(0, 0, w, h);
      g.drawImage(img, 0, 0, w, h);
      // mittlere Helligkeit aus einer kleinen Stichprobe
      const t = document.createElement('canvas'); t.width = 32; t.height = 32;
      const tg = t.getContext('2d'); tg.drawImage(c, 0, 0, 32, 32);
      const d = tg.getImageData(0, 0, 32, 32).data;
      let sum = 0; for (let i = 0; i < d.length; i += 4) sum += (d[i] + d[i + 1] + d[i + 2]) / 765;
      return { data: c.toDataURL('image/jpeg', 0.85), w, h, bright: sum / (d.length / 4) };
    } finally { URL.revokeObjectURL(url); }
  }
  function imageRatio(src) {
    return new Promise((res) => { const i = new Image(); i.onload = () => res(i.naturalHeight / i.naturalWidth); i.onerror = () => res(null); i.src = src; });
  }

  async function save() {
    try { await saveProject('Projekt gespeichert'); } catch (e) { toast(`Speichern fehlgeschlagen: ${e.message}`, 'err'); }
  }

  // ---------------- Werkzeugleiste ----------------
  root.querySelector('.hmi-bar').addEventListener('click', (ev) => {
    const a = ev.target.closest('[data-a]')?.dataset.a;
    if (!a) return;
    if (a === 'mode') setMode(edit() ? 'run' : 'edit');
    if (a === 'kiosk') toggleKiosk();
    if (a === 'undo') restore(st.undo, st.redo);
    if (a === 'redo') restore(st.redo, st.undo);
    if (a === 'zin') { st.fit = false; st.zoom = Math.min(4, st.zoom * 1.25); applyZoom(); drawOverlay(); }
    if (a === 'zout') { st.fit = false; st.zoom = Math.max(0.1, st.zoom / 1.25); applyZoom(); drawOverlay(); }
    if (a === 'zfit') { st.fit = !st.fit; if (!st.fit) st.zoom = 1; applyZoom(); drawOverlay(); }
    if (a === 'grid') { st.showGrid = !st.showGrid; renderCanvas(); }
    if (a === 'pages') pagesDialog();
    if (a === 'save') save();
  });

  wrap.addEventListener('wheel', (ev) => {
    if (!edit()) {
      ev.preventDefault();
      zoomAt(ev.clientX, ev.clientY, Math.exp(-ev.deltaY * (ev.ctrlKey ? 0.01 : 0.0015)));
      return;
    }
    if (!(ev.ctrlKey || ev.metaKey)) return;
    ev.preventDefault();
    st.fit = false;
    st.zoom = Math.max(0.1, Math.min(4, st.zoom * (ev.deltaY < 0 ? 1.1 : 1 / 1.1)));
    applyZoom(); drawOverlay();
  }, { passive: false });

  const ro = new ResizeObserver(() => { if (edit() && st.fit) { applyZoom(); drawOverlay(); } });
  ro.observe(wrap);

  // ---------------- Zoom & Verschieben in der Anzeige (Mausrad, zwei Finger, Ziehen) ----------------
  function fullView() { const pg = page(); return { x: 0, y: 0, w: pg.width, h: pg.height }; }
  function setView(v) {
    const f = fullView();
    if (!v || v.w >= f.w * 0.995) vz.view = null;
    else {
      const w = Math.max(f.w / 10, v.w);
      const h = (w * f.h) / f.w;
      vz.view = { x: Math.min(Math.max(v.x, 0), f.w - w), y: Math.min(Math.max(v.y, 0), f.h - h), w, h };
    }
    const c = vz.view || f;
    svg.setAttribute('viewBox', `${c.x} ${c.y} ${c.w} ${c.h}`);
    hmiEl.classList.toggle('zoomed', !!vz.view);
  }
  function zoomAt(cx, cy, factor) {
    if (edit() || !isFinite(factor) || factor <= 0) return;
    const v = vz.view || fullView();
    const p = toSvg(cx, cy);
    setView({ x: p.x - (p.x - v.x) / factor, y: p.y - (p.y - v.y) / factor, w: v.w / factor, h: v.h / factor });
  }
  function zoomCenter(factor) { const r = svg.getBoundingClientRect(); zoomAt(r.left + r.width / 2, r.top + r.height / 2, factor); }
  function panBy(dxPx, dyPx) {
    if (!vz.view) return;
    const r = svg.getBoundingClientRect();
    const v = vz.view;
    const upp = 1 / Math.min(r.width / v.w, r.height / v.h); // SVG-Einheiten pro Bildschirmpixel
    setView({ ...v, x: v.x - dxPx * upp, y: v.y - dyPx * upp });
  }
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

  svg.addEventListener('pointerdown', (ev) => {
    if (edit()) return;
    vz.ptrs.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    vz.downAt = { x: ev.clientX, y: ev.clientY };
    if (vz.ptrs.size === 1) vz.moved = false;
  });
  const ptrMove = (ev) => {
    if (edit() || !vz.ptrs.has(ev.pointerId)) return;
    const prev = [...vz.ptrs.values()];
    const old = vz.ptrs.get(ev.pointerId);
    const cur = { x: ev.clientX, y: ev.clientY };
    vz.ptrs.set(ev.pointerId, cur);
    if (vz.ptrs.size >= 2) {
      const [a, b] = [...vz.ptrs.values()];
      const [pa, pb] = prev;
      const d0 = dist(pa, pb), d1 = dist(a, b);
      const m0 = mid(pa, pb), m1 = mid(a, b);
      if (d0 > 0) zoomAt(m1.x, m1.y, d1 / d0);
      panBy(m1.x - m0.x, m1.y - m0.y);
      vz.moved = true;
    } else if (vz.view) {
      if (!vz.moved && Math.hypot(cur.x - vz.downAt.x, cur.y - vz.downAt.y) < 6) return;
      vz.moved = true;
      panBy(cur.x - old.x, cur.y - old.y);
    }
  };
  window.addEventListener('pointermove', ptrMove);
  const ptrEnd = (ev) => {
    if (!vz.ptrs.has(ev.pointerId)) return;
    vz.ptrs.delete(ev.pointerId);
    if (vz.moved) { vz.suppressClick = true; setTimeout(() => { vz.suppressClick = false; }, 80); }
    if (ev.pointerType === 'touch' && !vz.moved && vz.ptrs.size === 0) {
      const now = Date.now();
      if (now - vz.lastTap < 300) { setView(null); vz.lastTap = 0; } else vz.lastTap = now;
    }
  };
  window.addEventListener('pointerup', ptrEnd);
  window.addEventListener('pointercancel', ptrEnd);

  // Kiosk-Ansicht: Menü ausblenden + Vollbild, direkt hier (funktioniert auch in der Home-Assistant-App)
  const urlKiosk = new URLSearchParams(location.search).has('kiosk');
  function setKiosk(on) {
    document.querySelector('.app')?.classList.toggle('kiosk', on);
    hmiEl.classList.toggle('kiosk', on);
    if (on && !document.fullscreenElement && document.documentElement.requestFullscreen) {
      document.documentElement.requestFullscreen().catch(() => {});
    }
    if (!on && document.fullscreenElement) document.exitFullscreen().catch(() => {});
    setTimeout(() => applyZoom(), 50);
  }
  function toggleKiosk() {
    if (urlKiosk) { location.href = `${location.pathname}#/hmi`; return; }
    setKiosk(!hmiEl.classList.contains('kiosk'));
  }
  const onFs = () => { if (!document.fullscreenElement && hmiEl.classList.contains('kiosk') && !urlKiosk) setKiosk(false); };
  document.addEventListener('fullscreenchange', onFs);
  if (opts.startKiosk && !kiosk) setTimeout(() => setKiosk(true), 0);

  root.querySelector('.zoombar').addEventListener('click', (ev) => {
    const z = ev.target.closest('[data-z]')?.dataset.z;
    if (z === 'in') zoomCenter(1.4);
    if (z === 'out') zoomCenter(1 / 1.4);
    if (z === 'reset') setView(null);
    if (z === 'kiosk') toggleKiosk();
  });

  // ---------------- Live-Abos ----------------
  const offs = [
    on('values', updateValues),
    on('alarms', updateValues),
    on('ha', updateValues),
    on('project', () => { if (!S.project.pages.find((p) => p.id === st.pageId)) st.pageId = S.project.settings.startPage; renderTabs(); renderCanvas(); renderProps(); }),
  ];
  // Trends regelmäßig neu zeichnen (Zeitachse läuft weiter)
  const trendTimer = setInterval(() => { if (page().elements.some((e) => e.type === 'trend')) updateValues(); }, 2000);

  setMode(opts.edit ? 'edit' : 'run');

  return {
    destroy() {
      offs.forEach((f) => f());
      clearInterval(trendTimer);
      ro.disconnect();
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('pointermove', ptrMove);
      window.removeEventListener('pointerup', ptrEnd);
      window.removeEventListener('pointercancel', ptrEnd);
      document.removeEventListener('fullscreenchange', onFs);
      if (!urlKiosk) document.querySelector('.app')?.classList.remove('kiosk');
    },
    showPage,
  };
}
