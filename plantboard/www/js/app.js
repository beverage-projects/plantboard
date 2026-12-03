// App-Rahmen: Navigation, Statusanzeigen, Routing
import { S, on, api, loadProject, startLive, saveProject, toast, setDirty, loadLicense, licenseDialog } from './core.js';
import { mountHmi } from './hmi.js';
import { mountConnections, mountTags, mountMonitor, mountAlarms, mountProject } from './config.js';
import { esc } from './symbols.js';
import { initUpdates } from './update.js';

const params = new URLSearchParams(location.search);
const kiosk = params.has('kiosk');

const ROUTES = {
  hmi: ['Anlage', (el, o) => mountHmi(el, o)],
  connections: ['Verbindungen', mountConnections],
  tags: ['Variablen', mountTags],
  monitor: ['Register-Monitor', mountMonitor],
  alarms: ['Alarme', mountAlarms],
  project: ['Projekt', mountProject],
};

let current = null;

function shell() {
  document.body.innerHTML = `<div class="app ${kiosk ? 'kiosk' : ''} ${params.has('embed') ? 'embed' : ''} ${params.has('embed') && params.get('page') ? 'onepage' : ''}">
    <header class="top">
      <div class="brand"><svg viewBox="0 0 24 24" width="22" height="22"><rect x="2" y="3" width="20" height="14" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M6 13l3-4 3 3 4-5" fill="none" stroke="#22c55e" stroke-width="2"/><path d="M8 21h8M12 17v4" stroke="currentColor" stroke-width="2"/></svg>
        <span class="title"></span></div>
      <nav>${Object.entries(ROUTES).map(([k, [l]]) => `<a href="#/${k}" data-r="${k}">${l}${k === 'alarms' ? ' <span class="acount"></span>' : ''}</a>`).join('')}</nav>
      <span class="grow"></span>
      <button class="updbadge" hidden title="Neue Version verfügbar"></button>
      <a class="licbadge" href="#/project" hidden></a>
      <button class="btn sm primary savebtn" hidden>● Speichern</button>
      <span class="live" title="Live-Datenverbindung"></span>
      <span class="conns"></span>
    </header>
    <div class="licbar" hidden></div>
    <div class="alarmbar" hidden></div>
    <main></main>
  </div>`;
  document.querySelector('.savebtn').addEventListener('click', () => saveProject('Projekt gespeichert').catch((e) => toast(e.message, 'err')));
  document.querySelector('.licbar').addEventListener('click', (ev) => {
    if (ev.target.closest('[data-key]')) licenseDialog();
  });
  document.querySelector('.alarmbar').addEventListener('click', async (ev) => {
    if (ev.target.closest('[data-ack]')) await api('POST', 'api/alarms/ack', {});
    else if (!kiosk) location.hash = '#/alarms';
  });
}

function route() {
  let r = (location.hash.match(/^#\/(\w+)/) || [])[1];
  if (kiosk || !ROUTES[r]) r = 'hmi';
  if (current?.destroy) current.destroy();
  // Frisches <main> pro Seite, damit keine alten Event-Handler hängen bleiben
  const old = document.querySelector('main');
  const main = document.createElement('main');
  main.className = `r-${r}`;
  old.replaceWith(main);
  document.querySelectorAll('.modal-wrap').forEach((m) => m.remove());
  document.querySelectorAll('nav a').forEach((a) => a.classList.toggle('on', a.dataset.r === r));
  const pageParam = params.get('page');
  const page = pageParam && (S.project.pages.find((p) => p.id === pageParam || p.name === pageParam)?.id);
  const startKiosk = r === 'hmi' && !!window.__pbStartKiosk; window.__pbStartKiosk = false;
  current = ROUTES[r][1](main, { kiosk, page, startKiosk, edit: params.has('edit') && !kiosk });
}

function updateHeader() {
  document.querySelector('.title').textContent = S.project.settings.title || 'Plantboard';
  document.title = `${S.project.settings.title || 'Anlage'} – Plantboard`;
}

function updateStatus() {
  const el = document.querySelector('.conns');
  const conns = S.project.connections.filter((c) => c.enabled !== false);
  el.innerHTML = conns.map((c) => {
    const s = S.status.connections?.[c.id];
    const cls = !s ? '' : s.state === 'ok' ? (s.tagErrors && s.tagErrors >= s.tags ? 'err' : s.tagErrors ? 'warn' : 'ok') : s.state === 'error' || s.state === 'locked' ? 'err' : 'warn';
    return `<span class="dot ${cls}" title="${esc(c.name)}: ${esc(s?.state === 'error' ? s.error : s?.state || '—')}"></span>`;
  }).join('');
}

function updateAlarms() {
  const act = S.alarms.active || [];
  const unacked = act.filter((a) => !a.acked);
  const c = document.querySelector('.acount');
  if (c) { c.textContent = act.length || ''; c.className = `acount ${unacked.length ? 'blink' : ''}`; }
  const bar = document.querySelector('.alarmbar');
  const top = act.find((a) => a.active && !a.acked) || act.find((a) => a.active);
  bar.hidden = !top;
  if (top) {
    bar.className = `alarmbar ${top.acked ? 'acked' : 'new'}`;
    bar.innerHTML = `<span class="ico">⚠</span><span>${new Date(top.since).toLocaleTimeString('de-DE')} – ${esc(top.text)}</span>${act.length > 1 ? `<span class="muted">(+${act.length - 1} weitere)</span>` : ''}<span class="grow"></span>${unacked.length ? '<button class="btn sm" data-ack>Quittieren</button>' : ''}`;
  }
}

function updateLicense() {
  const l = S.license;
  const badge = document.querySelector('.licbadge');
  const bar = document.querySelector('.licbar');
  if (!l) return;
  const date = new Date(l.until).toLocaleDateString('de-DE');
  const buy = l.beta
    ? `<a class="btn sm primary" href="${l.feedbackUrl}" target="_blank" rel="noopener">Feedback geben</a><button class="btn sm" data-key>Schlüssel eingeben</button>`
    : `<a class="btn sm primary" href="${l.buyUrl}" target="_blank" rel="noopener">Lizenz kaufen</a><button class="btn sm" data-key>Schlüssel eingeben</button>`;
  badge.hidden = l.status === 'licensed';
  badge.className = `licbadge ${l.status === 'trial' && l.daysLeft > 7 ? '' : 'warn'}`;
  badge.textContent = l.status === 'trial' ? `${l.beta ? 'Beta' : 'Testversion'} · noch ${l.daysLeft} ${l.daysLeft === 1 ? 'Tag' : 'Tage'}` : l.status === 'grace' ? `Lizenz abgelaufen · noch ${l.daysLeft} T` : l.status === 'expired' ? 'Testphase abgelaufen' : '';
  let msg = '';
  if (l.status === 'expired') msg = `<b>${l.license ? 'Deine Lizenz ist abgelaufen.' : (l.beta ? 'Die Beta-Testphase ist abgelaufen. Beta-Tester erhalten einen Schlüssel per E-Mail an plantboard@beverage-projects.com.' : `Die ${l.trialDays}-tägige Testphase ist abgelaufen.`)}</b> Verbindungen zu echten Geräten sind gestoppt – Editor und Simulator funktionieren weiter.`;
  else if (l.status === 'grace') msg = `<b>Deine Lizenz ist am ${new Date(l.license.exp).toLocaleDateString('de-DE')} abgelaufen.</b> Die App läuft noch bis ${date} weiter.`;
  else if (l.status === 'trial' && l.daysLeft <= 7) msg = `<b>${l.beta ? 'Beta' : 'Testversion'}: noch ${l.daysLeft} ${l.daysLeft === 1 ? 'Tag' : 'Tage'}</b> (bis ${date}). Danach werden Verbindungen zu echten Geräten gestoppt.`;
  bar.hidden = !msg || kiosk && l.status === 'trial';
  bar.className = `licbar ${l.status}`;
  if (msg) bar.innerHTML = `<span>${msg}</span><span class="grow"></span>${buy}`;
}

async function init() {
  shell();
  try {
    [S.info] = await Promise.all([api('GET', 'api/info'), loadProject()]);
  } catch (e) {
    document.querySelector('main').innerHTML = `<div class="empty err-t">Backend nicht erreichbar: ${esc(e.message)}</div>`;
    return;
  }
  updateHeader();
  on('project', () => { updateHeader(); updateStatus(); });
  on('status', updateStatus);
  on('alarms', updateAlarms);
  on('license', updateLicense);
  loadLicense().catch(() => {});
  initUpdates();
  on('live', (s) => { const el = document.querySelector('.live'); el.className = `live ${s}`; el.title = `Live-Daten: ${s}`; });
  on('dirty', (d) => { document.querySelector('.savebtn').hidden = !d; });
  window.addEventListener('beforeunload', (ev) => { if (S.dirty) { ev.preventDefault(); ev.returnValue = ''; } });
  window.addEventListener('hashchange', route);
  startLive();
  route();
  setDirty(false);
}

init();
