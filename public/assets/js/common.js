/* ============================================================
   Blockchain Bullhorn — shared frontend runtime
   (header/footer, live ticker, chat widget, auth state, utils)
   ============================================================ */
'use strict';

// ---------- tiny helpers ----------
const $ = (s, el) => (el || document).querySelector(s);
const $$ = (s, el) => Array.from((el || document).querySelectorAll(s));


// ---------------- asset glyphs (drawn, not emoji) ----------------
// One 24×24 line-icon per asset family, tinted with the asset's own colour.
const ICON_PATHS = {
  ingot: '<path d="M6.4 13.6h11.2l-2 5.4H8.4z"/><path d="M9.1 13.6 10.4 9h3.2l1.3 4.6"/>',
  barrel: '<rect x="7" y="4.5" width="10" height="15" rx="2.2"/><path d="M7 9.2h10M7 14.8h10"/><path d="M12 4.5v15"/>',
  flame: '<path d="M12 3.5c3.2 3 4.6 5.3 4.6 8a4.6 4.6 0 0 1-9.2 0c0-1.6.7-3 2.1-4.4.2 1.3.8 2.1 1.9 2.6-.2-2.2-.1-3.9.6-6.2Z"/>',
  wheat: '<path d="M12 21V8"/><path d="M12 9.5 8.6 6.9M12 9.5l3.4-2.6M12 13.2l-3.4-2.6M12 13.2l3.4-2.6M12 16.9l-3.4-2.6M12 16.9l3.4-2.6"/>',
  corn: '<path d="M13.4 4.2c2.4 2 3.6 4.9 3.6 8.4 0 3.4-1.5 5.6-4.2 6.6-2.7-1-4.1-3.2-4.1-6.6 0-3.5 1.6-6.3 4.7-8.4Z"/><path d="M9.4 8.4c-1.5.3-2.5 1.4-3 3.3M14.9 8.4c1.5.3 2.5 1.4 3 3.3"/>',
  bean: '<ellipse cx="9.4" cy="12" rx="3.2" ry="4.6" transform="rotate(-18 9.4 12)"/><ellipse cx="15" cy="13.6" rx="2.6" ry="3.8" transform="rotate(16 15 13.6)"/>',
  cup: '<path d="M5.5 8.5h9v5.2a4.5 4.5 0 0 1-9 0z"/><path d="M14.5 9.6h1.7a2.4 2.4 0 0 1 0 4.8h-1.7"/><path d="M8.2 4.4c-.7.7-.7 1.4 0 2.1M11.4 4.2c-.7.7-.7 1.4 0 2.1"/>',
  chart: '<path d="M4 19h16"/><path d="M7 19v-5M12 19V9M17 19v-8"/><path d="M5.6 9.4 10.2 5l3 2.6 4.6-3.2"/>',
  bank: '<path d="M4 9.6 12 5l8 4.6"/><path d="M6.4 10.6v6.2M10.2 10.6v6.2M13.8 10.6v6.2M17.6 10.6v6.2"/><path d="M4.2 19.4h15.6"/>',
  horn: '<path d="M4.4 15.2c4.6-.2 8-2.4 9.8-6.6 1.1 2.4 1.2 4.9.3 7.4-1.6 4.3-6.1 5.6-10.1 4.6"/><path d="M14.2 8.6c1.6-.8 3.2-1 4.8-.6"/>',
  globe: '<circle cx="12" cy="12" r="7.6"/><path d="M4.4 12h15.2M12 4.4c2 2.2 3 4.8 3 7.6s-1 5.4-3 7.6c-2-2.2-3-4.8-3-7.6s1-5.4 3-7.6Z"/>'
};
const ASSET_GLYPH = {
  'rwa-xau': { glyph: 'ingot', tone: '#b8860b' },
  'rwa-xag': { glyph: 'ingot', tone: '#8d97a3' },
  'rwa-xpt': { glyph: 'ingot', tone: '#9aa8b4' },
  'rwa-xpd': { glyph: 'ingot', tone: '#a9a29b' },
  'rwa-hg': { glyph: 'ingot', tone: '#b4703a' },
  'rwa-wti': { glyph: 'barrel', tone: '#3c4a63' },
  'rwa-brent': { glyph: 'barrel', tone: '#2c3850' },
  'rwa-ng': { glyph: 'flame', tone: '#d9713a' },
  'rwa-wheat': { glyph: 'wheat', tone: '#c99a34' },
  'rwa-corn': { glyph: 'corn', tone: '#d9a520' },
  'rwa-soy': { glyph: 'bean', tone: '#6f9d4a' },
  'rwa-coffee': { glyph: 'cup', tone: '#7a4a2a' },
  'idx-spx': { glyph: 'chart', tone: '#1ba94b' },
  'idx-ndx': { glyph: 'chart', tone: '#0047c2' },
  'idx-dji': { glyph: 'bank', tone: '#3f140c' },
  'idx-rut': { glyph: 'chart', tone: '#7a6a5c' },
  'idx-ftse': { glyph: 'bank', tone: '#8a3a5e' },
  'idx-dax': { glyph: 'chart', tone: '#c0392b' },
  'idx-cac': { glyph: 'chart', tone: '#2f6fb5' },
  'idx-nikkei': { glyph: 'chart', tone: '#b23b3b' },
  'idx-hsi': { glyph: 'chart', tone: '#c8622a' },
  'idx-nifty': { glyph: 'chart', tone: '#d98324' },
  'idx-asx': { glyph: 'chart', tone: '#1f7a5a' },
  'idx-vix': { glyph: 'flame', tone: '#d98324' },
  'idx-ixic': { glyph: 'chart', tone: '#0047c2' },
  'idx-nya': { glyph: 'bank', tone: '#3f140c' },
  'idx-stoxx50e': { glyph: 'chart', tone: '#2f6fb5' },
  'idx-kospi': { glyph: 'chart', tone: '#c0392b' },
  'idx-taiex': { glyph: 'chart', tone: '#1f7a5a' },
  'idx-bvsp': { glyph: 'chart', tone: '#6f9d4a' },
  'idx-ipc': { glyph: 'chart', tone: '#b23b3b' },
  'rwa-ali': { glyph: 'ingot', tone: '#8d97a3' },
  'rwa-cc': { glyph: 'bean', tone: '#7a4a2a' },
  'rwa-sb': { glyph: 'ingot', tone: '#c99a34' },
  'rwa-ct': { glyph: 'ingot', tone: '#8d97a3' },
  'rwa-le': { glyph: 'horn', tone: '#b4703a' },
  'rwa-he': { glyph: 'horn', tone: '#c39a72' },
  'rwa-ho': { glyph: 'barrel', tone: '#3c4a63' },
  'rwa-rb': { glyph: 'barrel', tone: '#2c3850' },
  etf: { glyph: 'bank', tone: '#1ba94b' },
  fx: { glyph: 'globe', tone: '#0047c2' },
  __default: { glyph: 'horn', tone: '#1ba94b' }
};
function svgGlyph(name) {
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"
    stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON_PATHS[name] || ICON_PATHS.horn}</svg>`;
}

window.BB = {
  user: null,
  settings: { smartsuppKey: '', chatOnline: true },
  lang: (localStorage.getItem('bbLang') || 'en'),
  cur: (localStorage.getItem('bbCur') || 'USD'),
  fx: { rate: 1, rates: null, ready: false },

  fmtPrice(p) {
    if (p == null) return '—';
    const v = BB.cur === 'USD' ? Number(p) : Number(p) * BB.fx.rate;
    const d = BB.cur === 'USD' ? 2 : ((CURS[BB.cur] && CURS[BB.cur].d != null) ? CURS[BB.cur].d : 2);
    if (v >= 1) return v.toLocaleString('en-US', { minimumFractionDigits: Math.min(d, 2), maximumFractionDigits: Math.max(d, 2) });
    if (v >= 0.01) return v.toFixed(4);
    return v.toPrecision(4);
  },
  fmtPx(p) { return BB.sym() + BB.fmtPrice(p); },                       // price WITH the selected currency's symbol
  conv(n) { return BB.cur === 'USD' ? Number(n) : Number(n) * BB.fx.rate; },
  fmtCompact(n) {                                                       // market cap / volume, converted + symbol
    if (n == null || isNaN(n)) return '—';
    const v = BB.conv(n), a = Math.abs(v);
    if (a >= 1e12) return BB.sym() + (v / 1e12).toFixed(2) + 'T';
    if (a >= 1e9) return BB.sym() + (v / 1e9).toFixed(2) + 'B';
    if (a >= 1e6) return BB.sym() + (v / 1e6).toFixed(1) + 'M';
    return BB.fmtUSD(n);
  },
  fmtUSD(n, d = 2) {
    if (n == null || isNaN(n)) return '—';
    if (BB.cur === 'USD') return '$' + Number(n).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
    const dec = (CURS[BB.cur] && CURS[BB.cur].d) || 2;
    return BB.sym() + (Number(n) * BB.fx.rate).toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec });
  },
  sym() { return BB.cur === 'USD' ? '$' : ((CURS[BB.cur] && CURS[BB.cur].s) || '$'); },
  // i18n strings are authored as HTML so they can be used in both text and markup
  // contexts; decode the common entities before assigning them to textContent.
  decodeEntities(v) {
    return String(v == null ? '' : v)
      .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"').replace(/&#0*39;|&apos;/g, "'").replace(/&nbsp;/g, '\u00A0');
  },
  t(k) {
    // never leak the raw key: empty translations fall back to English, then to ''
    let v = I18N[BB.lang] && I18N[BB.lang][k];
    if (v == null || v === '') v = I18N.en[k];
    return BB.decodeEntities(v == null ? k : v);
  },
  setLang(l) {
    // language only — never touches the currency (fully independent controls)
    BB.lang = l; localStorage.setItem('bbLang', l);
    document.documentElement.lang = l;
    renderHeader(); renderFooter(); renderAnnouncement();
    BB.applyLang(); BB.applyUsd(); PWA.refreshBannerText();
  },
  // Blockchain explorer link for a transaction hash — deposits/withdrawals must
  // be verifiable on-chain with one click, from the funding page and the console.
  explorerTx(asset, txid) {
    if (!txid) return '';
    const a = String(asset || '').toUpperCase();
    const t = encodeURIComponent(String(txid).trim());
    const base =
      a === 'BTC' ? 'https://www.blockchain.com/btc/tx/' :
      a === 'ETH' || a.includes('ERC') || a === 'USDT-ERC20' ? 'https://etherscan.io/tx/' :
      a === 'TRX' || a === 'USDT' ? 'https://tronscan.org/#/transaction/' :
      a === 'SOL' ? 'https://solscan.io/tx/' :
      a === 'BNB' ? 'https://bscscan.com/tx/' :
      a === 'XRP' ? 'https://xrpscan.com/tx/' :
      a === 'LTC' ? 'https://blockchair.com/litecoin/transaction/' :
      a === 'DOGE' ? 'https://dogechain.info/tx/' :
      a === 'ZEC' ? 'https://blockchair.com/zcash/transaction/' :
      'https://blockchair.com/search?q=';
    return base + t;
  },
  setCur(c, explicit = true) {
    BB.cur = c; localStorage.setItem('bbCur', c);
    if (explicit) localStorage.setItem('bbCurSet', '1'); // manual choice always wins from now on
    BB.fx.rate = (BB.fx.rates && BB.fx.rates[c]) || 1;
    BB.applyUsd();
    document.dispatchEvent(new CustomEvent('bb:fx'));
  },
  country() { return localStorage.getItem('bbCountry') || (BB.user && (CTRY.find(x => x.n === BB.user.country) || {}).c) || null; },
  // country→currency applies from the SIGNUP selection and the account's saved
  // country at login — never from the header pickers, and never over a manual pick
  setCountry(iso, opts = {}) {
    if (!CTRY.some(x => x.c === iso)) return;
    localStorage.setItem('bbCountry', iso);
    if (!localStorage.getItem('bbCurSet')) {
      const cur = COUNTRY_CUR[iso] || 'USD';
      if (cur !== BB.cur) {
        BB.setCur(cur, false);
        if (opts.toast !== false) BB.toast(`Display currency set to ${CURS[cur].f} ${cur}`, 'success');
      }
    }
    renderHeader(); renderFooter();
  },
  applyLang() {
    document.querySelectorAll('[data-i18n]').forEach(el => { el.textContent = BB.t(el.dataset.i18n); });
    document.querySelectorAll('[data-i18n-html]').forEach(el => { el.innerHTML = BB.t(el.dataset.i18nHtml); });
    document.querySelectorAll('[data-i18n-ph]').forEach(el => { el.placeholder = BB.t(el.dataset.i18nPh); });
  },
  applyUsd() {
    document.querySelectorAll('[data-usd]').forEach(el => {
      const v = parseFloat(el.dataset.usd);
      if (!isNaN(v)) el.textContent = BB.fmtUSD(v);
    });
  },
  fmtPct(p) {
    if (p == null || isNaN(p)) return '—';
    return (p >= 0 ? '+' : '') + p.toFixed(2) + '%';
  },
  fmtTime(ts) {
    const d = new Date(ts);
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) + ', ' +
      d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  },
  timeAgo(ts) {
    const s = Math.floor((Date.now() - ts) / 1000);
    if (s < 60) return 'just now';
    if (s < 3600) return Math.floor(s / 60) + 'm ago';
    if (s < 86400) return Math.floor(s / 3600) + 'h ago';
    return Math.floor(s / 86400) + 'd ago';
  },
  chgClass(p) { return p >= 0 ? 'up' : 'down'; },
  chgIcon(p) { return p >= 0 ? '▲' : '▼'; },

  // ---- "Continue with Google" (Google Identity Services) ----
  // Google's own script renders their official button; we never draw a fake one.
  // The script is only requested when an OAuth Client ID has been saved in
  // admin — an unconfigured site makes zero calls to Google — and the button is
  // guest-only, so a signed-in visitor never sees it.
  // Only the Client ID is involved: the browser hands us a signed ID token,
  // which the server verifies. There is no client secret anywhere.
  google: {
    loading: false,
    clientId() { return String((BB.settings && BB.settings.googleClientId) || '').trim(); },
    mount(hostId, zoneId) {
      const host = document.getElementById(hostId);
      if (!host) return;
      const zone = document.getElementById(zoneId) || host.closest('.auth-social') || host;
      if (!BB.google.clientId() || BB.user) { zone.hidden = true; return; }
      zone.hidden = false;
      const boot = () => {
        try {
          if (!(window.google && google.accounts && google.accounts.id)) { zone.hidden = true; return; }
          google.accounts.id.initialize({
            client_id: BB.google.clientId(),
            ux_mode: 'popup',
            auto_select: false,
            cancel_on_tap_outside: true,
            context: 'signin',
            callback: BB.google.onCredential
          });
          const w = Math.max(240, Math.min(400, (zone.clientWidth || 340) - 2));
          google.accounts.id.renderButton(host, {
            type: 'standard', theme: 'outline', size: 'large', text: 'continue_with',
            shape: 'rectangular', logo_alignment: 'left', width: w
          });
        } catch (e) { zone.hidden = true; }
      };
      if (window.google && window.google.accounts && window.google.accounts.id) return boot();
      if (BB.google.loading) return;
      BB.google.loading = true;
      const sc = document.createElement('script');
      sc.src = 'https://accounts.google.com/gsi/client';
      sc.async = true; sc.defer = true;
      sc.onload = () => { BB.google.loading = false; boot(); };
      sc.onerror = () => { BB.google.loading = false; zone.hidden = true; };
      document.head.appendChild(sc);
    },
    async onCredential(resp) {
      const credential = resp && resp.credential;
      if (!credential) return;
      const r = await BB.api('/api/auth/google', { method: 'POST', body: { credential, remember: true } });
      if (r.totpRequired) {
        // the account also uses an authenticator app: let the page finish the
        // second step (login.html shows its own 2FA panel)
        document.dispatchEvent(new CustomEvent('bb:google-2fa', { detail: r }));
        return;
      }
      if (!r.ok) {
        BB.toast(r.error || 'Google sign-in could not be completed. Please try again.', 'error');
        return;
      }
      BB.toast('Signed in with Google. Welcome back!', 'success');
      const next = new URLSearchParams(location.search).get('next') || '/dashboard';
      setTimeout(() => { location.href = next; }, 300);
    }
  },


  async api(path, opts = {}) {
    const res = await fetch(path, Object.assign({
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin'
    }, opts, { body: opts.body ? JSON.stringify(opts.body) : undefined }));
    let data = {};
    try { data = await res.json(); } catch (e) {}
    if (res.status === 401 && !opts.silent) {
      const here = location.pathname + location.search;
      if (!/\/(login|signup|forgot-password|reset-password)/.test(here)) {
        location.href = '/login?next=' + encodeURIComponent(here);
      }
    }
    data._status = res.status;
    return data;
  },

  toast(msg, type = '') {
    let wrap = $('.toast-wrap');
    if (!wrap) { wrap = document.createElement('div'); wrap.className = 'toast-wrap'; document.body.appendChild(wrap); }
    const t = document.createElement('div');
    t.className = 'toast ' + type;
    t.textContent = msg;
    wrap.appendChild(t);
    setTimeout(() => { t.classList.add('hide'); setTimeout(() => t.remove(), 320); }, 4200);
  },

  modal(title, bodyHTML, footHTML) {
    const bd = document.createElement('div');
    bd.className = 'modal-backdrop open';
    bd.innerHTML = `<div class="modal"><div class="modal-head"><h3>${title}</h3>
      <button class="modal-close" aria-label="Close">&times;</button></div>
      <div class="modal-body">${bodyHTML}${footHTML || ''}</div></div>`;
    document.body.appendChild(bd);
    bd.addEventListener('click', e => { if (e.target === bd || e.target.classList.contains('modal-close')) bd.remove(); });
    // --- always land in front of the user: lock the page behind, settle any
    // scroll inertia (fixed layers lag on mobile after a mid-scroll tap) and
    // keep the dialog glued to the visual viewport while toolbars move.
    const dlg = bd.querySelector('.modal');
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    if (window.scrollY || window.scrollX) window.scrollTo(window.scrollX, window.scrollY);
    const keepInView = () => {
      if (!bd.isConnected || !dlg) return;
      const vv = window.visualViewport;
      const vh = vv ? vv.height : window.innerHeight;
      dlg.style.maxHeight = Math.max(220, vh - 32) + 'px';
    };
    keepInView();
    const onKey = e => { if (e.key === 'Escape') bd.remove(); };
    const onVV = () => keepInView();
    document.addEventListener('keydown', onKey);
    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', onVV);
      window.visualViewport.addEventListener('scroll', onVV);
    }
    new MutationObserver((m, obs) => {
      if (!bd.isConnected) {
        document.body.style.overflow = prevOverflow;
        document.removeEventListener('keydown', onKey);
        if (window.visualViewport) {
          window.visualViewport.removeEventListener('resize', onVV);
          window.visualViewport.removeEventListener('scroll', onVV);
        }
        obs.disconnect();
      }
    }).observe(document.body, { childList: true });
    return bd;
  },

  /** Turn a native <select> into a styled Bullhorn dropdown (keeps the select
      as the source of truth: same id, same value, same change events). */
  enhanceSelect(sel) {
    if (!sel || sel.dataset.bbEnhanced) return;
    sel.dataset.bbEnhanced = '1';
    const wrap = document.createElement('div');
    wrap.className = 'bb-sel';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'bb-sel-btn';
    btn.setAttribute('aria-haspopup', 'listbox');
    btn.setAttribute('aria-expanded', 'false');
    btn.innerHTML = '<span class="bb-sel-label"></span><i class="fas fa-chevron-down" aria-hidden="true"></i>';
    const list = document.createElement('ul');
    list.className = 'bb-sel-list';
    list.hidden = true;
    list.setAttribute('role', 'listbox');
    const opts = () => [...sel.options].map(o => ({ v: o.value, t: o.textContent.trim() }));
    const paint = () => {
      const cur = opts().find(o => o.v === sel.value) || opts()[0];
      btn.querySelector('.bb-sel-label').textContent = cur ? cur.t : '';
      list.innerHTML = opts().map(o => `<li role="option" tabindex="-1" data-v="${BB.esc(o.v)}" aria-selected="${o.v === sel.value}"><span>${BB.esc(o.t)}</span><i class="fas fa-check" aria-hidden="true"></i></li>`).join('');
    };
    const close = () => { list.hidden = true; btn.setAttribute('aria-expanded', 'false'); wrap.classList.remove('open'); };
    const open = () => { paint(); list.hidden = false; btn.setAttribute('aria-expanded', 'true'); wrap.classList.add('open'); };
    btn.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); list.hidden ? open() : close(); });
    list.addEventListener('click', e => {
      const li = e.target.closest('li[data-v]'); if (!li) return;
      sel.value = li.dataset.v;
      sel.dispatchEvent(new Event('change', { bubbles: true }));
      paint(); close(); btn.focus();
    });
    document.addEventListener('click', e => { if (!wrap.contains(e.target)) close(); });
    wrap.addEventListener('keydown', e => {
      if (e.key === 'Escape') { close(); btn.focus(); return; }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (list.hidden) return open();
        const items = [...list.querySelectorAll('li')];
        const idx = items.indexOf(document.activeElement);
        const nxt = items[(idx + (e.key === 'ArrowDown' ? 1 : items.length - 1) + items.length) % items.length];
        if (nxt) nxt.focus();
      }
      if (e.key === 'Enter' && !list.hidden && document.activeElement && document.activeElement.dataset && document.activeElement.dataset.v != null) {
        document.activeElement.click();
      }
    });
    sel.classList.add('bb-sel-native');
    const host = sel.closest('.mkt-cat-pick') || sel.parentNode;
    host.appendChild(wrap);
    sel.addEventListener('change', paint);
    sel._bbPaint = paint;
    paint();
  },
  syncSel(sel) {
    if (sel && sel._bbPaint) sel._bbPaint();
  },

  esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  },

  sparkline(points, w = 108, h = 34) {
    if (!points || points.length < 2) return `<svg class="spark" width="${w}" height="${h}"></svg>`;
    const min = Math.min(...points), max = Math.max(...points), span = (max - min) || 1;
    const up = points[points.length - 1] >= points[0];
    const color = up ? '#1ba94b' : '#e0324b';
    const stepX = w / (points.length - 1);
    const pts = points.map((p, i) => `${(i * stepX).toFixed(1)},${(h - 3 - ((p - min) / span) * (h - 6)).toFixed(1)}`).join(' ');
    const area = `0,${h} ${pts} ${w},${h}`;
    const gid = 'g' + Math.random().toString(36).slice(2, 8);
    return `<svg class="spark" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
      <defs><linearGradient id="${gid}" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="${color}" stop-opacity=".32"/><stop offset="1" stop-color="${color}" stop-opacity="0"/>
      </linearGradient></defs>
      <polygon points="${area}" fill="url(#${gid})"/>
      <polyline points="${pts}" fill="none" stroke="${color}" stroke-width="1.7" stroke-linejoin="round"/>
    </svg>`;
  },

  // loading-skeleton builders
  skelRows(n = 6, cols = 5) {
    let h = '';
    for (let i = 0; i < n; i++) {
      h += '<tr>' + Array.from({ length: cols }, (_, c) =>
        `<td><span class="skeleton" style="width:${45 + ((i * 17 + c * 29) % 50)}%"></span></td>`).join('') + '</tr>';
    }
    return h;
  },
  skelQuotes(n = 4) {
    let h = '';
    for (let i = 0; i < n; i++) h += `<div style="display:flex;gap:10px;align-items:center;padding:9px 0">
      <span class="skeleton" style="width:26px;height:26px;border-radius:50%"></span>
      <span style="flex:1"><span class="skeleton" style="width:68%;height:12px"></span>
      <span class="skeleton" style="width:44%;height:10px;margin-top:6px"></span></span>
      <span class="skeleton" style="width:56px;height:14px"></span></div>`;
    return h;
  },
  skelCards(n = 3, h = 96) {
    return Array.from({ length: n }, () =>
      `<div class="card"><span class="skeleton" style="width:100%;height:${h}px"></span></div>`).join('');
  },
  // Open the site's live chat: official Smartsupp when configured, built-in branded widget otherwise.
  openChat() {
    if (BB.settings.smartsuppKey && (Chat.externalPending || Chat.externalReady)) { Chat.openExternal(); return; }
    Chat.activateBuiltIn();
    Chat.toggle(true);
  },

  // ---------------- countries ----------------
  // One ISO-3166 list (assets/js/countries.js) shared by signup, KYC and the
  // admin filters so a country is never spelled three different ways.
  countries: () => (window.BB_COUNTRIES || []),
  countryCode(input) {
    const v = String(input || '').trim();
    if (!v) return '';
    const list = window.BB_COUNTRIES || [];
    const up = v.toUpperCase();
    const byCode = list.find(c => c.code === up);
    if (byCode) return byCode.code;
    const byName = list.find(c => c.name.toLowerCase() === v.toLowerCase());
    return byName ? byName.code : up.slice(0, 2);
  },
  countryName(input) {
    if (!input) return 'Unknown';
    const code = BB.countryCode(input);
    const hit = (window.BB_COUNTRIES || []).find(c => c.code === code);
    return hit ? hit.name : String(input);
  },
  // flat, alphabetical options — optgroups were unreliable when the markup is
  // generated as a string and injected into a <select>
  countryOptions(selected) {
    const sel = BB.countryCode(selected);
    return BB.countries().slice().sort((a, b) => a.name.localeCompare(b.name))
      .map(c => `<option value="${c.code}"${c.code === sel ? ' selected' : ''}>${BB.esc(c.name)}</option>`)
      .join('');
  },
  // ISO badge used instead of flag emoji, which render inconsistently by OS
  countryBadge(input, size = 30) {
    const code = BB.countryCode(input) || '??';
    let h = 0; for (const ch of code) h = (h * 31 + ch.charCodeAt(0)) % 360;
    const bg = `hsl(${h},46%,93%)`, fg = `hsl(${h},52%,30%)`, bd = `hsl(${h},45%,80%)`;
    return `<span class="c-badge" style="width:${size}px;height:${size}px;background:${bg};color:${fg};border-color:${bd}">${BB.esc(code)}</span>`;
  },

  assetIcon(a, size = 30) {
    if (a.logo) return `<img class="a-logo" src="${a.logo}" alt="${BB.esc(a.symbol)}" loading="lazy" style="width:${size}px;height:${size}px">`;
    // Commodities and indices have no logo artwork. These used to be emoji
    // (🥇 🛢️ 📈 …) which rendered differently on every OS and looked out of place
    // next to the real coin/stock logos — they now use a drawn SVG icon set.
    const spec = ASSET_GLYPH[a.icon] || ASSET_GLYPH.__default;
    const dim = `style="width:${size}px;height:${size}px;background:${spec.tone}22;color:${spec.tone}"`;
    return `<span class="a-icon a-icon-svg" ${dim}>${svgGlyph(spec.glyph)}</span>`;
  }
};

// ---------- spatial polish ----------
// Two very small effects that make the UI feel three-dimensional without
// changing the design: a pointer-following sheen on card faces, and a gentle
// parallax on the page-hero watermark. Both are opt-in by capability and are
// switched off for touch, reduced-motion and low-power devices.
(function spatialUI() {
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  if (reduce.matches) return;
  const fine = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  const conn = navigator.connection || {};
  if (conn.saveData || /2g/.test(conn.effectiveType || '')) return;

  // --- card sheen ---
  if (fine) {
    const SEL = '.card-hover, .qa, .stat-c, .kyc-kpi, .asset-row, .pulse-stat';
    let raf = 0, last = null;
    document.addEventListener('pointerover', e => {
      const el = e.target.closest && e.target.closest(SEL);
      if (!el) return;
      el.classList.add('has-sheen');
      last = el;
    }, { passive: true });
    document.addEventListener('pointermove', e => {
      if (!last) return;
      const el = last;
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        const r = el.getBoundingClientRect();
        el.style.setProperty('--sx', ((e.clientX - r.left) / r.width * 100).toFixed(1) + '%');
        el.style.setProperty('--sy', ((e.clientY - r.top) / r.height * 100).toFixed(1) + '%');
      });
    }, { passive: true });
    document.addEventListener('pointerout', e => {
      if (last && e.target === last) { last = null; }
    }, { passive: true });
  }

  // --- hero watermark parallax ---
  const hero = document.querySelector('.page-hero');
  if (hero && fine) {
    let pending = false, tx = 0, ty = 0;
    window.addEventListener('pointermove', e => {
      if (pending) return;
      pending = true;
      requestAnimationFrame(() => {
        pending = false;
        const cx = (e.clientX / window.innerWidth - .5) * 2;
        const cy = (e.clientY / window.innerHeight - .5) * 2;
        tx = (-cx * 10).toFixed(1) + 'px';
        ty = (-cy * 8).toFixed(1) + 'px';
        hero.style.setProperty('--px', tx);
        hero.style.setProperty('--py', ty);
      });
    }, { passive: true });
  }
})();

// ---------- instant-feeling navigation ----------
// Warm the next page while the pointer is already on the link. Cheap (one
// prefetch per URL, skipped on slow connections and save-data) and it removes
// most of the wait when clicking through the site.
(function prefetchOnIntent() {
  if (!('requestIdleCallback' in window)) return;
  const conn = navigator.connection || {};
  if (conn.saveData || /2g/.test(conn.effectiveType || '')) return;
  const seen = new Set();
  const warm = href => {
    if (!href || seen.has(href) || seen.size > 24) return;
    seen.add(href);
    const l = document.createElement('link');
    l.rel = 'prefetch'; l.href = href; l.as = 'document';
    document.head.appendChild(l);
  };
  document.addEventListener('pointerover', e => {
    const a = e.target.closest && e.target.closest('a[href]');
    if (!a) return;
    const url = new URL(a.href, location.href);
    if (url.origin !== location.origin) return;
    if (/\.(pdf|zip|png|jpe?g|webp|csv)$/i.test(url.pathname)) return;
    if (url.pathname === location.pathname) return;
    requestIdleCallback(() => warm(url.pathname + url.search), { timeout: 1200 });
  }, { passive: true });
})();

// graceful fallback when an asset logo file is missing (newly added coins/stocks):
// swap the broken <img> for a deterministic colored letter avatar
window.addEventListener('error', e => {
  const t = e.target;
  if (!t || t.tagName !== 'IMG' || !t.classList || !t.classList.contains('a-logo') || t.dataset.fbk) return;
  t.dataset.fbk = '1';
  const sym = (t.alt || '?').toUpperCase();
  const d = document.createElement('div');
  d.className = 'a-icon';
  d.textContent = sym.slice(0, 4);
  d.style.width = t.style.width || '30px';
  d.style.height = t.style.height || '30px';
  let h = 0; for (const ch of sym) h = (h * 31 + ch.charCodeAt(0)) % 360;
  d.style.background = `hsl(${h},42%,90%)`;
  d.style.borderColor = `hsl(${h},42%,72%)`;
  d.style.color = `hsl(${h},55%,28%)`;
  d.style.fontWeight = '700';
  if (sym.length > 2) d.style.fontSize = '10px';
  t.replaceWith(d);
}, true);

// ---------- page transitions & progress bar ----------
const Motion = {
  bar: null, reduced: false,
  init() {
    this.reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (this.reduced) return;
    this.bar = document.createElement('div');
    this.bar.id = 'bbBar';
    document.body.appendChild(this.bar);
    this.start();
    if (document.readyState === 'complete') this.end();
    else addEventListener('load', () => this.end());
    // smooth exit on internal navigation
    document.addEventListener('click', e => {
      const a = e.target.closest ? e.target.closest('a[href]') : null;
      if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      if ((a.target && a.target !== '_self') || a.hasAttribute('download') || a.dataset.instant !== undefined) return;
      const href = a.getAttribute('href') || '';
      if (!href || href.charAt(0) === '#' || /^(mailto:|tel:|javascript:|blob:|data:)/i.test(href)) return;
      let url; try { url = new URL(a.href, location.href); } catch (err) { return; }
      if (url.origin !== location.origin) return;
      if (url.pathname === location.pathname && url.search === location.search && url.hash) return;
      e.preventDefault();
      this.start();
      // Native cross-document view transitions handle the animation themselves —
      // let the browser navigate normally and it will crossfade the two pages.
      if (document.startViewTransition && !this.reduced) {
        try { document.startViewTransition(() => { location.href = a.href; }); return; } catch (err) { /* fall through */ }
      }
      document.body.classList.add('page-exit');
      setTimeout(() => { location.href = a.href; }, 170);
    });
    // bfcache restore (browser Back button)
    addEventListener('pageshow', ev => {
      if (ev.persisted) {
        document.body.classList.remove('page-exit');
        this.end();
      }
    });
  },
  start() {
    if (!this.bar) return;
    this.bar.classList.remove('done');
    this.bar.classList.add('on');
    this.bar.style.width = '14%';
    requestAnimationFrame(() => { if (this.bar) this.bar.style.width = '72%'; });
  },
  end() {
    if (!this.bar) return;
    this.bar.style.width = '100%';
    this.bar.classList.add('done');
    setTimeout(() => { if (!this.bar) return; this.bar.classList.remove('on', 'done'); this.bar.style.width = '0'; }, 400);
  }
};

// ---------- header / footer ----------
// ---------- i18n: languages (flag-matched) & display currencies ----------
const LANGS = [
  { c: 'en', f: '🇬🇧', n: 'English' },
  { c: 'es', f: '🇪🇸', n: 'Español' },
  { c: 'fr', f: '🇫🇷', n: 'Français' },
  { c: 'pt', f: '🇵🇹', n: 'Português' },
  { c: 'de', f: '🇩🇪', n: 'Deutsch' },
  { c: 'zh', f: '🇨🇳', n: '中文' },
  { c: 'hi', f: '🇮🇳', n: 'हिन्दी' }
];
const CURS = {
  USD: { f: '🇺🇸', n: 'US Dollar', s: '$', d: 2 },
  EUR: { f: '🇪🇺', n: 'Euro', s: '€', d: 2 },
  GBP: { f: '🇬🇧', n: 'British Pound', s: '£', d: 2 },
  CAD: { f: '🇨🇦', n: 'Canadian Dollar', s: 'C$', d: 2 },
  AUD: { f: '🇦🇺', n: 'Australian Dollar', s: 'A$', d: 2 },
  JPY: { f: '🇯🇵', n: 'Japanese Yen', s: '¥', d: 0 },
  CNY: { f: '🇨🇳', n: 'Chinese Yuan', s: 'CN¥', d: 2 },
  INR: { f: '🇮🇳', n: 'Indian Rupee', s: '₹', d: 0 },
  NGN: { f: '🇳🇬', n: 'Nigerian Naira', s: '₦', d: 0 },
  ZAR: { f: '🇿🇦', n: 'South African Rand', s: 'R', d: 2 },
  BRL: { f: '🇧🇷', n: 'Brazilian Real', s: 'R$', d: 2 },
  MXN: { f: '🇲🇽', n: 'Mexican Peso', s: 'Mex$', d: 2 },
  AED: { f: '🇦🇪', n: 'UAE Dirham', s: 'AED ', d: 2 },
  SAR: { f: '🇸🇦', n: 'Saudi Riyal', s: 'SAR ', d: 2 },
  TRY: { f: '🇹🇷', n: 'Turkish Lira', s: '₺', d: 2 },
  CHF: { f: '🇨🇭', n: 'Swiss Franc', s: 'CHF ', d: 2 },
  KES: { f: '🇰🇪', n: 'Kenyan Shilling', s: 'KSh ', d: 0 },
  GHS: { f: '🇬🇭', n: 'Ghanaian Cedi', s: 'GH₵ ', d: 2 },
  PHP: { f: '🇵🇭', n: 'Philippine Peso', s: '₱', d: 2 }
};

// ---------- countries (name + ISO code; flag emoji derived from the code) ----------
const CTRY = [
  { n: 'Afghanistan', c: 'AF' }, { n: 'Albania', c: 'AL' }, { n: 'Algeria', c: 'DZ' }, { n: 'Andorra', c: 'AD' },
  { n: 'Angola', c: 'AO' }, { n: 'Antigua and Barbuda', c: 'AG' }, { n: 'Argentina', c: 'AR' }, { n: 'Armenia', c: 'AM' },
  { n: 'Australia', c: 'AU' }, { n: 'Austria', c: 'AT' }, { n: 'Azerbaijan', c: 'AZ' }, { n: 'Bahamas', c: 'BS' },
  { n: 'Bahrain', c: 'BH' }, { n: 'Bangladesh', c: 'BD' }, { n: 'Barbados', c: 'BB' }, { n: 'Belarus', c: 'BY' },
  { n: 'Belgium', c: 'BE' }, { n: 'Belize', c: 'BZ' }, { n: 'Benin', c: 'BJ' }, { n: 'Bhutan', c: 'BT' },
  { n: 'Bolivia', c: 'BO' }, { n: 'Bosnia and Herzegovina', c: 'BA' }, { n: 'Botswana', c: 'BW' }, { n: 'Brazil', c: 'BR' },
  { n: 'Brunei', c: 'BN' }, { n: 'Bulgaria', c: 'BG' }, { n: 'Burkina Faso', c: 'BF' }, { n: 'Burundi', c: 'BI' },
  { n: 'Cabo Verde', c: 'CV' }, { n: 'Cambodia', c: 'KH' }, { n: 'Cameroon', c: 'CM' }, { n: 'Canada', c: 'CA' },
  { n: 'Central African Republic', c: 'CF' }, { n: 'Chad', c: 'TD' }, { n: 'Chile', c: 'CL' }, { n: 'China', c: 'CN' },
  { n: 'Colombia', c: 'CO' }, { n: 'Comoros', c: 'KM' }, { n: 'Congo (Brazzaville)', c: 'CG' },
  { n: 'Congo (Democratic Republic of the)', c: 'CD' }, { n: 'Costa Rica', c: 'CR' }, { n: "Côte d'Ivoire", c: 'CI' },
  { n: 'Croatia', c: 'HR' }, { n: 'Cuba', c: 'CU' }, { n: 'Cyprus', c: 'CY' }, { n: 'Czech Republic (Czechia)', c: 'CZ' },
  { n: 'Denmark', c: 'DK' }, { n: 'Djibouti', c: 'DJ' }, { n: 'Dominica', c: 'DM' }, { n: 'Dominican Republic', c: 'DO' },
  { n: 'Ecuador', c: 'EC' }, { n: 'Egypt', c: 'EG' }, { n: 'El Salvador', c: 'SV' }, { n: 'Equatorial Guinea', c: 'GQ' },
  { n: 'Eritrea', c: 'ER' }, { n: 'Estonia', c: 'EE' }, { n: 'Eswatini', c: 'SZ' }, { n: 'Ethiopia', c: 'ET' },
  { n: 'Fiji', c: 'FJ' }, { n: 'Finland', c: 'FI' }, { n: 'France', c: 'FR' }, { n: 'Gabon', c: 'GA' },
  { n: 'Gambia', c: 'GM' }, { n: 'Georgia', c: 'GE' }, { n: 'Germany', c: 'DE' }, { n: 'Ghana', c: 'GH' },
  { n: 'Greece', c: 'GR' }, { n: 'Grenada', c: 'GD' }, { n: 'Guatemala', c: 'GT' }, { n: 'Guinea', c: 'GN' },
  { n: 'Guinea-Bissau', c: 'GW' }, { n: 'Guyana', c: 'GY' }, { n: 'Haiti', c: 'HT' }, { n: 'Honduras', c: 'HN' },
  { n: 'Hungary', c: 'HU' }, { n: 'Iceland', c: 'IS' }, { n: 'India', c: 'IN' }, { n: 'Indonesia', c: 'ID' },
  { n: 'Iran', c: 'IR' }, { n: 'Iraq', c: 'IQ' }, { n: 'Ireland', c: 'IE' }, { n: 'Israel', c: 'IL' },
  { n: 'Italy', c: 'IT' }, { n: 'Jamaica', c: 'JM' }, { n: 'Japan', c: 'JP' }, { n: 'Jordan', c: 'JO' },
  { n: 'Kazakhstan', c: 'KZ' }, { n: 'Kenya', c: 'KE' }, { n: 'Kiribati', c: 'KI' }, { n: 'Kuwait', c: 'KW' },
  { n: 'Kyrgyzstan', c: 'KG' }, { n: 'Laos', c: 'LA' }, { n: 'Latvia', c: 'LV' }, { n: 'Lebanon', c: 'LB' },
  { n: 'Lesotho', c: 'LS' }, { n: 'Liberia', c: 'LR' }, { n: 'Libya', c: 'LY' }, { n: 'Liechtenstein', c: 'LI' },
  { n: 'Lithuania', c: 'LT' }, { n: 'Luxembourg', c: 'LU' }, { n: 'Madagascar', c: 'MG' }, { n: 'Malawi', c: 'MW' },
  { n: 'Malaysia', c: 'MY' }, { n: 'Maldives', c: 'MV' }, { n: 'Mali', c: 'ML' }, { n: 'Malta', c: 'MT' },
  { n: 'Marshall Islands', c: 'MH' }, { n: 'Mauritania', c: 'MR' }, { n: 'Mauritius', c: 'MU' }, { n: 'Mexico', c: 'MX' },
  { n: 'Micronesia', c: 'FM' }, { n: 'Moldova', c: 'MD' }, { n: 'Monaco', c: 'MC' }, { n: 'Mongolia', c: 'MN' },
  { n: 'Montenegro', c: 'ME' }, { n: 'Morocco', c: 'MA' }, { n: 'Mozambique', c: 'MZ' }, { n: 'Myanmar (Burma)', c: 'MM' },
  { n: 'Namibia', c: 'NA' }, { n: 'Nauru', c: 'NR' }, { n: 'Nepal', c: 'NP' }, { n: 'Netherlands', c: 'NL' },
  { n: 'New Zealand', c: 'NZ' }, { n: 'Nicaragua', c: 'NI' }, { n: 'Niger', c: 'NE' }, { n: 'Nigeria', c: 'NG' },
  { n: 'North Korea', c: 'KP' }, { n: 'North Macedonia', c: 'MK' }, { n: 'Norway', c: 'NO' }, { n: 'Oman', c: 'OM' },
  { n: 'Pakistan', c: 'PK' }, { n: 'Palau', c: 'PW' }, { n: 'Palestine', c: 'PS' }, { n: 'Panama', c: 'PA' },
  { n: 'Papua New Guinea', c: 'PG' }, { n: 'Paraguay', c: 'PY' }, { n: 'Peru', c: 'PE' }, { n: 'Philippines', c: 'PH' },
  { n: 'Poland', c: 'PL' }, { n: 'Portugal', c: 'PT' }, { n: 'Qatar', c: 'QA' }, { n: 'Romania', c: 'RO' },
  { n: 'Russia', c: 'RU' }, { n: 'Rwanda', c: 'RW' }, { n: 'Saint Kitts and Nevis', c: 'KN' }, { n: 'Saint Lucia', c: 'LC' },
  { n: 'Saint Vincent and the Grenadines', c: 'VC' }, { n: 'Samoa', c: 'WS' }, { n: 'San Marino', c: 'SM' },
  { n: 'Sao Tome and Principe', c: 'ST' }, { n: 'Saudi Arabia', c: 'SA' }, { n: 'Senegal', c: 'SN' },
  { n: 'Serbia', c: 'RS' }, { n: 'Seychelles', c: 'SC' }, { n: 'Sierra Leone', c: 'SL' }, { n: 'Singapore', c: 'SG' },
  { n: 'Slovakia', c: 'SK' }, { n: 'Slovenia', c: 'SI' }, { n: 'Solomon Islands', c: 'SB' }, { n: 'Somalia', c: 'SO' },
  { n: 'South Africa', c: 'ZA' }, { n: 'South Korea', c: 'KR' }, { n: 'South Sudan', c: 'SS' }, { n: 'Spain', c: 'ES' },
  { n: 'Sri Lanka', c: 'LK' }, { n: 'Sudan', c: 'SD' }, { n: 'Suriname', c: 'SR' }, { n: 'Sweden', c: 'SE' },
  { n: 'Switzerland', c: 'CH' }, { n: 'Syria', c: 'SY' }, { n: 'Taiwan', c: 'TW' }, { n: 'Tajikistan', c: 'TJ' },
  { n: 'Tanzania', c: 'TZ' }, { n: 'Thailand', c: 'TH' }, { n: 'Timor-Leste', c: 'TL' }, { n: 'Togo', c: 'TG' },
  { n: 'Tonga', c: 'TO' }, { n: 'Trinidad and Tobago', c: 'TT' }, { n: 'Tunisia', c: 'TN' },
  { n: 'Turkey (Türkiye)', c: 'TR' }, { n: 'Turkmenistan', c: 'TM' }, { n: 'Tuvalu', c: 'TV' }, { n: 'Uganda', c: 'UG' },
  { n: 'Ukraine', c: 'UA' }, { n: 'United Arab Emirates', c: 'AE' }, { n: 'United Kingdom', c: 'GB' },
  { n: 'United States', c: 'US' }, { n: 'Uruguay', c: 'UY' }, { n: 'Uzbekistan', c: 'UZ' }, { n: 'Vanuatu', c: 'VU' },
  { n: 'Vatican City (Holy See)', c: 'VA' }, { n: 'Venezuela', c: 'VE' }, { n: 'Vietnam', c: 'VN' },
  { n: 'Yemen', c: 'YE' }, { n: 'Zambia', c: 'ZM' }, { n: 'Zimbabwe', c: 'ZW' }
];
const flagOf = c => c && /^[A-Z]{2}$/.test(c)
  ? String.fromCodePoint(...[...c].map(ch => 0x1F1E6 + ch.charCodeAt(0) - 65)) : '<i class="fas fa-flag"></i>';
// country → display currency (the master mapping; unsupported currencies fall back to USD)
const COUNTRY_CUR = {
  NG: 'NGN', US: 'USD', GB: 'GBP', CA: 'CAD', AU: 'AUD', JP: 'JPY', CN: 'CNY', IN: 'INR',
  ZA: 'ZAR', BR: 'BRL', MX: 'MXN', AE: 'AED', SA: 'SAR', TR: 'TRY', CH: 'CHF', KE: 'KES',
  GH: 'GHS', PH: 'PHP',
  FR: 'EUR', DE: 'EUR', ES: 'EUR', IT: 'EUR', PT: 'EUR', NL: 'EUR', BE: 'EUR', AT: 'EUR',
  IE: 'EUR', GR: 'EUR', FI: 'EUR', SK: 'EUR', SI: 'EUR', LU: 'EUR', MT: 'EUR', CY: 'EUR',
  EE: 'EUR', LV: 'EUR', LT: 'EUR', HR: 'EUR',
  AD: 'EUR', MC: 'EUR', SM: 'EUR', VA: 'EUR', ME: 'EUR',
  BJ: 'EUR', BF: 'EUR', CV: 'EUR', CM: 'EUR', CF: 'EUR', TD: 'EUR', KM: 'EUR', CG: 'EUR',
  GA: 'EUR', GQ: 'EUR', GN: 'EUR', ML: 'EUR', NE: 'EUR', SN: 'EUR', TG: 'EUR',
  MA: 'EUR', DZ: 'EUR', TN: 'EUR',
  LS: 'ZAR', SZ: 'ZAR', NA: 'ZAR',
  BT: 'INR', NP: 'INR',
  KI: 'AUD', NR: 'AUD', TV: 'AUD', PG: 'AUD',
  SO: 'KES', SS: 'KES',
  EC: 'USD', SV: 'USD', PA: 'USD', ZW: 'USD', TL: 'USD', FM: 'USD', MH: 'USD', PW: 'USD',
  LI: 'CHF'
};

const I18N = {
  en: {
    'nav.markets': 'Markets', 'nav.sessions': 'Sessions', 'nav.trading': 'Trading', 'nav.bots': 'Trading Bots', 'nav.community': 'Community', 'nav.guide': 'Guide',
    'nav.products': 'Products', 'nav.mentorship': 'Mentorship', 'nav.faq': 'FAQ', 'nav.contact': 'Contact', 'nav.cmf': 'CMF Engine', 'nav.scams': 'Fraud Alert',
    'nav.more': 'More',
    'nav.terminal': 'Terminal',
    'nav.academy': 'Academy',
    'nav.library': 'Library',
    'nav.dashboard': 'Dashboard',
    'nav.funding': 'Funding',
    'nav.kyc': 'Verification',
    'nav.legal': 'Legal',
    'navg.trade': 'Trade',
    'navg.learn': 'Learn',
    'navg.account': 'Account',
    'navg.help': 'Support',
    'nav.footNote': 'Live prices · free $10,000 demo',
    'nav.footCta': 'Start free',
    'hdr.login': 'Log In', 'hdr.signup': 'Sign Up Free', 'hdr.logout': 'Log Out', 'hdr.dashboard': 'Dashboard',
    'hdr.funding': 'Funding', 'hdr.kyc': 'KYC Verification', 'hdr.tradenow': 'Trade Now', 'hdr.notify': 'Notifications',
    'hdr.tagline': 'Grab the Bull by the Horns',
    'ftr.platform': 'Platform', 'ftr.products': 'Products', 'ftr.liveMarkets': 'Live Markets', 'ftr.terminal': 'Trading Terminal',
    'ftr.bots': 'Trading Bots', 'ftr.dashboard': 'Dashboard', 'ftr.funding': 'Funding', 'ftr.community': 'Community',
    'ftr.join': 'Get started', 'ftr.signup': 'Sign Up Free', 'ftr.followUs': 'Follow us', 'ftr.createAccount': 'Create Account', 'ftr.login': 'Log In', 'ftr.install': 'Install App', 'ftr.notify': 'Notifications',
    'ftr.store': 'Store', 'ftr.mentorship': 'Elite Mentorship', 'ftr.cmf': 'CMF Engine', 'ftr.faq': 'FAQ',
    'ftr.contact': 'Contact', 'ftr.fraudAlert': 'Fraud Alert', 'ftr.fraudText': 'We NEVER DM first or ask for crypto. Verify official accounts on our',
    'ftr.fraudLink': 'Fraud Alert page', 'ftr.blurb': 'Premier crypto education & trading platform. Structure over hype — build disciplined investing skills for every market cycle.',
    'ftr.risk': 'Trading involves risk. Nothing here is financial advice.',
    'hero.h1': 'Grab the Bull by the <span class=\"gold\">HORNS</span> ', 'hero.lead': 'Master crypto with a simple, proven system — then put it to work. Learn, trade crypto, stocks, indices and real-world assets from one account, with live prices and a free $10,000 demo.',
    'hero.ctaStart': 'Start Free — Get $10,000 Demo', 'hero.ctaExplore': 'Explore the Terminal',
    'hero.stat1': 'TikTok Community', 'hero.stat2': 'Power of Publish Family', 'hero.stat3': 'Live-Tracked Assets', 'hero.stat4': 'Markets & Support',
    'auth.welcomeBack': 'Welcome Back', 'auth.signupTitle': 'Join the Blockchain Bullhorn',
    'pwa.installTitle': 'Get the Blockchain Bullhorn app', 'pwa.installSub': 'Fast, full-screen, works offline', 'pwa.installGo': 'Install',
    'globe.note': 'Prices display in the currency you select — accounts and trading are held in USD.'
  },
  es: {
    'nav.markets': 'Mercados', 'nav.sessions': 'Sesiones', 'nav.trading': 'Trading', 'nav.bots': 'Bots de Trading', 'nav.community': 'Comunidad',
    'nav.products': 'Productos', 'nav.mentorship': 'Mentoría', 'nav.faq': 'Preguntas frecuentes', 'nav.contact': 'Contacto', 'nav.cmf': 'Motor CMF', 'nav.scams': 'Alerta de fraude',
    'nav.more': 'Más',
    'nav.guide': 'Guía',
    'nav.terminal': 'Terminal',
    'nav.academy': 'Academia',
    'nav.library': 'Biblioteca',
    'nav.dashboard': 'Panel',
    'nav.funding': 'Fondos',
    'nav.kyc': 'Verificación',
    'nav.legal': 'Legal',
    'navg.trade': 'Trading',
    'navg.learn': 'Aprender',
    'navg.account': 'Cuenta',
    'navg.help': 'Ayuda',
    'nav.footNote': 'Precios en vivo · demo gratis de $10,000',
    'nav.footCta': 'Empieza gratis',
    'hdr.login': 'Iniciar sesión', 'hdr.signup': 'Regístrate gratis', 'hdr.logout': 'Cerrar sesión', 'hdr.dashboard': 'Panel',
    'hdr.funding': 'Fondos', 'hdr.kyc': 'Verificación KYC', 'hdr.tradenow': 'Operar ahora', 'hdr.notify': 'Notificaciones',
    'hdr.tagline': 'Agarra al toro por los cuernos',
    'ftr.platform': 'Plataforma', 'ftr.products': 'Productos', 'ftr.liveMarkets': 'Mercados en vivo', 'ftr.terminal': 'Terminal de Trading',
    'ftr.bots': 'Bots de Trading', 'ftr.dashboard': 'Panel', 'ftr.funding': 'Fondos', 'ftr.community': 'Comunidad',
    'ftr.join': 'Empezar', 'ftr.signup': 'Crear cuenta gratis', 'ftr.followUs': 'Síguenos', 'ftr.createAccount': 'Crear cuenta', 'ftr.login': 'Iniciar sesión', 'ftr.install': 'Instalar app', 'ftr.notify': 'Notificaciones',
    'ftr.store': 'Tienda', 'ftr.mentorship': 'Mentoría Elite', 'ftr.cmf': 'Motor CMF', 'ftr.faq': 'Preguntas frecuentes',
    'ftr.contact': 'Contacto', 'ftr.fraudAlert': 'Alerta de fraude', 'ftr.fraudText': 'NUNCA enviamos mensajes primero ni pedimos cripto. Verifica las cuentas oficiales en nuestra',
    'ftr.fraudLink': 'página de Alerta de Fraude', 'ftr.blurb': 'Plataforma premier de educación cripto y trading. Estructura sobre hype: desarrolla habilidades de inversión disciplinadas para cada ciclo del mercado.',
    'ftr.risk': 'Operar implica riesgos. Nada de lo que aparece aquí es asesoramiento financiero.',
    'hero.h1': 'Agarra al toro por los <span class=\"gold\">CUERNOS</span> ', 'hero.lead': 'Domina el cripto con un sistema simple y probado — y ponlo a trabajar. Aprende y opera cripto, acciones, índices y activos reales desde una sola cuenta, con precios en vivo y un demo gratuito de $10,000.',
    'hero.ctaStart': 'Empieza gratis — Demo de $10,000', 'hero.ctaExplore': 'Explora la Terminal',
    'hero.stat1': 'Comunidad de TikTok', 'hero.stat2': 'Familia Power of Publish', 'hero.stat3': 'Activos en vivo', 'hero.stat4': 'Mercados y soporte 24/7',
    'auth.welcomeBack': 'Bienvenido de nuevo', 'auth.signupTitle': 'Únete al Blockchain Bullhorn',
    'pwa.installTitle': 'Consigue la app Blockchain Bullhorn', 'pwa.installSub': 'Rápida, a pantalla completa, funciona sin conexión', 'pwa.installGo': 'Instalar',
    'globe.note': 'Los precios se muestran en la moneda que selecciones — las cuentas y el trading se mantienen en USD.'
  },
  fr: {
    'nav.markets': 'Marchés', 'nav.sessions': 'Sessions', 'nav.trading': 'Trading', 'nav.bots': 'Bots de Trading', 'nav.community': 'Communauté',
    'nav.products': 'Produits', 'nav.mentorship': 'Mentorat', 'nav.faq': 'FAQ', 'nav.contact': 'Contact', 'nav.cmf': 'Moteur CMF', 'nav.scams': 'Alerte fraude',
    'nav.more': 'Plus',
    'nav.guide': 'Visite guidée',
    'nav.terminal': 'Terminal',
    'nav.academy': 'Académie',
    'nav.library': 'Bibliothèque',
    'nav.dashboard': 'Tableau de bord',
    'nav.funding': 'Dépôts',
    'nav.kyc': 'Vérification',
    'nav.legal': 'Mentions légales',
    'navg.trade': 'Trading',
    'navg.learn': 'Apprendre',
    'navg.account': 'Compte',
    'navg.help': 'Aide',
    'nav.footNote': 'Prix en direct · démo gratuite de 10 000 $',
    'nav.footCta': 'Commencer gratuitement',
    'hdr.login': 'Se connecter', 'hdr.signup': 'Créer un compte gratuit', 'hdr.logout': 'Se déconnecter', 'hdr.dashboard': 'Tableau de bord',
    'hdr.funding': 'Financement', 'hdr.kyc': 'Vérification KYC', 'hdr.tradenow': 'Trader maintenant', 'hdr.notify': 'Notifications',
    'hdr.tagline': 'Prends le taureau par les cornes',
    'ftr.platform': 'Plateforme', 'ftr.products': 'Produits', 'ftr.liveMarkets': 'Marchés en direct', 'ftr.terminal': 'Terminal de Trading',
    'ftr.bots': 'Bots de Trading', 'ftr.dashboard': 'Tableau de bord', 'ftr.funding': 'Financement', 'ftr.community': 'Communauté',
    'ftr.join': 'Commencer', 'ftr.signup': 'Créer un compte gratuit', 'ftr.followUs': 'Suivez-nous', 'ftr.createAccount': 'Créer un compte', 'ftr.login': 'Se connecter', 'ftr.install': "Installer l'app", 'ftr.notify': 'Notifications',
    'ftr.store': 'Boutique', 'ftr.mentorship': 'Mentorat Elite', 'ftr.cmf': 'Moteur CMF', 'ftr.faq': 'FAQ',
    'ftr.contact': 'Contact', 'ftr.fraudAlert': 'Alerte fraude', 'ftr.fraudText': "Nous n'envoyons JAMAIS de message en premier et ne demandons pas de crypto. Vérifiez les comptes officiels sur notre",
    'ftr.fraudLink': "page Alerte Fraude", 'ftr.blurb': "Plateforme premium d'éducation crypto et de trading. La structure plutôt que le hype — développez des compétences d'investissement disciplinées pour chaque cycle de marché.",
    'ftr.risk': 'Le trading comporte des risques. Rien ici ne constitue un conseil financier.',
    'hero.h1': 'Prends le taureau par les <span class=\"gold\">CORNES</span> ', 'hero.lead': 'Maîtrisez le crypto avec un système simple et éprouvé — puis mettez-le au travail. Apprenez et tradez crypto, actions, indices et actifs réels depuis un seul compte, avec des prix en direct et un démo gratuit de 10 000 $.',
    'hero.ctaStart': 'Commencer gratuitement — Démo de 10 000 $', 'hero.ctaExplore': 'Explorer le Terminal',
    'hero.stat1': 'Communauté TikTok', 'hero.stat2': 'Famille Power of Publish', 'hero.stat3': 'Actifs suivis en direct', 'hero.stat4': 'Marchés & support 24/7',
    'auth.welcomeBack': 'Bon retour', 'auth.signupTitle': 'Rejoignez le Blockchain Bullhorn',
    'pwa.installTitle': "Obtenez l'app Blockchain Bullhorn", 'pwa.installSub': 'Rapide, plein écran, fonctionne hors ligne', 'pwa.installGo': 'Installer',
    'globe.note': 'Les prix s\'affichent dans la devise de votre choix — les comptes et le trading restent en USD.',
  },
  pt: {
    'nav.markets': 'Mercados', 'nav.sessions': 'Sessões', 'nav.trading': 'Trading', 'nav.bots': 'Bots de Trading', 'nav.community': 'Comunidade',
    'nav.products': 'Produtos', 'nav.mentorship': 'Mentoria', 'nav.faq': 'Perguntas frequentes', 'nav.contact': 'Contato', 'nav.cmf': 'Motor CMF', 'nav.scams': 'Alerta de fraude',
    'nav.more': 'Mais',
    'nav.guide': 'Guia',
    'nav.terminal': 'Terminal',
    'nav.academy': 'Academia',
    'nav.library': 'Biblioteca',
    'nav.dashboard': 'Painel',
    'nav.funding': 'Fundos',
    'nav.kyc': 'Verificação',
    'nav.legal': 'Jurídico',
    'navg.trade': 'Trading',
    'navg.learn': 'Aprender',
    'navg.account': 'Conta',
    'navg.help': 'Ajuda',
    'nav.footNote': 'Preços em tempo real · demo grátis de $10.000',
    'nav.footCta': 'Começar grátis',
    'hdr.login': 'Entrar', 'hdr.signup': 'Cadastre-se grátis', 'hdr.logout': 'Sair', 'hdr.dashboard': 'Painel',
    'hdr.funding': 'Fundos', 'hdr.kyc': 'Verificação KYC', 'hdr.tradenow': 'Operar agora', 'hdr.notify': 'Notificações',
    'hdr.tagline': 'Pegue o touro pelos chifres',
    'ftr.platform': 'Plataforma', 'ftr.products': 'Produtos', 'ftr.liveMarkets': 'Mercados ao vivo', 'ftr.terminal': 'Terminal de Trading',
    'ftr.bots': 'Bots de Trading', 'ftr.dashboard': 'Painel', 'ftr.funding': 'Fundos', 'ftr.community': 'Comunidade',
    'ftr.join': 'Começar', 'ftr.signup': 'Criar conta grátis', 'ftr.followUs': 'Siga-nos', 'ftr.createAccount': 'Criar conta', 'ftr.login': 'Entrar', 'ftr.install': 'Instalar app', 'ftr.notify': 'Notificações',
    'ftr.store': 'Loja', 'ftr.mentorship': 'Mentoria Elite', 'ftr.cmf': 'Motor CMF', 'ftr.faq': 'Perguntas frequentes',
    'ftr.contact': 'Contato', 'ftr.fraudAlert': 'Alerta de fraude', 'ftr.fraudText': 'NUNCA enviamos mensagem primeiro nem pedimos cripto. Verifique as contas oficiais na nossa',
    'ftr.fraudLink': 'página de Alerta de Fraude', 'ftr.blurb': 'Plataforma premier de educação cripto e trading. Estrutura em vez de hype — desenvolva habilidades de investimento disciplinadas para cada ciclo de mercado.',
    'ftr.risk': 'Operar envolve riscos. Nada aqui é aconselhamento financeiro.',
    'hero.h1': 'Pegue o touro pelos <span class=\"gold\">CHIFRES</span> ', 'hero.lead': 'Domine o cripto com um sistema simples e comprovado — e coloque-o para trabalhar. Aprenda e opere cripto, ações, índices e ativos reais em uma única conta, com preços ao vivo e um demo gratuito de $10.000.',
    'hero.ctaStart': 'Comece grátis — Demo de $10.000', 'hero.ctaExplore': 'Explore o Terminal',
    'hero.stat1': 'Comunidade TikTok', 'hero.stat2': 'Família Power of Publish', 'hero.stat3': 'Ativos ao vivo', 'hero.stat4': 'Mercados e suporte 24/7',
    'auth.welcomeBack': 'Bem-vindo de volta', 'auth.signupTitle': 'Junte-se ao Blockchain Bullhorn',
    'pwa.installTitle': 'Baixe o app Blockchain Bullhorn', 'pwa.installSub': 'Rápido, tela cheia, funciona offline', 'pwa.installGo': 'Instalar',
    'globe.note': 'Os preços são exibidos na moeda que você selecionar — as contas e o trading permanecem em USD.'
  },
  de: {
    'nav.markets': 'Märkte', 'nav.sessions': 'Sitzungen', 'nav.trading': 'Trading', 'nav.bots': 'Trading-Bots', 'nav.community': 'Community',
    'nav.products': 'Produkte', 'nav.mentorship': 'Mentoring', 'nav.faq': 'FAQ', 'nav.contact': 'Kontakt', 'nav.cmf': 'CMF-Engine', 'nav.scams': 'Betrugswarnung',
    'nav.more': 'Mehr',
    'nav.guide': 'Rundgang',
    'nav.terminal': 'Terminal',
    'nav.academy': 'Akademie',
    'nav.library': 'Bibliothek',
    'nav.dashboard': 'Dashboard',
    'nav.funding': 'Einzahlungen',
    'nav.kyc': 'Verifizierung',
    'nav.legal': 'Rechtliches',
    'navg.trade': 'Trading',
    'navg.learn': 'Lernen',
    'navg.account': 'Konto',
    'navg.help': 'Hilfe',
    'nav.footNote': 'Live-Preise · kostenlose 10.000-$-Demo',
    'nav.footCta': 'Kostenlos starten',
    'hdr.login': 'Anmelden', 'hdr.signup': 'Kostenlos registrieren', 'hdr.logout': 'Abmelden', 'hdr.dashboard': 'Dashboard',
    'hdr.funding': 'Finanzierung', 'hdr.kyc': 'KYC-Verifizierung', 'hdr.tradenow': 'Jetzt traden', 'hdr.notify': 'Benachrichtigungen',
    'hdr.tagline': 'Pack den Stier bei den Hörnern',
    'ftr.platform': 'Plattform', 'ftr.products': 'Produkte', 'ftr.liveMarkets': 'Live-Märkte', 'ftr.terminal': 'Trading-Terminal',
    'ftr.bots': 'Trading-Bots', 'ftr.dashboard': 'Dashboard', 'ftr.funding': 'Finanzierung', 'ftr.community': 'Community',
    'ftr.join': 'Loslegen', 'ftr.signup': 'Kostenlos registrieren', 'ftr.followUs': 'Folgen Sie uns', 'ftr.createAccount': 'Konto erstellen', 'ftr.login': 'Anmelden', 'ftr.install': 'App installieren', 'ftr.notify': 'Benachrichtigungen',
    'ftr.store': 'Shop', 'ftr.mentorship': 'Elite-Mentoring', 'ftr.cmf': 'CMF-Engine', 'ftr.faq': 'FAQ',
    'ftr.contact': 'Kontakt', 'ftr.fraudAlert': 'Betrugswarnung', 'ftr.fraudText': 'Wir schreiben NIEMALS zuerst und fragen nie nach Krypto. Prüfe offizielle Konten auf unserer',
    'ftr.fraudLink': 'Betrugswarnungs-Seite', 'ftr.blurb': 'Premier-Krypto-Bildungs- und Trading-Plattform. Struktur statt Hype — baue disziplinierte Anlagefähigkeiten für jeden Marktzyklus auf.',
    'ftr.risk': 'Trading birgt Risiken. Nichts hier ist Finanzberatung.',
    'hero.h1': 'Pack den Stier bei den <span class=\"gold\">HÖRNERN</span> ', 'hero.lead': 'Meistere Krypto mit einem einfachen, bewährten System — und setze es ein. Lerne und handle Krypto, Aktien, Indizes und Real-Assets über ein Konto, mit Live-Preisen und einem kostenlosen 10.000-$-Demo.',
    'hero.ctaStart': 'Kostenlos starten — 10.000 $ Demo', 'hero.ctaExplore': 'Terminal entdecken',
    'hero.stat1': 'TikTok-Community', 'hero.stat2': 'Power of Publish Familie', 'hero.stat3': 'Live-verfolgte Assets', 'hero.stat4': 'Märkte & Support 24/7',
    'auth.welcomeBack': 'Willkommen zurück', 'auth.signupTitle': 'Werde Teil des Blockchain Bullhorn',
    'pwa.installTitle': 'Hol dir die Blockchain Bullhorn App', 'pwa.installSub': 'Schnell, im Vollbild, funktioniert offline', 'pwa.installGo': 'Installieren',
    'globe.note': 'Preise werden in der von dir gewählten Währung angezeigt — Konten und Trading bleiben in USD.'
  },
  zh: {
    'nav.markets': '市场', 'nav.sessions': '交易时段', 'nav.trading': '交易', 'nav.bots': '交易机器人', 'nav.community': '社区',
    'nav.products': '产品', 'nav.mentorship': '精英辅导', 'nav.faq': '常见问题', 'nav.contact': '联系我们', 'nav.cmf': 'CMF 引擎', 'nav.scams': '诈骗警告',
    'nav.more': '更多',
    'nav.guide': '导览',
    'nav.terminal': '交易终端',
    'nav.academy': '学院',
    'nav.library': '图书馆',
    'nav.dashboard': '控制台',
    'nav.funding': '资金',
    'nav.kyc': '身份验证',
    'nav.legal': '法律条款',
    'navg.trade': '交易',
    'navg.learn': '学习',
    'navg.account': '账户',
    'navg.help': '帮助',
    'nav.footNote': '实时价格 · 免费 $10,000 模拟账户',
    'nav.footCta': '免费开始',
    'hdr.login': '登录', 'hdr.signup': '免费注册', 'hdr.logout': '退出登录', 'hdr.dashboard': '仪表盘',
    'hdr.funding': '资金', 'hdr.kyc': 'KYC 认证', 'hdr.tradenow': '立即交易', 'hdr.notify': '通知',
    'hdr.tagline': '擒牛执角',
    'ftr.platform': '平台', 'ftr.products': '产品', 'ftr.liveMarkets': '实时行情', 'ftr.terminal': '交易终端',
    'ftr.bots': '交易机器人', 'ftr.dashboard': '仪表盘', 'ftr.funding': '资金', 'ftr.community': '社区',
    'ftr.join': '开始使用', 'ftr.signup': '免费注册', 'ftr.followUs': '关注我们', 'ftr.createAccount': '创建账户', 'ftr.login': '登录', 'ftr.install': '安装应用', 'ftr.notify': '通知',
    'ftr.store': '商店', 'ftr.mentorship': '精英辅导', 'ftr.cmf': 'CMF 引擎', 'ftr.faq': '常见问题',
    'ftr.contact': '联系我们', 'ftr.fraudAlert': '防诈警报', 'ftr.fraudText': '我们绝不会主动私信或索要加密货币。请在我们的人工智能上核实官方账号',
    'ftr.fraudLink': '防诈警报页面', 'ftr.blurb': '顶级加密教育与交易平台。结构胜于炒作 — 培养纪律性投资技能，从容应对每个市场周期。',
    'ftr.risk': '交易有风险。本文内容不构成财务建议。',
    'hero.h1': '抓住牛角，<span class=\"gold\">掌控行情</span> ', 'hero.lead': '用简单且经过验证的系统掌握加密交易 — 然后让它为你工作。一个账户学习并交易加密货币、股票、指数和实物资产，实时价格，另赠 $10,000 免费模拟金。',
    'hero.ctaStart': '免费开始 — 领取 $10,000 模拟金', 'hero.ctaExplore': '探索交易终端',
    'hero.stat1': 'TikTok 社区', 'hero.stat2': 'Power of Publish 家族', 'hero.stat3': '实时追踪资产', 'hero.stat4': '市场与支持 24/7',
    'auth.welcomeBack': '欢迎回来', 'auth.signupTitle': '加入 Blockchain Bullhorn',
    'pwa.installTitle': '获取 Blockchain Bullhorn 应用', 'pwa.installSub': '快速、全屏、离线可用', 'pwa.installGo': '安装',
    'globe.note': '价格以您选择的货币显示 — 账户与交易以美元（USD）结算。'
  },
  hi: {
    'nav.markets': 'बाज़ार', 'nav.sessions': 'सत्र', 'nav.trading': 'ट्रेडिंग', 'nav.bots': 'ट्रेडिंग बॉट्स', 'nav.community': 'कम्युनिटी',
    'nav.products': 'उत्पाद', 'nav.mentorship': 'मेंटरशिप', 'nav.faq': 'सामान्य प्रश्न', 'nav.contact': 'संपर्क', 'nav.cmf': 'CMF इंजन', 'nav.scams': 'धोखाधड़ी चेतावनी',
    'nav.more': 'और',
    'nav.guide': 'गाइड',
    'nav.terminal': 'टर्मिनल',
    'nav.academy': 'अकादमी',
    'nav.library': 'लाइब्रेरी',
    'nav.dashboard': 'डैशबोर्ड',
    'nav.funding': 'फंडिंग',
    'nav.kyc': 'वेरिफिकेशन',
    'nav.legal': 'कानूनी',
    'navg.trade': 'ट्रेडिंग',
    'navg.learn': 'सीखें',
    'navg.account': 'खाता',
    'navg.help': 'सहायता',
    'nav.footNote': 'लाइव प्राइस · मुफ़्त $10,000 डेमो',
    'nav.footCta': 'मुफ़्त शुरू करें',
    'hdr.login': 'लॉग इन', 'hdr.signup': 'मुफ़्त रजिस्टर करें', 'hdr.logout': 'लॉग आउट', 'hdr.dashboard': 'डैशबोर्ड',
    'hdr.funding': 'फंडिंग', 'hdr.kyc': 'KYC सत्यापन', 'hdr.tradenow': 'अभी ट्रेड करें', 'hdr.notify': 'सूचनाएँ',
    'hdr.tagline': 'बैल के सींग पकड़ो',
    'ftr.platform': 'प्लेटफ़ॉर्म', 'ftr.products': 'उत्पाद', 'ftr.liveMarkets': 'लाइव मार्केट', 'ftr.terminal': 'ट्रेडिंग टर्मिनल',
    'ftr.bots': 'ट्रेडिंग बॉट्स', 'ftr.dashboard': 'डैशबोर्ड', 'ftr.funding': 'फंडिंग', 'ftr.community': 'कम्युनिटी',
    'ftr.join': 'शुरू करें', 'ftr.signup': 'मुफ़्त साइन अप', 'ftr.followUs': 'हमें फॉलो करें', 'ftr.createAccount': 'खाता बनाएं', 'ftr.login': 'लॉग इन', 'ftr.install': 'ऐप इंस्टॉल करें', 'ftr.notify': 'सूचनाएँ',
    'ftr.store': 'स्टोर', 'ftr.mentorship': 'एलीट मेंटरशिप', 'ftr.cmf': 'CMF इंजन', 'ftr.faq': 'सामान्य प्रश्न',
    'ftr.contact': 'संपर्क', 'ftr.fraudAlert': 'फ्रॉड अलर्ट', 'ftr.fraudText': 'हम कभी पहले DM नहीं करते और क्रिप्टो नहीं मांगते। हमारे',
    'ftr.fraudLink': 'फ्रॉड अलर्ट पेज', 'ftr.blurb': 'प्रीमियर क्रिप्टो शिक्षा और ट्रेडिंग प्लेटफ़ॉर्म। हाइप नहीं, अनुशासन — हर मार्केट चक्र के लिए अनुशासित निवेश कौशल बनाएं।',
    'ftr.risk': 'ट्रेडिंग में जोखिम है। यहाँ की सामग्री वित्तीय सलाह नहीं है।',
    'hero.h1': 'बैल के <span class=\"gold\">सींग पकड़ो</span> ', 'hero.lead': 'एक सरल, सिद्ध प्रणाली से क्रिप्टो में महारत हासिल करें — फिर उसे काम पर लगाएं। एक ही खाते से क्रिप्टो, स्टॉक, इंडेक्स और रियल-वर्ल्ड एसेट सीखें और ट्रेड करें, लाइव कीमतों और मुफ़्त $10,000 डेमो के साथ।',
    'hero.ctaStart': 'मुफ़्त शुरू करें — $10,000 डेमो पाएं', 'hero.ctaExplore': 'टर्मिनल देखें',
    'hero.stat1': 'TikTok कम्युनिटी', 'hero.stat2': 'Power of Publish परिवार', 'hero.stat3': 'लाइव-ट्रैक किए एसेट', 'hero.stat4': 'मार्केट और सहायता 24/7',
    'auth.welcomeBack': 'वापसी पर स्वागत है', 'auth.signupTitle': 'Blockchain Bullhorn से जुड़ें',
    'pwa.installTitle': 'Blockchain Bullhorn ऐप पाएं', 'pwa.installSub': 'तेज़, फ़ुल-स्क्रीन, ऑफ़लाइन काम करता है', 'pwa.installGo': 'इंस्टॉल करें',
    'globe.note': 'कीमतें आपकी चुनी हुई मुद्रा में दिखती हैं — खाते और ट्रेडिंग USD में रहते हैं।'
  }
};

/* ---------------------------- Navigation model ----------------------------
   The bar keeps the three links a trader uses constantly; everything else
   lives in one grouped panel so the header stays on a single line at every
   desktop width.

   RULE: every entry must resolve to a real destination — a page that returns
   200, or the guided walkthrough for "Guide". No decorative "#" anchors are
   allowed here; tests/nav.js fetches every href in these two arrays and fails
   the build on a 404 or a missing #anchor target, so a dead menu item cannot
   ship again. Add new destinations by adding a row, not by editing markup. */
const NAV_PRIMARY = [
  ['/markets', 'markets', 'fa-chart-bar'],
  ['/trade', 'trading', 'fa-chart-line'],
  ['/trading-bots', 'bots', 'fa-robot']
];

const NAV_GROUPS = [
  { key: 'trade', items: [
    ['/markets', 'markets', 'fa-chart-bar'],
    ['/trade', 'terminal', 'fa-chart-line'],
    ['/trading-bots', 'bots', 'fa-robot'],
    ['/sessions', 'sessions', 'fa-clock'],
    ['/cmf-engine', 'cmf', 'fa-gauge-high']
  ] },
  { key: 'learn', items: [
    ['/community#academy', 'academy', 'fa-graduation-cap'],
    ['/mentorship', 'mentorship', 'fa-user-tie'],
    ['/store', 'products', 'fa-shopping-bag'],
    ['/library', 'library', 'fa-book-open'],
    ['/avoid-scams', 'scams', 'fa-shield-halved'],
    ['/faq', 'faq', 'fa-circle-question']
  ] },
  { key: 'account', items: [
    ['/dashboard', 'dashboard', 'fa-gauge-high'],
    ['/funding', 'funding', 'fa-wallet'],
    ['/kyc', 'kyc', 'fa-id-card'],
    ['/community', 'community', 'fa-users']
  ] },
  { key: 'help', items: [
    ['/contact', 'contact', 'fa-headset'],
    ['/legal', 'legal', 'fa-file-contract'],
    ['#tour', 'guide', 'fa-compass', 'tour']
  ] }
];

// A link is current when its path matches — and, for a link that points at a
// section, when the page's own #hash matches too. Without this, "Academy"
// (/community#academy) lit up on every visit to /community.
function navIsCurrent(href, here, hash) {
  const [path, frag] = String(href).split('#');
  if (path !== here) return false;
  if (!frag) return !hash || hash === '';
  return hash === '#' + frag;
}

function navItemHTML([href, key, icon, kind], here, hash) {
  const current = navIsCurrent(href, here, hash);
  if (kind === 'tour') {
    return `<button type="button" class="nav-drop-item" role="menuitem" data-tour-start>
        <span class="ndi-icon"><i class="fas ${icon}"></i></span>
        <span class="ndi-text"><b>${BB.t('nav.' + key)}</b></span>
        <i class="fas fa-chevron-right ndi-arrow" aria-hidden="true"></i>
      </button>`;
  }
  return `<a class="nav-drop-item${current ? ' active' : ''}" href="${href}" role="menuitem"${
      current ? ' aria-current="page"' : ''}>
        <span class="ndi-icon"><i class="fas ${icon}"></i></span>
        <span class="ndi-text"><b>${BB.t('nav.' + key)}</b></span>
        <i class="fas fa-chevron-right ndi-arrow" aria-hidden="true"></i>
      </a>`;
}

function renderHeader() {
  const el = $('#site-header'); if (!el) return;
  const here = location.pathname.replace(/\/index\.html$/, '/');
  const hash = location.hash || '';
  const primary = NAV_PRIMARY.map(([href, key]) =>
    `<a href="${href}" class="${navIsCurrent(href, here, hash) ? 'active' : ''}">${BB.t('nav.' + key)}</a>`).join('');

  const groupActive = NAV_GROUPS.some(g => g.items.some(([href]) => navIsCurrent(href, here, hash)));
  const columns = NAV_GROUPS.map(g => `
      <div class="ndm-col">
        <div class="ndm-head">${BB.t('navg.' + g.key)}</div>
        ${g.items.map(it => navItemHTML(it, here, hash)).join('')}
      </div>`).join('');

  // mobile panel: the same groups, one link per row
  const mobileGroups = NAV_GROUPS.map(g => `
      <div class="nav-sep">${BB.t('navg.' + g.key)}</div>
      ${g.items.map(([href, key, icon, kind]) => kind === 'tour'
        ? `<button type="button" class="nav-mob-link" data-tour-start><i class="fas ${icon}"></i>${BB.t('nav.' + key)}</button>`
        : `<a href="${href}" class="${navIsCurrent(href, here, hash) ? 'active' : ''}"><i class="fas ${icon}"></i>${BB.t('nav.' + key)}</a>`).join('')}`).join('');
  const mobileLinks = NAV_PRIMARY.map(([href, key]) =>
    `<a href="${href}" class="${navIsCurrent(href, here, hash) ? 'active' : ''}">${BB.t('nav.' + key)}</a>`).join('')
    + mobileGroups;

  el.innerHTML = `
  <div class="announce" id="announce"></div>
  <div class="container-wide header-inner">
    <a class="brand" href="/">
      <img src="/assets/img/brand/logo.png" alt="Blockchain Bullhorn logo">
      <div class="brand-name">Blockchain <span>Bullhorn</span><small data-i18n="hdr.tagline">Grab the Bull by the Horns</small></div>
    </a>
    <nav class="main-nav" id="mainNav">
      ${primary}
      <div class="nav-drop" id="navDrop">
        <button class="nav-drop-btn${groupActive ? ' active' : ''}" id="navDropBtn"
                aria-haspopup="true" aria-expanded="false" aria-controls="navDropMenu">
          ${BB.t('nav.more')} <i class="fas fa-chevron-down"></i>
        </button>
        <div class="nav-drop-menu" id="navDropMenu" role="menu" aria-label="${BB.t('nav.more')}">
          <div class="ndm-grid">${columns}</div>
          <div class="ndm-foot">
            <span class="ndm-note"><i class="fas fa-bolt"></i> ${BB.t('nav.footNote')}</span>
            <a class="ndm-cta" href="/signup">${BB.t('nav.footCta')} <i class="fas fa-arrow-right"></i></a>
          </div>
        </div>
      </div>
    </nav>
    <div class="header-actions" id="headerActions"></div>
    <button class="nav-toggle" id="navToggle" aria-label="${BB.t('nav.more')}" aria-expanded="false"
            aria-controls="mainNav"><i class="fas fa-bars"></i></button>
  </div>`;

  // mobile menu panel holds the full link list
  const mnav = $('#mainNav');
  mnav.insertAdjacentHTML('beforeend', `<div class="nav-mobile-extra">${mobileLinks}</div>`);

  const toggleBtn = $('#navToggle');
  toggleBtn.addEventListener('click', () => {
    const open = mnav.classList.toggle('mobile-open');
    toggleBtn.setAttribute('aria-expanded', String(open));
    toggleBtn.innerHTML = open ? '<i class="fas fa-xmark"></i>' : '<i class="fas fa-bars"></i>';
  });

  // classic dropdown behaviour: click to open, click-outside/Esc to close, arrow keys
  const drop = $('#navDrop'), dbtn = $('#navDropBtn'), dmenu = $('#navDropMenu');
  if (dbtn) {
    const open = () => { drop.classList.add('open'); dbtn.setAttribute('aria-expanded', 'true'); };
    const close = () => { drop.classList.remove('open'); dbtn.setAttribute('aria-expanded', 'false'); };
    // The menu opens on hover, so the button must never *toggle* it — a real mouse
    // click always follows a hover and would otherwise close it instantly.
    // Click = open + keep open; closing is via outside click, Esc, or mouseleave.
    dbtn.addEventListener('click', e => {
      e.stopPropagation();
      open();
    });
    const canHover = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
    if (canHover) {
      drop.addEventListener('mouseenter', open);
      drop.addEventListener('mouseleave', close);
    }
    document.addEventListener('click', close);
    // a click on any destination inside the panel closes it (the browser is
    // already navigating; leaving the panel open behind the new page looks
    // broken when the user comes back via history)
    dmenu.addEventListener('click', e => { if (e.target.closest('a')) close(); });
    drop.addEventListener('keydown', e => {
      const items = [...dmenu.querySelectorAll('a, button')].filter(n => !n.disabled);
      if (e.key === 'Escape') { close(); dbtn.focus(); }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault(); drop.classList.add('open');
        const i = items.indexOf(document.activeElement);
        const next = e.key === 'ArrowDown' ? (i + 1) % items.length : (i <= 0 ? items.length - 1 : i - 1);
        if (items[next]) items[next].focus();
      }
      if (e.key === 'Home') { e.preventDefault(); if (items[0]) items[0].focus(); }
      if (e.key === 'End') { e.preventDefault(); if (items.length) items[items.length - 1].focus(); }
      // focus may sit inside the panel; Tab out closes it behind us
      if (e.key === 'Tab' && !drop.contains(e.target)) close();
    });
  }

  // "Guide" opens the walkthrough instead of navigating. It is a <button> in the
  // menu and the mobile drawer; the a[href="#tour"] form is still honoured for
  // any older markup or a shared link.
  // renderHeader() runs again after a currency/language change, so this listener
  // is bound once for the life of the page and always looks nodes up fresh —
  // a captured reference would point at the detached copy after a re-render.
  if (!window.__bbTourBound) {
    window.__bbTourBound = true;
    document.addEventListener('click', e => {
      const g = e.target.closest && e.target.closest('[data-tour-start], a[href="#tour"]');
      if (!g) return;
      e.preventDefault();
      const nav = $('#mainNav'); if (nav) nav.classList.remove('mobile-open');
      const d = $('#navDrop'); if (d) d.classList.remove('open');
      if (window.BBTour) BBTour.restart();
    });
  }

  renderHeaderActions();
}

window.addEventListener('resize', () => {
  clearTimeout(window.__bbPickerT);
  window.__bbPickerT = setTimeout(syncMobilePickers, 200);
}, { passive: true });

function renderHeaderActions() {
  const el = $('#headerActions'); if (!el) return;
  const PICKERS = `
    <div class="globe-wrap" id="langWrap">
      <button class="globe-btn" id="langBtn" aria-label="Language" aria-haspopup="true"><i class="fas fa-globe"></i> <b>${BB.lang.toUpperCase()}</b><i class="fas fa-chevron-down" style="font-size:8px;margin-left:4px"></i></button>
      <div class="globe-menu" id="langMenu">
        <div class="gm-head"><i class="fas fa-globe"></i> Language</div>
        ${LANGS.map(l => `<button class="gm-item${l.c === BB.lang ? ' active' : ''}" data-lang="${l.c}"><span class="gm-flag">${l.f}</span>${l.n}</button>`).join('')}
      </div>
    </div>
    <div class="globe-wrap" id="curWrap">
      <button class="globe-btn" id="curBtn" aria-label="Currency" aria-haspopup="true">${CURS[BB.cur].f} <b>${BB.cur}</b><i class="fas fa-chevron-down" style="font-size:8px;margin-left:4px"></i></button>
      <div class="globe-menu" id="curMenu">
        <div class="gm-head"><i class="fas fa-coins"></i> Currency</div>
        ${Object.entries(CURS).map(([c, m]) => `<button class="gm-item gm-cur${c === BB.cur ? ' active' : ''}" data-cur="${c}"><span class="gm-flag">${m.f}</span>${m.n} <small>${c} · ${m.s.trim()}</small></button>`).join('')}
        <div class="gm-note">${BB.t('globe.note')}</div>
      </div>
    </div>`;
  if (BB.user) {
    const kyc = BB.user.kycStatus;
    const initials = (BB.user.name || BB.user.email).split(' ').map(w => w[0]).slice(0, 2).join('').toUpperCase();
    // A user who uploaded their own photo gets it here; everyone else keeps the
    // coloured initials disc, so the chip is never empty either way.
    const avatarInner = BB.user.avatar
      ? `<img src="${BB.esc(BB.user.avatar)}" alt="${BB.esc(initials)}" loading="lazy" decoding="async">`
      : BB.esc(initials);
    el.innerHTML = `
      ${PICKERS}
      <a href="/dashboard" class="btn btn-ghost btn-sm"><i class="fas fa-gauge-high"></i> ${BB.t('hdr.dashboard')}</a>
      <div class="user-chip">
        <div class="avatar" id="avatarBtn" style="background:${BB.user.avatarColor || '#d3a877'}">${avatarInner}</div>
        <div class="user-menu" id="userMenu">
          <div class="um-head"><b>${BB.esc(BB.user.name || BB.user.email)}</b>
            <small>${BB.esc(BB.user.email)}</small>
            <div class="mt-1"><span class="kyc-pill ${kyc}">${kyc === 'approved' ? '<i class="fas fa-circle-check"></i> Verified' : kyc === 'pending' ? '<i class="fas fa-hourglass-half"></i> KYC Review' : kyc === 'rejected' ? '<i class="fas fa-times-circle"></i> KYC Rejected' : 'KYC Required'}</span></div>
          </div>
          <div class="um-sec" id="umSecurity">
            <div class="um-sec-head"><i class="fas fa-shield-halved"></i> Account &amp; security</div>
            <a href="/dashboard#twofaBox" id="um2fa"><i class="fas fa-shield-halved"></i><span>Two-factor login</span><b class="todo" id="um2faState">Checking…</b></a>
            <a href="/kyc"><i class="fas fa-id-card"></i><span>Identity verification</span><b class="${kyc === 'approved' ? 'ok' : 'todo'}">${kyc === 'approved' ? 'Verified' : kyc === 'pending' ? 'In review' : kyc === 'rejected' ? 'Not accepted' : 'Required'}</b></a>
            <div><i class="fas fa-envelope"></i><span>Email on file</span><b title="${BB.esc(BB.user.email)}">${BB.esc(BB.user.email)}</b></div>
          </div>
          <a href="/dashboard"><i class="fas fa-gauge-high"></i> ${BB.t('hdr.dashboard')}</a>
          <a href="/funding"><i class="fas fa-wallet"></i> ${BB.t('hdr.funding')}</a>
          <a href="/library"><i class="fas fa-book-open"></i> ${BB.t('nav.library')}</a>
          <a href="/trading-bots"><i class="fas fa-robot"></i> ${BB.t('hdr.bots')}</a>
          <a href="/kyc"><i class="fas fa-id-card"></i> ${BB.t('hdr.kyc')}</a>
          <a href="/trade"><i class="fas fa-chart-line"></i> ${BB.t('hdr.tradenow')}</a>
          <a href="#" id="menuNotify"><i class="fas fa-bell"></i> ${BB.t('hdr.notify')}</a>
          <a href="#" id="menuInstall"><i class="fas fa-mobile-alt"></i> ${BB.t('ftr.install')}</a>
          <button id="logoutBtn"><i class="fas fa-arrow-right-from-bracket"></i> ${BB.t('hdr.logout')}</button>
        </div>
      </div>`;
    const av = $('#avatarBtn'), um = $('#userMenu');
    // 2FA state only exists on /api/auth/me, so it is read once, the first time
    // the menu is opened — never on page load and never twice.
    let um2faLoaded = false;
    const loadUm2fa = async () => {
      if (um2faLoaded) return;
      const me = await BB.api('/api/auth/me', { silent: true });
      if (!me || !me.ok) return;
      um2faLoaded = true;
      const on = !!(me.totpEnabled || (me.user && me.totpEnabled));
      const st = $('#um2faState');
      if (st) { st.textContent = on ? 'On' : 'Off'; st.className = on ? 'ok' : 'todo'; }
      const row = $('#um2fa');
      if (row) row.title = on ? 'Two-factor login is on' : 'Enable two-factor login';
    };
    av.addEventListener('click', e => {
      e.stopPropagation();
      um.classList.toggle('open');
      if (um.classList.contains('open')) loadUm2fa();
    });
    document.addEventListener('click', () => um.classList.remove('open'));
    $('#logoutBtn').addEventListener('click', async () => {
      await BB.api('/api/auth/logout', { method: 'POST', body: {} });
      location.href = '/';
    });
  } else {
    // on the login/signup pages the auth buttons are redundant — the user is
    // already there; show only the globe (country/language/currency)
    const onAuthPage = location.pathname === '/login' || location.pathname === '/signup';
    el.innerHTML = onAuthPage ? PICKERS : `
      ${PICKERS}
      <a href="/login" class="btn btn-outline btn-sm" data-i18n="hdr.login">Log In</a>
      <a href="/signup" class="btn btn-primary btn-sm"><i class="fas fa-bolt"></i> <span data-i18n="hdr.signup">Sign Up Free</span></a>`;
  }
  bindPickers();
  syncMobilePickers();
}

// Phones keep a single compact header row (brand · CTA · burger), so the
// language and currency pickers move into the burger panel instead of being
// dropped. Nodes are moved, never cloned — their listeners and open state stay
// intact and there are no duplicate IDs.
function syncMobilePickers() {
  const acts = $('#headerActions');
  const extra = document.querySelector('.nav-mobile-extra');
  if (!acts || !extra) return;
  const isPhone = window.matchMedia('(max-width: 720px)').matches;
  const wraps = [...acts.querySelectorAll('.globe-wrap')];
  let box = extra.querySelector('.mob-pickers');
  if (isPhone) {
    if (!box) {
      box = document.createElement('div');
      box.className = 'mob-pickers';
      extra.insertBefore(box, extra.firstChild);
    }
    wraps.forEach(w => box.appendChild(w));
  } else if (box) {
    // back to the header, in their original order (language first)
    for (let i = wraps.length - 1; i >= 0; i--) acts.insertBefore(wraps[i], acts.firstChild);
    box.remove();
  }
}

// The language/currency panels are anchored inside a very narrow button wrapper.
// On phones that wrapper sits near the left edge, so a fixed `right: 0` on a 280px
// panel put it at x = -210 — i.e. off the screen, which read as "the picker hides on
// mobile". Position the panel in viewport coordinates on every open instead: align it
// to the button, then clamp it inside the viewport, and cap its height so a long
// currency list can scroll instead of running past the bottom of the screen.
function placePicker(menu) {
  if (!menu) return;
  const wrap = menu.parentElement;
  if (!wrap) return;
  menu.style.maxHeight = '';
  const pad = 12;
  const wr = wrap.getBoundingClientRect();
  const mw = menu.offsetWidth || 252;
  const mh = menu.offsetHeight || 0;
  const vw = document.documentElement.clientWidth || window.innerWidth;
  const vh = window.innerHeight;
  // position: fixed in viewport coordinates — inside the burger drawer the
  // panel's overflow-y: auto would clip an absolute panel (it opened but could
  // not be seen or clicked), and a right: 0 panel slid off-screen on phones.
  // horizontal: prefer the button's left edge, but never let the panel leave the screen
  let left = Math.min(wr.left, vw - pad - mw);
  left = Math.max(pad, left);
  menu.style.left = Math.round(left) + 'px';
  menu.style.top = Math.round(wr.bottom + 8) + 'px';
  menu.style.right = 'auto';
  // vertical: if the panel would run past the bottom, shrink it and let it scroll
  const top = wr.bottom + 8;
  const room = vh - top - pad;
  if (mh > room) menu.style.maxHeight = Math.max(160, room) + 'px';
}

function bindPickers() {
  const lb = $('#langBtn'); if (!lb) return;
  const lm = $('#langMenu'), cb = $('#curBtn'), cm = $('#curMenu');

  const openOnly = (menu) => {
    if (!menu.classList.contains('open')) {
      menu.classList.add('open');
      placePicker(menu);                       // measure after it is rendered
    }
  };
  const toggle = (menu, other) => {
    const willOpen = !menu.classList.contains('open');
    other.classList.remove('open');
    menu.classList.remove('open');
    if (willOpen) openOnly(menu);
  };

  lb.addEventListener('click', e => { e.stopPropagation(); toggle(lm, cm); });
  cb.addEventListener('click', e => { e.stopPropagation(); toggle(cm, lm); });
  document.addEventListener('click', () => { lm.classList.remove('open'); cm.classList.remove('open'); });

  // keep an open panel glued to its button (rotation, resize, on-screen keyboard,
  // and the burger drawer's own scroll — captured, since inner scrolls don't bubble)
  const reposition = () => { if (lm.classList.contains('open')) placePicker(lm);
                             if (cm.classList.contains('open')) placePicker(cm); };
  window.addEventListener('resize', reposition);
  window.addEventListener('orientationchange', reposition);
  document.addEventListener('scroll', reposition, { passive: true, capture: true });

  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      if (lm.classList.contains('open')) { lm.classList.remove('open'); lb.focus(); }
      if (cm.classList.contains('open')) { cm.classList.remove('open'); cb.focus(); }
    }
  });

  lm.addEventListener('click', e => {
    e.stopPropagation();
    const l = e.target.closest('[data-lang]');
    if (l) BB.setLang(l.dataset.lang);   // re-renders header incl. pickers
  });
  cm.addEventListener('click', e => {
    e.stopPropagation();
    const c = e.target.closest('[data-cur]');
    if (c) { BB.setCur(c.dataset.cur); renderHeader(); renderFooter(); }
  });
}

function renderFooter() {
  const el = $('#site-footer'); if (!el) return;
  const onAuthPage = location.pathname === '/login' || location.pathname === '/signup';
  const authBlock = BB.user ? `
        <div class="footer-auth">
          <a href="/dashboard" class="fa-login"><i class="fas fa-gauge-high"></i> ${BB.t('hdr.dashboard')}</a>
          <button type="button" id="footLogout" class="fa-login"><i class="fas fa-arrow-right-from-bracket"></i> ${BB.t('hdr.logout')}</button>
        </div>` : onAuthPage ? '' : `
        <div class="footer-auth">
          <a href="/login" class="fa-login"><i class="fas fa-sign-in-alt"></i> ${BB.t('ftr.login')}</a>
          <a href="/signup" class="fa-signup"><i class="fas fa-bolt"></i> ${BB.t('ftr.signup')}</a>
        </div>`;
  el.innerHTML = `
  <div class="container">
    <div class="footer-grid">
      <div class="footer-brand">
        <img src="/assets/img/brand/logo.png" alt="Blockchain Bullhorn">
        <p data-i18n="ftr.blurb">Premier crypto education &amp; trading platform. Structure over hype — build disciplined investing skills for every market cycle.</p>
        <div class="footer-social-label" data-i18n="ftr.followUs">Follow us</div>
        <div class="socials">
          <a href="https://www.facebook.com/profile.php?id=61595631804363&amp;mibextid=ZbWKwL" target="_blank" rel="noopener" class="soc-fb" title="Blockchain Bullhorn on Facebook" aria-label="Follow Blockchain Bullhorn on Facebook"><i class="fab fa-facebook-f"></i></a>
          <a href="https://www.tiktok.com/@blockchainbullhorn" target="_blank" rel="noopener" class="soc-tt" title="TikTok (Official)" aria-label="Follow Blockchain Bullhorn on TikTok"><i class="fab fa-tiktok"></i></a>
          <a href="https://www.instagram.com/blockchainbullhorn" target="_blank" rel="noopener" class="soc-ig" title="Instagram" aria-label="Follow Blockchain Bullhorn on Instagram"><i class="fab fa-instagram"></i></a>
          <a href="https://x.com/Blockchainbhorn" target="_blank" rel="noopener" class="soc-x" title="X / Twitter" aria-label="Follow Blockchain Bullhorn on X"><i class="fab fa-x-twitter"></i></a>
          <a href="https://www.youtube.com/@blockchainbullhorn" target="_blank" rel="noopener" class="soc-yt" title="YouTube" aria-label="Follow Blockchain Bullhorn on YouTube"><i class="fab fa-youtube"></i></a>
        </div>
        <div class="footer-fraud"><i class="fas fa-triangle-exclamation"></i> <b>${BB.t('ftr.fraudAlert')}:</b> ${BB.t('ftr.fraudText')} <a href="/avoid-scams" style="color:#ffd7de;text-decoration:underline">${BB.t('ftr.fraudLink')}</a>.</div>
        ${authBlock}
        <div class="footer-links footer-tools">
          <a href="#" id="footInstall"><i class="fas fa-mobile-alt"></i> <span data-i18n="ftr.install">Install App</span></a>
          <a href="#" id="footNotify"><i class="fas fa-bell"></i> <span data-i18n="ftr.notify">Notifications</span></a>
        </div>
      </div>
      <div>
        <h5 data-i18n="ftr.platform">Platform</h5>
        <div class="footer-links">
          <a href="/markets" data-i18n="ftr.liveMarkets">Live Markets</a>
          <a href="/sessions">Trading Sessions</a>
          <a href="/trade" data-i18n="ftr.terminal">Trading Terminal</a>
          <a href="/trading-bots" data-i18n="ftr.bots">Trading Bots</a>
          <a href="/dashboard" data-i18n="ftr.dashboard">Dashboard</a>
          <a href="/funding" data-i18n="ftr.funding">Funding</a>
          <a href="/kyc">Identity Verification</a>
          <a href="/telegram"><i class="fab fa-telegram" style="margin-right:5px"></i>Telegram app</a>
        </div>
      </div>
      <div>
        <h5>Learn</h5>
        <div class="footer-links">
          <a href="/community"><span data-i18n="ftr.community">Community</span> <i class="fas fa-lock" style="font-size:9px;color:var(--gold)"></i></a>
          <a href="/cmf-engine" data-i18n="ftr.cmf">CMF Engine</a>
          <a href="/mentorship" data-i18n="ftr.mentorship">Elite Mentorship</a>
          <a href="/store" data-i18n="ftr.store">Store</a>
          <a href="/library" data-i18n="nav.library">Library</a>
          <a href="/faq" data-i18n="ftr.faq">FAQ</a>
          <a href="/avoid-scams">Fraud Alert</a>
        </div>
      </div>
      <div>
        <h5>Company &amp; Legal</h5>
        <div class="footer-links footer-two">
          <a href="/contact" data-i18n="ftr.contact">Contact</a>
          <a href="mailto:blockchainbullhornfaqs@gmail.com">Support</a>
          <a href="/legal?p=terms">Terms &amp; Conditions</a>
          <a href="/legal?p=purchase">Fulfillment &amp; Refunds</a>
          <a href="/legal?p=disclaimer">Risk Disclaimer</a>
          <a href="/legal?p=affiliate">Affiliate Disclaimer</a>
          <a href="/legal?p=gdpr">GDPR Privacy Policy</a>
          <a href="/legal?p=coaching">Coaching Terms</a>
          <a href="/avoid-scams">Fraud Alert</a>
          <a href="mailto:calvin.hill@blockchainbullhorn.com">Compliance</a>
          <a href="/sitemap.xml">Sitemap</a>
        </div>
      </div>
    </div>
    <div class="footer-bottom">
      <span>© ${new Date().getFullYear()} Blockchain Bullhorn — A Power of Publish Company</span>
      <span>Grab the Bull by the HORNS</span>
    </div>
  </div>`;
}

// ---------- live ticker ----------
/**
 * Which coins ride the strip.
 *
 * The scroll is a coin ticker: the top crypto by market cap, each labelled with
 * its precise ticker symbol (BTC, ETH, SOL …). Stocks, indices and commodities
 * live on the Markets page — mixed labels made the strip look busy and some of
 * the non-coin codes read as noise next to real tickers.
 */
function pickTickerAssets(assets) {
  const live = assets.filter(a => a.category === 'crypto' && a.symbol && a.price != null);
  const cap = a => a.marketCap || 0;
  return live.sort((a, b) => cap(b) - cap(a)).slice(0, 20);
}

let tickerAssets = [];
async function loadTicker() {
  const el = $('#tickerTrack'); if (!el) return;
  document.body.classList.add('has-ticker');
  const render = () => {
    if (!tickerAssets.length) return;
    const items = tickerAssets.map(a => `
      <span class="tick-item" data-asset="${a.id}" title="Trade ${BB.esc(a.name)}">
        ${a.logo ? `<img src="${a.logo}" alt="">` : `<span class="sym">${a.symbol.slice(0,1)}</span>`}
        <span class="sym">${a.symbol}</span>
        <span class="price">${BB.sym()}${BB.fmtPrice(a.price)}</span>
        <span class="chg ${BB.chgClass(a.changePct)}">${BB.chgIcon(a.changePct)} ${Math.abs(a.changePct || 0).toFixed(2)}%</span>
      </span>`).join('');
    // Two identical groups: the track animates by exactly one group width (-50%),
    // so the strip loops with no gap and no jump. The second group is aria-hidden
    // so screen readers only announce each coin once.
    el.innerHTML = `<div class="tick-group">${items}</div><div class="tick-group" aria-hidden="true">${items}</div>`;
    $$('.tick-item', el).forEach(t => t.addEventListener('click', () => location.href = '/trade?asset=' + t.dataset.asset));
    // price-update flash: the changed numbers briefly glow, like a live tape
    el.classList.remove('tick-flash');
    void el.offsetWidth;
    el.classList.add('tick-flash');
  };
  // The strip scrolls coins on its own — no LIVE badge; the fading edges of the
  // bar already frame the tape cleanly.
  if (!tickerAssets.length) {
    const r = await BB.api('/api/markets');
    if (r.assets) {
      tickerAssets = pickTickerAssets(r.assets);
      render();
    }
  } else render();
  setInterval(async () => {
    const r = await BB.api('/api/markets', { silent: true });
    if (r.assets) {
      const map = {}; r.assets.forEach(a => map[a.id] = a);
      tickerAssets.forEach(a => { if (map[a.id]) Object.assign(a, map[a.id]); });
      render();
    }
  }, 20000);
}

// ---------- announcement ----------
// ---------- reveal on scroll ----------
// ---------- footer entrance ----------
// The footer rises into place as one block. Same fail-safes as initReveal: if the
// observer never fires (old browser, hidden tab, print) the footer is revealed anyway.
function initFooterMotion() {
  const foot = $('#site-footer'); if (!foot) return;
  const show = () => foot.classList.add('in-view');
  if (!('IntersectionObserver' in window)) { show(); return; }
  const io = new IntersectionObserver(entries => {
    entries.forEach(e => { if (e.isIntersecting) { show(); io.disconnect(); } });
  }, { threshold: 0.06 });
  io.observe(foot);
  setTimeout(show, 3000);
  addEventListener('beforeprint', show);
}

function initReveal() {
  const io = new IntersectionObserver(entries => {
    entries.forEach(e => { if (e.isIntersecting) { e.target.classList.add('visible'); io.unobserve(e.target); } }); 
  }, { threshold: 0.08, rootMargin: '0px 0px -5% 0px' });

  const targets = $$('.reveal, .stagger');
  // Motion everywhere: every content card and section header animates up as it
  // enters the viewport, lightly staggered — no dead, static-looking sections.
  $$('.card, .section-head').forEach((el, i) => {
    if (el.classList.contains('reveal') || el.classList.contains('stagger')) return;
    el.classList.add('reveal');
    el.style.transitionDelay = (i % 4) * 70 + 'ms';
    targets.push(el);
  });
  targets.forEach(el => io.observe(el));

  // FAIL-SAFE: nothing may ever stay invisible. Content that is already on screen
  // is revealed immediately, and anything still hidden after a short grace period
  // is force-revealed — so a missed observer, a slow script, an anchor jump or a
  // print all still show the content instead of a blank section.
  const reveal = el => el.classList.add('visible');
  const revealInView = () => targets.forEach(el => {
    const r = el.getBoundingClientRect();
    if (r.top < innerHeight && r.bottom > 0) reveal(el);
  });
  revealInView();
  addEventListener('scroll', revealInView, { passive: true });
  addEventListener('resize', revealInView, { passive: true });
  setTimeout(() => targets.forEach(reveal), 2500);      // last-resort timer
  addEventListener('beforeprint', () => targets.forEach(reveal));
}

// ---------- animated counters ----------
// The header is sticky, so once the page moves it needs to read as a solid bar
// sitting *over* the content rather than a panel blending into it: a touch more
// shadow and a slightly denser row. One rAF per scroll burst, no layout reads.
function initHeaderState() {
  const el = $('#site-header');
  if (!el) return;
  let queued = false;
  const apply = () => { queued = false; el.classList.toggle('is-scrolled', window.scrollY > 6); };
  addEventListener('scroll', () => { if (!queued) { queued = true; requestAnimationFrame(apply); } }, { passive: true });
  apply();
}

// Homepage jump bar: highlights the section currently under the reader and
// glides to the one they pick. Purely additive — the markup is a list of plain
// anchors, so it navigates even with scripting off.
function initHomeJump() {
  const bar = document.querySelector('.home-jump');
  if (!bar) return;
  const links = [...bar.querySelectorAll('a[href^="#"]')];
  const targets = links.map(a => document.querySelector(a.getAttribute('href'))).filter(Boolean);
  if (!targets.length) return;
  const setActive = id => links.forEach(a => {
    const on = a.getAttribute('href') === '#' + id;
    a.classList.toggle('active', on);
    if (on) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current');
  });
  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver(entries => {
      const best = entries.filter(e => e.isIntersecting)
        .sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
      if (best && best.target.id) setActive(best.target.id);
    }, { rootMargin: '-40% 0px -50% 0px', threshold: [0, .15, .5] });
    targets.forEach(t => io.observe(t));
  }
  links.forEach(a => a.addEventListener('click', () => setActive(a.getAttribute('href').slice(1))));
}

function initCounters() {
  const io = new IntersectionObserver(entries => {
    entries.forEach(e => {
      if (!e.isIntersecting) return;
      const el = e.target;
      // Only numeric targets are counters. Other components reuse data-count
      // as a key (e.g. the session countdowns on /sessions) — animating those
      // would overwrite live text with "NaN".
      if (!/^-?\d+(\.\d+)?$/.test(el.dataset.count || '')) { io.unobserve(el); return; }
      const target = parseFloat(el.dataset.count), dur = 1400, t0 = performance.now();
      const suffix = el.dataset.suffix || '', prefix = el.dataset.prefix || '';
      const isFloat = el.dataset.float === '1';
      const tick = t => {
        const p = Math.min(1, (t - t0) / dur), ease = 1 - Math.pow(1 - p, 3);
        const v = target * ease;
        el.textContent = prefix + (isFloat ? v.toFixed(1) : Math.round(v).toLocaleString()) + suffix;
        if (p < 1) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
      io.unobserve(el);
    });
  }, { threshold: 0.4 });
  $$('[data-count]').forEach(el => io.observe(el));
}

/* ============================================================
   LIVE CHAT — Smartsupp integration + built-in branded widget
   If a Smartsupp key is configured (Admin → Settings), the real
   Smartsupp script loads. Otherwise the built-in Blockchain
   Bullhorn support widget (same UX, logo avatar, admin-backed)
   handles conversations.
   ============================================================ */
const Chat = {
  convId: null, lastAt: 0, open: false, unread: 0, pollTimer: null, initialized: false, builtIn: false,

  injectSmartsupp(key) {
    window._smartsupp = window._smartsupp || {};
    window.smartsupp = function () { window._smartsupp.push(arguments); };
    window.smartsupp._key = key;
    // identify the visitor to chat agents when signed in
    try {
      if (BB.user) {
        window.smartsupp('name', BB.user.name || BB.user.email);
        window.smartsupp('email', BB.user.email);
      }
    } catch (e) { /* non-fatal */ }
    const s = document.createElement('script');
    s.async = true;
    s.src = 'https://www.smartsuppchat.com/loader.js';
    document.head.appendChild(s);
  },

  init() {
    if (Chat.initialized) return; Chat.initialized = true;
    // Our own launcher is always the branded one. Smartsupp, when configured,
    // keeps the conversation but its default bubble is hidden so the site never
    // shows a third-party chat icon next to the Bullhorn brand.
    Chat.ensureBuiltIn();
    if (BB.settings.smartsuppKey) {
      Chat.injectSmartsupp(BB.settings.smartsuppKey);
      Chat.externalPending = true;
      const seen = () => document.querySelector('iframe[src*="smartsupp"], iframe[id^="smartsupp"], div[id^="smartsupp"]');
      let waited = 0;
      const iv = setInterval(() => {
        if (seen()) {
          clearInterval(iv);
          Chat.externalPending = false;
          Chat.externalReady = true;
          const hide = () => { try { window.smartsupp('chat:hide'); } catch (e) { } };
          hide(); setTimeout(hide, 1200);
          try { window.smartsupp('on', 'chat:close', hide); } catch (e) { }
          if (Chat.pendingOpen) { Chat.pendingOpen = false; try { window.smartsupp('chat:open'); } catch (e) { } }
        } else if ((waited += 500) >= 20000) {
          clearInterval(iv);
          Chat.externalPending = false;
          Chat.activateBuiltIn();
          if (Chat.pendingOpen) { Chat.pendingOpen = false; Chat.toggle(true); }
        }
      }, 500);
      return;
    }
    Chat.activateBuiltIn();
  },

  // Starts the built-in conversation only when it is actually the transport.
  activateBuiltIn() {
    if (Chat.builtInActive) return; Chat.builtInActive = true;
    Chat.sync(true);
    Chat.pollTimer = setInterval(() => Chat.sync(), 5000);
  },

  // Opens Smartsupp when it is ready; otherwise queues the click and falls
  // back to the built-in widget after the watchdog gives up.
  openExternal() {
    if (Chat.externalReady && typeof window.smartsupp === 'function') {
      try { window.smartsupp('chat:open'); } catch (e) { }
      return;
    }
    Chat.pendingOpen = true;
  },

  // Built-in widget (Branded "Blockchain Bullhorn Support", logo avatar) — idempotent
  ensureBuiltIn() {
    if (Chat.builtIn) return; Chat.builtIn = true;
    const btn = document.createElement('button');
    btn.className = 'chat-launcher';
    btn.innerHTML = '<img class="chat-launcher-logo" src="/assets/img/brand/logo.png" alt="Blockchain Bullhorn">'
      + '<span class="chat-launcher-badge"><i class="fas fa-comment-dots"></i></span>'
      + '<span class="chat-unread" id="chatUnread">0</span>';
    btn.setAttribute('aria-label', 'Chat with Blockchain Bullhorn support');
    btn.title = 'Chat with us';
    const win = document.createElement('div');
    win.className = 'chat-window';
    win.innerHTML = `
      <div class="chat-head">
        <img src="/assets/img/brand/logo.png" alt="Blockchain Bullhorn Support">
        <div><b>Blockchain Bullhorn</b>
          <small><span class="live-dot" style="background:#7CFC9A"></span>${BB.settings.chatOnline ? 'Support online — replies in minutes' : 'We reply as soon as possible'}</small>
        </div>
        <button class="chat-close" aria-label="Close chat">&times;</button>
      </div>
      <div class="chat-msgs" id="chatMsgs"></div>
      <div class="chat-typing" id="chatTyping"><span></span><span></span><span></span></div>
      <div class="chat-input-bar">
        <input id="chatInput" type="text" placeholder="Type your message…" maxlength="800">
        <button id="chatSend" aria-label="Send"><i class="fas fa-paper-plane"></i></button>
      </div>
      <div class="chat-notice">Powered by Blockchain Bullhorn Support · replies also arrive by email</div>`;
    document.body.appendChild(btn);
    document.body.appendChild(win);

    btn.addEventListener('click', () => BB.openChat());
    $('.chat-close', win).addEventListener('click', () => Chat.toggle(false));
    const send = () => Chat.send();
    $('#chatSend').addEventListener('click', send);
    $('#chatInput').addEventListener('keydown', e => { if (e.key === 'Enter') send(); });

  },

  toggle(force) {
    const win = $('.chat-window');
    Chat.open = force !== undefined ? force : !Chat.open;
    if (Chat.open) {
      win.classList.add('open');
      Chat.unread = 0; Chat.renderUnread();
      Chat.sync(true);
      setTimeout(() => { const i = $('#chatInput'); if (i) i.focus(); }, 150);
    } else win.classList.remove('open');
  },

  renderUnread() {
    const b = $('#chatUnread'); if (!b) return;
    b.textContent = Chat.unread;
    b.classList.toggle('show', Chat.unread > 0);
  },

  async sync(scroll) {
    const r = await BB.api(`/api/chat/messages?after=${Chat.lastAt}`, { silent: true });
    if (!r.messages || !r.messages.length) return;
    const fresh = r.messages;
    Chat.lastAt = fresh[fresh.length - 1].at;
    const box = $('#chatMsgs'); if (!box) return;
    fresh.forEach(m => Chat.renderMsg(m));
    if (!Chat.open) {
      const userInvis = fresh.filter(m => m.from !== 'user').length;
      if (userInvis) { Chat.unread += userInvis; Chat.renderUnread(); }
    }
    Chat.scrollBottom();
    if (fresh.some(m => m.from === 'user')) {
      const t = $('#chatTyping'); if (t) { t.classList.add('show'); setTimeout(() => t && t.classList.remove('show'), 1600); }
    }
  },

  renderMsg(m) {
    const box = $('#chatMsgs'); if (!box) return;
    if ($(`[data-mid="${m.id}"]`, box)) return;
    const div = document.createElement('div');
    div.className = 'chat-msg from-' + (m.from === 'user' ? 'user' : m.from);
    div.dataset.mid = m.id;
    const who = m.from === 'admin' ? BB.esc(m.adminName || 'Support') : m.from === 'bot' ? 'Bullhorn Assistant' : 'You';
    div.innerHTML = `${BB.esc(m.text)}<span class="msg-meta">${who} · ${new Date(m.at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}</span>`;
    box.appendChild(div);
  },

  scrollBottom() {
    const box = $('#chatMsgs'); if (box) box.scrollTop = box.scrollHeight;
  },

  async send() {
    const inp = $('#chatInput'); if (!inp) return;
    const text = inp.value.trim(); if (!text) return;
    inp.value = '';
    // optimistic render
    Chat.renderMsg({ id: 'tmp' + Date.now(), from: 'user', text, at: Date.now() });
    Chat.scrollBottom();
    await BB.api('/api/chat/send', { method: 'POST', body: { text } });
    setTimeout(() => Chat.sync(), 1100);
  }
};

// The header height changes when the announcement bar is present (or wraps on a
// phone). Publish the measured height so fixed/sticky offsets stay in sync.
function syncHeaderHeight() {
  const h = document.querySelector('.site-header');
  if (!h) return;
  document.documentElement.style.setProperty('--header-real', Math.round(h.offsetHeight) + 'px');
}
window.addEventListener('resize', syncHeaderHeight);
window.addEventListener('orientationchange', () => setTimeout(syncHeaderHeight, 250));
// The header grows when the announcement bar appears and shrinks when it is empty,
// so watch the element itself instead of guessing when to re-measure.
if (typeof ResizeObserver !== 'undefined') {
  const startObserving = () => {
    const h = document.querySelector('.site-header');
    if (h) { new ResizeObserver(syncHeaderHeight).observe(h); syncHeaderHeight(); }
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', startObserving);
  else startObserving();
}

// ---------- announcement live-feed bar ----------
function renderAnnouncement() {
  const bar = $('#announce'); if (!bar) return;
  const items = (BB.settings.announcements || []).map(x => String(x || '').trim()).filter(Boolean);
  if (!items.length) { bar.classList.remove('show'); bar.innerHTML = ''; return; }
  bar.classList.add('show');
  syncHeaderHeight();
  bar.innerHTML = `<span class="announce-label"><i class="fas fa-bullhorn"></i><span>ANNOUNCEMENT${items.length > 1 ? 'S' : ''}</span></span>` +
    `<div class="announce-stage" id="announceStage"><div class="announce-item" id="announceItem"></div></div>` +
    (items.length > 1 ? `<span class="announce-count" id="announceCount">1/${items.length}</span>` : '');
  const stage = $('#announceStage'), item = $('#announceItem'), count = $('#announceCount');
  const FX = ['fx-roll', 'fx-fade', 'fx-wipe', 'fx-slide'];
  let idx = 0, fx = 0, paused = false, timer = null, phase = 'idle';
  // Hovering the bar pauses the feed so you can finish reading. It must never pause
  // the *entrance* animation: freezing that leaves the item sitting at translateY(110%)
  // — i.e. an empty strip — which is exactly what happened when the pointer happened to
  // rest on the bar at page load. Only an on-screen message may be paused.
  const canHover = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  const holdMs = t => Math.min(14000, Math.max(4200, 3200 + t.length * 55));
  // Pause-aware scheduler. `pausable` is only true while a message is being READ —
  // never during the in/out transition, because freezing mid-exit left the whole
  // strip blank while the pointer sat over the bar.
  const run = (fn, ms, pausable) => {
    const t0 = Date.now();
    const tick = () => {
      if (pausable && paused) { timer = setTimeout(tick, 250); return; }
      const left = ms - (Date.now() - t0);
      if (left > 0) timer = setTimeout(tick, Math.min(left + 1, 250)); else fn();
    };
    timer = setTimeout(tick, Math.min(ms + 1, 250));
  };
  const display = () => {
    const text = items[idx];
    item.className = 'announce-item';
    item.style.animationPlayState = '';
    item.textContent = text;
    phase = 'in';
    if (count) count.textContent = `${idx + 1}/${items.length}`;
    requestAnimationFrame(() => {
      const overflow = item.scrollWidth - stage.clientWidth;
      if (overflow > 24) {
        // long announcement → scrolls across in full, like a live feed
        const dur = Math.max(6, (stage.clientWidth + item.scrollWidth) / 55);
        item.style.setProperty('--fromX', (stage.clientWidth + 12) + 'px');
        item.style.setProperty('--toX', (-item.scrollWidth - 12) + 'px');
        item.style.animationDuration = dur + 's';
        item.classList.add('marquee');
        phase = 'hold';
        run(exit, (dur + 1.2) * 1000, true);
      } else {
        const effect = FX[fx++ % FX.length]; // rotate: roll → fade → wipe → slide
        item.classList.add(effect, 'in');
        setTimeout(() => { if (phase === 'in') phase = 'hold'; }, 900); // entrance done
        run(exit, holdMs(text), true);
      }
    });
  };
  const exit = () => {
    phase = 'out';
    const wasMarquee = item.classList.contains('marquee');
    item.classList.remove('in');
    if (wasMarquee) { item.classList.remove('marquee'); item.style.animationDuration = ''; item.classList.add('fx-fade'); }
    item.classList.add('out');
    run(() => { idx = (idx + 1) % items.length; display(); }, 800, false);
  };
  if (canHover) {
    bar.addEventListener('mouseenter', () => {
      paused = true;
      if (phase === 'hold') item.style.animationPlayState = 'paused';
    });
    bar.addEventListener('mouseleave', () => { paused = false; item.style.animationPlayState = ''; });
  }
  display();
}

// ---------- PWA: install + web push ----------
const PWA = {
  deferredPrompt: null,

  urlBase64ToUint8Array(b64) {
    const padding = '='.repeat((4 - b64.length % 4) % 4);
    const base64 = (b64 + padding).replace(/-/g, '+').replace(/_/g, '/');
    const raw = atob(base64), arr = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) arr[i] = raw.charCodeAt(i);
    return arr;
  },

  isIOS() { return /iphone|ipad|ipod/i.test(navigator.userAgent); },

  refreshBannerText() {
    const b = $('#bbInstallBanner'); if (!b) return;
    const t1 = b.querySelector('.ib-txt b'); if (t1) t1.textContent = BB.t('pwa.installTitle');
    const ts = b.querySelector('.ib-txt small span'); if (ts) ts.textContent = BB.t('pwa.installSub');
    const g = b.querySelector('.ib-go'); if (g) g.textContent = BB.t('pwa.installGo');
  },
  isStandalone() { return window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true; },

  async registerSW() {
    if (!('serviceWorker' in navigator)) return;
    try { await navigator.serviceWorker.register('/sw.js'); } catch (e) { /* offline support best-effort */ }
  },

  maybeInstallBanner() {
    if (this.isStandalone() || localStorage.getItem('bbInstallDismissed')) return;
    const show = (mode) => {
      if ($('#bbInstallBanner')) return;
      const b = document.createElement('div');
      b.id = 'bbInstallBanner';
      b.innerHTML = `
        <img src="/assets/img/brand/logo.png" alt="">
        <div class="ib-txt"><b data-i18n="pwa.installTitle">Get the Blockchain Bullhorn app</b>
          <small>${mode === 'ios' ? 'Tap <b>Share</b> then <b>Add to Home Screen</b>' : '<span data-i18n="pwa.installSub">Fast, full-screen, works offline</span>'}</small></div>
        ${mode === 'ios' ? '' : '<button class="ib-go" id="bbInstallGo" data-i18n="pwa.installGo">Install</button>'}
        <button class="ib-x" aria-label="Dismiss">✕</button>`;
      document.body.appendChild(b);
      const dismiss = () => { localStorage.setItem('bbInstallDismissed', '1'); b.remove(); };
      b.querySelector('.ib-x').addEventListener('click', dismiss);
      const go = $('#bbInstallGo');
      if (go) go.addEventListener('click', async () => {
        if (!PWA.deferredPrompt) return;
        PWA.deferredPrompt.prompt();
        const c = await PWA.deferredPrompt.userChoice;
        if (c && c.outcome === 'accepted') { localStorage.setItem('bbInstallDismissed', '1'); b.remove(); }
        PWA.deferredPrompt = null;
      });
      setTimeout(() => b.classList.add('show'), 600);
    };
    if (this.isIOS()) setTimeout(() => show('ios'), 2500);
    else if (this.deferredPrompt) setTimeout(() => show('android'), 600);   // Android/Chrome: banner + native install sheet
  },

  async notificationsModal() {
    const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
    if (!supported) return BB.toast('Notifications are not supported by this browser.', 'error');
    const cfg = await BB.api('/api/push/config', { silent: true });
    if (!cfg.ready) return BB.toast('Notifications are not set up on the server yet — try again soon.', 'error');
    const perm = Notification.permission;
    let sub = null;
    try { const reg = await navigator.serviceWorker.ready; sub = await reg.pushManager.getSubscription(); } catch (e) { /* noop */ }
    const body = `
      <div style="text-align:center;padding:6px 0 2px">
        <i class="fas fa-bell" style="font-size:34px;color:var(--gold-deep)"></i>
        <p class="muted" style="font-size:13.5px;line-height:1.6;margin:10px 0 4px">Get pop-up notifications for deposits, withdrawals, KYC results, bot activity and platform announcements — even when the app is closed.</p>
        <p class="small" style="font-size:12px">Status: <b>${perm === 'granted' && sub ? '<i class="fas fa-bell"></i> Enabled' : perm === 'denied' ? '<i class="fas fa-ban"></i> Blocked in browser settings' : 'Not enabled'}</b></p>
        ${PWA.isIOS() && !PWA.isStandalone() ? '<p class="small" style="font-size:11.5px;color:#b3541e">On iPhone/iPad, notifications require the installed app: tap Share ⬆️ → Add to Home Screen first.</p>' : ''}
        <div style="display:flex;gap:8px;justify-content:center;margin-top:14px">
          ${perm === 'denied' ? '' : (sub
            ? '<button class="btn btn-outline" id="nwOff">Turn Off</button>'
            : '<button class="btn btn-primary" id="nwOn">Enable Notifications</button>')}
          <button class="btn btn-ghost" data-close-modal>Close</button>
        </div>
      </div>`;
    const bd = BB.modal('Notifications', body);
    const cb = bd.querySelector('[data-close-modal]');
    if (cb) cb.addEventListener('click', () => bd.remove());
    const on = $('#nwOn', bd), off = $('#nwOff', bd);
    if (on) on.addEventListener('click', async () => {
      on.disabled = true; on.innerHTML = '<i class="fas fa-circle-notch fa-spin"></i>';
      try {
        const p = await Notification.requestPermission();
        if (p !== 'granted') throw new Error('Permission was not granted. Check your browser notification settings.');
        const reg = await navigator.serviceWorker.ready;
        const s2 = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: PWA.urlBase64ToUint8Array(cfg.publicKey) });
        const j = s2.toJSON();
        const r = await BB.api('/api/push/subscribe', { method: 'POST', body: { endpoint: j.endpoint, keys: j.keys } });
        if (!r.ok) throw new Error(r.error || 'Could not save the subscription.');
        bd.remove(); BB.toast('Notifications enabled', 'success');
      } catch (e) { BB.toast(e.message, 'error'); on.disabled = false; on.innerHTML = 'Enable Notifications'; }
    });
    if (off) off.addEventListener('click', async () => {
      try {
        if (sub) { await sub.unsubscribe(); await BB.api('/api/push/unsubscribe', { method: 'POST', body: { endpoint: sub.endpoint } }); }
        bd.remove(); BB.toast('Notifications turned off.', 'success');
      } catch (e) { BB.toast(e.message, 'error'); }
    });
  },

  init() {
    this.registerSW();
    window.addEventListener('beforeinstallprompt', e => {
      e.preventDefault();
      this.deferredPrompt = e;
      this.maybeInstallBanner();
    });
    window.addEventListener('appinstalled', () => { const b = $('#bbInstallBanner'); if (b) b.remove(); localStorage.setItem('bbInstallDismissed', '1'); });
    if (this.isIOS()) this.maybeInstallBanner();
    const openNotify = e => { e.preventDefault(); PWA.notificationsModal(); };
    const mn = $('#menuNotify'); if (mn) mn.addEventListener('click', openNotify);
    const doInstall = e => { e.preventDefault();
      if (PWA.deferredPrompt) { const dp = PWA.deferredPrompt; PWA.deferredPrompt = null; dp.prompt(); }
      else if (PWA.isIOS()) BB.toast('On iPhone/iPad: tap the Share button then "Add to Home Screen".', 'info');
      else if (PWA.isStandalone()) BB.toast('You already have the app installed', 'success');
      else BB.toast('Use your browser menu (⋮): "Install app" / "Add to Home screen".', 'info');
    };
    const mi = $('#menuInstall'); if (mi) mi.addEventListener('click', doInstall);
    const fn = $('#footNotify'); if (fn) fn.addEventListener('click', openNotify);
    const fi = $('#footInstall'); if (fi) fi.addEventListener('click', doInstall);
  }
};

// ---------- boot ----------
// ---------- instant-feeling navigation ----------
// Warm internal pages on hover/touch so the next click lands on a cached
// document. Capped at 40 pages so a stray sweep can't fill the browser cache.
const __prefetched = new Set();
function prefetchPage(href) {
  try {
    const u = new URL(href, location.href);
    if (u.origin !== location.origin) return;
    if (!/\.html?$|^\/[a-z-]*$/.test(u.pathname) || u.pathname.startsWith('/api')) return;
    if (__prefetched.has(u.pathname) || __prefetched.size > 40) return;
    __prefetched.add(u.pathname);
    const l = document.createElement('link');
    l.rel = 'prefetch'; l.href = u.pathname;
    document.head.appendChild(l);
  } catch (e) { /* malformed href — ignore */ }
}
['mouseover', 'touchstart'].forEach(ev =>
  document.addEventListener(ev, e => {
    const a = e.target && e.target.closest && e.target.closest('a[href]');
    if (a) prefetchPage(a.getAttribute('href'));
  }, { passive: true }));

// ---------- activity popups: keep the floor feeling busy ----------
// Small social-proof toasts (joins, purchases, market moves, session times) at
// randomised, believable intervals — the first after ~20-45s, then 45-150s
// apart, capped per page view. Never one-after-another, never on the console.
const ActivityPops = (() => {
  const KIND = {
    join: 'green', buy: 'gold', class: 'gold', kyc: 'green',
    mktUp: 'green', mktDn: 'red', sess: 'gold', bot: 'green'
  };
  const POOL = [
    { k: 'join', a: 'TC', t: 'Tobi from Lagos', s: 'just joined The Herd' },
    { k: 'buy', a: 'AO', t: 'Amara in London', s: 'got the Crypto Cheat Guide' },
    { k: 'join', a: 'CK', t: 'Chinedu from Abuja', s: 'just joined The Herd' },
    { k: 'mktUp', a: '₿', t: 'BTC moved +3.2% today', s: 'Live markets are streaming' },
    { k: 'class', a: 'SM', t: 'Sarah in Berlin', s: 'started Crypto Made Simple' },
    { k: 'kyc', a: 'DK', t: 'A trader in Houston', s: 'just verified their account' },
    { k: 'buy', a: 'EO', t: 'Emeka from Port Harcourt', s: 'booked the Elite Mentorship' },
    { k: 'mktDn', a: 'Ξ', t: 'ETH moved −2.1% today', s: 'Set an alert on the Markets page' },
    { k: 'bot', a: 'NK', t: 'A member in Johannesburg', s: 'connected a trading bot' },
    { k: 'sess', a: '▶', t: 'Live session on TikTok', s: '7–8 PM EST — see the schedule' },
    { k: 'join', a: 'HB', t: 'Halima from Kano', s: 'just joined The Herd' },
    { k: 'buy', a: 'GO', t: 'Grace in Toronto', s: 'got the Crypto Cheat Guide' },
    { k: 'mktUp', a: '◎', t: 'SOL moved +5.4% today', s: 'Live markets are streaming' },
    { k: 'class', a: 'RA', t: 'Rasheed from Ibadan', s: 'started Crypto Made Simple' }
  ];
  const AGO = ['just now', '1 min ago', '2 min ago', '3 min ago', 'just now', '5 min ago', '8 min ago'];
  let idx = Math.floor(Math.random() * POOL.length), shown = 0, timer = null, live = false;
  const MAX = 8;

  function next() { idx = (idx + 1 + Math.floor(Math.random() * 3)) % POOL.length; return POOL[idx]; }

  function toast() {
    if (live || shown >= MAX) return;
    const item = next();
    live = true; shown++;
    const el = document.createElement('div');
    el.className = 'bb-act bb-act-' + (KIND[item.k] || 'green');
    el.setAttribute('role', 'status');
    el.innerHTML = `<div class="bb-act-av">${item.a}</div>
      <div class="bb-act-tx"><b>${item.t}</b><small>${item.s} · ${AGO[Math.floor(Math.random() * AGO.length)]}</small></div>
      <button class="bb-act-x" aria-label="Dismiss">✕</button>`;
    document.body.appendChild(el);
    requestAnimationFrame(() => el.classList.add('show'));
    const close = () => {
      el.classList.remove('show');
      setTimeout(() => { el.remove(); live = false; }, 420);
    };
    el.querySelector('.bb-act-x').addEventListener('click', close);
    setTimeout(close, 8200);
  }

  function schedule() {
    if (shown >= MAX) return;
    const gap = shown === 0 ? 22000 + Math.random() * 23000 : 45000 + Math.random() * 105000;
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (document.hidden || live) { schedule(); return; }
      toast();
      schedule();
    }, gap);
  }

  return {
    init() {
      const p = location.pathname;
      if (/^\/(admin|telegram)/.test(p) || document.body.hasAttribute('data-no-activity')) return;
      if (document.querySelector('#bbTgNav')) return;   // mini-app shell has its own UI
      schedule();
    }
  };
})();

// Logged-in visitors should never see sign-up / log-in buttons. The header and
// footer already render per session; this covers hero/section CTAs and guards
// against stale pages restored from the back-forward cache.
function syncAuthVisibility() {
  if (!document.body) return;
  document.body.classList.toggle('bb-user', !!BB.user);
  if (!BB.user) return;
  $$('a.btn[href="/signup"], a.btn[href="/login"], .hero-cta a[href="/signup"], .hero-cta a[href="/login"]').forEach(a => {
    if (a.hasAttribute('data-no-swap')) return;
    a.href = '/dashboard';
    a.innerHTML = '<i class="fas fa-gauge-high"></i> <span data-i18n="hdr.dashboard">Go to Dashboard</span>';
    BB.applyLang();
  });
}
window.addEventListener('pageshow', e => {
  if (e.persisted) { renderHeader(); renderFooter(); syncAuthVisibility(); }
});

async function bootCommon() {
  if (window.PAGE_I18N) { for (const l of Object.keys(PAGE_I18N)) { I18N[l] = I18N[l] || {}; Object.assign(I18N[l], PAGE_I18N[l]); } }
  // First visit: follow the browser language when we actually support it — a
  // saved pick (the language menu) always wins; currency stays independent.
  if (!localStorage.getItem('bbLang')) {
    const cand = ((navigator.languages && navigator.languages[0]) || navigator.language || '').toLowerCase();
    const two = cand.slice(0, 2);
    if (two && two !== 'en' && LANGS.some(x => x.c === two)) {
      BB.lang = two;
      document.documentElement.lang = two;
      localStorage.setItem('bbLang', two);
    }
  }
  if (!I18N[BB.lang]) BB.lang = 'en';
  // translate the page synchronously at DOMContentLoaded — before first paint (no EN flash)
  // and before per-page boot handlers bind to nodes inside data-i18n-html blocks
  BB.applyLang();
  Motion.init();
  document.documentElement.lang = BB.lang;
  const [settingsR, meR, fxR] = await Promise.all([
    BB.api('/api/settings/public', { silent: true }),
    BB.api('/api/auth/me', { silent: true }),
    BB.api('/api/fx', { silent: true })
  ]);
  if (settingsR.ok) BB.settings = Object.assign(BB.settings, settingsR);
  if (meR.ok && meR.user) {
    BB.user = meR.user;
    // the country on the user's account determines the display currency
    if (!localStorage.getItem('bbCurSet')) {
      const iso = (CTRY.find(x => x.n === BB.user.country) || {}).c;
      if (iso && !localStorage.getItem('bbCountry')) BB.setCountry(iso, { toast: false });
    }
  } else if (!localStorage.getItem('bbCurSet') && !localStorage.getItem('bbCur')) {
    // silent first-visit currency detection from the visitor's location —
    // no UI, no prompt; a manual currency pick or signup country always wins later
    BB.api('/api/geo', { silent: true }).then(g => {
      if (g.ok && g.country && !localStorage.getItem('bbCurSet') && !localStorage.getItem('bbCur')) {
        BB.setCur(COUNTRY_CUR[g.country] || 'USD', false);
        renderHeader(); renderFooter();
      }
    }).catch(() => {});
  }
  if (fxR.ok && fxR.rates) {
    BB.fx.rates = fxR.rates; BB.fx.ready = true;
    BB.fx.rate = fxR.rates[BB.cur] || 1;
  }
  renderHeader();
  renderFooter();
  renderAnnouncement();
  BB.applyLang();
  BB.applyUsd();
  syncAuthVisibility();
  initReveal();
  initFooterMotion();
  initCounters();
  initHeaderState();
  initHomeJump();
  loadTicker();
  Chat.init();
  PWA.init();
  ActivityPops.init();
  // any element with data-open-chat opens the support live chat (Smartsupp or built-in)
  document.addEventListener('click', async e => {
    const t = e.target.closest('[data-open-chat]');
    if (t) { e.preventDefault(); BB.openChat(); return; }
    const fl = e.target.closest('#footLogout');
    if (!fl) return;
    e.preventDefault();
    fl.disabled = true;
    await BB.api('/api/auth/logout', { method: 'POST', body: {} });
    location.href = '/';
  });
  document.dispatchEvent(new CustomEvent('bb:ready'));
}

document.addEventListener('DOMContentLoaded', bootCommon);
