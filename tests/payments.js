'use strict';
/**
 * Card / bank on-ramp suite (hosted checkout).
 *
 * Runs fully offline: a local mock stands in for the provider's REST API
 * (MOONPAY_API_BASE) so the server-side re-verification, the amount credited,
 * idempotency and the fail-closed paths are all exercised for real. Webhooks are
 * really HMAC-signed, and the checkout URL signature is recomputed here.
 *
 *   node tests/payments.js
 */
const { spawn } = require('child_process');
const http = require('http');
const net = require('net');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');
let pass = 0, fail = 0;

function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✔', name); }
  else { fail++; console.log('  ✘ FAIL:', name, extra !== undefined ? JSON.stringify(extra).slice(0, 300) : ''); }
}

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

async function hit(base, method, p, { body, headers, raw } = {}) {
  const res = await fetch(base + p, {
    method,
    redirect: 'manual',
    headers: Object.assign({ 'Content-Type': 'application/json' }, headers || {}),
    body: raw !== undefined ? raw : (body ? JSON.stringify(body) : undefined),
    signal: AbortSignal.timeout(15000)
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch (e) { /* not JSON */ }
  const setCookies = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
  return { status: res.status, json, text, setCookies };
}

const cookieOf = r => (String((r.setCookies[0] || '')).split(';')[0]) || '';
const hmac = (str, key) => crypto.createHmac('sha256', key).update(String(str), 'utf8');

const API_KEY = 'pk_test_abc123';
const SECRET = 'sk_test_secret_1';
const HOOK_KEY = 'whk_test_9000';
const WALLET = 'bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh';
const PLATFORM_BTC = 'bc1qplatformdepositaddressxxxxxxxxxxxxx';

(async () => {
  const port = await freePort();
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bb-pay-'));
  const base = `http://127.0.0.1:${port}`;
  const adminEmail = 'admin@example.com';
  const adminPass = 'Pay-' + crypto.randomBytes(9).toString('base64url');

  // ---- mock provider API -------------------------------------------------
  const providerTx = {}; // id -> { status, amount, ref, fail }
  const providerCalls = [];
  const provider = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    const m = u.pathname.match(/^\/v1\/transactions\/(.+)$/);
    if (!m) { res.writeHead(404, { 'Content-Type': 'application/json' }); return res.end('{"error":"not found"}'); }
    const id = decodeURIComponent(m[1]);
    providerCalls.push(id);
    const spec = providerTx[id];
    if (!spec) { res.writeHead(404, { 'Content-Type': 'application/json' }); return res.end('{"error":"unknown"}'); }
    if (spec.fail) { res.writeHead(500, { 'Content-Type': 'application/json' }); return res.end('{"error":"boom"}'); }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      id, status: spec.status || 'completed', baseCurrencyAmount: spec.amount,
      baseCurrencyCode: 'usd', currencyCode: 'btc', externalTransactionId: spec.ref
    }));
  });
  await new Promise(r => provider.listen(0, '127.0.0.1', r));
  const providerPort = provider.address().port;

  const server = spawn(process.execPath, ['server.js'], {
    cwd: ROOT,
    env: {
      ...process.env,
      PORT: String(port), HOST: '127.0.0.1', DATA_DIR: dataDir, NODE_ENV: 'production',
      ADMIN_EMAIL: adminEmail, ADMIN_PASSWORD: adminPass,
      JWT_SECRET: crypto.randomBytes(32).toString('hex'),
      BACKUP_REPO: '', BACKUP_TOKEN: '', RATE_LIMIT: 'off',
      SITE_URL: 'https://pay.example',
      MOONPAY_API_BASE: `http://127.0.0.1:${providerPort}`,
      MOONPAY_WIDGET_BASE: 'https://widget.test',
      NOTIFY_EMAIL: 'owner@example.com', SUPPORT_EMAIL: 'support@example.com',
      SMTP_HOST: '', SMTP_USER: '', SMTP_PASS: '',
      EMAIL_TRANSPORT: 'smtp', SENDGRID_API_KEY: '', MAIL_RELAY_URL: ''
    },
    stdio: ['ignore', 'pipe', 'pipe']
  });

  let serverLog = '';
  server.stdout.on('data', d => { serverLog += d; });
  server.stderr.on('data', d => { serverLog += d; });

  const cleanup = () => {
    try { server.kill('SIGTERM'); } catch (e) {}
    try { provider.close(); } catch (e) {}
    try { fs.rmSync(dataDir, { recursive: true, force: true }); } catch (e) {}
  };
  process.on('exit', cleanup);
  process.on('SIGINT', () => { cleanup(); process.exit(130); });

  const deadline = Date.now() + 30000;
  let up = false;
  while (Date.now() < deadline) {
    try { if ((await hit(base, 'GET', '/healthz')).status === 200) { up = true; break; } } catch (e) {}
    await new Promise(r => setTimeout(r, 250));
  }
  if (!up) { console.error('Server did not start.\n' + serverLog.slice(-3000)); cleanup(); process.exit(1); }

  const hookPayload = (obj) => {
    const raw = JSON.stringify(obj);
    return { raw, sig: hmac(raw, HOOK_KEY).digest('hex') };
  };

  const balanceOf = async (cookie) => {
    const s = await hit(base, 'GET', '/api/funding/summary', { headers: { Cookie: cookie } });
    return s.json && s.json.live ? Number(s.json.live.free) : null;
  };

  console.log('\nCard / bank on-ramp\n');

  // ---- 1. unconfigured: invisible ---------------------------------------
  let r = await hit(base, 'GET', '/api/settings/public');
  ok('payments are off before configuration', r.json && r.json.payments && r.json.payments.moonpay.enabled === false, r.json && r.json.payments);

  r = await hit(base, 'POST', '/api/auth/login', { body: { email: adminEmail, password: adminPass } });
  const adminCookie = cookieOf(r);
  ok('admin login', r.status === 200 && !!adminCookie, r.text.slice(0, 150));

  r = await hit(base, 'POST', '/api/auth/signup', { body: { email: 'buyer@example.com', password: 'Str0ngPass1!', name: 'Buyer', agree: true } });
  const userCookie = cookieOf(r);
  ok('control: buyer account created', r.status === 200 && !!userCookie, r.text.slice(0, 150));

  r = await hit(base, 'POST', '/api/payments/onramp', { headers: { Cookie: userCookie }, body: { amountUsd: 100, asset: 'BTC', mode: 'wallet', walletAddress: WALLET } });
  ok('checkout refuses to start while unconfigured', r.status === 400, r.text.slice(0, 150));

  // ---- 2. configuration --------------------------------------------------
  const saveSettings = async (payments, addresses) => {
    const settings = { payments: { moonpay: payments } };
    if (addresses) settings.depositAddresses = addresses;
    return hit(base, 'POST', '/api/admin/settings', { headers: { Cookie: adminCookie }, body: { settings } });
  };

  r = await saveSettings({ enabled: true, apiKey: 'pk bad key', secretKey: 'sk bad key', webhookKey: '', autoCredit: true });
  r = await hit(base, 'GET', '/api/settings/public');
  ok('keys containing illegal characters are discarded (and enable nothing)', r.json && r.json.payments.moonpay.enabled === false, r.json && r.json.payments);

  r = await saveSettings({ enabled: true, apiKey: API_KEY, secretKey: SECRET, webhookKey: HOOK_KEY, autoCredit: true }, { BTC: PLATFORM_BTC });
  ok('admin can save the on-ramp keys', r.status === 200, r.text.slice(0, 200));

  r = await hit(base, 'GET', '/api/settings/public');
  const pub = (r.json && r.json.payments && r.json.payments.moonpay) || {};
  ok('public settings expose the publishable key', pub.enabled === true && pub.apiKey === API_KEY, pub);
  ok('public settings list the supported coins', Array.isArray(pub.coins) && pub.coins.some(c => c.asset === 'BTC'), pub.coins);
  ok('the secret key is never published', !r.text.includes(SECRET), 'secret leaked');
  ok('the webhook key is never published', !r.text.includes(HOOK_KEY), 'webhook key leaked');

  // ---- 3. checkout links ------------------------------------------------
  r = await hit(base, 'POST', '/api/payments/onramp', { headers: { Cookie: userCookie }, body: { amountUsd: 10, asset: 'BTC', mode: 'wallet', walletAddress: WALLET } });
  ok('an amount below the minimum is refused', r.status === 400, r.text.slice(0, 150));

  r = await hit(base, 'POST', '/api/payments/onramp', { headers: { Cookie: userCookie }, body: { amountUsd: 100, asset: 'XYZ', mode: 'wallet', walletAddress: WALLET } });
  ok('an unsupported coin is refused', r.status === 400, r.text.slice(0, 150));

  r = await hit(base, 'POST', '/api/payments/onramp', { headers: { Cookie: userCookie }, body: { amountUsd: 100, asset: 'BTC', mode: 'wallet', walletAddress: 'x' } });
  ok('a nonsense destination address is refused', r.status === 400, r.text.slice(0, 150));

  r = await hit(base, 'POST', '/api/payments/onramp', { headers: { Cookie: userCookie }, body: { amountUsd: 100, asset: 'BTC', mode: 'wallet', walletAddress: WALLET } });
  ok('own-wallet purchase needs no platform KYC', r.status === 200 && !!r.json.url, r.text.slice(0, 200));
  const walletUrl = r.json && r.json.url;
  const u1 = new URL(walletUrl || 'https://widget.test/');
  ok('checkout is hosted by the provider', u1.origin === 'https://widget.test', u1.origin);
  ok('checkout carries the publishable key', u1.searchParams.get('apiKey') === API_KEY, u1.searchParams.get('apiKey'));
  ok('checkout carries the destination wallet', u1.searchParams.get('walletAddress') === WALLET, u1.searchParams.get('walletAddress'));
  ok('checkout is priced in USD for the amount asked', u1.searchParams.get('baseCurrencyAmount') === '100' && u1.searchParams.get('baseCurrencyCode') === 'usd', u1.search);
  const withoutSig = walletUrl.slice(0, walletUrl.indexOf('&signature='));
  const expectedSig = hmac(withoutSig, SECRET).digest('base64');
  ok('checkout URL is signed with the secret key', u1.searchParams.get('signature') === expectedSig, { got: u1.searchParams.get('signature'), want: expectedSig });
  const walletRef = u1.searchParams.get('externalTransactionId');
  ok('checkout carries our own order reference', /^mp_/.test(String(walletRef)), walletRef);

  // ---- 4. funding the balance requires KYC ------------------------------
  r = await hit(base, 'POST', '/api/payments/onramp', { headers: { Cookie: userCookie }, body: { amountUsd: 250, asset: 'BTC', mode: 'balance' } });
  ok('funding the balance requires KYC', r.status === 403 && r.json && r.json.kycRequired === true, r.text.slice(0, 200));

  const doc = Buffer.alloc(240, 7).toString('base64');
  r = await hit(base, 'POST', '/api/kyc/submit', {
    headers: { Cookie: userCookie },
    body: {
      idType: 'passport',
      docs: [{ kind: 'front', mime: 'image/png', data: doc, name: 'front.png' }, { kind: 'back', mime: 'image/png', data: doc, name: 'back.png' }],
      details: { fullName: 'Buyer Person', idNumber: 'P1234567', address: '1 Market Street', city: 'London', country: 'United Kingdom' }
    }
  });
  ok('control: KYC submitted', r.status === 200, r.text.slice(0, 200));
  const usersList = await hit(base, 'GET', '/api/admin/users?q=buyer@example.com', { headers: { Cookie: adminCookie } });
  const buyer = ((usersList.json && usersList.json.users) || []).find(u => u.email === 'buyer@example.com');
  ok('control: admin can see the buyer', !!buyer, usersList.text.slice(0, 200));
  r = await hit(base, 'POST', '/api/admin/kyc', { headers: { Cookie: adminCookie }, body: { userId: buyer && buyer.id, action: 'approve' } });
  ok('control: KYC approved', r.status === 200, r.text.slice(0, 200));

  r = await hit(base, 'POST', '/api/payments/onramp', { headers: { Cookie: userCookie }, body: { amountUsd: 250, asset: 'BTC', mode: 'balance' } });
  ok('verified user can fund the balance', r.status === 200 && !!r.json.url, r.text.slice(0, 200));
  const balanceUrl = new URL(r.json.url);
  ok('balance purchases are delivered to the platform deposit address', balanceUrl.searchParams.get('walletAddress') === PLATFORM_BTC, balanceUrl.searchParams.get('walletAddress'));
  const balanceRef = balanceUrl.searchParams.get('externalTransactionId');
  const startBalance = await balanceOf(userCookie);
  ok('control: starting live balance is 0', startBalance === 0, startBalance);

  // ---- 5. webhook authentication ---------------------------------------
  let p = hookPayload({ id: 'tx_hook_1', status: 'completed', baseCurrencyAmount: 250, externalTransactionId: balanceRef });
  r = await hit(base, 'POST', '/api/payments/webhook/moonpay', { raw: p.raw });
  ok('webhook without a signature is rejected', r.status === 401, r.status);

  r = await hit(base, 'POST', '/api/payments/webhook/moonpay', { raw: p.raw, headers: { 'MoonPay-Signature-V2': hmac(p.raw, 'wrong-key').digest('hex') } });
  ok('webhook with a wrong signature is rejected', r.status === 401, r.status);

  r = await hit(base, 'POST', '/api/payments/webhook/moonpay', { raw: p.raw, headers: { 'MoonPay-Signature-V2': p.sig } });
  ok('a signed webhook the provider cannot confirm is refused (so it is retried)', r.status === 502, r.status);
  let bal = await balanceOf(userCookie);
  ok('an unconfirmed payment is not credited', bal === startBalance, { bal, startBalance });

  // ---- 6. signature accepted, but the provider still says pending -------
  providerTx['tx_hook_pending'] = { status: 'pending', amount: 250, ref: balanceRef };
  p = hookPayload({ id: 'tx_hook_pending', status: 'completed', baseCurrencyAmount: 250, externalTransactionId: balanceRef });
  r = await hit(base, 'POST', '/api/payments/webhook/moonpay', { raw: p.raw, headers: { 'MoonPay-Signature-V2': p.sig } });
  ok('a payment the provider has not completed is not credited', r.status === 200 && r.json && r.json.pending === true, r.text.slice(0, 200));
  bal = await balanceOf(userCookie);
  ok('balance unchanged while the payment is pending', bal === startBalance, bal);

  // ---- 7. confirmed payment credits exactly once ------------------------
  providerTx['tx_hook_ok'] = { status: 'completed', amount: 250, ref: balanceRef };
  p = hookPayload({ id: 'tx_hook_ok', status: 'completed', baseCurrencyAmount: 250, externalTransactionId: balanceRef });
  r = await hit(base, 'POST', '/api/payments/webhook/moonpay', { raw: p.raw, headers: { 'MoonPay-Signature-V2': p.sig } });
  ok('a verified completed payment is accepted', r.status === 200, r.text.slice(0, 200));
  bal = await balanceOf(userCookie);
  ok('the live balance is credited with the paid amount', Math.abs(bal - (startBalance + 250)) < 0.01, { bal, want: startBalance + 250 });

  r = await hit(base, 'POST', '/api/payments/webhook/moonpay', { raw: p.raw, headers: { 'MoonPay-Signature-V2': p.sig } });
  ok('a replayed webhook is acknowledged as a duplicate', r.status === 200 && r.json && r.json.duplicate === true, r.text.slice(0, 200));
  bal = await balanceOf(userCookie);
  ok('a replayed webhook does not credit twice', Math.abs(bal - (startBalance + 250)) < 0.01, bal);

  // the same payment, also posted in the v2 {data:{…}} envelope
  const env = JSON.stringify({ type: 'transaction_updated', data: { id: 'tx_hook_ok', status: 'completed', baseCurrencyAmount: 250, externalTransactionId: balanceRef } });
  r = await hit(base, 'POST', '/api/payments/webhook/moonpay', { raw: env, headers: { 'MoonPay-Signature-V2': hmac(env, HOOK_KEY).digest('hex') } });
  ok('the enveloped form of the same event is also idempotent', r.status === 200 && r.json && r.json.duplicate === true, r.text.slice(0, 200));
  bal = await balanceOf(userCookie);
  ok('balance still credited once', Math.abs(bal - (startBalance + 250)) < 0.01, bal);

  // ---- 8. own-wallet purchase: completed, but nothing is credited ------
  providerTx['tx_wallet_1'] = { status: 'completed', amount: 100, ref: walletRef };
  p = hookPayload({ id: 'tx_wallet_1', status: 'completed', baseCurrencyAmount: 100, externalTransactionId: walletRef });
  r = await hit(base, 'POST', '/api/payments/webhook/moonpay', { raw: p.raw, headers: { 'MoonPay-Signature-V2': p.sig } });
  ok('an own-wallet purchase is acknowledged', r.status === 200, r.text.slice(0, 200));
  bal = await balanceOf(userCookie);
  ok('an own-wallet purchase does not touch the platform balance', Math.abs(bal - (startBalance + 250)) < 0.01, bal);

  // ---- 9. provider API down = fail closed -------------------------------
  r = await hit(base, 'POST', '/api/payments/onramp', { headers: { Cookie: userCookie }, body: { amountUsd: 300, asset: 'BTC', mode: 'balance' } });
  ok('control: another balance purchase starts', r.status === 200 && !!(r.json && r.json.url), r.text.slice(0, 200));
  const failRef = new URL(r.json.url).searchParams.get('externalTransactionId');
  providerTx['tx_hook_fail'] = { fail: true, amount: 300, ref: failRef };
  p = hookPayload({ id: 'tx_hook_fail', status: 'completed', baseCurrencyAmount: 300, externalTransactionId: failRef });
  r = await hit(base, 'POST', '/api/payments/webhook/moonpay', { raw: p.raw, headers: { 'MoonPay-Signature-V2': p.sig } });
  ok('when the provider cannot confirm, the webhook is refused (provider will retry)', r.status === 502, r.status);
  bal = await balanceOf(userCookie);
  ok('nothing is credited while confirmation is unverifiable', Math.abs(bal - (startBalance + 250)) < 0.01, bal);

  // ---- 10. auto-credit off = manual approval in Transactions ------------
  await saveSettings({ enabled: true, apiKey: API_KEY, secretKey: SECRET, webhookKey: HOOK_KEY, autoCredit: false });
  r = await hit(base, 'POST', '/api/payments/onramp', { headers: { Cookie: userCookie }, body: { amountUsd: 400, asset: 'BTC', mode: 'balance' } });
  const manualRef = new URL(r.json.url).searchParams.get('externalTransactionId');
  providerTx['tx_manual_1'] = { status: 'completed', amount: 400, ref: manualRef };
  p = hookPayload({ id: 'tx_manual_1', status: 'completed', baseCurrencyAmount: 400, externalTransactionId: manualRef });
  r = await hit(base, 'POST', '/api/payments/webhook/moonpay', { raw: p.raw, headers: { 'MoonPay-Signature-V2': p.sig } });
  ok('with auto-credit off the payment is recorded but not credited', r.status === 200, r.text.slice(0, 200));
  bal = await balanceOf(userCookie);
  ok('balance untouched until an admin approves', Math.abs(bal - (startBalance + 250)) < 0.01, bal);

  const txList = await hit(base, 'GET', '/api/admin/transactions', { headers: { Cookie: adminCookie } });
  const pendingTx = ((txList.json && txList.json.transactions) || []).find(t => t.providerRef === manualRef);
  ok('the provider-confirmed payment waits in Transactions', !!pendingTx && pendingTx.status === 'pending', pendingTx && pendingTx.status);
  r = await hit(base, 'POST', '/api/admin/tx', { headers: { Cookie: adminCookie }, body: { txId: pendingTx && pendingTx.id, action: 'approve' } });
  ok('admin can approve it like a manual deposit', r.status === 200, r.text.slice(0, 200));
  bal = await balanceOf(userCookie);
  ok('approval credits the balance', Math.abs(bal - (startBalance + 650)) < 0.01, { bal, want: startBalance + 650 });

  // ---- 11. the amount credited comes from the provider, not the request -
  await saveSettings({ enabled: true, apiKey: API_KEY, secretKey: SECRET, webhookKey: HOOK_KEY, autoCredit: true });
  r = await hit(base, 'POST', '/api/payments/onramp', { headers: { Cookie: userCookie }, body: { amountUsd: 100, asset: 'BTC', mode: 'balance' } });
  const tamperRef = new URL(r.json.url).searchParams.get('externalTransactionId');
  providerTx['tx_tamper_1'] = { status: 'completed', amount: 100, ref: tamperRef };
  const before = await balanceOf(userCookie);
  p = hookPayload({ id: 'tx_tamper_1', status: 'completed', baseCurrencyAmount: 999999, externalTransactionId: tamperRef });
  r = await hit(base, 'POST', '/api/payments/webhook/moonpay', { raw: p.raw, headers: { 'MoonPay-Signature-V2': p.sig } });
  bal = await balanceOf(userCookie);
  ok('the credited amount is the provider-confirmed one, not the webhook claim',
    Math.abs(bal - (before + 100)) < 0.01, { bal, before, want: before + 100 });

  // ---- 12. disabled again hides everything ------------------------------
  await saveSettings({ enabled: false, apiKey: API_KEY, secretKey: SECRET, webhookKey: HOOK_KEY, autoCredit: true });
  r = await hit(base, 'GET', '/api/settings/public');
  ok('turning the toggle off hides the checkout again', r.json && r.json.payments.moonpay.enabled === false, r.json && r.json.payments);
  r = await hit(base, 'POST', '/api/payments/onramp', { headers: { Cookie: userCookie }, body: { amountUsd: 100, asset: 'BTC', mode: 'wallet', walletAddress: WALLET } });
  ok('no checkout can be started once disabled', r.status === 400, r.status);

  ok('the provider API was consulted for verification', providerCalls.length > 0, providerCalls.length);

  console.log(`\n${pass} passed, ${fail} failed`);
  cleanup();
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
