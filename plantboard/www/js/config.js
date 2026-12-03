// Konfigurationsseiten: Verbindungen, Variablen, Register-Monitor, Alarme, Projekt
import { esc } from './symbols.js';
import {
  S, on, api, uid, fmt, tagById, connById, saveProject, toast, modal, confirmDlg, download, pickFile, readFile,
  writeTag, inputTag, AREAS, AREA_SHORT, TYPES, ORDERS, loadProject, licenseDialog, PLAN_NAMES,
} from './core.js';
import { checkNow, showUpdate } from './update.js';

const opt = (list, v) => list.map(([k, l]) => `<option value="${esc(k)}" ${String(k) === String(v) ? 'selected' : ''}>${esc(l)}</option>`).join('');
const time = (ts) => (ts ? new Date(ts).toLocaleString('de-DE') : '');

// =====================================================================  Verbindungen
export function mountConnections(root) {
  function stateBadge(id) {
    const c = connById(id);
    const s = S.status.connections?.[id];
    if (c && c.enabled === false) return '<span class="badge off">deaktiviert</span>';
    if (!s) return '<span class="badge">—</span>';
    const map = { idle: ['off', 'keine Variablen'], locked: ['err', 'gesperrt (Lizenz)'], ok: ['ok', 'verbunden'], error: ['err', 'Fehler'], connecting: ['warn', 'verbinde…'], stopped: ['off', 'gestoppt'], disabled: ['off', 'deaktiviert'] };
    const [cls, txt] = map[s.state] || ['', s.state];
    return `<span class="badge ${cls}">${txt}</span>`;
  }

  function render() {
    const conns = S.project.connections;
    root.innerHTML = `<div class="page-h"><h2>Modbus-TCP-Verbindungen</h2><button class="btn primary" data-a="new">+ Neue Verbindung</button></div>
      ${conns.length ? '' : '<div class="empty">Noch keine Verbindung angelegt.</div>'}
      <div class="cards">${conns.map((c) => {
        const s = S.status.connections?.[c.id] || {};
        const n = S.project.tags.filter((t) => t.connectionId === c.id).length;
        return `<div class="card" data-id="${c.id}">
          <div class="card-h"><b>${esc(c.name)}</b><span data-st="${c.id}">${stateBadge(c.id)}</span></div>
          <div class="kv"><span>Adresse</span><code>${esc(c.host)}:${esc(c.port)}</code></div>
          <div class="kv"><span>Unit-ID</span>${esc(c.unitId)}</div>
          <div class="kv"><span>Abfragezyklus</span>${esc(c.pollInterval)} ms</div>
          <div class="kv"><span>Variablen</span>${n}</div>
          <div class="kv" data-info="${c.id}"><span>Status</span>${statusInfo(s)}</div>
          <div class="kv skip" data-skip="${c.id}">${skipInfo(s)}</div>
          <div class="btnrow"><button class="btn sm" data-a="edit">Bearbeiten</button><button class="btn sm" data-a="test">Testen</button>
          <button class="btn sm" data-a="toggle">${c.enabled === false ? 'Aktivieren' : 'Deaktivieren'}</button><button class="btn sm danger" data-a="del">Löschen</button></div></div>`;
      }).join('')}</div>`;
  }

  function skipInfo(s) {
    if (!s || !s.skipped || !s.skipped.length) return '';
    return `<span>Übersprungen</span><div><span class="err-t">${s.skipped.length} Register ohne Antwort:</span> ${esc(s.skipped.join(', '))}<br><button class="btn sm" data-a="unskip">Erneut prüfen</button></div>`;
  }

  function statusInfo(s) {
    if (!s || !s.state) return '—';
    if (s.state === 'error' || s.state === 'locked') return `<span class="err-t">${esc(s.error || '')}</span>`;
    if (s.state === 'ok') {
      const base = `Zyklus ${s.cycleMs ?? '?'} ms · ${s.blocks} Leseblöcke · ${s.okCount} OK / ${s.errCount} Fehler`;
      return s.tagErrors ? `${base}<br><span class="err-t">${s.tagErrors} von ${s.tags} Variablen mit Fehler – z. B. ${esc(s.tagError || '')}</span>` : base;
    }
    return esc(s.state);
  }

  root.addEventListener('click', async (ev) => {
    const a = ev.target.closest('[data-a]')?.dataset.a;
    if (!a) return;
    const id = ev.target.closest('[data-id]')?.dataset.id;
    const c = connById(id);
    if (a === 'new') return editConn();
    if (a === 'edit') return editConn(c);
    if (a === 'test') {
      toast('Teste Verbindung …');
      const r = await api('POST', 'api/test-connection', c);
      toast(r.message, r.ok ? 'ok' : 'err');
    }
    if (a === 'unskip') {
      if (!(await confirmDlg('Übersprungene Register erneut abfragen? Hängt sich das Gerät bei einem davon auf, muss es eventuell neu gestartet werden.', 'Erneut prüfen'))) return;
      await api('POST', 'api/quarantine/reset', { connectionId: c.id });
      toast('Register werden erneut geprüft', 'ok');
      return;
    }
    if (a === 'toggle') { c.enabled = c.enabled === false; await saveProject(c.enabled ? 'Verbindung aktiviert' : 'Verbindung deaktiviert'); }
    if (a === 'del') {
      const n = S.project.tags.filter((t) => t.connectionId === c.id).length;
      if (!(await confirmDlg(`Verbindung „${c.name}“ löschen?${n ? ` ${n} Variablen werden ebenfalls gelöscht.` : ''}`, 'Löschen'))) return;
      S.project.connections = S.project.connections.filter((x) => x.id !== c.id);
      S.project.tags = S.project.tags.filter((t) => t.connectionId !== c.id);
      await saveProject('Verbindung gelöscht');
    }
  });

  const offs = [
    on('project', render),
    on('status', () => {
      for (const c of S.project.connections) {
        const el = root.querySelector(`[data-st="${c.id}"]`);
        if (el) el.innerHTML = stateBadge(c.id);
        const inf = root.querySelector(`[data-info="${c.id}"]`);
        if (inf) inf.innerHTML = `<span>Status</span>${statusInfo(S.status.connections?.[c.id])}`;
        const sk = root.querySelector(`[data-skip="${c.id}"]`);
        if (sk) sk.innerHTML = skipInfo(S.status.connections?.[c.id]);
      }
    }),
  ];
  render();
  return { destroy: () => offs.forEach((f) => f()) };
}

export async function editConn(c) {
  const isNew = !c;
  const d = c || { name: `SPS ${S.project.connections.length + 1}`, host: '192.168.1.10', port: 502, unitId: 1, pollInterval: 1000, timeout: 2000, maxRegs: 120, interDelay: 0, enabled: true, oneBased: false, forceFc16: false, noBlockRead: false };
  const res = await modal({
    title: isNew ? 'Neue Verbindung' : `Verbindung bearbeiten`,
    body: `<div class="grid2">
      <label class="fld"><span>Name</span><input name="name" value="${esc(d.name)}" required autofocus></label>
      <label class="fld"><span>IP-Adresse / Hostname</span><input name="host" value="${esc(d.host)}" required></label>
      <label class="fld"><span>Port</span><input name="port" type="number" value="${esc(d.port)}"></label>
      <label class="fld"><span>Unit-ID / Slave-ID (Standard)</span><input name="unitId" type="number" min="0" max="255" value="${esc(d.unitId)}"></label>
      <label class="fld"><span>Abfragezyklus (ms)</span><input name="pollInterval" type="number" min="100" value="${esc(d.pollInterval)}"></label>
      <label class="fld"><span>Timeout (ms)</span><input name="timeout" type="number" min="100" value="${esc(d.timeout)}"></label>
      <label class="fld"><span>Max. Register pro Anfrage (1–125)</span><input name="maxRegs" type="number" min="1" max="125" value="${esc(d.maxRegs ?? 120)}"></label>
      <label class="fld"><span>Pause zwischen Anfragen (ms)</span><input name="interDelay" type="number" min="0" max="2000" value="${esc(d.interDelay ?? 0)}"></label>
    </div>
    <p class="muted sm">Bricht die Verbindung immer wieder ab, zuerst „Max. Register pro Anfrage“ verkleinern (z. B. 32) und den Timeout erhöhen. Manche Gateways brauchen zusätzlich eine kleine Pause (20–50 ms).</p>
    <label class="chk"><input type="checkbox" name="enabled" ${d.enabled !== false ? 'checked' : ''}> Verbindung aktiv</label>
    <label class="chk"><input type="checkbox" name="oneBased" ${d.oneBased ? 'checked' : ''}> Adressen 1-basiert (Adresse 1 = Register 0, z.B. 40001-Schreibweise ohne Präfix)</label>
    <label class="chk"><input type="checkbox" name="noBlockRead" ${d.noBlockRead ? 'checked' : ''}> Keine Blockabfrage (jede Variable einzeln lesen)</label>
    <div class="test-res muted"></div>`,
    buttons: [['Verbindung testen', 'test'], ['Abbrechen', null], ['Speichern', 'ok', 'primary']],
    keepOpen: ['test'],
    onMount: (form) => {
      form.querySelector('[data-v=test]').addEventListener('click', async () => {
        const f = form.elements;
        const out = form.querySelector('.test-res');
        out.textContent = 'Teste …';
        const r = await api('POST', 'api/test-connection', { id: c?.id, oneBased: f.oneBased.checked, host: f.host.value, port: f.port.value, unitId: f.unitId.value, timeout: f.timeout.value });
        out.innerHTML = `<span class="${r.ok ? 'ok-t' : 'err-t'}">${esc(r.message)}</span>`;
      });
    },
    onOk: (f) => {
      if (!f.name.value.trim() || !f.host.value.trim()) throw new Error('Name und Adresse sind Pflicht');
      return {
        name: f.name.value.trim(), host: f.host.value.trim(), port: Number(f.port.value) || 502, unitId: Number(f.unitId.value) || 0,
        pollInterval: Math.max(100, Number(f.pollInterval.value) || 1000), timeout: Math.max(100, Number(f.timeout.value) || 2000),
        maxRegs: Math.min(125, Math.max(1, Number(f.maxRegs.value) || 120)), interDelay: Math.max(0, Number(f.interDelay.value) || 0),
        enabled: f.enabled.checked, oneBased: f.oneBased.checked, noBlockRead: f.noBlockRead.checked,
      };
    },
  });
  if (!res || typeof res !== 'object') return;
  if (isNew) S.project.connections.push({ id: uid('c_'), ...res });
  else Object.assign(c, res);
  await saveProject('Verbindung gespeichert');
}

// =====================================================================  Variablen
export function mountTags(root) {
  const f = { q: '', conn: '' };

  function rows() {
    const q = f.q.toLowerCase();
    return S.project.tags.filter((t) => (!f.conn || t.connectionId === f.conn)
      && (!q || `${t.name} ${t.description} ${t.address}`.toLowerCase().includes(q)));
  }

  function render() {
    const conns = S.project.connections;
    const list = rows();
    root.innerHTML = `<div class="page-h"><h2>Variablen / Register</h2>
      <div class="btnrow">
        <button class="btn primary" data-a="new">+ Neue Variable</button>
        <button class="btn" data-a="bulk">Serie anlegen…</button>
        <button class="btn" data-a="csvin">CSV-Import</button>
        <button class="btn" data-a="csvout">CSV-Export</button>
        <button class="btn danger" data-a="delall" ${list.length ? '' : 'disabled'}>Angezeigte löschen (${list.length})</button>
      </div></div>
      <div class="filters"><input type="search" placeholder="Suchen…" data-f="q" value="${esc(f.q)}">
        <select data-f="conn"><option value="">Alle Verbindungen</option>${conns.map((c) => `<option value="${c.id}" ${f.conn === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>
        <span class="muted">${list.length} von ${S.project.tags.length}</span></div>
      ${!conns.length ? '<div class="empty">Bitte zuerst eine Verbindung anlegen.</div>' : ''}
      <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Name</th><th>Verbindung</th><th>Bereich</th><th>Adresse</th><th>Datentyp</th><th>Skalierung</th><th class="r">Wert</th><th></th></tr></thead>
      <tbody>${list.map((t) => `<tr data-id="${t.id}" class="${t.enabled === false ? 'dis' : ''}">
        <td><b>${esc(t.name)}</b>${t.description ? `<div class="muted sm">${esc(t.description)}</div>` : ''}</td>
        <td>${esc(connById(t.connectionId)?.name || '?')}</td>
        <td><span class="area a-${t.area}">${AREA_SHORT[t.area]}</span></td>
        <td><code>${esc(t.address)}${t.dataType === 'bool' && ['holding', 'input'].includes(t.area) ? `.${esc(t.bitIndex)}` : ''}</code>${t.unitId !== '' && t.unitId != null ? ` <span class="muted sm">U${esc(t.unitId)}</span>` : ''}</td>
        <td>${esc(t.dataType.toUpperCase())}${['int32', 'uint32', 'float32', 'int64', 'uint64', 'float64'].includes(t.dataType) ? ` <span class="muted sm">${esc(t.wordOrder)}</span>` : ''}</td>
        <td class="muted">${t.dataType !== 'bool' && !['coil', 'discrete'].includes(t.area) ? `×${esc(t.scale)}${Number(t.offset) ? ` ${Number(t.offset) > 0 ? '+' : ''}${esc(t.offset)}` : ''}` : ''}</td>
        <td class="r val" data-v="${t.id}">${valCell(t)}</td>
        <td class="acts"><button class="ib" data-a="edit" title="Bearbeiten">⚙</button><button class="ib" data-a="copy" title="Kopieren">⧉</button><button class="ib danger" data-a="del" title="Löschen">🗑</button></td></tr>`).join('')}</tbody></table></div>`;
  }

  function valCell(t) {
    const v = S.values[t.id];
    const q = v ? v.q : '';
    return `<span class="q q-${q}" title="${esc(v?.err || '')}">${esc(fmt(t.id))}</span>${v?.err ? `<div class="err-t sm">${esc(v.err)}</div>` : ''}`;
  }

  root.addEventListener('input', (ev) => {
    const k = ev.target.dataset.f;
    if (!k) return;
    f[k] = ev.target.value;
    const pos = ev.target.selectionStart;
    render();
    const el = root.querySelector(`[data-f="${k}"]`);
    el.focus();
    if (pos != null && el.setSelectionRange) el.setSelectionRange(pos, pos);
  });

  root.addEventListener('click', async (ev) => {
    const a = ev.target.closest('[data-a]')?.dataset.a;
    if (!a) return;
    const id = ev.target.closest('[data-id]')?.dataset.id;
    const t = tagById(id);
    if (a === 'new') return editTag(null, { connectionId: f.conn || S.project.connections[0]?.id });
    if (a === 'edit') return editTag(t);
    if (a === 'copy') return editTag(null, { ...t, id: undefined, name: `${t.name}_Kopie`, address: Number(t.address) + 1 });
    if (a === 'write') {
      if (t.dataType === 'bool' || ['coil', 'discrete'].includes(t.area)) return writeTag(t.id, !S.values[t.id]?.v);
      return inputTag(t.id);
    }
    if (a === 'del') {
      if (!(await confirmDlg(`Variable „${t.name}“ löschen?`, 'Löschen'))) return;
      S.project.tags = S.project.tags.filter((x) => x.id !== t.id);
      await saveProject('Variable gelöscht');
    }
    if (a === 'delall') {
      const ids = new Set(rows().map((x) => x.id));
      if (!ids.size) return;
      const filtered = ids.size !== S.project.tags.length;
      if (!(await confirmDlg(`${ids.size} Variablen${filtered ? ' (aktueller Filter)' : ''} löschen? Das kann nicht rückgängig gemacht werden – vorher ggf. CSV-Export.`, 'Löschen'))) return;
      S.project.tags = S.project.tags.filter((x) => !ids.has(x.id));
      await saveProject(`${ids.size} Variablen gelöscht`);
      return;
    }
    if (a === 'bulk') return bulkDialog();
    if (a === 'csvout') return download('variablen.csv', toCsv(S.project.tags), 'text/csv');
    if (a === 'csvin') return csvImport();
  });

  const offs = [
    on('project', render),
    on('values', (ch) => {
      for (const id of Object.keys(ch)) {
        const cell = root.querySelector(`[data-v="${id}"]`);
        const t = tagById(id);
        if (cell && t) cell.innerHTML = valCell(t);
      }
    }),
  ];
  render();
  return { destroy: () => offs.forEach((x) => x()) };
}

export async function editTag(t, preset = {}) {
  if (!S.project.connections.length) return toast('Bitte zuerst eine Verbindung anlegen', 'err');
  const isNew = !t;
  const d = { name: '', description: '', connectionId: S.project.connections[0].id, area: 'holding', address: 0, unitId: '', dataType: 'uint16', wordOrder: 'ABCD', bitIndex: 0, length: 10, scale: 1, offset: 0, unit: '', decimals: 1, writable: false, min: '', max: '', alarmHigh: '', alarmLow: '', alarmOn: false, alarmInvert: false, alarmText: '', publishHa: false, enabled: true, ...(t || preset) };
  const res = await modal({
    title: isNew ? 'Neue Variable' : `Variable „${d.name}“`,
    wide: true,
    body: `<div class="psec">Allgemein</div><div class="grid2">
      <label class="fld"><span>Name *</span><input name="name" value="${esc(d.name)}" required autofocus></label>
      <label class="fld"><span>Beschreibung</span><input name="description" value="${esc(d.description)}"></label></div>
      <div class="psec">Modbus-Adressierung</div><div class="grid3">
      <label class="fld"><span>Verbindung</span><select name="connectionId">${opt(S.project.connections.map((c) => [c.id, c.name]), d.connectionId)}</select></label>
      <label class="fld"><span>Bereich / Funktionscode</span><select name="area">${opt(AREAS, d.area)}</select></label>
      <label class="fld"><span>Adresse</span><input name="address" type="number" min="0" max="65535" value="${esc(d.address)}"></label>
      <label class="fld"><span>Unit-ID (leer = Verbindung)</span><input name="unitId" type="number" min="0" max="255" value="${esc(d.unitId)}"></label>
      <label class="fld reg"><span>Datentyp</span><select name="dataType">${opt(TYPES, d.dataType)}</select></label>
      <label class="fld reg multi"><span>Byte-/Wortreihenfolge</span><select name="wordOrder">${opt(ORDERS, d.wordOrder)}</select></label>
      <label class="fld reg bit"><span>Bit-Nummer (0–15)</span><input name="bitIndex" type="number" min="0" max="15" value="${esc(d.bitIndex)}"></label>
      <label class="fld reg str"><span>Länge (Zeichen)</span><input name="length" type="number" min="1" max="240" value="${esc(d.length)}"></label></div>
      <div class="psec reg num">Umrechnung &amp; Anzeige</div><div class="grid3 reg num">
      <label class="fld"><span>Faktor (Wert = Roh × Faktor + Offset)</span><input name="scale" type="number" step="any" value="${esc(d.scale)}"></label>
      <label class="fld"><span>Offset</span><input name="offset" type="number" step="any" value="${esc(d.offset)}"></label>
      <label class="fld"><span>Einheit</span><input name="unit" value="${esc(d.unit)}" list="units"><datalist id="units">${['°C', '%', 'bar', 'kW', 'kWh', 'm³/h', 'l/min', 'V', 'A', 'Hz', 'h', 'rpm'].map((u) => `<option>${u}</option>`).join('')}</datalist></label>
      <label class="fld"><span>Nachkommastellen</span><input name="decimals" type="number" min="0" max="6" value="${esc(d.decimals)}"></label></div>
      <div class="psec num">Wertebereich (optional)</div>
      <div class="grid3 num"><label class="fld"><span>Minimum</span><input name="min" type="number" step="any" value="${esc(d.min)}"></label>
      <label class="fld"><span>Maximum</span><input name="max" type="number" step="any" value="${esc(d.max)}"></label></div>
      <div class="psec">Alarm</div>
      <div class="grid3 num"><label class="fld"><span>Obere Grenze</span><input name="alarmHigh" type="number" step="any" value="${esc(d.alarmHigh)}"></label>
      <label class="fld"><span>Untere Grenze</span><input name="alarmLow" type="number" step="any" value="${esc(d.alarmLow)}"></label></div>
      <div class="boolonly"><label class="chk"><input type="checkbox" name="alarmOn" ${d.alarmOn ? 'checked' : ''}> Alarm wenn EIN (Störmeldung)</label>
      <label class="chk"><input type="checkbox" name="alarmInvert" ${d.alarmInvert ? 'checked' : ''}> Invertiert (Alarm wenn AUS)</label></div>
      <label class="fld"><span>Alarmtext (optional)</span><input name="alarmText" value="${esc(d.alarmText)}"></label>
      <div class="psec">Sonstiges</div>
      <label class="chk"><input type="checkbox" name="publishHa" ${d.publishHa ? 'checked' : ''}> In Home Assistant als Entität bereitstellen ${S.info.haPublish ? '' : '<span class="muted">(Option „publish_to_ha“ in der App-Konfiguration aktivieren)</span>'}</label>
      <label class="chk"><input type="checkbox" name="enabled" ${d.enabled !== false ? 'checked' : ''}> Variable aktiv (wird abgefragt)</label>`,
    buttons: [['Abbrechen', null], ['Speichern', 'ok', 'primary']],
    onMount: (form) => {
      const upd = () => {
        const f = form.elements;
        const bitArea = ['coil', 'discrete'].includes(f.area.value);
        const ty = f.dataType.value;
        form.querySelectorAll('.reg').forEach((el) => { el.style.display = bitArea ? 'none' : ''; });
        form.querySelector('.multi').style.display = bitArea || ['bool', 'int16', 'uint16'].includes(ty) ? 'none' : '';
        form.querySelector('.bit').style.display = !bitArea && ty === 'bool' ? '' : 'none';
        form.querySelector('.str').style.display = !bitArea && ty === 'string' ? '' : 'none';
        const isNum = !bitArea && !['bool', 'string'].includes(ty);
        form.querySelectorAll('.num').forEach((el) => { el.style.display = isNum ? '' : 'none'; });
        form.querySelector('.boolonly').style.display = bitArea || ty === 'bool' ? '' : 'none';
      };
      form.addEventListener('change', upd);
      upd();
    },
    onOk: (f) => {
      const name = f.name.value.trim();
      if (!name) throw new Error('Name ist Pflicht');
      if (S.project.tags.some((x) => x.name === name && x.id !== t?.id)) throw new Error('Name bereits vergeben');
      const numOrEmpty = (v) => (v === '' ? '' : Number(v));
      const bitArea = ['coil', 'discrete'].includes(f.area.value);
      return {
        name, description: f.description.value, connectionId: f.connectionId.value, area: f.area.value,
        address: Math.max(0, Number(f.address.value) || 0), unitId: numOrEmpty(f.unitId.value),
        dataType: bitArea ? 'bool' : f.dataType.value, wordOrder: f.wordOrder.value, bitIndex: Number(f.bitIndex.value) || 0, length: Number(f.length.value) || 10,
        scale: f.scale.value === '' ? 1 : Number(f.scale.value), offset: Number(f.offset.value) || 0, unit: f.unit.value, decimals: Number(f.decimals.value) || 0,
        writable: false, min: numOrEmpty(f.min.value), max: numOrEmpty(f.max.value),
        alarmHigh: numOrEmpty(f.alarmHigh.value), alarmLow: numOrEmpty(f.alarmLow.value), alarmOn: f.alarmOn.checked, alarmInvert: f.alarmInvert.checked, alarmText: f.alarmText.value,
        publishHa: f.publishHa.checked, enabled: f.enabled.checked,
      };
    },
  });
  if (!res || typeof res !== 'object') return null;
  let tag;
  if (isNew) { tag = { id: uid('t_'), ...res }; S.project.tags.push(tag); } else { Object.assign(t, res); tag = t; }
  await saveProject('Variable gespeichert');
  return tag;
}

async function bulkDialog() {
  const res = await modal({
    title: 'Variablen-Serie anlegen',
    body: `<p class="muted">Legt mehrere Variablen mit fortlaufenden Adressen an (z.B. 16 Temperaturen ab Register 100).</p><div class="grid2">
      <label class="fld"><span>Name-Präfix</span><input name="prefix" value="Wert_" autofocus></label>
      <label class="fld"><span>Anzahl</span><input name="count" type="number" min="1" max="500" value="10"></label>
      <label class="fld"><span>Verbindung</span><select name="conn">${opt(S.project.connections.map((c) => [c.id, c.name]), S.project.connections[0]?.id)}</select></label>
      <label class="fld"><span>Bereich</span><select name="area">${opt(AREAS, 'holding')}</select></label>
      <label class="fld"><span>Startadresse</span><input name="start" type="number" min="0" value="0"></label>
      <label class="fld"><span>Datentyp</span><select name="type">${opt(TYPES, 'int16')}</select></label>
      <label class="fld"><span>Faktor</span><input name="scale" type="number" step="any" value="1"></label>
      <label class="fld"><span>Einheit</span><input name="unit" value=""></label></div>`,
    buttons: [['Abbrechen', null], ['Anlegen', 'ok', 'primary']],
    onOk: (f) => ({ prefix: f.prefix.value, count: Math.min(500, Number(f.count.value) || 1), conn: f.conn.value, area: f.area.value, start: Number(f.start.value) || 0, type: f.type.value, scale: Number(f.scale.value) || 1, unit: f.unit.value }),
  });
  if (!res) return;
  const bit = ['coil', 'discrete'].includes(res.area);
  const size = bit ? 1 : ({ int32: 2, uint32: 2, float32: 2, int64: 4, uint64: 4, float64: 4 }[res.type] || 1);
  for (let i = 0; i < res.count; i++) {
    const addr = res.start + i * size;
    S.project.tags.push({ id: uid('t_'), name: `${res.prefix}${addr}`, description: '', connectionId: res.conn, area: res.area, address: addr, unitId: '', dataType: bit ? 'bool' : res.type, wordOrder: 'ABCD', bitIndex: 0, scale: res.scale, offset: 0, unit: res.unit, decimals: res.scale < 1 ? 1 : 0, writable: false, min: '', max: '', alarmHigh: '', alarmLow: '', enabled: true });
  }
  await saveProject(`${res.count} Variablen angelegt`);
}

const CSV_COLS = ['name', 'description', 'connection', 'area', 'address', 'unitId', 'dataType', 'wordOrder', 'bitIndex', 'scale', 'offset', 'unit', 'decimals', 'writable', 'min', 'max', 'alarmHigh', 'alarmLow', 'alarmOn', 'publishHa'];
function toCsv(tags) {
  const q = (v) => { const s = String(v ?? ''); return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const lines = [CSV_COLS.join(';')];
  for (const t of tags) lines.push(CSV_COLS.map((c) => q(c === 'connection' ? connById(t.connectionId)?.name : t[c])).join(';'));
  return `﻿${lines.join('\r\n')}`;
}

function parseCsv(text) {
  const rows = [];
  let row = [''];
  let inQ = false;
  const sep = text.split('\n')[0].includes(';') ? ';' : ',';
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQ) {
      if (ch === '"' && text[i + 1] === '"') { row[row.length - 1] += '"'; i++; } else if (ch === '"') inQ = false; else row[row.length - 1] += ch;
    } else if (ch === '"') inQ = true;
    else if (ch === sep) row.push('');
    else if (ch === '\n') { rows.push(row); row = ['']; } else if (ch !== '\r') row[row.length - 1] += ch;
  }
  if (row.length > 1 || row[0]) rows.push(row);
  return rows;
}

async function csvImport() {
  const file = await pickFile('.csv,text/csv');
  if (!file) return;
  const rows = parseCsv((await readFile(file)).replace(/^﻿/, ''));
  const head = rows.shift().map((h) => h.trim());
  let added = 0; let updated = 0;
  const bools = new Set(['writable', 'alarmOn', 'publishHa']);
  const nums = new Set(['address', 'bitIndex', 'scale', 'offset', 'decimals']);
  for (const r of rows) {
    const o = {};
    head.forEach((h, i) => { o[h] = (r[i] ?? '').trim(); });
    if (!o.name) continue;
    let conn = S.project.connections.find((c) => c.name === o.connection) || S.project.connections[0];
    if (!conn) { conn = { id: uid('c_'), name: o.connection || 'Import', host: '192.168.1.10', port: 502, unitId: 1, pollInterval: 1000, timeout: 2000, enabled: false }; S.project.connections.push(conn); }
    const t = { connectionId: conn.id };
    for (const c of CSV_COLS) {
      if (c === 'connection' || !(c in o)) continue;
      t[c] = bools.has(c) ? ['1', 'true', 'ja', 'x', 'wahr'].includes(o[c].toLowerCase()) : nums.has(c) ? Number(o[c].replace(',', '.')) || 0 : o[c];
    }
    if (!['coil', 'discrete', 'holding', 'input'].includes(t.area)) t.area = 'holding';
    const ex = S.project.tags.find((x) => x.name === t.name);
    if (ex) { Object.assign(ex, t); updated++; } else { S.project.tags.push({ id: uid('t_'), wordOrder: 'ABCD', dataType: 'uint16', scale: 1, ...t }); added++; }
  }
  await saveProject(`${added} Variablen importiert, ${updated} aktualisiert`);
}

// =====================================================================  Register-Monitor
export function mountMonitor(root) {
  const st = { conn: S.project.connections[0]?.id || '', area: 'input', start: 0, count: 10, unit: '', auto: false, data: null, err: null };
  let timer = null;

  function render() {
    root.innerHTML = `<div class="page-h"><h2>Register-Monitor</h2><span class="muted">Rohdaten direkt vom Gerät lesen – ideal zur Inbetriebnahme</span></div>
      <p class="muted sm">Hinweis: Manche Geräte (z. B. Brunner) hängen sich auf, wenn man Register abfragt, die es nicht gibt. Dort nur Adressen aus der Registerliste des Herstellers lesen.</p>
      <div class="filters wrap">
        <label class="fld"><span>Verbindung</span><select data-k="conn">${opt(S.project.connections.map((c) => [c.id, c.name]), st.conn)}</select></label>
        <label class="fld"><span>Bereich</span><select data-k="area">${opt(AREAS, st.area)}</select></label>
        <label class="fld"><span>Startadresse</span><input type="number" min="0" data-k="start" value="${st.start}"></label>
        <label class="fld"><span>Anzahl</span><input type="number" min="1" max="125" data-k="count" value="${st.count}"></label>
        <label class="fld"><span>Unit-ID</span><input type="number" data-k="unit" placeholder="Std." value="${esc(st.unit)}"></label>
        <button class="btn primary" data-a="read">Lesen</button>
        <label class="chk"><input type="checkbox" data-k="auto" ${st.auto ? 'checked' : ''}> zyklisch (1 s)</label>
      </div><div class="mon-out"></div>`;
    renderData();
  }

  function renderData() {
    const out = root.querySelector('.mon-out');
    if (!out) return;
    if (st.err) { out.innerHTML = `<div class="empty err-t">${esc(st.err)}</div>`; return; }
    if (!st.data) { out.innerHTML = '<div class="empty">Noch nichts gelesen.</div>'; return; }
    const bits = ['coil', 'discrete'].includes(st.area);
    const regs = st.data;
    const f32 = (a, b) => { const v = new DataView(new ArrayBuffer(4)); v.setUint16(0, a); v.setUint16(2, b); return v.getFloat32(0); };
    const fmtF = (v) => (isFinite(v) && Math.abs(v) < 1e9 && (Math.abs(v) > 1e-6 || v === 0) ? Number(v.toPrecision(7)) : '–');
    out.innerHTML = `<div class="tbl-wrap"><table class="tbl mono"><thead><tr><th>Adresse</th>${bits ? '<th>Wert</th>' : '<th>UINT16</th><th>INT16</th><th>HEX</th><th>BIN</th><th>FLOAT32 ABCD</th><th>FLOAT32 CDAB</th><th>INT32 ABCD</th>'}<th></th></tr></thead><tbody>
      ${regs.map((r, i) => {
        const a = st.start + i;
        if (bits) return `<tr><td>${a}</td><td><span class="badge ${r ? 'ok' : 'off'}">${r ? '1 / EIN' : '0 / AUS'}</span></td><td><button class="btn sm" data-mk="${a}">Als Variable…</button></td></tr>`;
        const nx = regs[i + 1];
        const s16 = r > 32767 ? r - 65536 : r;
        return `<tr><td>${a}</td><td>${r}</td><td>${s16}</td><td>0x${r.toString(16).toUpperCase().padStart(4, '0')}</td><td>${r.toString(2).padStart(16, '0').replace(/(.{4})/g, '$1 ').trim()}</td>
          <td>${nx != null ? fmtF(f32(r, nx)) : ''}</td><td>${nx != null ? fmtF(f32(nx, r)) : ''}</td><td>${nx != null ? ((r << 16) | nx) : ''}</td>
          <td><button class="btn sm" data-mk="${a}">Als Variable…</button></td></tr>`;
      }).join('')}</tbody></table></div>`;
  }

  let busy = false;
  async function read() {
    if (!st.conn) { st.err = 'Keine Verbindung vorhanden'; return renderData(); }
    if (busy) return;
    busy = true;
    const btn = root.querySelector('[data-a=read]');
    if (btn) { btn.disabled = true; btn.textContent = 'Lese …'; }
    const out = root.querySelector('.mon-out');
    if (out && !st.auto) out.innerHTML = '<div class="empty">Lese vom Gerät …</div>';
    try {
      const r = await api('POST', 'api/read-raw', { connectionId: st.conn, area: st.area, address: st.start, count: st.count, unitId: st.unit });
      st.data = r.data; st.err = null;
    } catch (e) { st.err = e.message; st.data = null; }
    busy = false;
    if (btn) { btn.disabled = false; btn.textContent = 'Lesen'; }
    renderData();
  }

  root.addEventListener('change', (ev) => {
    const k = ev.target.dataset.k;
    if (!k) return;
    st[k] = ev.target.type === 'checkbox' ? ev.target.checked : ev.target.type === 'number' ? (ev.target.value === '' ? '' : Number(ev.target.value)) : ev.target.value;
    if (k === 'auto') { clearInterval(timer); if (st.auto) { timer = setInterval(read, 1000); read(); } }
  });
  root.addEventListener('click', (ev) => {
    if (ev.target.closest('[data-a=read]')) read();
    const mk = ev.target.closest('[data-mk]');
    if (mk) {
      const bit = ['coil', 'discrete'].includes(st.area);
      editTag(null, { connectionId: st.conn, area: st.area, address: Number(mk.dataset.mk), unitId: st.unit, dataType: bit ? 'bool' : 'int16', writable: ['coil', 'holding'].includes(st.area), name: `${AREA_SHORT[st.area]}_${mk.dataset.mk}` });
    }
  });
  render();
  return { destroy: () => clearInterval(timer) };
}

// =====================================================================  Alarme
export function mountAlarms(root) {
  function render() {
    const a = S.alarms;
    root.innerHTML = `<div class="page-h"><h2>Alarme</h2><button class="btn primary" data-ack="" ${a.active.some((x) => !x.acked) ? '' : 'disabled'}>Alle quittieren</button></div>
      <div class="psec">Anstehende Alarme (${a.active.length})</div>
      ${a.active.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Seit</th><th>Meldung</th><th>Zustand</th><th></th></tr></thead><tbody>
      ${a.active.map((x) => `<tr class="al ${x.active ? 'act' : ''} ${x.acked ? 'ack' : ''}"><td>${time(x.since)}</td><td>${esc(x.text)}</td><td>${x.active ? 'kommend' : 'gegangen'} · ${x.acked ? 'quittiert' : 'nicht quittiert'}</td>
        <td>${x.acked ? '' : `<button class="btn sm" data-ack="${esc(x.key)}">Quittieren</button>`}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">Keine Alarme – alles in Ordnung.</div>'}
      <div class="psec">Meldungsprotokoll</div>
      <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Zeit</th><th>Ereignis</th><th>Meldung</th></tr></thead><tbody>
      ${a.log.map((l) => `<tr><td>${time(l.ts)}</td><td><span class="badge ${l.event === 'kommt' ? 'err' : l.event === 'geht' ? 'ok' : ''}">${esc(l.event)}</span></td><td>${esc(l.text)}</td></tr>`).join('') || '<tr><td colspan="3" class="muted">leer</td></tr>'}</tbody></table></div>
      <p class="muted">Alarme werden je Variable konfiguriert (Grenzwerte bzw. „Alarm wenn EIN“). Das Protokoll wird nicht dauerhaft gespeichert.</p>`;
  }
  root.addEventListener('click', async (ev) => {
    const b = ev.target.closest('[data-ack]');
    if (b) await api('POST', 'api/alarms/ack', { key: b.dataset.ack || undefined });
  });
  const off = on('alarms', render);
  render();
  return { destroy: off };
}

// =====================================================================  Projekt
export function mountProject(root) {
  function render() {
    const p = S.project;
    const base = location.href.split('#')[0].split('?')[0];
    root.innerHTML = `<div class="page-h"><h2>Projekt</h2></div>
      <div class="cards">
        ${licenseCard()}
        <div class="card"><div class="card-h"><b>Allgemein</b></div>
          <label class="fld"><span>Titel der Anlage</span><input data-k="title" value="${esc(p.settings.title)}"></label>
          <label class="fld"><span>Startseite</span><select data-k="startPage">${opt(p.pages.map((x) => [x.id, x.name]), p.settings.startPage)}</select></label>
          <div class="kv"><span>Seiten</span>${p.pages.length}</div><div class="kv"><span>Verbindungen</span>${p.connections.length}</div><div class="kv"><span>Variablen</span>${p.tags.length}</div>
        </div>
        <div class="card"><div class="card-h"><b>Home Assistant</b><span class="badge ${S.haStatus.mode === 'ws' || S.haStatus.mode === 'poll' ? 'ok' : S.haStatus.mode === 'off' ? '' : 'err'}">${{ ws: 'verbunden (live)', poll: 'verbunden', off: 'nicht verfügbar', connecting: 'verbinde …' }[S.haStatus.mode] || 'Fehler'}</span></div>
          <p class="muted">Grundriss-Symbole (Bereich „Zuhause“) zeigen Home-Assistant-Entitäten an. Lampen, Schalter und Jalousien lassen sich über Home Assistant bedienen – Plantboard ruft dafür nur die normalen Home-Assistant-Dienste auf. Modbus bleibt immer nur lesend.</p>
          <label class="chk"><input type="checkbox" data-kb="allowControl" ${p.settings.allowControl !== false ? 'checked' : ''}> Bedienung über Home Assistant erlauben</label>
          <p class="muted sm">Ausschalten, wenn diese Anzeige nur informieren soll (z. B. Wandtablet im Flur). Einzelne Symbole lassen sich zusätzlich im Editor sperren.</p>
          ${S.haStatus.error ? `<p class="sm err">${esc(S.haStatus.error)}</p>` : ''}
        </div>
        <div class="card"><div class="card-h"><b>Dashboard-Karte</b><span class="badge" data-r="cardst">…</span></div>
          <p class="muted">Plantboard-Seiten direkt in ein Home-Assistant-Dashboard einbetten – z. B. den Grundriss oder den Energiefluss neben anderen Karten.</p>
          <div class="btnrow"><button class="btn primary" data-a="card-install">In Home Assistant einrichten</button></div>
          <p class="muted sm" data-r="cardmsg"></p>
          <div class="grid2"><label class="fld"><span>Seite</span><select data-cardsel="page">${p.pages.map((x) => `<option value="${esc(x.name)}">${esc(x.name)}</option>`).join('')}</select></label>
          <label class="fld"><span>Format</span><select data-cardsel="ratio">${['16:9', '4:3', '3:2', '1:1', '21:9'].map((r) => `<option>${r}</option>`).join('')}</select></label></div>
          <pre class="yaml" data-r="yaml"></pre>
          <div class="btnrow"><button class="btn sm" data-a="card-copy">YAML kopieren</button></div>
          <p class="muted sm">Im Dashboard: <b>Bearbeiten → Karte hinzufügen → Manuell</b> und den Text einfügen – oder in der Kartenauswahl „Plantboard“ suchen. Die Karte funktioniert für Benutzer mit Administratorrechten; für Wandtablets mit eigenem Benutzer den Direktzugriff (Kiosk, unten) verwenden.</p>
          <details class="sm"><summary>Manuell einrichten (Dashboards im YAML-Modus)</summary>
            <p class="muted">Einstellungen → Dashboards → ⋮ → Ressourcen → Ressource hinzufügen, Typ „JavaScript-Modul“:</p><code class="url" data-r="cardurl"></code></details>
        </div>
        <div class="card"><div class="card-h"><b>Sichern &amp; Wiederherstellen</b></div>
          <p class="muted">Das Projekt liegt in <code>/data/project.json</code> und ist Teil der Home-Assistant-Backups.</p>
          <div class="btnrow"><button class="btn" data-a="export">Projekt exportieren (JSON)</button><button class="btn" data-a="import">Projekt importieren…</button></div>
          <div class="btnrow"><button class="btn danger" data-a="demo">Demo-Heizungsanlage laden</button><button class="btn danger" data-a="demo-brew">Demo-Brauerei laden</button></div>
        </div>
        <div class="card"><div class="card-h"><b>Vollbild / Wandtablet</b></div>
          <p class="muted">Anzeige ohne Menü (Kiosk-Modus). Über Home Assistant (Ingress) oder – falls in der App-Konfiguration freigegeben – direkt über Port 8099.</p>
          <code class="url">${esc(base)}?kiosk=1</code>
          <p class="muted sm">Schneller: in der Anlagenansicht unten rechts auf ⛶ tippen. Für ein Wandtablet die Adresse oben als Startseite eintragen.</p>
          <div class="btnrow"><button class="btn" data-a="kiosk">Kiosk-Ansicht öffnen</button></div>
        </div>
        <div class="card about"><a href="https://www.beverage-projects.com" target="_blank" rel="noopener"><img src="img/bp-logo-dark.svg" alt="Beverage Projects" class="bp"></a>
          <p><b>Plantboard</b> – Prozessvisualisierung für Home Assistant.<br>Ein Produkt von Beverage Projects.</p>
          <div class="kv"><span>Website</span><a href="https://plantboard.beverage-projects.com" target="_blank" rel="noopener">plantboard.beverage-projects.com</a></div>
          <div class="kv"><span>Support</span>plantboard@beverage-projects.com</div>
        </div>
        <div class="card"><div class="card-h"><b>System</b></div>
          <div class="kv"><span>Version</span>${esc(S.info.version)}${S.update?.available ? ` <button class="btn sm primary" data-a="upd-show">Update ${esc(S.update.latest)}</button>` : ''}</div>
          <div class="btnrow"><button class="btn sm" data-a="upd-check">Nach Updates suchen</button></div>
          <div class="kv"><span>Simulator</span>${S.info.simulator ? 'aktiv (127.0.0.1:5020)' : 'aus'}</div>
          <div class="kv"><span>HA-Entitäten</span>${S.info.haPublish ? `aktiv (Präfix ${esc(S.info.haPrefix)})` : 'aus'}</div>
          <div class="kv"><span>Live-Daten</span>${esc(S.live)}</div>
        </div>
      </div>`;
  }
  function cardYaml() {
    const pgSel = root.querySelector('[data-cardsel=page]');
    const rSel = root.querySelector('[data-cardsel=ratio]');
    if (!pgSel) return '';
    const y = `type: custom:plantboard-card\npage: "${pgSel.value.replace(/"/g, '\\"')}"\naspect_ratio: "${rSel.value}"`;
    root.querySelector('[data-r=yaml]').textContent = y;
    return y;
  }
  async function loadCardStatus() {
    const st = root.querySelector('[data-r=cardst]');
    if (!st) return;
    cardYaml();
    try {
      const c = await api('GET', 'api/card');
      root.querySelector('[data-r=cardurl]').textContent = c.url;
      st.className = `badge ${c.registered && c.current ? 'ok' : c.error ? 'err' : ''}`;
      st.textContent = c.registered ? (c.current ? 'eingerichtet' : 'veraltet') : c.available ? 'nicht eingerichtet' : 'nicht verfügbar';
      root.querySelector('[data-r=cardmsg]').textContent = c.error || (c.registered && !c.current ? 'Eine ältere Version der Karte ist eingerichtet – „In Home Assistant einrichten“ aktualisiert sie.' : '');
      root.querySelector('[data-a=card-install]').textContent = c.registered ? (c.current ? 'Erneut einrichten' : 'Karte aktualisieren') : 'In Home Assistant einrichten';
      root.querySelector('[data-a=card-install]').disabled = !c.available;
    } catch (e) { st.textContent = 'Fehler'; root.querySelector('[data-r=cardmsg]').textContent = e.message; }
  }
  function licenseCard() {
    const l = S.license;
    if (!l) return '';
    const d = (t) => new Date(t).toLocaleDateString('de-DE');
    const st = {
      licensed: ['ok', 'Lizenziert'], trial: [l.beta ? 'ok' : 'warn', `${l.beta ? 'Kostenlose Beta' : 'Testversion'} – noch ${l.daysLeft} Tage`], grace: ['err', `Abgelaufen – Kulanz noch ${l.daysLeft} Tage`], expired: ['err', 'Abgelaufen'],
    }[l.status];
    const li = l.license;
    return `<div class="card lic"><div class="card-h"><b>Lizenz</b><span class="badge ${st[0]}">${st[1]}</span></div>
      ${li ? `<div class="kv"><span>Inhaber</span>${esc(li.name || '')} ${li.email ? `<span class="muted">&lt;${esc(li.email)}&gt;</span>` : ''}</div>
        <div class="kv"><span>Paket</span>${esc(PLAN_NAMES[li.plan] || li.plan || '')} ${li.exp ? '' : '(Kauflizenz)'}</div>
        <div class="kv"><span>Gültig bis</span>${li.exp ? d(li.exp) : 'unbefristet'}</div>` : `<div class="kv"><span>${l.beta ? "Beta endet" : "Test endet"}</span>${d(l.until)}</div>`}
      <div class="kv"><span>Installations-ID</span><code class="sm">${esc(l.installId)}</code></div>
      <p class="muted sm">${l.status === 'expired' ? 'Verbindungen zu echten Geräten sind gestoppt. Editor, Simulator und Projektdaten bleiben erhalten.' : (l.lifetime ? 'Deine Lizenz ist unbefristet. Vielen Dank!' : 'Nach Ablauf werden Verbindungen zu echten Geräten gestoppt; Projekt und Editor bleiben erhalten.')}</p>
      ${l.beta && !li ? '<p class="sm">Plantboard ist in der <b>kostenlosen Beta</b>. Fehler, Wünsche und Geräte, die (nicht) funktionieren, bitte melden – aktive Tester erhalten zum Verkaufsstart eine Lizenz gratis.</p>' : ''}
      <div class="btnrow">${l.beta && !li ? `<a class="btn primary" href="${esc(l.feedbackUrl)}" target="_blank" rel="noopener">Feedback geben</a>` : l.status !== 'licensed' || (!l.lifetime && l.daysLeft < 30) ? `<a class="btn primary" href="${esc(l.buyUrl)}" target="_blank" rel="noopener">${li ? 'Neue Lizenz kaufen' : 'Lizenz kaufen'}</a>` : ''}
        <button class="btn" data-a="lickey">${li ? 'Neuen Schlüssel eingeben' : 'Schlüssel eingeben'}</button>
        ${li && li.exp && l.onlineRefresh ? '<button class="btn" data-a="licrefresh">Online prüfen</button>' : ''}
        ${li ? '<button class="btn danger" data-a="licdel">Entfernen</button>' : ''}</div></div>`;
  }

  root.addEventListener('change', async (ev) => {
    const kb = ev.target.dataset.kb;
    if (kb) { S.project.settings[kb] = ev.target.checked; await saveProject(); return; }
    const k = ev.target.dataset.k;
    if (!k) return;
    S.project.settings[k] = ev.target.value;
    await saveProject();
  });
  root.addEventListener('click', async (ev) => {
    const a = ev.target.closest('[data-a]')?.dataset.a;
    if (a === 'lickey') return licenseDialog();
    if (a === 'licrefresh') {
      try { const r = await api('POST', 'api/license/refresh'); toast(r.message, 'ok'); } catch (e) { toast(e.message, 'err'); }
    }
    if (a === 'licdel') {
      if (!(await confirmDlg('Lizenzschlüssel von dieser Installation entfernen?', 'Entfernen'))) return;
      S.license = await api('DELETE', 'api/license');
      render();
    }
    if (a === 'card-install') {
      try { await api('POST', 'api/card/install'); toast('Dashboard-Karte eingerichtet – Dashboard einmal neu laden', 'ok'); } catch (e) { toast(e.message, 'err'); }
      loadCardStatus();
    }
    if (a === 'card-copy') {
      const y = cardYaml();
      try { await navigator.clipboard.writeText(y); toast('YAML kopiert', 'ok'); } catch { toast('Kopieren nicht möglich – Text bitte markieren', 'err'); }
    }
    if (a === 'upd-check') checkNow();
    if (a === 'upd-show') showUpdate();
    if (a === 'kiosk') { window.__pbStartKiosk = true; document.documentElement.requestFullscreen?.().catch(() => {}); location.hash = '#/hmi'; }
    if (a === 'export') download(`plantboard-projekt-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(S.project, null, 2));
    if (a === 'import') {
      const f = await pickFile('.json,application/json');
      if (!f) return;
      try {
        const p = JSON.parse(await readFile(f));
        if (!Array.isArray(p.pages)) throw new Error('Keine gültige Projektdatei');
        if (!(await confirmDlg('Aktuelles Projekt durch die Datei ersetzen?', 'Ersetzen'))) return;
        S.project = p;
        await saveProject('Projekt importiert');
      } catch (e) { toast(e.message, 'err'); }
    }
    if (a === 'demo' || a === 'demo-brew') {
      const brew = a === 'demo-brew';
      if (!(await confirmDlg(`Aktuelles Projekt durch die ${brew ? 'Demo-Brauerei' : 'Demo-Heizungsanlage'} ersetzen? (Vorher exportieren!)`, 'Demo laden'))) return;
      await api('POST', 'api/demo', { kind: brew ? 'brauerei' : 'heizung' });
      await loadProject();
      toast('Demo geladen', 'ok');
    }
  });
  root.addEventListener('change', (ev) => { if (ev.target.closest('[data-cardsel]')) cardYaml(); });
  const full = () => { render(); loadCardStatus(); };
  const offs = [on('project', full), on('license', full), on('hastatus', full)];
  full();
  return { destroy: () => offs.forEach((f) => f()) };
}
