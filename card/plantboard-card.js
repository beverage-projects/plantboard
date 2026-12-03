/*
 * Plantboard-Karte für Home Assistant Dashboards (Lovelace)
 * by Beverage Projects – https://github.com/beverage-projects/plantboard
 *
 * Zeigt eine Plantboard-Seite direkt im Dashboard. Die Karte öffnet dazu – wie Home Assistant
 * selbst – eine Ingress-Sitzung zur Plantboard-App. Benötigt einen Benutzer mit Administratorrechten.
 *
 *   type: custom:plantboard-card
 *   page: Erdgeschoss        # Seitenname oder -ID (leer = Startseite)
 *   aspect_ratio: 16:9       # oder height: 500px
 *   controls: false          # true = Seitenleiste/Zoom anzeigen
 */
const CARD_VERSION = '1.7.0';

class PlantboardCard extends HTMLElement {
  static getStubConfig() { return { page: '', aspect_ratio: '16:9' }; }
  static getConfigElement() { return document.createElement('plantboard-card-editor'); }

  setConfig(config) {
    this._config = { page: '', aspect_ratio: '16:9', height: '', controls: false, ...config };
    if (this._ready) this._render();
  }

  set hass(hass) {
    this._hass = hass;
    if (!this._started) { this._started = true; this._init(); }
  }

  getCardSize() { return 6; }
  getGridOptions() { return { columns: 12, min_columns: 6, rows: 8, min_rows: 4 }; }

  connectedCallback() {
    if (this._started && !this._timer) this._keepAlive();
  }

  disconnectedCallback() {
    clearInterval(this._timer);
    this._timer = null;
  }

  _shell() {
    if (this.shadowRoot) return;
    this.attachShadow({ mode: 'open' });
    this.shadowRoot.innerHTML = `<style>
      ha-card { overflow: hidden; height: 100%; display: flex; flex-direction: column; }
      .box { position: relative; width: 100%; flex: 1; }
      .box.ratio { flex: none; }
      iframe { position: absolute; inset: 0; width: 100%; height: 100%; border: 0; background: #0b1220; }
      .msg { padding: 16px; color: var(--secondary-text-color); line-height: 1.5; }
      .msg b { color: var(--primary-text-color); }
    </style><ha-card><div class="box"></div></ha-card>`;
  }

  async _call(endpoint, method = 'get', data) {
    return this._hass.callWS({ type: 'supervisor/api', endpoint, method, ...(data ? { data } : {}) });
  }

  async _findAddon() {
    if (this._slug) return this._slug;
    const list = await this._call('/addons');
    const addons = list?.addons || list || [];
    const a = addons.find((x) => x.slug === 'plantboard' || /_plantboard$/.test(x.slug));
    if (!a) throw new Error('Die Plantboard-App ist nicht installiert.');
    this._slug = a.slug;
    return a.slug;
  }

  async _session() {
    const r = await this._call('/ingress/session', 'post');
    const s = r?.session;
    if (!s) throw new Error('Keine Ingress-Sitzung erhalten');
    this._sess = s;
    const secure = location.protocol === 'https:' ? ';Secure' : '';
    document.cookie = `ingress_session=${s};path=/api/hassio_ingress/;SameSite=Strict${secure}`;
  }

  _keepAlive() {
    clearInterval(this._timer);
    this._timer = setInterval(async () => {
      try { await this._call('/ingress/validate_session', 'post', { session: this._sess }); } catch { try { await this._session(); } catch { /* nächster Versuch */ } }
    }, 60000);
  }

  async _init() {
    this._shell();
    const box = this.shadowRoot.querySelector('.box');
    if (!this._hass.user?.is_admin) {
      box.innerHTML = `<div class="msg"><b>Plantboard</b><br>Die Karte braucht einen Benutzer mit Administratorrechten (Home-Assistant-Ingress).<br>
        Für Wandtablets mit eigenem Benutzer: Plantboard über den Direktzugriff (Port 8099, <code>?kiosk=1</code>) als Webseiten-Karte einbinden.</div>`;
      return;
    }
    try {
      const slug = await this._findAddon();
      const info = await this._call(`/addons/${slug}/info`);
      if (info?.state && info.state !== 'started') throw new Error('Die Plantboard-App ist gestoppt.');
      this._base = (info?.ingress_url || `/api/hassio_ingress/${info?.ingress_entry || ''}`).replace(/\/?$/, '/');
      await this._session();
      this._keepAlive();
      this._ready = true;
      this._render();
    } catch (e) {
      box.innerHTML = `<div class="msg"><b>Plantboard</b><br>${String(e.message || e).replace(/[<>&]/g, '')}</div>`;
    }
  }

  _render() {
    const box = this.shadowRoot.querySelector('.box');
    const c = this._config;
    const q = new URLSearchParams();
    if (!c.controls) q.set('kiosk', '1');
    q.set('embed', '1');
    if (c.page) q.set('page', c.page);
    const src = `${this._base}?${q.toString()}`;
    box.className = 'box';
    box.style.height = ''; box.style.paddingTop = '';
    if (c.height) { box.classList.add('ratio'); box.style.height = /^\d+$/.test(String(c.height)) ? `${c.height}px` : c.height; }
    else if (c.aspect_ratio) {
      const m = String(c.aspect_ratio).match(/^(\d+(?:\.\d+)?)\s*[:x/]\s*(\d+(?:\.\d+)?)$/);
      const pct = m ? (Number(m[2]) / Number(m[1])) * 100 : parseFloat(c.aspect_ratio) || 56.25;
      box.classList.add('ratio'); box.style.paddingTop = `${pct}%`;
    }
    let f = box.querySelector('iframe');
    if (!f) { box.innerHTML = '<iframe allow="fullscreen" title="Plantboard"></iframe>'; f = box.querySelector('iframe'); }
    if (f.getAttribute('src') !== src) f.setAttribute('src', src);
  }
}

class PlantboardCardEditor extends HTMLElement {
  setConfig(config) { this._config = { ...config }; this._render(); }
  set hass(h) { this._hass = h; }
  _render() {
    if (!this.shadowRoot) this.attachShadow({ mode: 'open' });
    const c = this._config;
    this.shadowRoot.innerHTML = `<style>label{display:block;margin:10px 0 4px;font-weight:500} input{width:100%;box-sizing:border-box;padding:8px;border:1px solid var(--divider-color);border-radius:6px;background:var(--card-background-color);color:var(--primary-text-color)} .chk{display:flex;gap:8px;align-items:center;margin-top:12px} .chk input{width:auto} small{color:var(--secondary-text-color)}</style>
      <label>Seite (Name, leer = Startseite)</label><input data-k="page" value="${(c.page || '').replace(/"/g, '&quot;')}">
      <label>Seitenverhältnis (z. B. 16:9, 4:3)</label><input data-k="aspect_ratio" value="${(c.aspect_ratio || '').replace(/"/g, '&quot;')}">
      <label>…oder feste Höhe (z. B. 500px, leer = Seitenverhältnis)</label><input data-k="height" value="${(c.height || '').replace(/"/g, '&quot;')}">
      <label class="chk"><input type="checkbox" data-k="controls" ${c.controls ? 'checked' : ''}> Menü, Seiten und Zoom anzeigen</label>
      <small>Plantboard-Karte ${CARD_VERSION} · Bedienung wie in der App</small>`;
    this.shadowRoot.querySelectorAll('[data-k]').forEach((i) => i.addEventListener('change', () => {
      const k = i.dataset.k;
      const v = i.type === 'checkbox' ? i.checked : i.value.trim();
      this._config = { ...this._config, [k]: v };
      if (v === '' || v === false) delete this._config[k];
      this.dispatchEvent(new CustomEvent('config-changed', { detail: { config: this._config }, bubbles: true, composed: true }));
    }));
  }
}

if (!customElements.get('plantboard-card')) customElements.define('plantboard-card', PlantboardCard);
if (!customElements.get('plantboard-card-editor')) customElements.define('plantboard-card-editor', PlantboardCardEditor);
window.customCards = window.customCards || [];
if (!window.customCards.find((c) => c.type === 'plantboard-card')) {
  window.customCards.push({ type: 'plantboard-card', name: 'Plantboard', description: 'Plantboard-Seite (Grundriss, Anlage, Energiefluss) im Dashboard', preview: false, documentationURL: 'https://github.com/beverage-projects/plantboard' });
}
console.info(`%c PLANTBOARD-CARD %c ${CARD_VERSION} `, 'background:#2563eb;color:#fff;border-radius:3px 0 0 3px', 'background:#0f172a;color:#fff;border-radius:0 3px 3px 0');
