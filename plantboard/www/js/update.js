// Hinweis auf neue Plantboard-Versionen (installiert wird in Home Assistant)
import { S, api, modal, toast } from './core.js';
import { esc } from './symbols.js';

const HIDE_KEY = 'pb.updHidden';
const inIngress = () => /\/api\/hassio_ingress\//.test(location.pathname);

function md(text) {
  // Einfaches Markdown: Aufzählungen, **fett**, `code`
  const inline = (t) => esc(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/`(.+?)`/g, '<code>$1</code>');
  const out = [];
  let list = false;
  for (const raw of String(text).split('\n')) {
    const l = raw.trim();
    if (/^[-*] /.test(l)) { if (!list) { out.push('<ul>'); list = true; } out.push(`<li>${inline(l.slice(2))}</li>`); continue; }
    if (list) { out.push('</ul>'); list = false; }
    if (l) out.push(`<p>${inline(l.replace(/^#+\s*/, ''))}</p>`);
  }
  if (list) out.push('</ul>');
  return out.join('');
}

function badge(u) {
  const b = document.querySelector('.updbadge');
  if (!b) return;
  const hidden = (() => { try { return localStorage.getItem(HIDE_KEY) === u?.latest; } catch { return false; } })();
  b.hidden = !u?.available || hidden || document.querySelector('.app.kiosk');
  if (u?.available) b.textContent = `⬆ Update ${u.latest}`;
}

export function showUpdate(u = S.update) {
  if (!u?.available) return;
  const link = u.slug ? `/hassio/addon/${encodeURIComponent(u.slug)}/info` : '/config/updates';
  const action = inIngress()
    ? `<a class="btn primary" href="${link}" target="_top">In Home Assistant aktualisieren</a>`
    : '<span class="muted sm">In Home Assistant unter <b>Einstellungen → Apps → Plantboard</b> auf „Aktualisieren“ tippen.</span>';
  const notes = (u.notes || []).map((n) => `<div class="upd-v"><div class="upd-h">Version ${esc(n.title)}</div>${md(n.text)}</div>`).join('')
    || `<p class="muted">Details stehen auf <a href="${esc(u.url)}" target="_blank" rel="noopener">GitHub</a>.</p>`;
  modal({
    title: `Plantboard ${u.latest} ist verfügbar`,
    wide: true,
    body: `<p>Installiert ist <b>${esc(u.current)}</b>. Das Update wird in Home Assistant installiert – dein Projekt bleibt erhalten.</p>
      <div class="upd-notes">${notes}</div>
      <div class="upd-act">${action}</div>
      <p class="muted sm">Tipp: Home Assistant bietet vor dem Update eine Sicherung an – die solltest du aktiviert lassen.</p>`,
    buttons: [['Später erinnern', null], ['Für diese Version ausblenden', 'hide']],
  }).then((v) => {
    if (v === 'hide') { try { localStorage.setItem(HIDE_KEY, u.latest); } catch { /* egal */ } badge(u); }
  });
}

export async function checkNow() {
  try {
    const u = await api('POST', 'api/update/check');
    S.update = u;
    try { localStorage.removeItem(HIDE_KEY); } catch { /* egal */ }
    badge(u);
    if (u.error) toast(`Update-Prüfung nicht möglich: ${u.error}`, 'err');
    else if (u.available) showUpdate(u);
    else toast(`Plantboard ist aktuell (${u.current})`, 'ok');
  } catch (e) { toast(e.message, 'err'); }
}

export function initUpdates() {
  const b = document.querySelector('.updbadge');
  b?.addEventListener('click', () => showUpdate());
  const load = () => api('GET', 'api/update').then((u) => { S.update = u; badge(u); }).catch(() => {});
  load();
  setTimeout(load, 40000);
  setInterval(load, 3600 * 1000);
}
