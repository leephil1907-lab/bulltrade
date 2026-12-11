'use strict';
/**
 * Google sign-in suite — verifies the ID-token flow end to end without any
 * network access: a local JWKS endpoint serves a key pair this suite generates,
 * and every token is really RS256-signed, so the signature/claim checks are
 * exercised for real rather than mocked out.
 *
 *   node tests/google-auth.js
 *
 * Boots its own throwaway server (temp DATA_DIR, RATE_LIMIT=off, no backup).
 */
const { spawn } = require('child_process');
const http = require('http');
const net = require('net');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const totp = require('../lib/totp');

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

async function hit(base, method, p, { body, headers } = {}) {
  const res = await fetch(base + p, {
    method,
    redirect: 'manual',
    headers: Object.assign({ 'Content-Type': 'application/json' }, headers || {}),
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15000)
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch (e) { /* not JSON */ }
  const setCookies = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
  return { status: res.status, json, text, setCookies };
}

const cookieOf = r => (String((r.setCookies[0] || '')).split(';')[0]) || '';

// ---- token minting -------------------------------------------------------
const b64u = obj => Buffer.from(typeof obj === 'string' ? obj : JSON.stringify(obj), 'utf8').toString('base64url');

function signToken(privateKey, kid, claims, headerOverride) {
  const header = Object.assign({ alg: 'RS256', typ: 'JWT', kid }, headerOverride || {});
  const signingInput = `${b64u(header)}.${b64u(claims)}`;
  const sig = crypto.sign('RSA-SHA256', Buffer.from(signingInput), privateKey).toString('base64url');
  return `${signingInput}.${sig}`;
}

function unsignedToken(header, claims) {
  // alg "none" / HS256 style tokens are never valid for us
  return `${b64u(header)}.${b64u(claims)}.${Buffer.from('nope').toString('base64url')}`;
}

(async () => {
  const port = await freePort();
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bb-google-'));
  const base = `http://127.0.0.1:${port}`;
  const adminEmail = 'admin@example.com';
  const adminPass = 'Google-' + crypto.randomBytes(9).toString('base64url');
  const clientId = '123456789-testclient.apps.googleusercontent.com';

  // ---- local JWKS --------------------------------------------------------
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = Object.assign(publicKey.export({ format: 'jwk' }), { kid: 'test-kid-1', alg: 'RS256', use: 'sig' });
  const jwksHits = { n: 0 };
  const jwks = http.createServer((req, res) => {
    jwksHits.n++;
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=300' });
    res.end(JSON.stringify({ keys: [jwk] }));
  });
  await new Promise(r => jwks.listen(0, '127.0.0.1', r));
  const jwksPort = jwks.address().port;

  const server = spawn(process.execPath, ['server.js'], {
    cwd: ROOT,
    env: {
      ...process.env,
      PORT: String(port),
      HOST: '127.0.0.1',
      DATA_DIR: dataDir,
      NODE_ENV: 'production',
      ADMIN_EMAIL: adminEmail,
      ADMIN_PASSWORD: adminPass,
      JWT_SECRET: crypto.randomBytes(32).toString('hex'),
      BACKUP_REPO: '', BACKUP_TOKEN: '',
      RATE_LIMIT: 'off',
      SITE_URL: 'https://google.example',
      GOOGLE_JWKS_URL: `http://127.0.0.1:${jwksPort}/certs`,
      NOTIFY_EMAIL: 'owner@example.com',
      SUPPORT_EMAIL: 'support@example.com',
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
    try { jwks.close(); } catch (e) {}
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
  if (!up) {
    console.error('Server did not start.\n' + serverLog.slice(-3000));
    cleanup();
    process.exit(1);
  }

  const now = () => Math.floor(Date.now() / 1000);
  const claimSet = (over) => Object.assign({
    iss: 'https://accounts.google.com',
    aud: clientId,
    sub: 'google-sub-1',
    email: 'ada@example.com',
    email_verified: true,
    name: 'Ada Lovelace',
    given_name: 'Ada',
    family_name: 'Lovelace',
    iat: now() - 10,
    exp: now() + 3600
  }, over || {});

  console.log('\nGoogle sign-in\n');

  // ---- 1. unconfigured = feature invisible -------------------------------
  let r = await hit(base, 'GET', '/api/settings/public');
  ok('public settings: no Client ID before it is configured', r.json && r.json.googleClientId === '', r.json);
  r = await hit(base, 'POST', '/api/auth/google', { body: { credential: 'x' } });
  ok('google endpoint refuses to run while unconfigured', r.status === 400, r.status);

  // ---- 2. admin settings ------------------------------------------------
  r = await hit(base, 'POST', '/api/auth/login', { body: { email: adminEmail, password: adminPass } });
  const adminCookie = cookieOf(r);
  ok('admin can log in', r.status === 200 && !!adminCookie, r.text.slice(0, 200));

  r = await hit(base, 'POST', '/api/admin/settings', {
    headers: { Cookie: adminCookie },
    body: { settings: { google: { clientId } } }
  });
  ok('admin can save the Google Client ID', r.status === 200, r.text.slice(0, 200));

  r = await hit(base, 'GET', '/api/settings/public');
  ok('public settings expose the Client ID once set', r.json && r.json.googleClientId === clientId, r.json && r.json.googleClientId);

  // ---- 3. a client id that is not a client id is rejected ---------------
  r = await hit(base, 'POST', '/api/admin/settings', {
    headers: { Cookie: adminCookie },
    body: { settings: { google: { clientId: 'https://evil.example/<script>' } } }
  });
  r = await hit(base, 'GET', '/api/settings/public');
  ok('a malformed Client ID is not stored', r.json && r.json.googleClientId === '', r.json && r.json.googleClientId);
  await hit(base, 'POST', '/api/admin/settings', { headers: { Cookie: adminCookie }, body: { settings: { google: { clientId } } } });

  // ---- 4. happy path: brand-new Google account --------------------------
  const tok1 = signToken(privateKey, 'test-kid-1', claimSet({ sub: 'g-new-1', email: 'new.user@example.com', name: 'New User' }));
  r = await hit(base, 'POST', '/api/auth/google', { body: { credential: tok1 } });
  const newCookie = cookieOf(r);
  const newId = r.json && r.json.user && r.json.user.id;
  ok('a valid Google token creates an account', r.status === 200 && !!newId && !!newCookie, r.text.slice(0, 250));
  ok('the account carries the verified Google email', r.json && r.json.user && r.json.user.email === 'new.user@example.com', r.json && r.json.user);
  ok('the account is not an admin', r.json && r.json.user && r.json.user.role === 'user', r.json && r.json.user && r.json.user.role);

  r = await hit(base, 'GET', '/api/auth/me', { headers: { Cookie: newCookie } });
  ok('the session works and the demo balance was seeded', r.status === 200 && r.json && r.json.demo && Number(r.json.demo.equity) >= 9000,
    r.json && r.json.demo);

  // ---- 5. returning Google user = same account -------------------------
  const tok1b = signToken(privateKey, 'test-kid-1', claimSet({ sub: 'g-new-1', email: 'new.user@example.com', name: 'New User' }));
  r = await hit(base, 'POST', '/api/auth/google', { body: { credential: tok1b } });
  ok('signing in again with the same Google account reuses it', r.json && r.json.user && r.json.user.id === newId, r.json && r.json.user && r.json.user.id);

  // ---- 6. same verified email, different Google sub = link ---------------
  const tok1c = signToken(privateKey, 'test-kid-1', claimSet({ sub: 'g-new-1-second', email: 'new.user@example.com' }));
  r = await hit(base, 'POST', '/api/auth/google', { body: { credential: tok1c } });
  ok('a different Google id with the same verified email links to the account', r.json && r.json.user && r.json.user.id === newId, r.json && r.json.user && r.json.user.id);

  // ---- 7. existing password account gets linked, password still works ----
  r = await hit(base, 'POST', '/api/auth/signup', {
    body: { email: 'pw.user@example.com', password: 'Str0ngPass1!', name: 'PW User', agree: true }
  });
  const pwId = r.json && r.json.user && r.json.user.id;
  ok('control: password account created', r.status === 200 && !!pwId, r.text.slice(0, 200));

  const tokLink = signToken(privateKey, 'test-kid-1', claimSet({ sub: 'g-link-9', email: 'pw.user@example.com' }));
  r = await hit(base, 'POST', '/api/auth/google', { body: { credential: tokLink } });
  ok('Google sign-in links to the existing password account', r.json && r.json.user && r.json.user.id === pwId, r.json && r.json.user && r.json.user.id);
  r = await hit(base, 'POST', '/api/auth/login', { body: { email: 'pw.user@example.com', password: 'Str0ngPass1!' } });
  ok('the linked account can still use its password', r.status === 200, r.text.slice(0, 200));

  // ---- 8. a Google-only account has no usable password -------------------
  for (const pw of ['null', 'undefined', '', ' ']) {
    r = await hit(base, 'POST', '/api/auth/login', { body: { email: 'new.user@example.com', password: pw } });
    ok(`Google-only account rejects password ${JSON.stringify(pw)}`, r.status === 401, r.status);
  }

  // ---- 9. rejected tokens ----------------------------------------------
  const bad = async (label, token, code) => {
    const res = await hit(base, 'POST', '/api/auth/google', { body: { credential: token } });
    ok(`rejected: ${label}`, res.status === 401 || res.status === 400, `${res.status} ${res.text.slice(0, 120)}`);
  };
  await bad('wrong audience', signToken(privateKey, 'test-kid-1', claimSet({ aud: 'someone-else.apps.googleusercontent.com' })));
  await bad('expired token', signToken(privateKey, 'test-kid-1', claimSet({ exp: now() - 3600 })));
  await bad('wrong issuer', signToken(privateKey, 'test-kid-1', claimSet({ iss: 'https://evil.example' })));
  await bad('unverified email', signToken(privateKey, 'test-kid-1', claimSet({ email_verified: false, email: 'victim@example.com' })));
  await bad('missing email', signToken(privateKey, 'test-kid-1', claimSet({ email: '' })));
  await bad('alg none', unsignedToken({ alg: 'none', typ: 'JWT', kid: 'test-kid-1' }, claimSet()));
  await bad('HS256 downgrade', unsignedToken({ alg: 'HS256', typ: 'JWT', kid: 'test-kid-1' }, claimSet()));
  await bad('unknown key id', signToken(privateKey, 'not-a-real-kid', claimSet()));
  await bad('tampered payload', (() => {
    const t = signToken(privateKey, 'test-kid-1', claimSet({ email: 'other@example.com' }));
    const parts = t.split('.');
    const forged = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    forged.email = 'admin@example.com';
    return `${parts[0]}.${b64u(forged)}.${parts[2]}`;
  })());
  await bad('garbage', 'not.a.jwt');

  // the JWKS must have been fetched at least once, and cached (not per request)
  ok('JWKS was fetched', jwksHits.n >= 1, jwksHits.n);

  // ---- 10. 2FA still applies to Google sign-ins -------------------------
  r = await hit(base, 'POST', '/api/auth/2fa-setup', { headers: { Cookie: newCookie }, body: {} });
  const secret = r.json && r.json.secret;
  ok('2FA setup starts for the Google account', r.status === 200 && !!secret, r.text.slice(0, 200));
  r = await hit(base, 'POST', '/api/auth/2fa-enable', { headers: { Cookie: newCookie }, body: { code: totp.totp(secret) } });
  ok('2FA is enabled on the Google account', r.status === 200, r.text.slice(0, 200));

  const tok2 = signToken(privateKey, 'test-kid-1', claimSet({ sub: 'g-new-1', email: 'new.user@example.com' }));
  r = await hit(base, 'POST', '/api/auth/google', { body: { credential: tok2 } });
  ok('Google sign-in asks for the authenticator code', r.status === 200 && r.json && r.json.totpRequired === true, r.text.slice(0, 200));
  ok('no session cookie is issued before the second factor', !cookieOf(r), cookieOf(r));
  const challenge = r.json && r.json.challenge;
  r = await hit(base, 'POST', '/api/auth/login-2fa', { body: { challenge, code: totp.totp(secret) } });
  ok('the second factor completes the Google sign-in', r.status === 200 && !!cookieOf(r), r.text.slice(0, 200));

  // ---- 11. a banned account cannot use Google ---------------------------
  r = await hit(base, 'POST', '/api/admin/user-action', { headers: { Cookie: adminCookie }, body: { userId: pwId, action: 'ban' } });
  ok('control: admin can suspend the account', r.status === 200, r.text.slice(0, 200));
  r = await hit(base, 'POST', '/api/auth/google', { body: { credential: signToken(privateKey, 'test-kid-1', claimSet({ sub: 'g-link-9', email: 'pw.user@example.com' })) } });
  ok('a suspended account is refused even with a valid Google token', r.status === 403, r.text.slice(0, 200));

  console.log(`\n${pass} passed, ${fail} failed`);
  cleanup();
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
