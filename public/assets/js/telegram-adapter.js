/* ===========================================================================
   Telegram Mini App adapter — makes the main site feel native when it is
   opened inside the Telegram app (Bot: @BBullhornBot).
   Loaded on every page by a server-side injection (like premium.css), but it
   exits immediately on the ordinary website: zero behaviour change outside
   Telegram. Inside Telegram it provides:
     1. Deep-link routing  — t.me/BBullhornBot/app?startapp=<key> lands on the
        matching site route (whitelisted targets only).
     2. Chrome control     — ready/expand, vertical-swipe lock, BackButton.
     3. Brand theme        — fixed to the Blockchain Bullhorn identity (cream /
        espresso / green / gold), exactly like the /telegram mini app. The
        palette never follows Telegram's dark themes (site colour standard).
     4. Safe areas         — contentSafeAreaInset/safeAreaInset -> --tg-safe-*.
     5. Bottom navigation  — 5 tabs (Home / Markets / Trade / CMF / Account).
   The /telegram page runs its own compact shell and is left untouched apart
   from the deep-link router.
   =========================================================================== */
(function () {
  'use strict';

  var VERSION = '1';
  var TG_SDK = 'https://telegram.org/js/telegram-web-app.js';

  // Deep-link whitelist: t.me/BBullhornBot/app?startapp=<key> -> fixed route.
  // start_param is untrusted input, so it can only ever pick one of these
  // literal paths — free text never becomes a navigation target.
  var ROUTES = {
    home: '/', markets: '/markets', trade: '/trade', terminal: '/trade',
    cmf: '/cmf-engine', bots: '/trading-bots', dashboard: '/dashboard',
    account: '/dashboard', portfolio: '/dashboard', store: '/store',
    signup: '/signup', community: '/community', mentorship: '/mentorship',
    academy: '/academy', learn: '/academy', sessions: '/sessions', funding: '/funding'
  };

  var path = location.pathname.replace(/\/+$/, '') || '/';
  var onMiniAppPage = path === '/telegram';

  function startParam() {
    var m = location.search.match(/[?&](?:tgWebAppStartParam|startapp)=([^&]*)/);
    if (m) { try { return decodeURIComponent(m[1]); } catch (e) { return m[1]; } }
    try {
      var tg = window.Telegram && window.Telegram.WebApp;
      if (tg && tg.initDataUnsafe && tg.initDataUnsafe.start_param) return String(tg.initDataUnsafe.start_param);
    } catch (e) { /* ignore */ }
    return '';
  }

  function routeStartParam() {
    var key = (startParam() || '').toLowerCase();
    if (!/^[a-z0-9_-]{1,64}$/.test(key)) return;
    var dest = ROUTES[key];
    if (!dest) return; // unknown key: stay put
    if ((dest.replace(/\/+$/, '') || '/') === path) return;
    location.replace(dest);
  }

  function detect() {
    try { if (sessionStorage.getItem('bbInTg') === '1') return true; } catch (e) { /* ignore */ }
    // Telegram appends its launch parameters to the mini app URL on open.
    if (/[?&]tgWebApp(Data|Platform|Version|ThemeParams|StartParam)=/.test(location.search)) return true;
    if (/Telegram/i.test(navigator.userAgent || '')) return true;
    return false;
  }

  if (!detect()) return; // ordinary website — nothing to do
  try { sessionStorage.setItem('bbInTg', '1'); } catch (e) { /* ignore */ }

  // Deep links route even on /telegram (before its own shell boots).
  routeStartParam();
  if (onMiniAppPage) return;

  document.documentElement.classList.add('telegram-mini-app');

  // ---- stylesheet (only fetched inside Telegram) -------------------------
  var css = document.createElement('link');
  css.rel = 'stylesheet';
  css.href = '/assets/css/telegram.css?v=' + VERSION;
  document.head.appendChild(css);

  // ---- brand theme: fixed identity, never follows Telegram dark themes ---
  var BRAND = {
    bg: '#f8f1e0', panel: '#ffffff', ink: '#3f140c', dim: '#6e5a4c',
    green: '#1ba94b', gold: '#d3a877'
  };

  function applyBrandVars() {
    var s = document.documentElement.style;
    s.setProperty('--tg-color-scheme', 'light');
    s.setProperty('--tg-bg-color', BRAND.bg);
    s.setProperty('--tg-text-color', BRAND.ink);
    s.setProperty('--tg-hint-color', BRAND.dim);
    s.setProperty('--tg-link-color', BRAND.green);
    s.setProperty('--tg-button-color', BRAND.green);
    s.setProperty('--tg-button-text-color', '#ffffff');
    s.setProperty('--tg-secondary-bg-color', BRAND.panel);
    s.setProperty('--tg-section-bg-color', BRAND.panel);
  }

  function applySafeAreas(tg) {
    var s = document.documentElement.style;
    var sa = tg.safeAreaInset || {};
    var ca = tg.contentSafeAreaInset || {};
    s.setProperty('--tg-safe-t', Math.max(sa.top || 0, ca.top || 0) + 'px');
    s.setProperty('--tg-safe-b', Math.max(sa.bottom || 0, ca.bottom || 0) + 'px');
    s.setProperty('--tg-safe-l', Math.max(sa.left || 0, ca.left || 0) + 'px');
    s.setProperty('--tg-safe-r', Math.max(sa.right || 0, ca.right || 0) + 'px');
  }

  function injectBottomNav() {
    if (document.getElementById('bbTgNav') || !document.body) return;
    var items = [
      { href: '/', label: 'Home', icon: 'fa-home' },
      { href: '/markets', label: 'Markets', icon: 'fa-chart-line' },
      { href: '/trade', label: 'Trade', icon: 'fa-exchange-alt' },
      { href: '/cmf-engine', label: 'CMF', icon: 'fa-calculator' },
      { href: '/dashboard', label: 'Account', icon: 'fa-user' }
    ];
    var nav = document.createElement('nav');
    nav.id = 'bbTgNav';
    nav.className = 'bb-tg-nav';
    nav.setAttribute('aria-label', 'App navigation');
    nav.innerHTML = '<div class="bb-tg-nav-inner">' + items.map(function (it) {
      var active = it.href === path;
      return '<a class="bb-tg-nav-item' + (active ? ' active' : '') + '" href="' + it.href + '">' +
        '<i class="fas ' + it.icon + '" aria-hidden="true"></i><span>' + it.label + '</span></a>';
    }).join('') + '</div>';
    document.body.appendChild(nav);
  }

  function wire(tg) {
    applyBrandVars();
    try { tg.setHeaderColor(BRAND.bg); } catch (e) { /* older client */ }
    try { tg.setBackgroundColor(BRAND.bg); } catch (e) { /* older client */ }
    if (tg.setBottomBarColor) { try { tg.setBottomBarColor(BRAND.bg); } catch (e) { /* older client */ } }
    if (tg.disableVerticalSwipes) { try { tg.disableVerticalSwipes(); } catch (e) { /* older client */ } }
    applySafeAreas(tg);
    if (tg.BackButton) {
      tg.BackButton.onClick(function () {
        if (history.length > 1) history.back(); else tg.close();
      });
      if (path === '/') tg.BackButton.hide(); else tg.BackButton.show();
    }
    // Brand-locked: theme changes are acknowledged but never recolour the site.
    tg.onEvent('themeChanged', applyBrandVars);
    tg.onEvent('safeAreaChanged', function () { applySafeAreas(tg); });
    tg.onEvent('contentSafeAreaChanged', function () { applySafeAreas(tg); });
    try { tg.ready(); tg.expand(); } catch (e) { /* older client */ }
  }

  function boot() {
    var tg = window.Telegram && window.Telegram.WebApp;
    if (tg && typeof tg.ready === 'function') { wire(tg); return; }
    var tries = 0;
    (function wait() {
      tg = window.Telegram && window.Telegram.WebApp;
      if (tg && typeof tg.ready === 'function') return wire(tg);
      if (++tries > 100) return; // give up quietly — the page still works
      setTimeout(wait, 50);
    })();
  }

  if (document.body) injectBottomNav();
  else document.addEventListener('DOMContentLoaded', injectBottomNav);

  // Load the official SDK only for Telegram sessions.
  var s = document.createElement('script');
  s.src = TG_SDK;
  s.async = true;
  s.onload = boot;
  s.onerror = injectBottomNav; // nav still works without the SDK
  document.head.appendChild(s);
})();
