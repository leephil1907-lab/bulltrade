/* ============================================================
   Trading session — render + interaction smoke test
   ------------------------------------------------------------
   The terminal is ~600 lines of DOM wiring behind `bb:ready`: it
   paints the watchlist, the quote pair, the depth ladder, the
   blotter and the account bar. A single bad selector there
   leaves a half-drawn desk, and nothing else in the suite
   notices — the page still returns 200.

   This runs the real page in jsdom with canned API payloads and
   asserts what a trader would see: prices on screen, both books
   filled, the ticket switching sides from the quote pair.

   jsdom is a dev-only convenience, so the test skips cleanly when
   it is not installed:  npm i --no-save jsdom
   ============================================================ */
'use strict';

const fs = require('fs');
const path = require('path');

let JSDOM;
try { JSDOM = require('jsdom').JSDOM; } catch (e) {
  console.log('\n========== TRADE RENDER: skipped (jsdom not installed) ==========\n');
  process.exit(0);
}

const ROOT = path.join(__dirname, '..');
const HTML = fs.readFileSync(path.join(ROOT, 'public/trade.html'), 'utf8');
const PAGES = fs.readFileSync(path.join(ROOT, 'public/assets/js/i18n-pages.js'), 'utf8');
const COMMON = fs.readFileSync(path.join(ROOT, 'public/assets/js/common.js'), 'utf8');
const INLINE = [...HTML.matchAll(/<script(?![^>]*src=)[^>]*>([\s\S]*?)<\/script>/g)].pop()[1];

let pass = 0, fail = 0;
const problems = [];
const ok = (name, cond, extra) => {
  if (cond) pass++;
  else { fail++; problems.push(name + (extra !== undefined ? ' — ' + JSON.stringify(extra).slice(0, 160) : '')); }
};

const assets = [
  { id: 'cg-bitcoin', symbol: 'BTC', name: 'Bitcoin', category: 'crypto', logo: '/assets/img/coins/bitcoin.png', icon: null, tag: null, tradable: true, maxLeverage: 20, price: 64210.55, changePct: 1.84, change24h: 1160, spark: [], marketCap: 1260000000000, volume24h: 32000000000, high24h: 65100, low24h: 62100, marketState: '' },
  { id: 'cg-ethereum', symbol: 'ETH', name: 'Ethereum', category: 'crypto', logo: null, icon: null, tag: null, tradable: true, maxLeverage: 20, price: 3120.4, changePct: -0.62, change24h: -19.5, spark: [], marketCap: 375000000000, volume24h: 14000000000, high24h: 3210, low24h: 3080, marketState: '' },
  { id: 'cg-solana', symbol: 'SOL', name: 'Solana', category: 'crypto', logo: null, icon: null, tag: null, tradable: true, maxLeverage: 20, price: 148.22, changePct: 3.1, change24h: 4.5, spark: [], marketCap: 69000000000, volume24h: 3100000000, high24h: 151, low24h: 143, marketState: '' }
];
const candles = Array.from({ length: 60 }, (_, i) => {
  const c = 64000 + i * 12 + Math.sin(i / 3) * 180;
  return { t: Date.now() - (60 - i) * 3600000, o: c - 40, h: c + 90, l: c - 110, c, v: 100 + i };
});
const book = {
  ok: true, mode: 'demo',
  equity: { free: 9500, marginUsed: 500, unrealized: 25.5, spot: 0, coins: {}, inCopy: 0, equity: 10025.5 },
  tradingControls: { enabled: true, liveEnabled: true, maxLeverage: 10, maxOrderUsd: 1000000 },
  positions: [{
    id: 'p_1', userId: 'u1', mode: 'demo', assetId: 'cg-bitcoin', symbol: 'BTC', name: 'Bitcoin', side: 'buy',
    qty: 0.0155, entry: 63800, leverage: 5, margin: 500, fee: 9.9, tp: null, sl: null,
    openedAt: Date.now() - 3600000, status: 'open', orderType: 'market',
    currentPrice: 64210.55, pnl: 25.5, pnlPct: 5.1, liquidationPrice: 52000
  }],
  orders: [{ id: 'o_1', symbol: 'ETH', side: 'buy', type: 'limit', limitPrice: 3000, notional: 600, leverage: 3, createdAt: Date.now() - 600000, mode: 'demo' }],
  recentTrades: [{ at: Date.now() - 7200000, symbol: 'BTC', action: 'close', side: 'buy', price: 63900, notional: 900, fee: 0.9, pnl: 12.4, reason: 'manual', mode: 'demo' }],
  feeRate: 0.001
};

function boot(loggedIn) {
  const dom = new JSDOM(HTML, { url: 'http://localhost:3000/trade', runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window;
  const errors = [];
  w.addEventListener('error', e => errors.push(String(e.error || e.message)));
  w.addEventListener('unhandledrejection', e => errors.push('rejection: ' + String(e.reason)));
  w.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
  w.IntersectionObserver = class { observe() {} unobserve() {} disconnect() {} };
  w.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
  w.scrollTo = () => {};
  w.Element.prototype.scrollIntoView = () => {};
  w.HTMLCanvasElement.prototype.getContext = () => null;
  w.CandleChart = class { setData() {} setIndicators() {} draw() {} resize() {} };
  w.navigator.serviceWorker = { register: () => Promise.resolve(), addEventListener() {} };
  w.confirm = () => false;
  w.fetch = async input => {
    const url = String(input);
    const reply = o => ({ ok: true, json: async () => o });
    if (url.includes('/api/auth/me')) return reply({ ok: true, user: loggedIn ? { id: 'u1', name: 'Desk Test', email: 'desk@example.com', role: 'user', kycStatus: 'approved', avatarColor: '#4cc9f0' } : null });
    if (url.includes('/api/settings/public')) return reply({ ok: true, announcements: [], siteName: 'Blockchain Bullhorn', trading: { maxLeverage: 10 } });
    if (url.includes('/api/markets/candles')) return reply({ ok: true, candles });
    if (url.includes('/api/markets')) return reply({ ok: true, assets });
    if (url.includes('/api/trading/state')) return reply(loggedIn ? book : { ok: false, error: 'auth required' });
    return reply({ ok: true });
  };
  try { w.eval(PAGES); } catch (e) { errors.push('i18n-pages: ' + e.message); }
  try { w.eval(COMMON + '\n;try{window.$=$;window.$$=$$;}catch(e){}'); } catch (e) { errors.push('common.js: ' + e.message); }
  try { w.eval(INLINE); } catch (e) { errors.push('inline: ' + e.message); }
  return { w, errors };
}

const wait = ms => new Promise(r => setTimeout(r, ms));
const num = s => Number(String(s).replace(/[^0-9.-]/g, ''));

(async () => {
  // ---------------- signed in, with a funded demo book ----------------
  {
    const { w, errors } = boot(true);
    await wait(700);
    const $ = s => w.document.querySelector(s);
    const txt = s => ($(s) ? $(s).textContent.trim() : '');
    const money = s => num(txt(s));

    ok('member: no script errors', errors.length === 0, errors);
    ok('member: page has one h1 (Trading Terminal)', w.document.querySelectorAll('h1').length === 1 && txt('h1') === 'Trading Terminal', txt('h1'));
    ok('member: watchlist renders a row per live asset', w.document.querySelectorAll('.asset-row').length === assets.length, w.document.querySelectorAll('.asset-row').length);
    ok('member: each row quotes a bid and an ask', w.document.querySelectorAll('.asset-row .ar-bid').length === assets.length && w.document.querySelectorAll('.asset-row .ar-ask').length === assets.length);
    ok('member: watchlist bid < ask on the selected instrument',
      num($('.asset-row .ar-bid').textContent) < num($('.asset-row .ar-ask').textContent),
      [num($('.asset-row .ar-bid').textContent), num($('.asset-row .ar-ask').textContent)]);
    ok('member: chart head shows the live mark', txt('#headPrice').startsWith('$') && money('#headPrice') > 0, txt('#headPrice'));
    ok('member: quote pair shows sell < buy', money('#qpSellPx') > 0 && money('#qpSellPx') < money('#qpBuyPx'), [txt('#qpSellPx'), txt('#qpBuyPx')]);
    ok('member: quote meta prints spread and 24h change', /Spread/.test(txt('#qpSpread')) && /24h/.test(txt('#qpChg')), [txt('#qpSpread'), txt('#qpChg')]);
    ok('member: instrument strip lists symbols', w.document.querySelectorAll('#chartStrip .inst-tab').length === assets.length, w.document.querySelectorAll('#chartStrip .inst-tab').length);
    ok('member: depth ladder fills both sides (7 levels each)', w.document.querySelectorAll('#obAsks .ob-row').length === 7 && w.document.querySelectorAll('#obBids .ob-row').length === 7,
      [w.document.querySelectorAll('#obAsks .ob-row').length, w.document.querySelectorAll('#obBids .ob-row').length]);
    ok('member: depth shows a mid price and a buy/sell ratio', money('#obMid') > 0 && /B \d+%/.test(txt('#obRatioBL')), [txt('#obMid'), txt('#obRatioBL')]);

    ok('member: account bar — balance is equity less floating P/L', money('#acctBalance') === money('#acctEquity') - money('#acctPnl'), [txt('#acctBalance'), txt('#acctEquity'), txt('#acctPnl')]);
    ok('member: account bar fills equity / margin / free margin', money('#acctEquity') > 0 && money('#acctMargin') === 500 && money('#acctFree') === 9500,
      [txt('#acctEquity'), txt('#acctMargin'), txt('#acctFree')]);
    ok('member: margin level = equity / margin', /^\d+(\.\d+)?%$/.test(txt('#acctLevel')) && Math.abs(parseFloat(txt('#acctLevel')) - 2005.1) < 0.2, txt('#acctLevel'));
    ok('member: floating P/L is signed and coloured', /^\+/.test(txt('#acctPnl')) && /pos/.test($('#acctPnl').className), [txt('#acctPnl'), $('#acctPnl').className]);
    ok('member: account chip names the book and free cash', /DEMO/.test(txt('#walletBadge')) && /free/.test(txt('#walletBadge')), txt('#walletBadge'));
    ok('member: CTA is funding once KYC is approved', txt('#acctCta') === 'Fund account' && $('#acctCta').getAttribute('href') === '/funding', txt('#acctCta'));

    ok('member: blotter renders the open position as a desk row', w.document.querySelectorAll('#bookPositions tbody tr').length === 1);
    ok('member: position row shows entry, mark and commission',
      txt('#bookPositions tbody tr td:nth-child(5)') !== '' && txt('#bookPositions tbody tr td:nth-child(8)').startsWith('$'),
      [txt('#bookPositions tbody tr td:nth-child(5)'), txt('#bookPositions tbody tr td:nth-child(8)')]);
    ok('member: position P/L matches the book', txt('#bookPositions tbody tr td:nth-child(9)').includes('25.50'), txt('#bookPositions tbody tr td:nth-child(9)'));
    ok('member: pending order count is on the tab', txt('#cntOrd') === '1' && txt('#cntPos') === '1', [txt('#cntPos'), txt('#cntOrd')]);
    ok('member: blotter is stamped with an update time', /^Updated \d/.test(txt('#bookMeta')), txt('#bookMeta'));
    ok('member: UTC clock is running', /^\d\d:\d\d:\d\d UTC$/.test(txt('#termClock')), txt('#termClock'));

    // the quote pair must drive the ticket
    $('#qpSell').dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
    ok('interaction: tapping Sell arms the ticket for a short',
      /active/.test($('#sideSell').className) && !/active/.test($('#sideBuy').className) && txt('#placeBtn') === 'Sell / Short',
      [$('#sideSell').className, txt('#placeBtn')]);
    ok('interaction: the Sell quote is marked as the chosen side', /active/.test($('#qpSell').className), $('#qpSell').className);
    $('#qpBuy').dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
    ok('interaction: tapping Buy arms the ticket for a long', txt('#placeBtn') === 'Buy / Long', txt('#placeBtn'));

    $('#tapeToggle').dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
    ok('interaction: time & sales expands', $('#obTape').hidden === false && $('#tapeToggle').getAttribute('aria-expanded') === 'true');
    $('#tapeToggle').dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
    ok('interaction: time & sales collapses again', $('#obTape').hidden === true);

    ok('member: still no script errors after interacting', errors.length === 0, errors);
    w.close();
  }

  // ---------------- signed out: public preview ----------------
  {
    const { w, errors } = boot(false);
    await wait(700);
    const $ = s => w.document.querySelector(s);
    const txt = s => ($(s) ? $(s).textContent.trim() : '');

    ok('guest: no script errors', errors.length === 0, errors);
    ok('guest: prices are still shown (public preview)', w.document.querySelectorAll('.asset-row').length === assets.length && txt('#headPrice').startsWith('$'), [w.document.querySelectorAll('.asset-row').length, txt('#headPrice')]);
    ok('guest: the ticket is replaced by a sign-up card', !!$('#orderPanel .kyc-lock') && !$('#orderAmount'));
    ok('guest: sign-up card links to /signup', ($('#orderPanel a.btn') || {}).getAttribute('href') === '/signup', ($('#orderPanel a.btn') || {}).getAttribute('href'));
    ok('guest: account bar stays blank instead of inventing numbers', ['#acctBalance', '#acctEquity', '#acctMargin', '#acctFree', '#acctLevel', '#acctPnl'].every(s => txt(s) === '—'),
      ['#acctBalance', '#acctEquity', '#acctLevel'].map(txt));
    ok('guest: CTA invites the demo', /Start free/.test(txt('#acctCta')) && $('#acctCta').getAttribute('href') === '/signup', txt('#acctCta'));
    ok('guest: account chip says public preview', /Public preview/.test(txt('#walletBadge')), txt('#walletBadge'));
    ok('guest: depth ladder still runs on live prices', w.document.querySelectorAll('#obAsks .ob-row').length === 7);
    ok('guest: no NaN anywhere on the desk', !/NaN/.test(w.document.body.textContent), 'NaN');
    w.close();
  }

  if (fail) { console.log('\nFAILURES:'); problems.forEach(p => console.log('  ✗ ' + p)); }
  console.log(`\n========== TRADE RENDER: ${pass} passed, ${fail} failed ==========\n`);
  process.exit(fail === 0 ? 0 : 1);
})();
