'use strict';
/**
 * Blockchain Bullhorn — full-stack server (zero dependencies).
 * Static site + JSON API + live market data + trading engine + admin backend.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { URL } = require('url');

const U = require('./lib/utils');
const D = require('./lib/db');
const Auth = require('./lib/auth');
const jwt = require('./lib/jwt');
const totp = require('./lib/totp');
const mailer = require('./lib/mailer');
const telegram = require('./lib/telegram');
const gamify = require('./lib/gamify');
const markets = require('./lib/markets');

// Transactional email and the market digest both quote live prices, so the
// mailer is handed the feed rather than importing it — keeps lib/mailer.js free
// of a circular dependency and lets its templates render in tests with no feed.
mailer.setMarketSource(() => markets.snapshot());

// ---- market-update email: recipient list, unsubscribe tokens ----
// Unsubscribing must work from an email client, with no session, so it is a
// signed link rather than an authenticated route: HMAC of the user id with the
// app's JWT secret. It proves the link came from us without storing tokens.
function unsubToken(userId) {
  const secret = require('./lib/jwt').getSecret();
  return U.crypto.createHmac('sha256', secret).update('unsub:' + userId).digest('base64url').slice(0, 24);
}
const unsubUrl = user => `${SITE_URL}/unsubscribe?u=${encodeURIComponent(user.id)}&t=${unsubToken(user.id)}`;
function digestRecipients() {
  return D.db().users.filter(u =>
    u && u.email && !u.banned && !u.isBot && !u.unsubscribedAt && u.role !== 'admin'
  );
}
const trading = require('./lib/trading');
const Backup = require('./lib/backup');
const Sessions = require('./lib/sessions');
const bots = require('./lib/bots');
const HubSpot = require('./lib/hubspot');
const RateLimit = require('./lib/ratelimit');
const GoogleAuth = require('./lib/googleAuth');
const Payments = require('./lib/payments');

const PORT = Number(process.env.PORT || 3000);
const HOST = '0.0.0.0';
const PUBLIC_DIR = path.join(__dirname, 'public');
// Public origin used for canonical / Open Graph / JSON-LD / sitemap URLs.
//
// Resolution order, so the app cannot advertise the wrong host:
//   1. SITE_URL, when it is a real domain (a custom domain must always win)
//   2. RENDER_EXTERNAL_URL, which Render injects with the service's actual host
//      — this heals the case where SITE_URL is still pointing at an old
//      *.onrender.com service after the service was renamed
//   3. the current production host
const stripSlash = u => String(u || '').replace(/\/+$/, '');
const ENV_SITE_URL = stripSlash(process.env.SITE_URL);
const RENDER_URL = stripSlash(process.env.RENDER_EXTERNAL_URL);
const SITE_URL = (RENDER_URL && (!ENV_SITE_URL || /\.onrender\.com$/i.test(ENV_SITE_URL))
  ? RENDER_URL
  : (ENV_SITE_URL || RENDER_URL || 'https://blockchainbullhorn.onrender.com'));

// NOTE: no top-level D.load() here — the async boot below calls D.init(),
// which restores the GitHub backup first when running on an ephemeral host.
markets.onTick(trading.tick);

// ---------------- helpers ----------------
const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf',
  '.webmanifest': 'application/manifest+json', '.txt': 'text/plain; charset=utf-8', '.pdf': 'application/pdf'
};

function json(res, code, obj, headers) {
  const body = JSON.stringify(obj);
  res.writeHead(code, Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, headers || {}));
  res.end(body);
}
const ok = (res, obj, headers) => json(res, 200, Object.assign({ ok: true }, obj), headers);
const fail = (res, code, error, extra) => json(res, code, Object.assign({ ok: false, error }, extra || {}));

// cache-busting stamp for the injected stylesheet, refreshed on every write
const PREMIUM_PATH = path.join(__dirname, 'public', 'assets', 'css', 'premium.css');
let PREMIUM_V;
function premiumVersion() {
  try { PREMIUM_V = String(Math.round(fs.statSync(PREMIUM_PATH).mtimeMs)); }
  catch (e) { PREMIUM_V = '1'; }
  return PREMIUM_V;
}
premiumVersion();

// Telegram Mini App adapter — injected into every page like premium.css so all
// current and future pages get the mini app shell (bottom nav, deep links,
// BackButton) without per-page edits. It exits immediately on the ordinary
// website, so it is inert outside Telegram.
const TG_ADAPTER_PATH = path.join(__dirname, 'public', 'assets', 'js', 'telegram-adapter.js');
let TG_ADAPTER_V;
function tgAdapterVersion() {
  try { TG_ADAPTER_V = String(Math.round(fs.statSync(TG_ADAPTER_PATH).mtimeMs)); }
  catch (e) { TG_ADAPTER_V = '1'; }
  return TG_ADAPTER_V;
}
tgAdapterVersion();

// ---------------- static asset cache + conditional requests ----------------
// The site ships ~21 MB across ~257 files and used to re-read every requested
// byte from disk and re-run the HTML string transform on each hit — the 2.4 MB
// hero banner alone, on every single homepage view. Hot files are now memoised
// in memory and validated with a cheap fs.stat (mtime + size), and every
// response carries an ETag so a browser that already holds a copy receives a
// 304 with no body instead of the bytes again.
//
// That is a latency win and a cost win: Render meters bandwidth past the
// workspace allowance ($0.15/GB), and a 304 is ~200 bytes instead of ~2 MB.
//
// Deliberately NOT cached: anything under DATA_DIR (KYC documents, deposit
// proofs) — per-user private files that churn and should not linger in heap.
const STATIC_CACHE_BYTES = Math.max(8, Number(process.env.STATIC_CACHE_MB) || 64) * 1024 * 1024;
const STATIC_CACHE_MAX_FILE = 8 * 1024 * 1024;
const staticCache = new Map(); // filePath -> entry; Map is insertion-ordered, so re-inserting on hit gives LRU
let staticCacheBytes = 0;
// Derive the private root from D.DB_FILE rather than re-implementing lib/db.js's
// DATA_DIR fallback logic — if the two ever disagreed, KYC documents and deposit
// proofs could quietly start being memoised in the heap.
const DATA_ROOT = (() => {
  try { return path.dirname(path.resolve(D.DB_FILE)) + path.sep; }
  catch (e) { return ''; }
})();

const LONG_CACHE_EXT = ['.woff2', '.woff', '.ttf', '.otf', '.png', '.jpg', '.jpeg', '.webp', '.gif', '.avif', '.ico', '.svg'];

function cacheControlFor(ext) {
  // Asset URLs are NOT fingerprinted, so `immutable` would pin a replaced file
  // (e.g. a re-exported hero-banner.png) in browsers for the whole max-age —
  // the exact stale-cache failure the premium.css mtime stamp exists to avoid.
  // 7 days + ETag revalidation captures most of the benefit without that risk.
  if (LONG_CACHE_EXT.includes(ext)) return 'public, max-age=604800';
  // HTML/CSS/JS/JSON/XML revalidate every time; with an ETag that costs a 304.
  return 'no-cache';
}

/** Apply the per-request text transforms (SITE_URL substitution, premium.css). */
function transformBody(buf, ext) {
  if (ext === '.html') {
    let html = buf.toString('utf8');
    // Single source of truth for absolute URLs (canonical/OG/JSON-LD). Set SITE_URL
    // in the environment when the domain changes — no need to edit 20 pages.
    html = html.split('__SITE_URL__').join(SITE_URL);
    // premium.css is injected here rather than hard-coded in 20 pages. The
    // version is derived from the file's mtime, so the moment its contents
    // change every browser is forced to re-fetch it. (A fixed ?v=4 meant
    // returning visitors kept an old cached copy — a footer colour change
    // looked like it had never shipped.)
    if (!html.includes('premium.css')) {
      html = html.replace('</head>', `  <link rel="stylesheet" href="/assets/css/premium.css?v=${PREMIUM_V}">\n</head>`);
    }
    if (!html.includes('telegram-adapter.js')) {
      html = html.replace('</head>', `  <script src="/assets/js/telegram-adapter.js?v=${TG_ADAPTER_V}"></script>\n</head>`);
    }
    return Buffer.from(html);
  }
  if (ext === '.xml' || ext === '.webmanifest' || ext === '.txt') {
    return Buffer.from(buf.toString('utf8').split('__SITE_URL__').join(SITE_URL));
  }
  return buf;
}

function staticCacheDrop(filePath) {
  const e = staticCache.get(filePath);
  if (e) { staticCacheBytes -= e.body.length; staticCache.delete(filePath); }
}

function staticCacheSet(filePath, entry) {
  staticCache.set(filePath, entry);
  staticCacheBytes += entry.body.length;
  // Evict least-recently-used entries until back under budget.
  while (staticCacheBytes > STATIC_CACHE_BYTES && staticCache.size > 1) {
    const oldest = staticCache.keys().next().value;
    staticCacheBytes -= staticCache.get(oldest).body.length;
    staticCache.delete(oldest);
  }
}

// Text assets compress 3-5× — on a phone network that IS the perceived load
// time. Compressed bytes are memoized per entry; binaries stay untouched.
const GZIP_TYPE = /^(text\/|application\/(javascript|json|xml|xhtml|manifest\+json|ld\+json)|image\/svg)/;

function sendAsset(req, res, entry, code) {
  // A 304 must never be returned for an error response — it would tell the
  // client the (missing) resource is unchanged and therefore present.
  const gzOk = code === 200 && req
    && /\bgzip\b/.test(req.headers['accept-encoding'] || '')
    && GZIP_TYPE.test(entry.contentType) && entry.body.length > 1024;
  // gzip responses get their own validator — appended INSIDE the quotes, as the
  // RFC requires (a weak ETag is W/"...").
  const etagOut = gzOk ? entry.etag.replace(/"$/, '-g"') : entry.etag;
  if (code === 200 && req) {
    const inm = req.headers['if-none-match'];
    const ims = req.headers['if-modified-since'];
    const tags = inm ? inm.split(',').map(s => s.trim()) : [];
    const etagMatched = !!inm && (inm === '*' || tags.includes(entry.etag) || tags.includes(entry.etag.replace(/"$/, '-g"')));
    const dateMatched = !inm && !!ims && ims === entry.lastModified;
    if (etagMatched || dateMatched) {
      res.writeHead(304, {
        'ETag': etagOut,
        'Last-Modified': entry.lastModified,
        'Cache-Control': entry.cacheControl,
        'Vary': 'Accept-Encoding'
      });
      return res.end();
    }
  }
  let body = entry.body;
  const headers = {
    'Content-Type': entry.contentType,
    'Cache-Control': code === 200 ? entry.cacheControl : 'no-cache',
    'Content-Length': body.length,
    'ETag': etagOut,
    'Last-Modified': entry.lastModified,
    'Vary': 'Accept-Encoding'
  };
  if (gzOk) {
    if (!entry.gz) entry.gz = zlib.gzipSync(entry.body, { level: 6 });
    body = entry.gz;
    headers['Content-Encoding'] = 'gzip';
    headers['Content-Length'] = body.length;
  }
  res.writeHead(code, headers);
  res.end(body);
}

function serveFile(req, res, filePath, code = 200) {
  fs.stat(filePath, (err, st) => {
    if (err || !st.isFile()) return fail(res, 404, 'Not found');
    const ext = path.extname(filePath).toLowerCase();
    const cacheable = !!DATA_ROOT && !filePath.startsWith(DATA_ROOT) && st.size <= STATIC_CACHE_MAX_FILE;

    if (cacheable) {
      const hit = staticCache.get(filePath);
      if (hit && hit.mtimeMs === st.mtimeMs && hit.size === st.size) {
        // Re-insert so Map order tracks recency, then serve straight from memory.
        staticCache.delete(filePath);
        staticCache.set(filePath, hit);
        return sendAsset(req, res, hit, code);
      }
      if (hit) staticCacheDrop(filePath); // stale — file changed on disk
    }

    fs.readFile(filePath, (rerr, buf) => {
      if (rerr) return fail(res, 404, 'Not found');
      const body = transformBody(buf, ext);
      const entry = {
        body,
        size: st.size,
        mtimeMs: st.mtimeMs,
        // Weak validator: derived from mtime+size, not a hash of the bytes, so
        // it costs nothing to compute. Safe because a stale hit is impossible —
        // the cache is only reused when mtime AND size still match.
        etag: `W/"${Math.round(st.mtimeMs).toString(36)}-${st.size.toString(36)}"`,
        lastModified: st.mtime.toUTCString(),
        contentType: MIME[ext] || 'application/octet-stream',
        cacheControl: cacheControlFor(ext)
      };
      if (cacheable) staticCacheSet(filePath, entry);
      sendAsset(req, res, entry, code);
    });
  });
}

function page(name) { return path.join(PUBLIC_DIR, name); }

const ROUTES = {
  '/': 'index.html', '/index.html': 'index.html', '/home': 'index.html',
  '/markets': 'markets.html', '/trade': 'trade.html', '/dashboard': 'dashboard.html',
  '/telegram': 'telegram.html',
  '/funding': 'funding.html', '/login': 'login.html', '/signup': 'signup.html',
  '/forgot-password': 'forgot-password.html', '/reset-password': 'reset-password.html',
  '/kyc': 'kyc.html', '/community': 'community.html', '/store': 'store.html',
  '/mentorship': 'mentorship.html', '/cmf-engine': 'cmf-engine.html', '/faq': 'faq.html',
  '/contact': 'contact.html', '/avoid-scams': 'avoid-scams.html', '/legal': 'legal.html',
  '/trading-bots': 'trading-bots.html',
  '/sessions': 'sessions.html',
  '/relay-setup': 'relay-setup.html', // public helper: copy the email-relay Apps Script code
  '/admin': 'admin.html', '/admin/': 'admin.html'
};

// ---------------- API handlers ----------------
const api = {};

// ---- market update: preview + send (admin only) ----
// Preview renders the exact message a member will receive, against live prices,
// so the copy is reviewed as it will appear rather than as source.
api['GET /api/admin/broadcast/preview'] = async (req, res, body, cookies) => {
  const admin = requireAdmin(req, res, cookies); if (!admin) return;
  const recipients = digestRecipients();
  const sample = recipients[0] || { id: 'preview', name: 'Trader', email: 'preview@example.com' };
  const html = mailer.digestHTML(sample, {
    message: String(body.message || '').slice(0, 500),
    unsubscribeUrl: unsubUrl(sample)
  });
  const subject = 'Market update — ' + new Date().toLocaleDateString('en-US', { weekday: 'long', day: 'numeric', month: 'long' });
  return ok(res, { subject, html, recipients: recipients.length, mailConfigured: !!mailer.configured() });
};

api['POST /api/admin/broadcast'] = async (req, res, body, cookies) => {
  const admin = requireAdmin(req, res, cookies); if (!admin) return;
  const message = String(body.message || '').slice(0, 500);
  const recipients = digestRecipients();
  if (!recipients.length) return ok(res, { sent: 0, failed: 0, total: 0, note: 'No active recipients.' });

  // Small batches with a pause: hundreds of sequential SMTP sends in one tight
  // loop is how a mail provider starts rate-limiting the whole domain.
  const subject = 'Market update — ' + new Date().toLocaleDateString('en-US', { weekday: 'long', day: 'numeric', month: 'long' });
  if (!mailer.configured()) {
    return fail(res, 400, 'Email is not configured. Set SMTP or a SendGrid key in Settings before sending.');
  }
  let sent = 0, failed = 0, skipped = 0;
  for (let i = 0; i < recipients.length; i++) {
    const u = recipients[i];
    try {
      const r = await mailer.sendMail({
        to: u.email, subject,
        html: mailer.digestHTML(u, { message, unsubscribeUrl: unsubUrl(u) }),
        unsubscribeUrl: unsubUrl(u)
      });
      if (r && r.sent === true) sent++;
      else if (r && r.skipped) skipped++;
      else failed++;
    } catch (e) { failed++; }
    if (i && i % 20 === 0) await new Promise(r => setTimeout(r, 1500));
  }
  D.logAudit(admin.id, 'Broadcast.MarketUpdate', `${sent} sent, ${skipped} skipped, ${failed} failed of ${recipients.length}`);
  return ok(res, { sent, failed, skipped, total: recipients.length });
};

// Full platform health, for the signed-in admin console only. The public
// /healthz keeps just what a deploy probe (and the persistence tests) needs.
function platformHealthSnapshot() {
  const db = D.db();
  // Report where data actually lives and how big it has grown. After the first
  // paid deploy, GET /healthz is the fastest way to confirm the Render disk is
  // genuinely mounted: `dataDir` must read /var/data and `dbBytes` must keep
  // climbing across restarts instead of resetting to the seeded baseline.
  let dbBytes = 0;
  try { dbBytes = fs.statSync(D.DB_FILE).size; } catch (e) { /* not written yet */ }
  return {
    service: 'bulltrade',
    ok: true,
    uptime: Math.round(process.uptime()),
    time: new Date().toISOString(),
    database: { users: db.users.length, ledgerEntries: db.ledger.length },
    markets: { lastRefresh: markets.lastRefresh || 0, assets: markets.ASSETS.length },
    trading: db.settings.trading || {},
    persistence: {
      dataDir: path.dirname(D.DB_FILE),
      dbBytes,
      uploads: D.UPLOAD_DIR,
      // off-site GitHub mirror — optional once the persistent disk is attached
      backupSync: !!Backup.enabled
    },
    rateLimit: { enabled: RateLimit.enabled }
  };
}

// Public liveness snapshot. Deliberately narrow: a deploy probe needs uptime and
// the disk wiring, and the persistence suite needs the same two fields. Account
// counts, feed state, trading limits and the backup mirror stay behind the admin
// console so an anonymous request cannot map the platform's internals.
function healthSnapshot() {
  let dbBytes = 0;
  try { dbBytes = fs.statSync(D.DB_FILE).size; } catch (e) { /* not written yet */ }
  return {
    ok: true,
    uptime: Math.round(process.uptime()),
    persistence: { dataDir: path.dirname(D.DB_FILE), dbBytes, uploads: D.UPLOAD_DIR },
    rateLimit: { enabled: RateLimit.enabled }
  };
}


function requireUser(req, res, cookies, optional) {
  const user = Auth.userFromRequest(req, cookies);
  if (!user) { if (!optional) fail(res, 401, 'Please log in to continue.'); return null; }
  return user;
}
function requireAdmin(req, res, cookies) {
  const user = Auth.userFromRequest(req, cookies);  if (!user || user.role !== 'admin') { fail(res, 403, 'Admin access required.'); return null; }
  return user;
}

// KYC gate — accounts can be created and browsed without verification (Verify Later),
// but live trading, trading bots and money transactions stay locked until approved
function kycApproved(user) {
  const k = D.find('kyc', x => x.userId === user.id);
  return !!k && k.status === 'approved';
}
function requireKyc(res, user, what) {
  if (kycApproved(user)) return true;
  fail(res, 403, `KYC verification is required before you can ${what}. Verify your identity to unlock eligible account features. Real-money trading is not available until exchange execution is connected and verified.`, { kycRequired: true });
  return false;
}

// ---- auth ----
api['POST /api/auth/signup'] = async (req, res, body, cookies) => {
  const email = String(body.email || '').trim().toLowerCase();
  const password = String(body.password || '');
  if (!U.isEmail(email)) return fail(res, 400, 'Please enter a valid email address.');
  if (U.pwStrength(password) < 3) return fail(res, 400, 'Password must be at least 8 characters and include letters and numbers.');
  if (!body.agree) return fail(res, 400, 'You must accept the Terms & Risk Disclosure.');
  const result = Auth.registerUser({
    email, password, name: body.name, dob: body.dob, country: body.country, phone: body.phone,
    experience: body.experience, sourceOfFunds: body.sourceOfFunds, referredBy: body.referredBy, newsletter: body.newsletter
  });
  if (result.error) return fail(res, 409, result.error);
  // reward the referrer when a valid referral code was used
  if (body.referredBy) {
    const code = String(body.referredBy).trim().toUpperCase();
    const ref = D.find('users', u => u.referralCode === code && u.id !== result.user.id);
    if (ref) {
      gamify.addXP(ref.id, 100, 'referral');
      if (D.filter('users', x => String(x.referredBy || '').toUpperCase() === code).length >= 3) {
        gamify.grantBadge(ref.id, 'referrer');
      }
    }
  }
  const t = Auth.createSession(result.user.id);
  // welcome email — fire-and-forget; reserved test domains are never emailed
  if (!/@(example\.com|x\.com|t\.com)$/.test(email)) {
    mailer.sendMail({ to: email, subject: '🐂 Welcome to Blockchain Bullhorn — your account is ready', html: mailer.templates.welcome(result.user) }).catch(() => {});
  }
  const kycDocs = Array.isArray(body.kycDocs) ? body.kycDocs : null;
  let kycStatus = 'not_submitted';
  if (kycDocs && kycDocs.length) {
    const { submitKyc } = require('./lib/kyc');
    const r = submitKyc(result.user, body.idType || 'passport', kycDocs, body.kycDetails || {});
    kycStatus = r.ok ? 'pending' : 'not_submitted';
  }
  if (HubSpot.enabled()) {
    HubSpot.syncContact(result.user, { lifecyclestage: 'lead', hs_lead_status: kycStatus }).catch(() => {});
  }
  telegram.notifyAdmin(`👤 <b>New signup</b>\n${telegram.esc(result.user.name || 'Member')} · ${telegram.esc(email)}\n` +
    `KYC: <b>${telegram.esc(kycStatus.replace('_', ' '))}</b>${result.user.country ? ' · ' + telegram.esc(result.user.country) : ''}`);
  ok(res, { user: Object.assign(Auth.publicUser(result.user), { kycStatus }), token: t },
    { 'Set-Cookie': U.cookieStr(Auth.SESSION_COOKIE, t, { maxAge: 7 * 24 * 3600 }) });
};

api['POST /api/support/ticket'] = async (req, res, body, cookies) => {
  const user = requireUser(req, res, cookies); if (!user) return;
  const subject = String(body.subject || '').trim();
  const message = String(body.content || body.message || '').trim();
  if (!subject || !message) return fail(res, 400, 'Subject and message are required.');
  if (message.length > 6000) return fail(res, 400, 'Support message is too long.');
  const ticket = D.insert('chats', {
    id: U.uid('chat_'), userId: user.id, subject: subject.slice(0, 255),
    message, status: 'open', createdAt: Date.now(), updatedAt: Date.now()
  });
  if (HubSpot.enabled()) {
    HubSpot.syncContact(user, { lifecyclestage: 'customer' }).then(async crm => {
      if (crm && crm.ok && crm.contactId) {
        await HubSpot.createSupportTicket({
          subject, content: message, priority: body.priority,
          category: body.category, contactId: crm.contactId
        });
      }
    }).catch(() => {});
  }
  ok(res, { ticket, message: 'Support request received.' });
};

api['POST /api/auth/login'] = async (req, res, body, cookies) => {
  const email = String(body.email || '').trim().toLowerCase();
  const password = String(body.password || '');
  const key = email + '|' + (req.socket.remoteAddress || '');
  if (!Auth.checkRate(key)) return fail(res, 429, 'Too many failed attempts. Please wait 15 minutes and try again.');
  const user = D.find('users', u => u.email === email);
  if (!user || !U.verifyPassword(password, user.passwordHash)) {
    Auth.failRate(key);
    return fail(res, 401, 'Incorrect email or password.');
  }
  if (user.banned) return fail(res, 403, 'This account has been suspended. Contact support.');
  if (user.totpEnabled && user.totpSecret) {
    const challenge = jwt.sign({ uid: user.id, typ: '2fa' }, 600);
    const em = user.email.replace(/^(.).*(@.*)$/, '$1•••$2');
    return ok(res, { totpRequired: true, challenge, email: em });
  }
  Auth.okRate(key);
  completeLogin(req, res, user, body.remember);
};

/** shared login completion: session cookie + login history + new-device email */
function completeLogin(req, res, user, remember) {
  user.lastLogin = Date.now();
  try {
    const ua = String(req.headers['user-agent'] || 'Unknown device').slice(0, 200);
    const ip = String((req.headers['x-forwarded-for'] || '').split(',')[0] || req.socket.remoteAddress || '').slice(0, 60);
    const deviceKey = U.crypto.createHash('sha256').update(ua).digest('hex').slice(0, 16);
    const known = D.find('logins', l => l.userId === user.id && l.deviceKey === deviceKey);
    D.insert('logins', { id: U.uid('lg_'), userId: user.id, at: Date.now(), ip, ua, deviceKey, newDevice: !known });
    if (D.db().logins.length > 2000) D.db().logins.splice(0, D.db().logins.length - 2000);
    if (!known) {
      mailer.sendMail({ to: user.email, subject: '🔐 New device sign-in — Blockchain Bullhorn',
        html: mailer.templates.newDevice(user, ua.slice(0, 90), new Date().toUTCString()) }).catch(() => {});
    }
  } catch (e) { /* history must never block login */ }
  D.save();
  const t = Auth.createSession(user.id);
  // "Remember me" is real: checked → 30-day persistent session, unchecked →
  // a browser-session cookie that dies with the browser. Callers that do not
  // send the flag (API clients, the Telegram app) keep the 7-day default.
  const rememberAge = remember === true ? 30 * 24 * 3600 : remember === false ? undefined : 7 * 24 * 3600;
  ok(res, { user: Auth.publicUser(user), token: t },
    { 'Set-Cookie': U.cookieStr(Auth.SESSION_COOKIE, t, { maxAge: rememberAge }) });
}

api['POST /api/auth/login-2fa'] = async (req, res, body, cookies) => {
  const payload = jwt.verify(String(body.challenge || ''));
  if (!payload || payload.typ !== '2fa') return fail(res, 401, 'Login session expired. Please sign in again.');
  const user = D.find('users', u => u.id === payload.uid);
  if (!user || user.banned) return fail(res, 403, 'This account is not available.');
  if (!user.totpEnabled || !totp.verify(user.totpSecret, String(body.code || ''))) {
    return fail(res, 401, 'Invalid authenticator code. Try the next code.');
  }
  completeLogin(req, res, user, body.remember);
};

// ---- Continue with Google ----
// The browser receives a signed ID token from Google's official button and
// posts it here. We verify the RS256 signature ourselves (lib/googleAuth.js) —
// no client secret, no redirect dance — and then treat the verified email
// exactly like a password login: an existing account with that address is the
// same account (and gets linked), a new address creates an account. Accounts
// that only ever used Google carry an unusable password hash, so the password
// form can never be used to enter them (a reset would set a real one).
function googleClientId() {
  const g = (D.db().settings && D.db().settings.google) || {};
  return String(g.clientId || '').trim();
}

api['POST /api/auth/google'] = async (req, res, body, cookies) => {
  const clientId = googleClientId();
  if (!clientId) return fail(res, 400, 'Google sign-in is not available right now.');
  const v = await GoogleAuth.verifyIdToken(body.credential, clientId);
  if (!v.ok) {
    // Details stay in the server log; the visitor gets one generic message.
    try { console.warn('[google] rejected ID token:', v.error); } catch (e) {}
    return fail(res, 401, 'Google sign-in could not be verified. Please try again.');
  }
  const p = v.profile;
  let user = D.find('users', u => u.googleId && u.googleId === p.sub) || D.find('users', u => u.email === p.email);
  let created = false;
  if (!user) {
    const reg = Auth.registerUser({
      email: p.email,
      // a throwaway password keeps registerUser() unchanged; it is replaced
      // with an unusable marker immediately below.
      password: U.crypto.randomBytes(24).toString('hex'),
      name: p.name || [p.givenName, p.familyName].filter(Boolean).join(' ').trim(),
      newsletter: !!body.newsletter
    });
    if (reg.error || !reg.user) return fail(res, 409, reg.error || 'Could not create your account.');
    user = reg.user;
    // '!' is not the scrypt scheme, so verifyPassword() always fails for this
    // account: Google (or a password reset) is the only way in.
    user.passwordHash = '!google';
    user.authProvider = 'google';
    created = true;
  }
  if (user.banned) return fail(res, 403, 'This account has been suspended. Contact support.');
  if (user.googleId !== p.sub) { user.googleId = p.sub; user.googleLinkedAt = Date.now(); }
  D.save();

  // Two-factor stays in force for Google sign-ins too — possessing a Google
  // session must not be enough to skip the second factor.
  if (user.totpEnabled && user.totpSecret) {
    const challenge = jwt.sign({ uid: user.id, typ: '2fa' }, 600);
    const em = user.email.replace(/^(.).*(@.*)$/, '$1•••$2');
    return ok(res, { totpRequired: true, challenge, email: em });
  }

  if (created) {
    telegram.notifyAdmin(`🔐 <b>New signup — Google</b>\n${telegram.esc(user.name || 'Member')} · ${telegram.esc(user.email)}`);
    if (!/@(example\.com|x\.com|t\.com)$/.test(user.email)) {
      mailer.sendMail({ to: user.email, subject: '🐂 Welcome to Blockchain Bullhorn — your account is ready', html: mailer.templates.welcome(user) }).catch(() => {});
    }
  }
  completeLogin(req, res, user, body.remember);
};

api['POST /api/auth/logout'] = async (req, res, body, cookies) => {
  if (cookies[Auth.SESSION_COOKIE]) Auth.destroySession(cookies[Auth.SESSION_COOKIE]);
  ok(res, {}, { 'Set-Cookie': U.cookieStr(Auth.SESSION_COOKIE, '', { clear: true }) });
};

api['GET /api/auth/me'] = async (req, res, body, cookies) => {
  const user = Auth.userFromRequest(req, cookies);
  if (!user) return ok(res, { user: null });
  const live = trading.equity(user.id, 'live');
  const demo = trading.equity(user.id, 'demo');
  live.manualPnl = ((D.wallet(user.id, 'live', false) || {}).manualPnl) || 0;
  demo.manualPnl = ((D.wallet(user.id, 'demo', false) || {}).manualPnl) || 0;
  ok(res, {
    user: Auth.publicUser(user), live, demo,
    gamify: gamify.profile(user),
    watchlist: user.watchlist || [],
    totpEnabled: !!user.totpEnabled
  });
};

// ---- profile picture upload / removal (own account only) ----
api['POST /api/me/avatar'] = async (req, res, body, cookies) => {
  const user = requireUser(req, res, cookies); if (!user) return;
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/.exec(String(body.image || '').trim());
  if (!m) return fail(res, 400, 'Choose a JPG, PNG or WEBP image.');
  let buf = null;
  try { buf = Buffer.from(m[2], 'base64'); } catch (e) { buf = null; }
  if (!buf || buf.length < 100) return fail(res, 400, 'That image appears to be empty.');
  if (buf.length > AVATAR_MAX) return fail(res, 400, 'Profile pictures must be under 2MB.');
  // Trust the bytes, not the data-URL label: a renamed file must not slip through.
  if (sniffImage(buf) !== m[1]) return fail(res, 400, 'That file is not a valid image.');
  const fname = 'avatar-' + Date.now() + AVATAR_TYPES[m[1]];
  try {
    const dir = path.join(D.UPLOAD_DIR, user.id);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, fname), buf);
    Backup.pushFile(path.join(dir, fname)); // GitHub data-sync
  } catch (e) { return fail(res, 500, 'Could not save your picture. Try again.'); }
  dropAvatarFile(user); // removes the previous picture before we repoint
  user.avatarFile = fname;
  // A query stamp so a replaced photo is never served from a stale cache.
  user.avatar = '/api/avatar?u=' + encodeURIComponent(user.id) + '&v=' + Date.now();
  D.save();
  ok(res, { user: Auth.publicUser(user), message: 'Profile picture updated.' });
};

api['DELETE /api/me/avatar'] = async (req, res, body, cookies) => {
  const user = requireUser(req, res, cookies); if (!user) return;
  dropAvatarFile(user);
  D.save();
  ok(res, { user: Auth.publicUser(user), message: 'Profile picture removed.' });
};

api['POST /api/auth/forgot'] = async (req, res, body) => {
  const email = String(body.email || '').trim().toLowerCase();
  const user = D.find('users', u => u.email === email);
  if (!user) return ok(res, { sent: true, message: 'If an account exists for that email, a recovery link has been created.' });
  const t = U.token(20);
  D.insert('resets', { token: t, userId: user.id, expiresAt: Date.now() + 3600 * 1000, used: false });
  const resetUrl = `/reset-password?token=${t}`;
  const sent = await mailer.sendMail({
    to: user.email,
    subject: '🔐 Password reset — Blockchain Bullhorn',
    html: mailer.templates.wrap('🔐 Reset your password', 'A password reset was requested for your account. This link expires in 1 hour.', resetUrl, 'Reset Password')
  }).catch(() => ({ sent: false }));
  // Never disclose reset tokens through the API in production. In development,
  // returning the URL keeps local testing possible when mail transport is absent.
  const payload = { sent: true, message: 'If an account exists for that email, a recovery link has been created.' };
  if (!sent.sent && process.env.NODE_ENV !== 'production') {
    payload.resetUrl = resetUrl;
  } else if (!sent.sent) {
    // The mail transport failed or is unconfigured: say so instead of leaving
    // the user waiting for an email that will never arrive. (Signup already
    // discloses whether an email is registered, so this reveals nothing new.)
    payload.message = "We couldn't send the recovery email right now. Please try again in a few minutes, or contact support at blockchainbullhornfaqs@gmail.com.";
    try { telegram.notifyAdmin(`⚠️ <b>Password reset email failed</b> for ${telegram.esc(user.email)} — transport did not deliver. User was told to contact support.`); } catch (e) {}
  }
  ok(res, payload);
};

api['POST /api/auth/reset'] = async (req, res, body) => {
  const token = String(body.token || '');
  const password = String(body.password || '');
  const rec = D.find('resets', r => r.token === token && !r.used && r.expiresAt > Date.now());
  if (!rec) return fail(res, 400, 'This reset link is invalid or has expired. Request a new one.');
  if (U.pwStrength(password) < 3) return fail(res, 400, 'Password must be at least 8 characters and include letters and numbers.');
  const user = D.find('users', u => u.id === rec.userId);
  if (!user) return fail(res, 400, 'Account no longer exists.');
  user.passwordHash = U.hashPassword(password);
  rec.used = true;
  // A reset usually follows a compromise: revoke every active session for this
  // account (a hijacked login must die with the old password) and retire any
  // other outstanding reset links.
  D.remove('sessions', s => s.userId === user.id);
  D.remove('resets', r => r.userId === user.id);
  D.save();
  mailer.sendMail({ to: user.email, subject: '🔐 Password changed — Blockchain Bullhorn',
    html: mailer.templates.passwordChanged(user) }).catch(() => {});
  ok(res, { message: 'Password updated. You can now log in with your new password.' });
};

// ---- markets ----
/* ---------------- 2FA (TOTP) ---------------- */
api['POST /api/auth/2fa-setup'] = async (req, res, body, cookies) => {
  const user = requireUser(req, res, cookies); if (!user) return;
  if (user.totpEnabled) return fail(res, 409, 'Two-factor authentication is already enabled.');
  const secret = totp.generateSecret();
  user.totpPending = secret;
  D.save();
  ok(res, { secret, otpauth: totp.otpauthUrl(secret, user.email) });
};

api['POST /api/auth/2fa-enable'] = async (req, res, body, cookies) => {
  const user = requireUser(req, res, cookies); if (!user) return;
  if (!user.totpPending) return fail(res, 400, 'Start the setup again — no pending secret.');
  if (!totp.verify(user.totpPending, String(body.code || ''))) return fail(res, 400, 'That code didn\'t match. Check your authenticator and try the next code.');
  user.totpSecret = user.totpPending;
  user.totpEnabled = true;
  delete user.totpPending;
  D.save();
  gamify.addXP(user.id, 40, '2fa');
  mailer.sendMail({ to: user.email, subject: '2FA enabled — Blockchain Bullhorn', html: mailer.templates.twofaEnabled(user) }).catch(() => {});
  ok(res, { message: 'Two-factor authentication is now active. Keep a backup of your secret!' });
};

api['POST /api/auth/2fa-disable'] = async (req, res, body, cookies) => {
  const user = requireUser(req, res, cookies); if (!user) return;
  if (!user.totpEnabled) return fail(res, 400, 'Two-factor authentication is not enabled.');
  if (!U.verifyPassword(String(body.password || ''), user.passwordHash)) return fail(res, 403, 'Incorrect password.');
  if (!totp.verify(user.totpSecret, String(body.code || ''))) return fail(res, 400, 'Invalid authenticator code.');
  user.totpEnabled = false;
  delete user.totpSecret;
  D.save();
  mailer.sendMail({ to: user.email, subject: '2FA disabled — Blockchain Bullhorn', html: mailer.templates.twofaDisabled(user) }).catch(() => {});
  ok(res, { message: 'Two-factor authentication has been turned off.' });
};

/* ---------------- Alerts / watchlist / modify ---------------- */
function pricesSnapshot() {
  const out = {};
  for (const a of markets.ASSETS) out[a.id] = markets.priceOf(a.id);
  return out;
}

api['GET /api/alerts'] = async (req, res, body, cookies) => {
  const user = requireUser(req, res, cookies); if (!user) return;
  trading.checkAlerts(pricesSnapshot());   // fire any that crossed since last tick
  const alerts = D.filter('alerts', a => a.userId === user.id).sort((a, b) => b.createdAt - a.createdAt).slice(0, 50);
  ok(res, { alerts, untriggered: alerts.filter(a => a.status === 'active').length });
};

api['POST /api/alerts'] = async (req, res, body, cookies) => {
  const user = requireUser(req, res, cookies); if (!user) return;
  const asset = markets.byId[String(body.assetId || '')];
  if (!asset) return fail(res, 400, 'Unknown asset.');
  const dir = body.dir === 'below' ? 'below' : 'above';
  const target = Number(body.price);
  if (!isFinite(target) || target <= 0) return fail(res, 400, 'Enter a valid target price.');
  const active = D.filter('alerts', a => a.userId === user.id && a.status === 'active');
  if (active.length >= 25) return fail(res, 400, 'Maximum 25 active alerts. Delete some first.');
  const alert = D.insert('alerts', {
    id: U.uid('al_'), userId: user.id, assetId: asset.id, symbol: asset.symbol, name: asset.name,
    dir, target: U.round(target, target >= 100 ? 2 : 6), status: 'active',
    createdAt: Date.now(), triggeredAt: 0, triggeredPrice: 0, seen: true
  });
  ok(res, { alert, message: `Alert set: ${asset.symbol} ${dir} $${target}` });
};

api['POST /api/alerts/delete'] = async (req, res, body, cookies) => {
  const user = requireUser(req, res, cookies); if (!user) return;
  D.remove('alerts', a => a.id === body.id && a.userId === user.id);
  ok(res, { message: 'Alert deleted' });
};

api['POST /api/alerts/seen'] = async (req, res, body, cookies) => {
  const user = requireUser(req, res, cookies); if (!user) return;
  for (const a of D.filter('alerts', x => x.userId === user.id)) a.seen = true;
  D.save();
  ok(res, {});
};

api['POST /api/watchlist/toggle'] = async (req, res, body, cookies) => {
  const user = requireUser(req, res, cookies); if (!user) return;
  const asset = markets.byId[String(body.assetId || '')];
  if (!asset) return fail(res, 400, 'Unknown asset.');
  user.watchlist = Array.isArray(user.watchlist) ? user.watchlist : [];
  const i = user.watchlist.indexOf(asset.id);
  if (i >= 0) user.watchlist.splice(i, 1);
  else { if (user.watchlist.length >= 30) return fail(res, 400, 'Watchlist is full (30 assets).'); user.watchlist.push(asset.id); }
  D.save();
  ok(res, { watchlist: user.watchlist, added: i < 0 });
};

api['POST /api/trading/modify'] = async (req, res, body, cookies) => {
  const user = requireUser(req, res, cookies); if (!user) return;
  const r = trading.modifyPosition(user, body.positionId, body);
  if (r.error) return fail(res, r.status, r.error);
  ok(res, r);
};

/* ---------------- Weekly demo contest & referrals ---------------- */
function weekStart(t) {
  const d = new Date(t);
  const day = (d.getUTCDay() + 6) % 7; // Monday = 0
  d.setUTCDate(d.getUTCDate() - day);
  d.setUTCHours(0, 0, 0, 0);
  return d.getTime();
}

api['GET /api/contest'] = async (req, res, body, cookies) => {
  const ws = weekStart(Date.now());
  const agg = {};
  for (const t of D.db().trades) {
    if (t.mode !== 'demo' || t.action !== 'close' || t.copyOf || t.at < ws) continue;
    agg[t.userId] = agg[t.userId] || { pnl: 0, margin: 0, trades: 0 };
    agg[t.userId].pnl += t.pnl || 0;
    agg[t.userId].margin += t.margin || 0;
    agg[t.userId].trades++;
  }
  const standings = Object.entries(agg)
    .filter(([, v]) => v.trades >= 3)
    .map(([uid_, v]) => {
      const u = D.find('users', x => x.id === uid_);
      return {
        userId: uid_, name: u ? u.name : 'Unknown', avatarColor: (u && u.avatarColor) || '#1ba94b',
        roi: v.margin ? U.round(v.pnl / v.margin * 100, 1) : 0, pnl: U.round(v.pnl), trades: v.trades
      };
    })
    .sort((a, b) => b.roi - a.roi)
    .slice(0, 10)
    .map((row, i) => Object.assign(row, { rank: i + 1 }));
  const me = requireUser(req, res, cookies);
  const meRow = me ? standings.find(s => s.userId === me.id) : null;
  const cs = D.db().settings.contest || {};
  ok(res, { enabled: cs.enabled !== false, prize: cs.prize || '', weekStart: ws, weekEnd: ws + 7 * 864e5, standings, me: meRow || null });
};

api['GET /api/referrals'] = async (req, res, body, cookies) => {
  const user = requireUser(req, res, cookies); if (!user) return;
  const code = user.referralCode || '';
  const referred = D.filter('users', u => String(u.referredBy || '').toUpperCase() === code && u.id !== user.id)
    .sort((a, b) => b.joinedAt - a.joinedAt)
    .map(u => {
      const kyc = D.find('kyc', k => k.userId === u.id);
      const last = D.db().trades.filter(t => t.userId === u.id).sort((a, b) => b.at - a.at)[0];
      return {
        name: u.firstName + (u.lastName ? ' ' + u.lastName[0] + '.' : ''),
        joinedAt: u.joinedAt, kycStatus: kyc ? kyc.status : 'not_submitted',
        active: !!(last && last.at > Date.now() - 30 * 864e5)
      };
    });
  ok(res, {
    code, link: '/signup?ref=' + encodeURIComponent(code), referred,
    total: referred.length, active: referred.filter(r => r.active).length,
    xpPerReferral: 100
  });
};

api['GET /api/auth/logins'] = async (req, res, body, cookies) => {
  const user = requireUser(req, res, cookies); if (!user) return;
  const logins = D.filter('logins', l => l.userId === user.id).sort((a, b) => b.at - a.at).slice(0, 15)
    .map(l => ({ at: l.at, ip: l.ip, ua: l.ua, newDevice: l.newDevice }));
  ok(res, { logins });
};

api['GET /api/markets'] = async (req, res) => { ok(res, markets.snapshot()); };

api['GET /api/markets/candles'] = async (req, res, body, cookies, query) => {
  try {
    const data = await markets.candles(query.get('asset'), query.get('range') || '1D');
    ok(res, { candles: data });
  } catch (e) { fail(res, e.status || 502, e.status ? e.message : 'Market data temporarily unavailable'); }
};

// ---- trading ----
api['GET /api/me/capabilities'] = async (req, res, body, cookies) => {
  const user = requireUser(req, res, cookies); if (!user) return;
  const kyc = kycApproved(user);
  const t = D.db().settings.trading || {};
  const live = trading.equity(user.id, 'live');
  ok(res, { capabilities: {
    view: true,
    demoTrading: t.enabled !== false,
    liveTrading: t.enabled !== false && t.liveEnabled !== false && kyc,
    deposits: kyc,
    withdrawals: t.enabled !== false && kyc,
    bots: kyc,
    kycStatus: kyc ? 'approved' : ((D.find('kyc', k => k.userId === user.id) || {}).status || 'not_submitted'),
    frozen: !!user.banned,
    liveEquity: live.equity
  }, trading: t });
};

api['GET /api/dashboard/summary'] = async (req, res, body, cookies) => {
  const user = requireUser(req, res, cookies); if (!user) return;
  const live = trading.equity(user.id, 'live');
  const demo = trading.equity(user.id, 'demo');
  const positions = D.filter('positions', p => p.userId === user.id);
  const pending = D.filter('transactions', t => t.userId === user.id && t.status === 'pending').length;
  const recent = D.filter('trades', t => t.userId === user.id && t.action === 'close')
    .sort((a,b) => b.at - a.at).slice(0, 10);
  const ledger = D.ledgerEntries(user.id, null, 20);
  ok(res, { live, demo, positions, pendingTransactions: pending, recentTrades: recent, ledger });
};

api['GET /api/trading/state'] = async (req, res, body, cookies, query) => {
  const user = requireUser(req, res, cookies); if (!user) return;
  const qMode = query.get('mode');
  const mode = (qMode === 'live' || qMode === 'demo') ? qMode : (cookies['bb_mode'] === 'live' ? 'live' : 'demo');
  const book = trading.userBook(user.id, mode);
  const decorate = p => {
    const price = markets.priceOf(p.assetId);
    const pnl = trading.positionPnl(p, price);
    return Object.assign({}, p, { currentPrice: price, pnl: U.round(pnl), pnlPct: U.round(pnl / p.margin * 100), liquidationPrice: U.round(p.side === 'buy' ? p.entry * (1 - 0.9 / p.leverage) : p.entry * (1 + 0.9 / p.leverage), 6) });
  };
  ok(res, {
    mode, equity: trading.equity(user.id, mode), tradingControls: D.db().settings.trading || {},
    positions: book.positions.map(decorate),
    mirrored: book.mirrored.map(decorate),
    orders: book.orders, recentTrades: book.trades, feeRate: trading.FEE_RATE
  });
};

api['POST /api/trading/order'] = async (req, res, body, cookies) => {
  const user = requireUser(req, res, cookies); if (!user) return;
  const r = trading.placeOrder(user, Object.assign({}, body, { mode: body.mode || cookies['bb_mode'] || 'demo' }));
  if (r.error) return fail(res, r.status, r.error);
  ok(res, r);
  if (r.position) {
    telegram.notifyAdmin(`📈 <b>${telegram.esc(r.position.symbol)} ${r.position.side.toUpperCase()} filled</b>\n` +
      `${telegram.esc(user.email)} · $${Number(r.position.margin).toFixed(2)} margin · ${r.position.leverage}× · ${r.position.mode.toUpperCase()}\n` +
      `Entry <b>$${Number(r.position.entry).toLocaleString('en-US', { maximumFractionDigits: 6 })}</b>`);
    // Live fills are money events — email the confirmation. Demo practice fills
    // stay silent so a play session doesn't flood the inbox.
    if (r.position.mode === 'live') {
      mailer.sendMail({
        to: user.email,
        subject: `Order filled — ${r.position.symbol} ${String(r.position.side).toUpperCase()}`,
        html: mailer.templates.orderFilled(user, r.position.side, r.position.symbol, r.position.qty, Number(r.position.entry).toLocaleString('en-US', { maximumFractionDigits: 6 }), 'market')
      }).catch(() => {});
    }
  } else if (r.order) {
    telegram.notifyAdmin(`📋 <b>${telegram.esc(r.order.symbol)} limit ${r.order.side.toUpperCase()} placed</b>\n` +
      `${telegram.esc(user.email)} · $${Number(r.order.notional).toFixed(2)} at $${Number(r.order.limitPrice).toLocaleString('en-US', { maximumFractionDigits: 6 })}`);
  }
};

api['POST /api/trading/close'] = async (req, res, body, cookies) => {
  const user = requireUser(req, res, cookies); if (!user) return;
  const r = trading.closePosition(user, body.positionId);
  if (r.error) return fail(res, r.status, r.error);
  ok(res, r);
  telegram.notifyAdmin(`${r.liquidated ? '⚠️' : r.pnl >= 0 ? '✅' : '📉'} <b>Position closed${r.liquidated ? ' (liquidated)' : ''}</b>\n` +
    `${telegram.esc(user.email)} · P/L <b>${r.pnl >= 0 ? '+' : '−'}$${Math.abs(Number(r.pnl || 0)).toFixed(2)}</b> · $${Number(r.returned || 0).toFixed(2)} returned`);
};

api['POST /api/trading/cancel'] = async (req, res, body, cookies) => {
  const user = requireUser(req, res, cookies); if (!user) return;
  const r = trading.cancelOrder(user, body.orderId);
  if (r.error) return fail(res, r.status, r.error);
  ok(res, r);
};

api['POST /api/trading/mode'] = async (req, res, body) => {
  const mode = body.mode === 'live' ? 'live' : 'demo';
  ok(res, { mode }, { 'Set-Cookie': U.cookieStr('bb_mode', mode, { maxAge: 3600 * 24 * 365 }) });
};

api['POST /api/trading/reset-demo'] = async (req, res, body, cookies) => {
  const user = requireUser(req, res, cookies); if (!user) return;
  ok(res, trading.resetDemo(user));
};

// ---- funding ----
api['GET /api/funding/summary'] = async (req, res, body, cookies) => {
  const user = requireUser(req, res, cookies); if (!user) return;
  const txs = D.filter('transactions', t => t.userId === user.id).sort((a, b) => b.createdAt - a.createdAt);
  const kyc = D.find('kyc', k => k.userId === user.id);
  ok(res, {
    live: trading.equity(user.id, 'live'),
    demo: trading.equity(user.id, 'demo'),
    transactions: txs.slice(0, 100).map(t => Object.assign({ adminNote: t.adminNote || '' }, t)),
    addresses: D.db().settings.depositAddresses,
    minDeposit: D.db().settings.minDeposit,
    minWithdraw: D.db().settings.minWithdraw,
    kycStatus: kyc ? kyc.status : 'not_submitted'
  });
};

const PROOF_TYPES = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'application/pdf': '.pdf' };

// purchasable education products (keep in sync with public/store.html)
const PRODUCTS = {
  ssc:   { id: 'ssc',   name: 'Super Simple Crypto (Trading) System', price: 497 },
  cheat: { id: 'cheat', name: 'The Crypto Cheat Guide (Solo) 2026',   price: 27  },
  combo: { id: 'combo', name: 'Crypto Cheat Guide — COMBO PACK',      price: 47  }
};
const PROOF_MAX = 5 * 1024 * 1024;

// ---------------- profile pictures ----------------
// A user's own photo, stored beside their KYC/deposit files in the data
// directory and served through GET /api/avatar. The browser crops and downscales
// it to a square 256x256 JPEG before upload (usually 10-40 KB), so the cap here
// is a backstop for a client that skips that step, not the expected size.
const AVATAR_MAX = 2 * 1024 * 1024;
const AVATAR_TYPES = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' };

/** The real image type of a buffer, or '' when it is not an image we accept. */
function sniffImage(buf) {
  if (!buf || buf.length < 16) return '';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'image/png';
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return '';
}

/** Absolute path of a user's current picture, or '' when they have none. */
function avatarPath(user) {
  if (!user || !user.avatarFile || !user.id) return '';
  return path.join(D.UPLOAD_DIR, path.basename(user.id), path.basename(user.avatarFile));
}

/** Remove the picture file on disk and clear the fields that point at it. */
function dropAvatarFile(user) {
  const p = avatarPath(user);
  try { if (p) fs.unlinkSync(p); } catch (e) { /* already gone */ }
  if (user) { user.avatarFile = ''; user.avatar = ''; }
}

api['POST /api/funding/deposit'] = async (req, res, body, cookies) => {
  const user = requireUser(req, res, cookies); if (!user) return;
  const amount = Number(body.amountUsd);
  const asset = String(body.asset || '');
  const txid = String(body.txid || '').trim();
  const s = D.db().settings;
  // 1) Validate what the user typed/attached first, so a malformed form always
  //    gets a useful message.
  if (!isFinite(amount) || amount < s.minDeposit) return fail(res, 400, `Minimum deposit is $${s.minDeposit}.`);
  if (txid.length < 10) return fail(res, 400, 'Please paste your transaction hash (TXID) so we can verify the transfer.');
  const p = body.proof || {};
  if (!p.data || !PROOF_TYPES[p.mime]) return fail(res, 400, 'Please upload a screenshot or receipt of your completed transaction (JPG, PNG, WEBP or PDF).');
  const proofBuf = Buffer.from(String(p.data), 'base64');
  if (!proofBuf || proofBuf.length < 100) return fail(res, 400, 'The uploaded proof file appears to be empty.');
  if (proofBuf.length > PROOF_MAX) return fail(res, 400, 'Proof file must be under 5MB.');
  // 2) KYC gate comes before wallet/asset availability: an unverified account
  //    must never be told "this coin isn't available" or be shown address state.
  if (!requireKyc(res, user, 'submit deposits')) return;
  // 3) Only now reveal whether this asset/address is configured.
  if (!(asset in s.depositAddresses)) return fail(res, 400, 'Choose a valid deposit asset.');
  if (!String(s.depositAddresses[asset]).trim()) return fail(res, 400, `${asset} deposits are not yet available — please use another coin or contact support.`);
  let proof = null;
  {
    const buf = proofBuf;
    try {
      const dir = path.join(D.UPLOAD_DIR, user.id);
      fs.mkdirSync(dir, { recursive: true });
      const fname = U.uid('dpf_') + PROOF_TYPES[p.mime];
      fs.writeFileSync(path.join(dir, fname), buf);
      Backup.pushFile(path.join(dir, fname)); // GitHub data-sync
      proof = { file: fname, mime: p.mime, name: String(p.name || 'proof').slice(0, 120), size: buf.length };
    } catch (e) { return fail(res, 500, 'Could not store the proof file. Try again.'); }
  }
  D.insert('transactions', {
    id: U.uid('tx_'), userId: user.id, type: 'deposit', asset, amountUsd: U.round(amount),
    txid, status: 'pending', createdAt: Date.now(), updatedAt: Date.now(), note: body.note || '',
    proof: proof || null
  });
  telegram.notifyAdmin(`💰 <b>Deposit awaiting review</b>\n$${Number(amount).toFixed(2)} ${telegram.esc(asset)} from ${telegram.esc(user.email)}\nTXID <code>${telegram.esc(txid)}</code>`);
  // The admin console must always know exactly WHO sent the funds — the record
  // carries userId + email + TXID + the proof file, and the owner gets the alert
  // on both channels so a deposit can never be credited to the wrong person.
  notifyOwner('💰 New deposit submitted — ' + asset + ' $' + Number(amount).toFixed(2),
    `<p style="font-family:Arial,sans-serif;font-size:14px;line-height:1.7">
     <b>${String(user.name || user.email).replace(/[<>]/g, '')}</b> (${String(user.email).replace(/[<>]/g, '')}) submitted a deposit for verification.<br>
     Amount: <b>$${Number(amount).toFixed(2)}</b> in <b>${asset}</b><br>
     TXID: <code>${String(txid).replace(/[<>]/g, '')}</code><br>
     Proof file: <b>${String(proof ? proof.name : '—').replace(/[<>]/g, '')}</b> (${Math.round((proof ? proof.size : 0) / 1024)} KB)<br><br>
     Review it in the <a href="${((D.db().settings || {}).siteUrl) || 'https://blockchainbullhorn.onrender.com'}/admin">admin console → Transactions</a> and credit the live wallet of the SAME user.</p>`);
  mailer.sendMail({ to: user.email, subject: '🪙 Deposit submitted — under review — Blockchain Bullhorn',
    html: mailer.templates.depositReceived(user, Number(amount).toFixed(2), asset) }).catch(() => {});
  ok(res, { message: 'Deposit submitted with your transaction proof. Our admin team will verify it and credit your live wallet — you will be notified.' });
};

// ---- card / bank on-ramp (hosted checkout) ----
// Every field is optional and the whole feature is off until an API key is
// pasted in Admin → Settings, so an unconfigured deployment shows nothing new.
// Card data never reaches this server: the user completes payment on the
// provider's hosted page and we only act on signed, re-verified webhooks.
function paymentConfig() {
  const p = (D.db().settings && D.db().settings.payments) || {};
  const mp = p.moonpay || {};
  const apiKey = String(mp.apiKey || '').trim();
  const secretKey = String(mp.secretKey || '').trim();
  return {
    moonpay: {
      enabled: !!mp.enabled && !!apiKey,
      apiKey,
      secretKey,
      // the webhook has its own key in the provider dashboard; fall back to the
      // secret key when only one was supplied
      webhookKey: String(mp.webhookKey || '').trim() || secretKey,
      autoCredit: mp.autoCredit !== false
    }
  };
}

// Start a purchase. Two modes, both through the same hosted page:
//   mode 'balance' — coins land in our deposit wallet and the verified webhook
//                    credits the live balance (platform KYC required, exactly
//                    like a manual deposit; withdrawable as crypto afterwards)
//   mode 'wallet'  — the user pastes their own address and the provider delivers
//                    straight to it, so they hold the coins themselves. Only the
//                    provider's KYC applies; we never take custody.
api['POST /api/payments/onramp'] = async (req, res, body, cookies) => {
  const user = requireUser(req, res, cookies); if (!user) return;
  const cfg = paymentConfig().moonpay;
  if (!cfg.enabled || !cfg.secretKey) return fail(res, 400, 'Card and bank purchases are not available right now.');
  const s = D.db().settings;
  const min = Math.max(20, Number(s.minDeposit) || 20);
  const amount = Math.round(Number(body.amountUsd) * 100) / 100;
  if (!isFinite(amount) || amount < min) return fail(res, 400, `Minimum card purchase is $${min}.`);
  if (amount > 50000) return fail(res, 400, 'For purchases above $50,000 please contact support.');

  const asset = String(body.asset || 'BTC').toUpperCase();
  const coin = Payments.coin(asset);
  if (!coin) return fail(res, 400, 'Choose a supported coin.');

  const mode = body.mode === 'wallet' ? 'wallet' : 'balance';
  let destination = '';
  if (mode === 'wallet') {
    destination = String(body.walletAddress || '').trim();
    if (!Payments.looksLikeAddress(destination)) {
      return fail(res, 400, 'Paste the destination wallet address you want the coins sent to.');
    }
  } else {
    if (!requireKyc(res, user, 'buy crypto with a card or bank')) return;
    destination = String((s.depositAddresses || {})[asset] || '').trim();
    if (!destination) return fail(res, 400, `Buying ${asset} is not available right now — choose another coin or contact support.`);
  }

  // Our reference, echoed back by the provider so the webhook can never be
  // matched to the wrong order (or to no order at all).
  const ref = U.uid('mp_');
  D.insert('transactions', {
    id: U.uid('tx_'), userId: user.id, type: 'deposit', asset, amountUsd: amount,
    txid: '', status: 'pending', createdAt: Date.now(), updatedAt: Date.now(),
    note: mode === 'wallet' ? 'Card/bank purchase delivered to the buyer\'s own wallet' : 'Card/bank purchase — funding the Bullhorn balance',
    provider: 'moonpay', providerRef: ref, mode,
    destination: mode === 'wallet' ? destination : '',
    proof: null
  });
  D.save();

  const url = Payments.widgetUrl({
    apiKey: cfg.apiKey,
    secretKey: cfg.secretKey,
    currencyCode: coin.code,
    walletAddress: destination,
    amountUsd: amount,
    lockAmount: true,
    externalTransactionId: ref,
    externalCustomerId: user.id,
    email: user.email,
    redirectUrl: `${SITE_URL}/funding?purchase=done`
  });
  ok(res, { url, reference: ref });
};

// Provider → us. Unauthenticated by session, authenticated by the HMAC of the
// exact bytes sent. Nothing is credited from the webhook body alone: the
// transaction is re-read from the provider first, and credits are idempotent
// on the provider's transaction id.
api['POST /api/payments/webhook/moonpay'] = async (req, res, body, cookies, qs, rawBody) => {
  const cfg = paymentConfig().moonpay;
  if (!cfg.webhookKey) return fail(res, 503, 'Payments are not configured.');
  const sig = String(req.headers['moonpay-signature-v2'] || req.headers['moonpay-signature'] || '');
  if (!Payments.verifyWebhook(rawBody || '', sig, cfg.webhookKey)) {
    try { console.warn('[payments] webhook rejected: bad signature'); } catch (e) {}
    return fail(res, 401, 'Invalid signature.');
  }

  const evt = body || {};
  const t = (evt.data && typeof evt.data === 'object') ? evt.data : evt;
  const providerTxId = String(t.id || '').trim();
  const externalId = String(t.externalTransactionId || '').trim();
  if (!providerTxId) return fail(res, 400, 'Missing transaction id.');

  // Already handled? Answer 200 so the provider stops retrying.
  if (D.find('transactions', x => x.provider === 'moonpay' && x.referenceId === providerTxId && x.status === 'completed')) {
    return ok(res, { received: true, duplicate: true });
  }
  const tx = D.find('transactions', x => x.provider === 'moonpay' && (x.providerRef === externalId || x.referenceId === providerTxId));
  if (!tx) return ok(res, { received: true, ignored: true }); // unknown order: never invent a credit
  if (tx.status === 'completed' || tx.claiming) return ok(res, { received: true, duplicate: true });

  const providerStatus = String(t.status || '').toLowerCase();
  if (providerStatus) tx.providerStatus = providerStatus;
  if (providerStatus && providerStatus !== 'completed') { D.save(); return ok(res, { received: true, pending: true }); }

  // Claim before the network round-trip: a second webhook arriving in the same
  // tick must not run a second credit.
  tx.claiming = true;
  let fresh;
  try {
    fresh = await Payments.fetchTransaction(providerTxId, cfg.apiKey, cfg.secretKey);
  } catch (e) {
    tx.claiming = false; D.save();
    try { console.warn('[payments] could not re-verify transaction:', e.message); } catch (e2) {}
    // fail closed — the provider retries later, and nothing was credited
    return fail(res, 502, 'Could not verify the payment yet.');
  }
  if (!Payments.isCompleted(fresh)) {
    tx.claiming = false;
    tx.providerStatus = String((fresh && fresh.status) || providerStatus || 'pending');
    D.save();
    return ok(res, { received: true, pending: true });
  }

  const paid = Number(fresh.baseCurrencyAmount);
  tx.claiming = false;
  if (!isFinite(paid) || paid <= 0) { D.save(); return fail(res, 400, 'Invalid payment amount.'); }
  const amount = Math.round(Math.min(250000, paid) * 100) / 100;

  tx.referenceId = providerTxId;
  tx.txid = providerTxId;
  tx.providerStatus = 'completed';
  tx.updatedAt = Date.now();
  tx.confirmedAt = Date.now();
  tx.amountUsd = amount;

  const user = D.find('users', u => u.id === tx.userId);
  const wantsCredit = tx.mode === 'balance';
  if (wantsCredit && cfg.autoCredit) {
    D.creditWallet(tx.userId, 'live', amount);
    tx.creditedAt = Date.now();
    tx.status = 'completed';
  } else if (wantsCredit) {
    // auto-credit disabled: keep it pending so an admin approves it from the
    // Transactions screen exactly like a manual deposit.
    tx.status = 'pending';
    tx.adminNote = 'Provider-confirmed payment — awaiting admin credit';
  } else {
    tx.status = 'completed'; // delivered straight to the buyer's own wallet
  }
  D.save();

  if (user) {
    telegram.notifyAdmin(
      `💳 <b>Card/bank purchase confirmed</b>\n$${amount.toFixed(2)} · ${telegram.esc(tx.asset)} · ${telegram.esc(user.email)}\n` +
      (tx.creditedAt ? 'Credited to live balance.' : wantsCredit ? 'Provider-confirmed — awaiting admin credit.' : 'Delivered to their own wallet.')
    );
    if (tx.creditedAt) {
      mailer.sendMail({ to: user.email, subject: '💰 Payment received — your balance is funded — Blockchain Bullhorn',
        html: mailer.templates.depositApproved(user, amount, tx.asset) }).catch(() => {});
    }
  }
  return ok(res, { received: true });
};


api['POST /api/store/purchase'] = async (req, res, body, cookies) => {
  const user = requireUser(req, res, cookies); if (!user) return;
  const prod = PRODUCTS[String(body.productId || '')];
  if (!prod) return fail(res, 400, 'Product not found.');
  const asset = String(body.asset || '');
  const txid = String(body.txid || '').trim();
  const s = D.db().settings;
  const pw = s.productPaymentAddresses || {};
  if (!(asset in pw)) return fail(res, 400, 'Products can be purchased with USDT (ERC-20) only.');
  if (!String(pw[asset]).trim()) return fail(res, 400, 'USDT (ERC-20) product payments are temporarily unavailable — please contact support.');
  if (txid.length < 10) return fail(res, 400, 'Please paste your transaction hash (TXID) so we can verify the payment.');
  const existing = D.find('transactions', t => t.userId === user.id && t.type === 'product' && t.productId === prod.id && (t.status === 'pending' || t.status === 'completed'));
  if (existing) return fail(res, 400, existing.status === 'completed'
    ? `You already own "${prod.name}" — it is unlocked on your account.`
    : `Your payment for "${prod.name}" is already being verified.`);
  // payment proof (same rules as deposit proofs)
  const p = body.proof || {};
  if (!p.data || !PROOF_TYPES[p.mime]) return fail(res, 400, 'Please upload a screenshot or receipt of your payment (JPG, PNG, WEBP or PDF).');
  const buf = Buffer.from(String(p.data), 'base64');
  if (!buf || buf.length < 100) return fail(res, 400, 'The uploaded proof file appears to be empty.');
  if (buf.length > PROOF_MAX) return fail(res, 400, 'Proof file must be under 5MB.');
  let proof;
  try {
    const dir = path.join(D.UPLOAD_DIR, user.id);
    fs.mkdirSync(dir, { recursive: true });
    const fname = U.uid('ppf_') + PROOF_TYPES[p.mime];
    fs.writeFileSync(path.join(dir, fname), buf);
    Backup.pushFile(path.join(dir, fname)); // GitHub data-sync
    proof = { file: fname, mime: p.mime, name: String(p.name || 'proof').slice(0, 120), size: buf.length };
  } catch (e) { return fail(res, 500, 'Could not store the proof file. Try again.'); }
  D.insert('transactions', {
    id: U.uid('tx_'), userId: user.id, type: 'product', productId: prod.id, productName: prod.name,
    asset, amountUsd: prod.price, txid, status: 'pending', createdAt: Date.now(), updatedAt: Date.now(), proof
  });
  telegram.notifyAdmin(`📦 <b>Purchase awaiting verification</b>\n${telegram.esc(prod.name)} · $${Number(prod.price).toFixed(2)} ${telegram.esc(asset)}\nby ${telegram.esc(user.email)} — TXID <code>${telegram.esc(txid)}</code>`);
  ok(res, { message: `Payment submitted for "${prod.name}". Our team will verify it and unlock your product — you will be notified.` });
};

api['GET /api/store/payment-wallets'] = (req, res, body, cookies) => {
  const user = requireUser(req, res, cookies); if (!user) return;
  const pw = D.db().settings.productPaymentAddresses || {};
  const wallets = {};
  for (const k of Object.keys(pw)) if (String(pw[k]).trim()) wallets[k] = pw[k];
  ok(res, { wallets });
};

api['GET /api/store/purchases'] = (req, res, body, cookies) => {
  const user = requireUser(req, res, cookies); if (!user) return;
  const purchases = D.filter('transactions', t => t.userId === user.id && t.type === 'product')
    .map(t => ({ id: t.id, productId: t.productId, productName: t.productName, amountUsd: t.amountUsd, asset: t.asset, status: t.status, createdAt: t.createdAt }));
  ok(res, { purchases });
};

api['POST /api/funding/withdraw'] = async (req, res, body, cookies) => {
  const user = requireUser(req, res, cookies); if (!user) return;
  if (!requireKyc(res, user, 'make withdrawals')) return;
  const amount = Number(body.amountUsd);
  const asset = String(body.asset || '');
  const address = String(body.address || '').trim();
  const s = D.db().settings;
  if (!(asset in s.depositAddresses)) return fail(res, 400, 'Choose a valid withdrawal asset.');
  if (!String(s.depositAddresses[asset]).trim()) return fail(res, 400, `${asset} withdrawals are not yet available — please choose another coin or contact support.`);
  if (!isFinite(amount) || amount < s.minWithdraw) return fail(res, 400, `Minimum withdrawal is $${s.minWithdraw}.`);
  if (address.length < 12) return fail(res, 400, 'Please enter a valid destination wallet address.');
  const eq = trading.equity(user.id, 'live');
  if (amount > eq.free) return fail(res, 400, `Insufficient free balance. Available: $${eq.free}.`);
  const w = D.wallet(user.id, 'live');
  w.usd = U.round(w.usd - amount);
  D.insert('transactions', {
    id: U.uid('tx_'), userId: user.id, type: 'withdraw', asset, amountUsd: U.round(amount),
    address, status: 'pending', createdAt: Date.now(), updatedAt: Date.now()
  });
  D.save();
  telegram.notifyAdmin(`📤 <b>Withdrawal requested</b>\n$${Number(amount).toFixed(2)} ${telegram.esc(asset)} for ${telegram.esc(user.email)}\nTo <code>${telegram.esc(address)}</code>`);
  notifyOwner('📤 Withdrawal requested — ' + asset + ' $' + Number(amount).toFixed(2),
    `<p style="font-family:Arial,sans-serif;font-size:14px;line-height:1.7">
     <b>${String(user.name || user.email).replace(/[<>]/g, '')}</b> (${String(user.email).replace(/[<>]/g, '')}) requested a withdrawal.<br>
     Amount: <b>$${Number(amount).toFixed(2)}</b> in <b>${asset}</b><br>
     Destination: <code>${String(address).replace(/[<>]/g, '')}</code><br><br>
     Process it from the <a href="${((D.db().settings || {}).siteUrl) || 'https://blockchainbullhorn.onrender.com'}/admin">admin console → Transactions</a>.</p>`);
  mailer.sendMail({ to: user.email, subject: '📤 Withdrawal request received — Blockchain Bullhorn',
    html: mailer.templates.withdrawRequested(user, Number(amount).toFixed(2), asset) }).catch(() => {});
  ok(res, { message: 'Withdrawal request submitted. Funds are on hold and will be sent after review.' });
};

api['POST /api/funding/demo-topup'] = async (req, res, body, cookies) => {
  const user = requireUser(req, res, cookies); if (!user) return;
  const w = D.wallet(user.id, 'demo');
  const target = Number(D.db().settings.demoStartBalance) || 10000;
  if (w.usd >= target) return fail(res, 400, `Demo balance is already at $${target.toLocaleString()}.`);
  const add = target - w.usd;
  D.creditWallet(user.id, 'demo', add);
  D.insert('transactions', { id: U.uid('tx_'), userId: user.id, type: 'demo_topup', asset: 'USD', amountUsd: U.round(add), status: 'completed', createdAt: Date.now(), updatedAt: Date.now() });
  ok(res, { message: `Demo wallet topped up to $${target.toLocaleString()}.` });
};

// ---- KYC ----
api['POST /api/kyc/submit'] = async (req, res, body, cookies) => {
  const user = requireUser(req, res, cookies); if (!user) return;
  const { submitKyc } = require('./lib/kyc');
  const r = submitKyc(user, body.idType, Array.isArray(body.docs) ? body.docs : [], body.details || {});
  if (r.error) return fail(res, r.status, r.error);
  gamify.addXP(user.id, 25, 'kyc');
  telegram.notifyAdmin(`🪪 <b>KYC submitted</b>\n${telegram.esc(user.email)} · ${telegram.esc(String(body.idType || 'documents').replace('_', ' '))} — awaiting review.`);
  ok(res, r);
};
api['GET /api/kyc/status'] = async (req, res, body, cookies) => {
  const user = requireUser(req, res, cookies); if (!user) return;
  const kyc = D.find('kyc', k => k.userId === user.id);
  ok(res, { kyc: kyc ? { status: kyc.status, reason: kyc.reason || '', submittedAt: kyc.submittedAt, reviewedAt: kyc.reviewedAt, idType: kyc.idType } : null });
};

// ---- chat ----
function getConv(req, cookies, user, create) {
  let conv = null;
  if (user) conv = D.find('chats', c => c.userId === user.id);
  if (!conv) {
    const gk = cookies[Auth.CHAT_COOKIE];
    if (gk) conv = D.find('chats', c => c.guestKey === gk);
  }
  if (!conv && create) {
    const gk = cookies[Auth.CHAT_COOKIE] || U.token(12);
    conv = D.insert('chats', {
      id: U.uid('c_'), userId: user ? user.id : null, guestKey: gk,
      name: user ? (user.name || user.email) : 'Guest visitor',
      email: user ? user.email : '', lastMsgAt: Date.now(), unreadAdmin: 0, createdAt: Date.now()
    });
    if (!user) conv._setCookie = U.cookieStr(Auth.CHAT_COOKIE, gk, { maxAge: 3600 * 24 * 365 });
    D.save();
  }
  return conv;
}

// ---- Lead magnet / newsletter capture -------------------------------------
// Public endpoint: stores the email, emails the download link when mail is
// configured, and always returns the PDF url so the visitor gets the checklist.
const LEAD_MAGNETS = {
  quickstart: { title: 'The 5-Step Crypto Quickstart Checklist', file: '/downloads/5-step-crypto-quickstart-checklist.pdf' },
  newsletter: { title: 'The Crypto Ready Report', file: '/downloads/5-step-crypto-quickstart-checklist.pdf' }
};
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

// Where owner-facing notifications go (new lead, etc.). Falls back to the public
// support address so a single setting is enough.
function notifyAddress() {
  const s = D.db().settings || {};
  const a = (s.notifyEmail || '').trim() || (s.supportEmail || '').trim();
  return EMAIL_RE.test(a) ? a : '';
}

/** Fire-and-forget owner notification. Never blocks or breaks the caller. */
function notifyOwner(subject, html) {
  const to = notifyAddress();
  if (!to) return;
  mailer.sendMail({ to, subject, html }).catch(() => {});
}

/** Human-readable state of the mail configuration, for the admin panel. */
function mailStatus() {
  const s = D.db().settings || {};
  const smtp = s.smtp || {};
  const em = s.email || {};
  const transport = em.transport || 'smtp';
  const configured = transport === 'sendgrid' ? !!em.sendgridKey
    : transport === 'relay' ? !!em.relayUrl
    : !!(smtp.host && smtp.user && smtp.pass);
  const outbox = D.filter('emails', () => true).sort((a, b) => b.at - a.at).slice(0, 10)
    .map(e => ({ to: e.to, subject: e.subject, status: e.status, error: e.error, at: e.at }));
  const sent = D.filter('emails', e => e.status === 'sent').length;
  const failed = D.filter('emails', e => e.status === 'failed').length;
  return {
    transport, configured,
    host: smtp.host || '', port: smtp.port || '', user: smtp.user || '',
    from: smtp.user || smtp.from || '',
    supportEmail: s.supportEmail || '', notifyEmail: notifyAddress(),
    sendgrid: !!em.sendgridKey, relay: !!em.relayUrl,
    sent, failed, outbox,
    checklist: mailer.mailChecklist()
  };
}

api['POST /api/leads'] = async (req, res, body) => {
  const email = String(body.email || '').trim().toLowerCase().slice(0, 160);
  const magnet = LEAD_MAGNETS[String(body.magnet || 'quickstart')] ? String(body.magnet || 'quickstart') : 'quickstart';
  if (!EMAIL_RE.test(email)) return fail(res, 400, 'Please enter a valid email address.');
  // simple flood guard: same email + magnet may not resubmit within 10s
  const recent = D.find('leads', l => l.email === email && l.magnet === magnet);
  if (recent && Date.now() - recent.createdAt < 10000) {
    return ok(res, { message: 'You are already on the list — here is your download.', file: LEAD_MAGNETS[magnet].file, title: LEAD_MAGNETS[magnet].title });
  }
  if (!recent) {
    D.insert('leads', {
      id: U.uid('ld_'), email, magnet, source: String(body.source || 'homepage').slice(0, 60),
      createdAt: Date.now(),
      ip: String((req.headers['x-forwarded-for'] || '').split(',')[0] || req.socket.remoteAddress || '').slice(0, 60),
      ua: String(req.headers['user-agent'] || '').slice(0, 200)
    });
    // tell the owner a new address joined the list
    notifyOwner(`New lead: ${email}`,
      mailer.wrap(`<p><b>${email}</b> just claimed <b>${LEAD_MAGNETS[magnet].title}</b>.</p>
        <p style="color:#6f5f4e;font-size:13px">Source: ${String(body.source || 'homepage').slice(0, 60)}<br>
        Total on the list: ${D.filter('leads', () => true).length}</p>`));
  }
  const m = LEAD_MAGNETS[magnet];
  // best-effort email with the link (never blocks the response)
  try {
    mailer.sendMail({
      to: email,
      subject: `${m.title} — your free download`,
      html: mailer.wrap(`<p>Thanks for signing up! Your free download is ready.</p>
        <p style="margin:22px 0"><a href="${SITE_URL}${m.file}" style="background:#1BA94B;color:#fff;padding:14px 26px;border-radius:10px;text-decoration:none;font-weight:700">Download the ${m.title}</a></p>
        <p style="color:#6f5f4e;font-size:13px">Or open it here: ${SITE_URL}${m.file}</p>`)
    });
  } catch (e) { /* mail is optional */ }
  ok(res, {
    message: 'Check your inbox — your download is ready.',
    file: m.file, title: m.title,
    alreadySubscribed: !!recent
  });
};

api['GET /api/mail/status'] = (req, res, body, cookies) => {
  const admin = requireAdmin(req, res, cookies); if (!admin) return;
  ok(res, mailStatus());
};

api['GET /api/leads'] = (req, res, body, cookies) => {
  const admin = requireAdmin(req, res, cookies); if (!admin) return;
  const leads = D.filter('leads', () => true).sort((a, b) => b.createdAt - a.createdAt).slice(0, 500)
    .map(l => ({ id: l.id, email: l.email, magnet: l.magnet, source: l.source, createdAt: l.createdAt }));
  ok(res, { leads, total: D.filter('leads', () => true).length });
};

api['POST /api/chat/init'] = async (req, res, body, cookies) => {
  const user = Auth.userFromRequest(req, cookies);
  const conv = getConv(req, cookies, user, true);
  const msgs = D.filter('messages', m => m.convId === conv.id).sort((a, b) => a.at - b.at);
  const headers = conv._setCookie ? { 'Set-Cookie': conv._setCookie } : undefined;
  ok(res, { convId: conv.id, messages: msgs, name: conv.name }, headers);
};

api['GET /api/chat/messages'] = async (req, res, body, cookies, query) => {
  const user = Auth.userFromRequest(req, cookies);
  const conv = getConv(req, cookies, user, false);
  if (!conv) return ok(res, { messages: [] });
  const after = Number(query.get('after') || 0);
  const msgs = D.filter('messages', m => m.convId === conv.id && m.at > after).sort((a, b) => a.at - b.at);
  ok(res, { messages: msgs });
};

api['POST /api/chat/send'] = async (req, res, body, cookies) => {
  const user = Auth.userFromRequest(req, cookies);
  const text = String(body.text || '').trim().slice(0, 1000);
  if (!text) return fail(res, 400, 'Message is empty');
  const conv = getConv(req, cookies, user, true);
  const headers = conv._setCookie ? { 'Set-Cookie': conv._setCookie } : undefined;
  D.insert('messages', { id: U.uid('m_'), convId: conv.id, from: 'user', text, at: Date.now(), seen: false });
  conv.lastMsgAt = Date.now(); conv.unreadAdmin++;
  if (user) { conv.userId = user.id; conv.name = user.name || user.email; conv.email = user.email; }
  // auto-acknowledge on first message
  const count = D.filter('messages', m => m.convId === conv.id && m.from === 'user').length;
  if (count === 1) {
    setTimeout(() => {
      D.insert('messages', {
        id: U.uid('m_'), convId: conv.id, from: 'bot', at: Date.now(),
        text: "Thanks for reaching out to Blockchain Bullhorn Support! 🐂 Our team has been notified and will reply here shortly. For quick answers about spreadsheets, logins and orders, check the FAQ page — and catch Calvin live on TikTok 7–8PM EST."
      });
      D.save();
    }, 900);
  }
  D.save();
  ok(res, {}, headers);
};

// ---- community (gated: apply → admin approval) ----
api['GET /api/community/status'] = async (req, res, body, cookies) => {
  const user = Auth.userFromRequest(req, cookies);
  if (!user) return ok(res, { status: 'guest', memberCount: D.filter('community_apps', a => a.status === 'approved').length });
  const app = D.find('community_apps', a => a.userId === user.id);
  ok(res, {
    status: app ? app.status : 'none',
    reason: app && app.status === 'rejected' ? app.reason : '',
    appliedAt: app ? app.appliedAt : 0,
    quizScore: app ? app.quizScore : null,
    memberCount: D.filter('community_apps', a => a.status === 'approved').length
  });
};

api['POST /api/community/apply'] = async (req, res, body, cookies) => {
  const user = requireUser(req, res, cookies); if (!user) return;
  const existing = D.find('community_apps', a => a.userId === user.id);
  if (existing && existing.status === 'pending') return fail(res, 409, 'Your membership application is already under review.');
  if (existing && existing.status === 'approved') return fail(res, 409, 'You are already a community member.');
  const quizScore = parseInt(body.quizScore);
  if (!body.rulesAccepted) return fail(res, 400, 'You must accept the community rules and risk disclosure.');
  if (!isFinite(quizScore) || quizScore < 4) return fail(res, 400, 'You need at least 4/5 on the onboarding quiz — review the lessons and try again.');
  if (quizScore >= 4) gamify.grantBadge(user.id, 'quiz_pass');
  const app = {
    id: U.uid('cm_'), userId: user.id, status: 'pending',
    experience: String(body.experience || '').slice(0, 300),
    goals: String(body.goals || '').slice(0, 600),
    quizScore, rulesAccepted: true, appliedAt: Date.now(), reviewedAt: 0, reason: ''
  };
  if (existing) { Object.assign(existing, app, { id: existing.id }); D.save(); }
  else D.insert('community_apps', app);
  ok(res, { message: 'Application submitted! Our team reviews every request manually — you will see the result here, usually within 24 hours.' });
};

// ---- copy trading ----
api['GET /api/copy/leaders'] = async (req, res, body, cookies) => {
  const user = requireUser(req, res, cookies, true);
  // Resolve the bots' traded universe to symbols once per request rather than
  // per leader. Asset ids like "cg-bitcoin" mean nothing to a reader; the card
  // shows BTC / ETH / SOL chips instead.
  const snap = markets.snapshot().assets || [];
  const byAssetId = new Map(snap.map(a => [a.id, a]));
  const leaders = D.filter('copy_leaders', l => l.status !== 'pending').map(l => {
    const u = D.find('users', x => x.id === l.userId);
    const p = l.params || {};
    return {
      id: l.id, userId: l.userId, status: l.status, title: l.title, style: l.style, description: l.description,
      name: u ? u.name : 'Unknown', avatarColor: u ? (u.avatarColor || '#d3a877') : '#d3a877',
      emoji: l.emoji || '\u{1F916}', avatar: l.avatar || '', bot: !!l.bot, minBalance: l.minBalance || 0, risk: l.risk || '',
      joinedAt: u ? u.joinedAt : 0, stats: trading.leaderStats(l),
      // Strategy rules — the part of a bot that is a fact rather than a result.
      // Exposed so the card can lead with what the bot actually does.
      strategy: {
        leverage: Number(p.lev) || null,
        takeProfitPct: p.tpPct != null ? Number(p.tpPct) : null,
        stopLossPct: p.slPct != null ? Number(p.slPct) : null,
        positionSizePct: p.sizePct != null ? Number(p.sizePct) : null,
        maxPositions: Number(p.maxPos) || null,
        // Minimum 24h move before the bot will act; below it the market is too
        // quiet for this strategy.
        momentumTriggerPct: p.momo != null ? Number(p.momo) : null,
        // Enforced rest window between trades — part of the published risk limits.
        cooldown: p.cdMin != null && p.cdMax != null ? `${p.cdMin}–${p.cdMax}h` : null,
        universe: (l.universe || []).map(id => {
          const a = byAssetId.get(id);
          return a ? { id, symbol: a.symbol, name: a.name } : { id, symbol: String(id).replace(/^cg-/, '').toUpperCase(), name: '' };
        })
      }
    };
  }).sort((a, b) => (a.minBalance || 0) - (b.minBalance || 0));
  const out = { leaders, minCopy: trading.MIN_COPY };
  if (user) {
    out.liveEquity = trading.equity(user.id, 'live').equity;
    out.myRequests = D.filter('bot_requests', r => r.userId === user.id && r.leaderId).map(r => ({
      leaderId: r.leaderId, status: r.status, key: r.status === 'approved' ? r.key : '', requestedAt: r.requestedAt
    }));
    out.myActive = D.filter('copy_allocations', a => a.userId === user.id && a.active).map(a => ({ leaderId: a.leaderId, mode: a.mode }));
  }
  ok(res, out);
};

api['GET /api/copy/my'] = async (req, res, body, cookies) => {
  const user = requireUser(req, res, cookies); if (!user) return;
  const allocations = D.filter('copy_allocations', a => a.userId === user.id && a.active).map(a => {
    const l = D.find('copy_leaders', x => x.id === a.leaderId);
    const lu = l ? D.find('users', x => x.id === l.userId) : null;
    const mirrors = D.filter('positions', p => p.allocId === a.id).map(p => {
      const price = markets.priceOf(p.assetId);
      return Object.assign({}, p, { currentPrice: price, pnl: U.round(trading.positionPnl(p, price)) });
    });
    const openValue = mirrors.reduce((s, p) => s + p.margin + p.pnl, 0);
    return {
      id: a.id, leaderId: a.leaderId, leaderName: lu ? lu.name : 'Unknown', leaderTitle: l ? l.title : '',
      leaderAvatar: l ? (l.avatar || '') : '', leaderEmoji: l ? (l.emoji || '\u{1F916}') : '\u{1F916}',
      mode: a.mode, allocated: a.allocated, cash: a.equity, openValue: U.round(openValue),
      total: U.round(a.equity + openValue), pnl: U.round(a.equity + openValue - a.allocated),
      startedAt: a.startedAt, mirrors
    };
  });
  const myLeader = D.find('copy_leaders', l => l.userId === user.id);
  ok(res, { allocations, myLeaderStatus: myLeader ? myLeader.status : null });
};

api['POST /api/copy/start'] = async (req, res, body, cookies) => {
  const user = requireUser(req, res, cookies); if (!user) return;
  // Every bot is gated behind an admin-approved connection key. The bot's
  // minimum portfolio balance is a LIVE-money requirement only: demo practice
  // runs on the demo wallet (which trading.startCopy still has to cover), so
  // applying a live balance minimum to it locked new accounts out of the
  // practice mode the page advertises.
  const leader = D.find('copy_leaders', l => l.id === body.leaderId);
  if (leader && leader.bot) {
    const approved = D.find('bot_requests', q => q.userId === user.id && q.leaderId === leader.id && q.status === 'approved');
    if (!approved) return fail(res, 403, 'This bot requires an admin-issued connection key. Request one from the Trading Bots page.');
    if (String(body.mode) === 'live') {
      const liveEq = trading.equity(user.id, 'live').equity;
      if (liveEq < leader.minBalance) return fail(res, 400, `This bot requires a minimum live portfolio balance of $${leader.minBalance.toLocaleString()} for live trading. Your live portfolio is currently $${liveEq.toLocaleString()}. Practice in demo mode with no minimum.`);
    }
  }
  const r = trading.startCopy(user, body.leaderId, body.mode, body.amount);
  if (r.error) return fail(res, r.status, r.error);
  ok(res, r);
};

api['POST /api/copy/stop'] = async (req, res, body, cookies) => {
  const user = requireUser(req, res, cookies); if (!user) return;
  const r = trading.stopCopy(user, body.allocationId);
  if (r.error) return fail(res, r.status, r.error);
  ok(res, r);
};

api['GET /api/swap/assets'] = async (req, res) => {
  ok(res, { assets: trading.swapAssets(), feeRate: trading.SWAP_FEE });
};

api['GET /api/swap/quote'] = async (req, res, body, cookies, query) => {
  const q = trading.swapQuote(query.get('from') || 'usd', query.get('to') || '', query.get('amount') || 0);
  if (q.error) return fail(res, 400, q.error);
  ok(res, q);
};

api['POST /api/swap/execute'] = async (req, res, body, cookies) => {
  const user = requireUser(req, res, cookies); if (!user) return;
  const r = trading.executeSwap(user, { from: body.from, to: body.to, amount: body.amount, mode: body.mode });
  if (r.error) return fail(res, r.status, r.error);
  ok(res, r);
};

api['POST /api/bots/request-key'] = async (req, res, body, cookies) => {
  const user = requireUser(req, res, cookies); if (!user) return;
  const leader = D.find('copy_leaders', l => l.id === String(body.botId || '') && l.bot && l.status === 'active');
  if (!leader) return fail(res, 404, 'Trading bot not found.');
  if (!requireKyc(res, user, 'use trading bots')) return;
  const liveEq = trading.equity(user.id, 'live').equity;
  if (liveEq < leader.minBalance) {
    return fail(res, 400, `This bot requires a minimum live portfolio balance of $${leader.minBalance.toLocaleString()}. Your live portfolio is currently $${liveEq.toLocaleString()}.`);
  }
  const existing = D.find('bot_requests', r => r.userId === user.id && r.leaderId === leader.id && (r.status === 'pending' || r.status === 'approved'));
  if (existing) return fail(res, 409, existing.status === 'pending'
    ? 'Your connection key request for this bot is already under review.'
    : 'You already have a connection key for this bot — activate it below.');
  D.insert('bot_requests', {
    id: U.uid('br_'), userId: user.id, leaderId: leader.id, status: 'pending', key: '',
    requestedAt: Date.now(), reviewedAt: 0
  });
  ok(res, { message: 'Connection key requested. Our team reviews every request manually — you will be notified once your key is issued.' });
};

api['POST /api/bots/activate'] = async (req, res, body, cookies) => {
  const user = requireUser(req, res, cookies); if (!user) return;
  const leader = D.find('copy_leaders', l => l.id === String(body.botId || '') && l.bot && l.status === 'active');
  if (!leader) return fail(res, 404, 'Trading bot not found.');
  if (!requireKyc(res, user, 'use trading bots')) return;
  const req_ = D.find('bot_requests', r => r.userId === user.id && r.leaderId === leader.id && r.status === 'approved');
  if (!req_ || !req_.key) return fail(res, 400, 'No approved connection key for this bot. Request a key first — it is issued after admin approval.');
  if (String(body.key || '').trim().toUpperCase() !== req_.key.toUpperCase()) return fail(res, 400, 'Invalid connection key. Check the key issued to you and try again.');
  // The minimum portfolio balance is a LIVE-money gate only. Demo practice runs
  // on the demo wallet, so requiring $2,500 of live funds for it left a new
  // account with no way to try a bot at all.
  const mode = String(body.mode) === 'live' ? 'live' : 'demo';
  if (mode === 'live') {
    const liveEq = trading.equity(user.id, 'live').equity;
    if (liveEq < leader.minBalance) {
      return fail(res, 400, `This bot requires a minimum live portfolio balance of $${leader.minBalance.toLocaleString()}. Your live portfolio is currently $${liveEq.toLocaleString()}. Practice in demo mode with no minimum.`);
    }
  }
  const r = trading.startCopy(user, leader.id, mode, body.amount);
  if (r.error) return fail(res, r.status, r.error);
  ok(res, r);
};

api['GET /api/bots/activity'] = async (req, res) => {
  const leaders = D.filter('copy_leaders', l => l.bot);
  const byUser = new Map(leaders.map(l => [l.userId, l]));
  // Only real LIVE executions are reported. Two filters, both necessary:
  //
  //   !t.seeded  — lib/db.js writes the platform bots a demo back-catalogue so a
  //                fresh install is not empty. That data was never a record of
  //                anything a bot actually did.
  //   mode=live  — trading.js leaderBot() runs inside tick() every ~90s and keeps
  //                the seeded showcase leaders trading their DEMO books (it even
  //                tops their demo wallet back up to $10,000). Those trades are
  //                genuine engine executions but on virtual money, so they are
  //                not "activity" a visitor should be shown as track record.
  //
  // On a new deployment this is legitimately an empty list. That is the honest
  // answer, and it is why the bots page no longer renders a ticker at all — it
  // now leads with each bot's published strategy rules and shows performance
  // only once stats.hasLiveTrack is true (see lib/trading.js leaderStats()).
  const activity = D.filter('trades', t =>
      byUser.has(t.userId) && !t.copyOf && !t.seeded && t.mode === 'live')
    .slice(-40).reverse()
    .map(t => {
      const l = byUser.get(t.userId);
      const u = D.find('users', x => x.id === t.userId);
      return {
        botName: u ? u.name.replace(' Bot', '') : 'Bot', botTitle: l.title,
        emoji: l.emoji || '\u{1F916}', avatar: l.avatar || '',
        symbol: t.symbol, name: t.name, side: t.side, action: t.action, mode: t.mode,
        price: t.price, notional: t.notional, pnl: t.pnl || 0, reason: t.reason || '', at: t.at
      };
    });
  ok(res, { activity });
};


// ---- privacy-safe social proof: verified recent account activity only ----
api['GET /api/public/activity'] = async (req, res) => {
  const cutoff = Date.now() - 24 * 60 * 60 * 1000;
  const allowedAssets = new Set(['USDT', 'USDT-ERC20', 'BTC', 'ETH', 'SOL', 'BNB', 'XRP', 'LTC', 'DOGE', 'TRX', 'ZEC']);
  const crypto = require('crypto');
  const events = D.filter('transactions', t => {
    if (!t) return false;
    const at = Number(t.updatedAt || t.createdAt || 0);
    return t.status === 'completed' &&
      (t.type === 'deposit' || t.type === 'withdraw') &&
      at >= cutoff && at <= Date.now() &&
      allowedAssets.has(String(t.asset || '').toUpperCase());
  }).sort((a, b) => Number(b.updatedAt || b.createdAt || 0) - Number(a.updatedAt || a.createdAt || 0))
    .slice(0, 12)
    .map(t => ({
      id: crypto.createHash('sha256').update(String(t.id || '')).digest('hex').slice(0, 16),
      type: t.type,
      asset: String(t.asset).toUpperCase(),
      at: Number(t.updatedAt || t.createdAt || 0)
    }));
  // Never expose names, emails, user IDs, wallet addresses, amounts, or pending transactions.
  ok(res, { events });
};

// ---- public settings ----
api['GET /api/settings/public'] = async (req, res) => {
  const s = D.db().settings;
  const adminOnline = D.filter('sessions', x => x.expiresAt > Date.now()).some(x => {
    const u = D.find('users', u => u.id === x.userId);
    return u && u.role === 'admin';
  });
  ok(res, {
    smartsuppKey: s.smartsuppKey || '',
    announcements: Array.isArray(s.announcements) ? s.announcements : [],
    siteName: s.siteName,
    supportEmail: s.supportEmail,
    contest: { enabled: s.contest ? s.contest.enabled !== false : true, prize: (s.contest && s.contest.prize) || '' },
    // Server-enforced trading caps. The terminal's leverage slider and the
    // market cards read these so the UI can never offer a leverage the order
    // endpoint would silently clamp.
    trading: {
      enabled: !(s.trading && s.trading.enabled === false),
      liveEnabled: !!(s.trading && s.trading.liveEnabled),
      maxLeverage: Number((s.trading || {}).maxLeverage) || 10,
      maxOrderUsd: Number((s.trading || {}).maxOrderUsd) || 0
    },
    chatOnline: adminOnline,
    // Google's own button needs nothing but the (public) Client ID. It is only
    // sent when configured, so the button simply never appears otherwise.
    googleClientId: String((s.google && s.google.clientId) || '').trim(),
    // The on-ramp publishes only its publishable widget key. The secret key and
    // the webhook key stay on the server, always.
    payments: (() => {
      const cfg = paymentConfig().moonpay;
      return cfg.enabled
        ? { moonpay: { enabled: true, apiKey: cfg.apiKey, coins: Payments.COINS.map(c => ({ asset: c.asset, name: c.name })) } }
        : { moonpay: { enabled: false } };
    })()
  });
};

// ---- admin ----
// ---- silent visitor geo-detection (country only; used once to pick a display currency) ----
api['GET /api/geo'] = async (req, res) => {
  const crypto = require('crypto');
  const rawIp = String((req.headers['x-forwarded-for'] || '').split(',')[0] || req.socket.remoteAddress || '').trim();
  const priv = !rawIp || /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|::1|localhost|0\.0\.0\.0)/.test(rawIp);
  const ipKey = priv ? 'local' : crypto.createHash('sha256').update(rawIp).digest('hex').slice(0, 20); // privacy: hash, never store raw IPs
  if (priv) return ok(res, { country: null });
  const s = D.db().settings || (D.db().settings = {});
  const cache = s.geoCache || (s.geoCache = {});
  const hit = cache[ipKey];
  if (hit && Date.now() - hit.at < 30 * 86400000) return ok(res, { country: hit.c || null });
  try {
    const r = await fetch('https://ipwho.is/' + encodeURIComponent(rawIp), { headers: { accept: 'application/json' } });
    const j = await r.json();
    const cc = (j && j.success && j.country_code && String(j.country_code).toUpperCase()) || null;
    cache[ipKey] = { c: cc, at: Date.now() }; s.geoCache = cache; D.save();
    return ok(res, { country: cc });
  } catch (e) {
    cache[ipKey] = { c: null, at: Date.now() - 25 * 86400000 }; s.geoCache = cache; D.save(); // short negative cache
    return ok(res, { country: null });
  }
};

// ---- FX rates (display-currency conversion; accounts are held in USD) ----
const FX_SEED = { USD: 1, EUR: 0.90, GBP: 0.78, CAD: 1.37, AUD: 1.52, JPY: 150, CNY: 7.15, INR: 88, NGN: 1550, ZAR: 18.2, BRL: 5.45, MXN: 18.4, AED: 3.67, SAR: 3.75, TRY: 42, CHF: 0.88, KES: 129, GHS: 15.5, PHP: 58 };
api['GET /api/fx'] = async (req, res) => {
  const s = D.db().settings || (D.db().settings = {});
  const fx = s.fx;
  const fresh = fx && fx.rates && fx.base === 'USD' && (Date.now() - fx.updatedAt < 12 * 3600 * 1000);
  if (fresh) return ok(res, { base: 'USD', rates: fx.rates, updatedAt: fx.updatedAt });
  try {
    const r = await fetch('https://open.er-api.com/v6/latest/USD', { headers: { accept: 'application/json' } });
    const j = await r.json();
    if (j && j.result === 'success' && j.rates && j.rates.EUR) {
      s.fx = { base: 'USD', rates: j.rates, updatedAt: Date.now() };
      D.save();
      return ok(res, { base: 'USD', rates: j.rates, updatedAt: s.fx.updatedAt });
    }
    throw new Error('unexpected FX payload');
  } catch (e) {
    if (fx && fx.rates) return ok(res, { base: 'USD', rates: fx.rates, updatedAt: fx.updatedAt, stale: true });
    return ok(res, { base: 'USD', rates: FX_SEED, updatedAt: 0, stale: true });
  }
};

// ---- web push ----
api['GET /api/push/config'] = async (req, res) => {
  const push = require('./lib/push');
  const k = push.keys();
  // diagnostics: is the vendored web-push tree present, and does it load?
  let vendorFiles = false, requireErr = null;
  try { vendorFiles = fs.existsSync(path.join(__dirname, 'public', 'assets', 'js', 'webpush.bundle.js')); } catch (e) { vendorFiles = false; }
  try { require('./public/assets/js/webpush.bundle.js'); } catch (e) { requireErr = (e && e.message || String(e)).slice(0, 200); }
  ok(res, { publicKey: k ? k.publicKey : null, ready: !!(k && push.webpush()), vendorFiles, requireErr });
};

api['POST /api/push/subscribe'] = async (req, res, body, cookies) => {
  const user = Auth.userFromRequest(req, cookies); // may be null (guests can subscribe too)
  const endpoint = String(body.endpoint || '');
  const keys = body.keys || {};
  if (!/^https:\/\//.test(endpoint) || !keys.p256dh || !keys.auth) return fail(res, 400, 'Invalid subscription');
  if (!(D.db().push_subs || []).some(s => s.endpoint === endpoint)) {
    D.insert('push_subs', { id: U.uid('ps_'), userId: user ? user.id : null, endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth }, createdAt: Date.now() });
    D.save();
  }
  ok(res, { subscribed: true });
};

api['POST /api/push/unsubscribe'] = async (req, res, body) => {
  const endpoint = String(body.endpoint || '');
  const before = (D.db().push_subs || []).length;
  D.db().push_subs = (D.db().push_subs || []).filter(s => s.endpoint !== endpoint);
  if (D.db().push_subs.length !== before) D.save();
  ok(res, { unsubscribed: true });
};

api['POST /api/admin/push-keys'] = async (req, res, body, cookies) => {
  const admin = requireAdmin(req, res, cookies); if (!admin) return;
  try {
    const push = require('./lib/push');
    const k = push.generateKeys();
    D.logAudit(admin.id, 'push.keys', '', 'VAPID keys generated');
    ok(res, { publicKey: k.publicKey, message: 'Push keys generated. Subscribers can now enable notifications.' });
  } catch (e) { return fail(res, 500, e.message); }
};

api['GET /api/admin/push-subs'] = async (req, res, body, cookies) => {
  const admin = requireAdmin(req, res, cookies); if (!admin) return;
  const subs = D.db().push_subs || [];
  const users = new Set(subs.map(s => s.userId).filter(Boolean));
  ok(res, { total: subs.length, identifiedUsers: users.size, keysConfigured: !!(require('./lib/push').keys()) });
};

api['POST /api/admin/push'] = async (req, res, body, cookies) => {
  const admin = requireAdmin(req, res, cookies); if (!admin) return;
  const title = String(body.title || '').trim().slice(0, 80);
  const message = String(body.body || '').trim().slice(0, 200);
  const url = String(body.url || '/').trim().slice(0, 200);
  if (!title || !message) return fail(res, 400, 'Title and message are required');
  const push = require('./lib/push');
  if (!push.keys() || !push.webpush()) return fail(res, 400, 'Push is not configured yet — generate keys first (and run npm install on the server).');
  const r = await push.broadcast({ title, body: message, url, tag: 'bb-broadcast-' + Date.now() });
  D.logAudit(admin.id, 'push.broadcast', '', `${r.sent} sent / ${r.failed} failed / ${r.removed} removed — "${title}"`);
  ok(res, { message: `Notification sent to ${r.sent} subscriber(s)${r.failed ? `, ${r.failed} failed` : ''}${r.removed ? `, ${r.removed} stale removed` : ''}.`, ...r });
};

/* ---------------- Telegram (admin alert channel) ----------------
 * The bot is the site owner's operations feed, not a member feature: the admin
 * saves the bot token, connects their own Telegram chat once from Admin →
 * Telegram, and then every site event (signup, KYC, deposit, withdrawal,
 * purchase, trade activity, price alert) is delivered to that single chat.
 * Nothing here is required for the platform to work: with no token saved, or
 * with no chat linked yet, every notify call is a silent no-op. */
/* Telegram Mini App member identity and dashboard API. */
api['POST /api/telegram/miniapp/auth'] = async (req, res, body) => {
  const verified = telegram.verifyWebAppInitData(String(body.initData || ''));
  if (!verified) return fail(res, 401, 'Telegram session is invalid or expired.');
  const telegramId = String(verified.user.id);
  const user = D.find('users', u => String(u.telegramId || '') === telegramId);
  if (!user || user.banned) return fail(res, 404, 'This Telegram account is not linked to a Blockchain Bullhorn account.', { code: 'ACCOUNT_NOT_LINKED' });
  user.telegramUsername = String(verified.user.username || '').slice(0, 64);
  user.telegramLastSeenAt = Date.now();
  completeLogin(req, res, user);
};

api['POST /api/telegram/miniapp/link'] = async (req, res, body, cookies) => {
  const user = requireUser(req, res, cookies); if (!user) return;
  const verified = telegram.verifyWebAppInitData(String(body.initData || ''));
  if (!verified) return fail(res, 401, 'Telegram session is invalid or expired.');
  const telegramId = String(verified.user.id);
  const existing = D.find('users', u => String(u.telegramId || '') === telegramId && u.id !== user.id);
  if (existing) return fail(res, 409, 'This Telegram account is already linked to another Blockchain Bullhorn account.');
  if (user.telegramId && String(user.telegramId) !== telegramId) return fail(res, 409, 'This account is already linked to a different Telegram account.');
  user.telegramId = telegramId;
  user.telegramUsername = String(verified.user.username || '').slice(0, 64);
  user.telegramLinkedAt = user.telegramLinkedAt || Date.now();
  user.telegramLastSeenAt = Date.now();
  D.save();
  ok(res, { message: 'Telegram account linked.', user: Auth.publicUser(user) });
};

api['POST /api/telegram/miniapp/unlink'] = async (req, res, body, cookies) => {
  const user = requireUser(req, res, cookies); if (!user) return;
  const verified = telegram.verifyWebAppInitData(String(body.initData || ''));
  if (!verified || String(user.telegramId || '') !== String(verified.user.id)) return fail(res, 403, 'This Telegram account is not linked to the signed-in account.');
  delete user.telegramId; delete user.telegramUsername; delete user.telegramLinkedAt; delete user.telegramLastSeenAt;
  D.save();
  ok(res, { message: 'Telegram account unlinked.' });
};

api['GET /api/telegram/miniapp/brief'] = async (req, res, body, cookies) => {
  const user = requireUser(req, res, cookies); if (!user) return;
  const live = markets.snapshot().assets.filter(a => a.price != null && a.changePct != null);
  const gainers = live.slice().sort((a, b) => b.changePct - a.changePct).slice(0, 3);
  const losers = live.slice().sort((a, b) => a.changePct - b.changePct).slice(0, 3);
  const up = live.filter(a => a.changePct > 0).length;
  const down = live.filter(a => a.changePct < 0).length;
  const fmt = a => ({ symbol: a.symbol, price: a.price, changePct: a.changePct });
  ok(res, {
    updated: markets.snapshot().updated,
    breadth: { up, down, flat: live.length - up - down, total: live.length },
    gainers: gainers.map(fmt), losers: losers.map(fmt),
    summary: live.length
      ? `Market breadth: ${up} assets up and ${down} down out of ${live.length} priced assets. Strongest tracked mover: ${gainers[0] ? gainers[0].symbol + ' +' + Number(gainers[0].changePct).toFixed(2) + '%' : 'not available'}. Weakest tracked mover: ${losers[0] ? losers[0].symbol + ' ' + Number(losers[0].changePct).toFixed(2) + '%' : 'not available'}.`
      : 'Live market data is not available yet.'
  });
};

api['GET /api/telegram/miniapp/overview'] = async (req, res, body, cookies) => {
  const user = requireUser(req, res, cookies); if (!user) return;
  const live = trading.equity(user.id, 'live');
  const demo = trading.equity(user.id, 'demo');
  live.manualPnl = ((D.wallet(user.id, 'live', false) || {}).manualPnl) || 0;
  demo.manualPnl = ((D.wallet(user.id, 'demo', false) || {}).manualPnl) || 0;
  const kyc = D.find('kyc', x => x.userId === user.id);
  ok(res, {
    user: Auth.publicUser(user), live, demo,
    positions: D.filter('positions', p => p.userId === user.id).slice(0, 20),
    orders: D.filter('orders', o => o.userId === user.id).slice(0, 20),
    trades: D.filter('trades', t => t.userId === user.id).sort((a, b) => b.at - a.at).slice(0, 10),
    kycStatus: kyc ? kyc.status : 'not_submitted',
    communityStatus: Auth.communityStatus(user.id),
    trading: D.db().settings.trading || {}
  });
};

api['POST /api/admin/telegram/link'] = (req, res, body, cookies) => {
  const admin = requireAdmin(req, res, cookies); if (!admin) return;
  if (!telegram.configured()) return fail(res, 400, 'Save the bot token first — then connect your Telegram chat.');
  try {
    const l = telegram.adminLinkCode();
    ok(res, {
      message: `Open @${telegram.cfg().username} in Telegram and press Start — this code expires in 15 minutes.`,
      code: l.code, deepLink: l.deepLink, expiresAt: l.expiresAt
    });
  } catch (e) { fail(res, 400, e.message); }
};

api['POST /api/admin/telegram/unlink'] = (req, res, body, cookies) => {
  const admin = requireAdmin(req, res, cookies); if (!admin) return;
  telegram.unlinkAdmin();
  D.logAudit(admin.id, 'telegram.unlink', '', 'admin chat disconnected');
  ok(res, { message: 'Telegram disconnected — site alerts will not be delivered there until you connect again.' });
};

api['POST /api/admin/telegram/test'] = async (req, res, body, cookies) => {
  const admin = requireAdmin(req, res, cookies); if (!admin) return;
  if (!telegram.adminLinked()) return fail(res, 400, 'Connect your Telegram chat first — press Connect my Telegram.');
  const r = await telegram.notifyAdmin(`🔔 <b>Blockchain Bullhorn</b>\nThis is a test — site alerts for the admin (${telegram.esc(admin.email)}) will arrive here.`);
  if (r.sent) ok(res, { message: 'Test message sent — check Telegram.' });
  else fail(res, 502, r.error || 'Telegram did not accept the message.');
};

api['POST /api/telegram/webhook'] = async (req, res, body) => {
  const c = telegram.cfg();
  if (!c.token || !c.webhookSecret) return fail(res, 503, 'Telegram webhook is not configured');
  const got = String(req.headers['x-telegram-bot-api-secret-token'] || '');
  if (got !== c.webhookSecret) return fail(res, 401, 'Bad webhook secret');
  // Telegram treats any non-2xx as a delivery failure and retries, so command
  // errors are answered 200 and reported to the member in the chat instead.
  try { await telegramUpdate(body || {}); } catch (e) { console.error('[telegram]', e.message); }
  ok(res, { ok: true });
};

async function telegramUpdate(update) {
  const msg = update.message || update.edited_message;
  if (!msg || !msg.text || !msg.chat) return;
  const chatId = msg.chat.id;
  const from = msg.from || {};
  const parts = String(msg.text).trim().split(/\s+/);
  const cmd = String(parts[0] || '').toLowerCase().replace(/@.*$/, '');
  const arg = String(parts[1] || '').trim();
  const reply = (html, extra) => telegram.sendMessage(chatId, html, extra).catch(() => {});
  const esc = telegram.esc;
  const help = `🐂 <b>Blockchain Bullhorn</b>\n\n` +
    `Open your dashboard, live markets, portfolio, alerts and CMF tools in Telegram.\n\n` +
    `<b>/app</b> — open Blockchain Bullhorn\n` +
    `<b>/markets</b> — biggest market movers\n<b>/brief</b> — live market breadth snapshot\n` +
    `<b>/price BTC</b> — live asset price\n` +
    `<b>/help</b> — command guide\n\n` +
    `Never share your password, 2FA code or wallet recovery phrase in Telegram.`;

  if (cmd === '/start') {
    if (!arg) return reply(help, { reply_markup: { inline_keyboard: [[{ text: 'Open Blockchain Bullhorn', web_app: { url: `${SITE_URL}/telegram` } }]] } });
    const link = ((D.db().settings || {}).telegram || {}).adminLink;
    if (!link || link.code !== arg) return reply('⚠️ That connect link is not valid. Open Admin → Telegram and generate a fresh one.');
    if (!(link.expiresAt > Date.now())) {
      D.db().settings.telegram.adminLink = null;
      D.save();
      return reply('⚠️ That connect link has expired. Open Admin → Telegram to generate a fresh one.');
    }
    const s = D.db().settings;
    s.telegram.adminChatId = String(chatId);
    s.telegram.adminUsername = from.username || '';
    s.telegram.adminLinkAt = Date.now();
    s.telegram.adminLink = null;
    D.save();
    D.logAudit('system', 'telegram.link', '', `admin chat ${chatId}${from.username ? ' @' + from.username : ''}`);
    return reply(`✅ <b>Connected</b> — this chat now receives Blockchain Bullhorn site alerts.\n\n` + help);
  }

  if (cmd === '/app') return reply('Open your Blockchain Bullhorn Mini App:', { reply_markup: { inline_keyboard: [[{ text: 'Open Blockchain Bullhorn', web_app: { url: `${SITE_URL}/telegram` } }]] } });
  if (cmd === '/help') return reply(help);

  if (cmd === '/stop') {
    if (!telegram.adminLinked() || String(telegram.adminChatId()) !== String(chatId)) {
      return reply('This chat is not the linked admin chat yet. Open Admin → Telegram to connect.');
    }
    telegram.unlinkAdmin();
    D.logAudit('system', 'telegram.unlink', '', `admin chat ${chatId} via /stop`);
    return reply('🔕 Site alerts are off for this chat. Open Admin → Telegram whenever you want them back.');
  }

  if (cmd === '/status') {
    if (!telegram.adminLinked()) return reply('No admin chat linked yet. Open Admin → Telegram to connect.');
    const db = D.db();
    const dayAgo = Date.now() - 86400000;
    const signups = db.users.filter(u => u.createdAt > dayAgo).length;
    const kycPending = db.kyc.filter(k => k.status === 'pending').length;
    const pending = t => db.transactions.filter(x => x.type === t && x.status === 'pending').length;
    const open = db.positions.length;
    return reply(`📊 <b>Platform snapshot</b>\n` +
      `Members: <b>${db.users.length}</b> (${signups} joined in 24h)\n` +
      `KYC awaiting review: <b>${kycPending}</b>\n` +
      `Deposits pending: <b>${pending('deposit')}</b> · withdrawals pending: <b>${pending('withdraw')}</b>\n` +
      `Purchases pending: <b>${pending('product')}</b>\n` +
      `Open positions: <b>${open}</b>`);
  }

  if (cmd === '/price') {
    const assets = markets.snapshot().assets;
    const a = assets.find(x => x.symbol.toUpperCase() === arg.toUpperCase()) || assets.find(x => x.id === arg);
    if (!a) return reply(`Enter an asset symbol, e.g. <code>/price BTC</code>`);
    if (a.price == null) return reply(`${esc(a.symbol)} has no live price at the moment.`);
    const chg = Number(a.changePct || 0);
    return reply(`${esc(a.name)} (${esc(a.symbol)})\n<b>$${Number(a.price).toLocaleString('en-US', { maximumFractionDigits: Number(a.price) >= 1 ? 2 : 6 })}</b> ${chg >= 0 ? '▲ +' : '▼ '}${chg.toFixed(2)}%`);
  }

  if (cmd === '/brief') {
    const live = markets.snapshot().assets.filter(a => a.price != null && a.changePct != null);
    const up = live.filter(a => a.changePct > 0).length;
    const down = live.filter(a => a.changePct < 0).length;
    const movers = live.slice().sort((a, b) => Math.abs(b.changePct) - Math.abs(a.changePct)).slice(0, 5);
    return reply(`🧭 <b>Market brief</b>\n${up} up · ${down} down · ${live.length} priced assets\n\n` +
      movers.map(a => `${a.changePct >= 0 ? '▲' : '▼'} <b>${esc(a.symbol)}</b> ${Number(a.changePct) >= 0 ? '+' : ''}${Number(a.changePct).toFixed(2)}% · ${Number(a.price).toLocaleString('en-US', { maximumFractionDigits: 4 })}`).join('\n') +
      '\n\nRule-based snapshot of the live feed, not personalized financial advice.');
  }

  if (cmd === '/markets') {
    const live = markets.snapshot().assets.filter(a => a.price != null && a.changePct != null);
    const up = live.filter(a => a.changePct > 0).sort((a, b) => b.changePct - a.changePct).slice(0, 3);
    const down = live.filter(a => a.changePct < 0).sort((a, b) => a.changePct - b.changePct).slice(0, 3);
    const row = a => `${a.changePct >= 0 ? '▲' : '▼'} <b>${esc(a.symbol)}</b> $${Number(a.price).toLocaleString('en-US', { maximumFractionDigits: Number(a.price) >= 1 ? 2 : 6 })} (${a.changePct >= 0 ? '+' : ''}${Number(a.changePct).toFixed(2)}%)`;
    return reply(`📈 <b>Biggest movers</b> — ${live.filter(a => a.changePct > 0).length} up / ${live.filter(a => a.changePct < 0).length} down\n\n` +
      up.map(row).join('\n') + '\n\n' + down.map(row).join('\n'));
  }

  return reply(help);
}

api['POST /api/admin/telegram'] = async (req, res, body, cookies) => {
  const admin = requireAdmin(req, res, cookies); if (!admin) return;
  const token = String(body.token || '').trim().slice(0, 200);
  const s = D.db().settings = D.db().settings || {};
  if (!token) {
    s.telegram = null;
    D.save();
    D.logAudit(admin.id, 'telegram.reset', '', 'bot disconnected');
    return ok(res, { message: 'Telegram bot removed — notifications stop immediately.' });
  }
  // Verify the token with Telegram before saving it, so a typo cannot silently
  // disable notifications. getMe also gives us the real bot username.
  let me;
  try { me = await telegram.getMe(token); }
  catch (e) { return fail(res, 400, 'Telegram rejected that token: ' + e.message); }
  const secret = (s.telegram && s.telegram.webhookSecret) || U.token(24);
  // keep the linked admin chat across a token change — only the bot identity is replaced
  s.telegram = {
    token, username: me.username, webhookSecret: secret, updatedAt: Date.now(),
    adminChatId: (s.telegram && s.telegram.adminChatId) || '',
    adminUsername: (s.telegram && s.telegram.adminUsername) || '',
    adminLinkAt: (s.telegram && s.telegram.adminLinkAt) || 0
  };
  D.save();
  let webhookOk = false, webhookError = '';
  try { await telegram.setWebhook(`${SITE_URL}/api/telegram/webhook`, secret); webhookOk = true; }
  catch (e) { webhookError = e.message; }
  let menuButtonOk = false;
  try { await telegram.setMenuButton(`${SITE_URL}/telegram`); menuButtonOk = true; }
  catch (e) { console.warn('[telegram] Mini App menu button not set:', e.message); }
  let commandsOk = false;
  try { await telegram.setCommands(); commandsOk = true; } catch (e) { console.warn('[telegram] Bot commands not registered:', e.message); }
  D.logAudit(admin.id, 'telegram.configure', '', `@${me.username} webhook ${webhookOk ? 'set' : 'failed'}`);
  ok(res, {
    message: webhookOk
      ? `Connected to @${me.username}. Now press Connect my Telegram to attach your admin chat.`
      : `Token saved for @${me.username}, but Telegram could not set the webhook: ${webhookError}. Your chat can be attached once a public HTTPS URL is reachable.`,
    botUsername: me.username, webhookOk, webhookError, menuButtonOk, commandsOk
  });
};

api['GET /api/admin/telegram'] = async (req, res, body, cookies) => {
  const admin = requireAdmin(req, res, cookies); if (!admin) return;
  const st = telegram.status();
  ok(res, {
    configured: st.configured,
    botUsername: st.botUsername,
    adminLinked: st.linked,
    adminChatId: st.chatId,
    adminUsername: st.username,
    adminLinkedAt: st.linkedAt,
    webhookUrl: `${SITE_URL}/api/telegram/webhook`
  });
};

api['GET /api/admin/overview'] = async (req, res, body, cookies) => {
  const admin = requireAdmin(req, res, cookies); if (!admin) return;
  const db = D.db();
  const users = db.users;
  const week = Date.now() - 7 * 86400000;
  const deposits = db.transactions.filter(t => t.type === 'deposit');
  const withdraws = db.transactions.filter(t => t.type === 'withdraw');
  const openPositions = db.positions;
  const totalVolume = db.trades.reduce((s, t) => s + (t.notional || 0), 0);
  const liveEquity = users.reduce((s, u) => {
    const w = D.wallet(u.id, 'live', false);
    const eq = w ? w.usd : 0;
    return s + eq;
  }, 0) + openPositions.filter(p => p.mode === 'live').reduce((s, p) => s + p.margin, 0);
  const recentUsers = users.slice().sort((a, b) => b.joinedAt - a.joinedAt).slice(0, 8)
    .map(u => ({
      id: u.id, email: u.email, name: u.name, joinedAt: u.joinedAt, role: u.role,
      kyc: (D.find('kyc', k => k.userId === u.id) || {}).status || 'not_submitted',
      isBot: !!u.isBot, banned: !!u.banned, lastLogin: u.lastLogin,
      communityStatus: (D.find('community_apps', a => a.userId === u.id) || { status: 'none' }).status
    }));
  const movers = markets.snapshot().assets.filter(a => a.price != null).sort((a, b) => (b.changePct || 0) - (a.changePct || 0));
  ok(res, {
    stats: {
      totalUsers: users.filter(u => u.role !== 'admin').length,
      newUsersWeek: users.filter(u => u.joinedAt > week).length,
      kycPending: db.kyc.filter(k => k.status === 'pending').length,
      depositsPending: deposits.filter(t => t.status === 'pending').length,
      withdrawalsPending: withdraws.filter(t => t.status === 'pending').length,
      openPositions: openPositions.length,
      totalVolume: U.round(totalVolume),
      liveEquity: U.round(liveEquity),
      unreadChats: db.chats.reduce((s, c) => s + c.unreadAdmin, 0),
      totalTrades: db.trades.length,
      communityPending: db.community_apps.filter(a => a.status === 'pending').length,
      leaderPending: db.bot_requests.filter(r => r.status === 'pending').length, // bot connection-key requests
      productsPending: db.transactions.filter(t => t.type === 'product' && t.status === 'pending').length,
      approvalsWaiting: db.kyc.filter(k => k.status === 'pending').length
        + deposits.filter(t => t.status === 'pending').length
        + withdraws.filter(t => t.status === 'pending').length
        + db.transactions.filter(t => t.type === 'product' && t.status === 'pending').length
        + db.bot_requests.filter(r => r.status === 'pending').length
        + db.community_apps.filter(a => a.status === 'pending').length,
      copyAllocations: db.copy_allocations.filter(a => a.active).length,
      ledgerEntries: db.ledger.length,
      ledgerMismatches: users.filter(u => u.role !== 'admin').reduce((n, u) =>
        n + ['demo','live'].filter(m => !D.reconcileWallet(u.id, m).balanced).length, 0)
    },
    recentUsers,
    recentActivity: db.audit.slice().sort((a, b) => b.at - a.at).slice(0, 6).map(a => ({
      action: a.action, target: a.target, detail: a.detail, at: a.at,
      admin: (users.find(u => u.id === a.adminId) || {}).email || 'admin'
    })),
    topGainers: movers.slice(0, 5),
    topLosers: movers.slice(-5).reverse(),
    marketUpdated: markets.lastRefresh
  });
};

api['GET /api/admin/users'] = async (req, res, body, cookies) => {
  const admin = requireAdmin(req, res, cookies); if (!admin) return;
  const q = String((body.q || '')).toLowerCase();
  const users = D.db().users.filter(u => {
    if (!q) return true;
    return u.email.toLowerCase().includes(q) || (u.name || '').toLowerCase().includes(q);
  }).slice().sort((a, b) => b.joinedAt - a.joinedAt).map(u => {
    const kyc = D.find('kyc', k => k.userId === u.id);
    const live = trading.equity(u.id, 'live'), demo = trading.equity(u.id, 'demo');
    return {
      id: u.id, email: u.email, name: u.name, role: u.role, banned: !!u.banned, isBot: !!u.isBot,
      joinedAt: u.joinedAt, lastLogin: u.lastLogin, country: u.country,
      kycStatus: kyc ? kyc.status : 'not_submitted',
      communityStatus: (D.find('community_apps', a => a.userId === u.id) || { status: 'none' }).status,
      copyLeader: (D.find('copy_leaders', l => l.userId === u.id) || { status: '' }).status,
      liveEquity: live.equity, demoEquity: demo.equity,
      positions: D.filter('positions', p => p.userId === u.id).length,
      referralCode: u.referralCode
    };
  });
  ok(res, { users });
};

api['GET /api/admin/user'] = async (req, res, body, cookies, query) => {
  const admin = requireAdmin(req, res, cookies); if (!admin) return;
  const u = D.find('users', x => x.id === query.get('id'));
  if (!u) return fail(res, 404, 'User not found');
  const kyc = D.find('kyc', k => k.userId === u.id);
  ok(res, {
    user: {
      id: u.id, email: u.email, name: u.name, role: u.role, banned: !!u.banned, joinedAt: u.joinedAt,
      lastLogin: u.lastLogin, country: u.country, phone: u.phone, dob: u.dob, experience: u.experience,
      sourceOfFunds: u.sourceOfFunds, referralCode: u.referralCode, newsletter: !!u.newsletter
    },
    kyc: kyc ? {
      status: kyc.status, reason: kyc.reason, idType: kyc.idType, submittedAt: kyc.submittedAt, reviewedAt: kyc.reviewedAt,
      details: kyc.details || null,
      docs: (kyc.docs || []).map(d => ({ id: d.id, kind: d.kind, origName: d.origName, mime: d.mime, size: d.size }))
    } : null,
    live: Object.assign(trading.equity(u.id, 'live'), { manualPnl: ((D.wallet(u.id, 'live', false) || {}).manualPnl) || 0 }),
    demo: Object.assign(trading.equity(u.id, 'demo'), { manualPnl: ((D.wallet(u.id, 'demo', false) || {}).manualPnl) || 0 }),
    positions: D.filter('positions', p => p.userId === u.id),
    orders: D.filter('orders', o => o.userId === u.id),
    trades: D.filter('trades', t => t.userId === u.id).sort((a, b) => b.at - a.at).slice(0, 50),
    transactions: D.filter('transactions', t => t.userId === u.id).sort((a, b) => b.createdAt - a.createdAt)
  });
};

api['GET /api/admin/kyc'] = async (req, res, body, cookies) => {
  const admin = requireAdmin(req, res, cookies); if (!admin) return;
  const db = D.db();
  const byUser = {};
  db.users.forEach(u => { byUser[u.id] = u; });
  const all = db.kyc.map(k => {
    const u = byUser[k.userId] || {};
    const d = k.details || {};
    return {
      userId: k.userId, kycId: k.id,
      name: u.name || d.fullName || '', email: u.email || '',
      country: (d.country || u.country || '').trim(),
      city: d.city || '', address: d.address || '',
      fullName: d.fullName || u.name || '', idNumber: d.idNumber || '',
      status: k.status, idType: k.idType,
      submittedAt: k.submittedAt, reviewedAt: k.reviewedAt || 0,
      reason: k.reason || '', checklist: k.checklist || {}, stage: k.stage || '',
      reviewer: (byUser[k.reviewerId] || {}).email || '',
      docs: (k.docs || []).map(x => ({ id: x.id, kind: x.kind, mime: x.mime, name: x.origName, size: x.size })),
      liveEquity: 0, joinedAt: u.joinedAt || 0
    };
  });
  // users without a submission are surfaced too so "not submitted" is visible per country
  const kycIds = new Set(db.kyc.map(k => k.userId));
  db.users.filter(u => u.role !== 'admin' && !kycIds.has(u.id)).forEach(u => {
    all.push({
      userId: u.id, kycId: '', name: u.name || '', email: u.email,
      country: (u.country || '').trim(), city: '', address: '', fullName: u.name || '', idNumber: '',
      status: 'not_submitted', idType: '', submittedAt: 0, reviewedAt: 0, reason: '',
      checklist: {}, stage: '', reviewer: '', docs: [], liveEquity: 0, joinedAt: u.joinedAt || 0
    });
  });
  const norm = c => (c || 'Unknown').trim() || 'Unknown';
  const countries = {};
  all.forEach(k => {
    const c = norm(k.country);
    const row = countries[c] || (countries[c] = { country: c, pending: 0, approved: 0, rejected: 0, notSubmitted: 0, total: 0 });
    row.total++;
    if (k.status === 'pending') row.pending++;
    else if (k.status === 'approved') row.approved++;
    else if (k.status === 'rejected') row.rejected++;
    else row.notSubmitted++;
  });
  const summary = {
    pending: all.filter(k => k.status === 'pending').length,
    approved: all.filter(k => k.status === 'approved').length,
    rejected: all.filter(k => k.status === 'rejected').length,
    notSubmitted: all.filter(k => k.status === 'not_submitted').length,
    countries: Object.keys(countries).length
  };
  ok(res, { summary, countries: Object.values(countries).sort((a, b) => b.total - a.total), items: all });
};

api['POST /api/admin/kyc'] = async (req, res, body, cookies) => {
  const admin = requireAdmin(req, res, cookies); if (!admin) return;
  const kyc = D.find('kyc', k => k.userId === body.userId);
  if (!kyc) return fail(res, 404, 'No KYC submission found');
  const action = body.action === 'approve' ? 'approved' : 'rejected';
  kyc.status = action;
  kyc.reason = String(body.reason || '').slice(0, 500);
  if (body.checklist && typeof body.checklist === 'object') {
    const cl = {};
    Object.keys(body.checklist).slice(0, 20).forEach(k => { cl[String(k).slice(0, 60)] = !!body.checklist[k]; });
    kyc.checklist = cl;
  }
  if (body.stage) kyc.stage = String(body.stage).slice(0, 40);
  kyc.reviewedAt = Date.now();
  kyc.reviewerId = admin.id;
  const u = D.find('users', x => x.id === body.userId);
  if (action === 'approved' && u) { gamify.grantBadge(u.id, 'kyc_verified'); gamify.addXP(u.id, 75, 'kyc-approved'); }
  D.save();
  D.logAudit(admin.id, 'kyc.' + action, body.userId, kyc.reason);
  if (u) {
    mailer.sendMail(action === 'approved'
      ? { to: u.email, subject: '✅ KYC verified — Blockchain Bullhorn', html: mailer.templates.kycApproved(u) }
      : { to: u.email, subject: 'KYC verification update — Blockchain Bullhorn', html: mailer.templates.kycRejected(u, kyc.reason) }
    ).catch(() => {});
    telegram.notifyAdmin(action === 'approved'
      ? `✅ <b>KYC verified</b>\n${telegram.esc(u.email)} can now trade live, withdraw and run bots.`
      : `🔎 <b>KYC update</b>\n${telegram.esc(u.email)} was not verified. ${telegram.esc(kyc.reason || 'Please resubmit clearer photos.')}`);
  }
  ok(res, { message: `KYC ${action} for ${kyc.idType}` });
};

api['POST /api/admin/balance'] = async (req, res, body, cookies) => {
  const admin = requireAdmin(req, res, cookies); if (!admin) return;
  const amount = Number(body.amountUsd);
  if (!isFinite(amount) || amount === 0) return fail(res, 400, 'Enter a non-zero amount');
  const mode = body.mode === 'demo' ? 'demo' : 'live';
  const w = D.wallet(body.userId, mode, false);
  if (!w) return fail(res, 404, 'Wallet not found');
  if (w.usd + amount < 0) return fail(res, 400, 'Adjustment would make balance negative');
  const changed = amount > 0
    ? D.creditWallet(body.userId, mode, amount, { type: 'admin_adjustment', referenceId: body.userId, note: body.note || `Admin adjustment by ${admin.email}` })
    : D.debitWallet(body.userId, mode, Math.abs(amount), { type: 'admin_adjustment', referenceId: body.userId, note: body.note || `Admin adjustment by ${admin.email}` });
  if (!changed) return fail(res, 400, 'Adjustment could not be applied because the balance changed.');
  D.insert('transactions', {
    id: U.uid('tx_'), userId: body.userId, type: 'adjust', asset: 'USD', amountUsd: U.round(amount),
    status: 'completed', createdAt: Date.now(), updatedAt: Date.now(),
    note: body.note || `Admin adjustment by ${admin.email}`, adminId: admin.id
  });
  D.save();
  D.logAudit(admin.id, 'balance.adjust', body.userId, `${amount > 0 ? '+' : ''}${amount} ${mode} — ${body.note || ''}`);
  ok(res, { message: `Balance adjusted (${amount > 0 ? '+' : ''}$${U.round(amount)} ${mode}).`, newBalance: w.usd });
};

api['POST /api/admin/user-action'] = async (req, res, body, cookies) => {
  const admin = requireAdmin(req, res, cookies); if (!admin) return;
  const u = D.find('users', x => x.id === body.userId);
  if (!u) return fail(res, 404, 'User not found');
  if (u.id === admin.id && body.action !== 'unban') return fail(res, 400, 'You cannot perform this action on your own account.');
  switch (body.action) {
    case 'ban': u.banned = true; D.logAudit(admin.id, 'user.ban', u.id, body.reason || ''); break;
    case 'unban': u.banned = false; D.logAudit(admin.id, 'user.unban', u.id, ''); break;
    case 'make-admin': return fail(res, 403, 'Additional administrator accounts are disabled. Bulltrade uses one unified Super Admin control center.');
    case 'revoke-admin': return fail(res, 403, 'Administrator role changes are managed outside the user workflow to preserve the single Super Admin control plane.');
    case 'forcelogout': {
      const before = D.db().sessions.length;
      D.db().sessions = D.db().sessions.filter(x => x.userId !== u.id);
      D.logAudit(admin.id, 'user.forceLogout', u.id, `${before - D.db().sessions.length} session(s) cleared`);
      break;
    }
    case 'reset-password': {
      const t = U.token(20);
      D.insert('resets', { token: t, userId: u.id, expiresAt: Date.now() + 3600 * 1000, used: false });
      mailer.sendMail({
        to: u.email, subject: '🔐 Password reset requested — Blockchain Bullhorn',
        html: mailer.templates.wrap('🔐 Password Reset',
          `A password reset was requested for your account by platform support. If this wasn't you, contact support immediately — your password is still unchanged.<br><br>The link below is valid for 1 hour.`,
          `/reset-password?token=${t}`, 'Choose a New Password')
      }).catch(() => {});
      D.logAudit(admin.id, 'user.resetPassword', u.id, 'reset link emailed');
      break;
    }
    case 'reset-demo': {
      const w = D.wallet(u.id, 'demo', true);
      const start = Number((D.db().settings || {}).demoStartBalance) || 10000;
      const delta = U.round(start - w.usd);
      if (delta > 0) D.creditWallet(u.id, 'demo', delta, { type: 'demo_reset', referenceId: u.id, note: `Demo wallet reset by ${admin.email}` });
      else if (delta < 0) D.debitWallet(u.id, 'demo', Math.abs(delta), { type: 'demo_reset', referenceId: u.id, note: `Demo wallet reset by ${admin.email}` });
      w.manualPnl = 0;
      D.insert('transactions', { id: U.uid('tx_'), userId: u.id, type: 'adjust', asset: 'USD', amountUsd: 0, status: 'completed', createdAt: Date.now(), updatedAt: Date.now(), note: `Demo wallet reset to $${start} by admin`, adminId: admin.id });
      D.logAudit(admin.id, 'user.resetDemo', u.id, `demo reset to $${start}`);
      break;
    }
    case 'delete': {
      if (body.confirm !== u.email) return fail(res, 400, 'Type the user\'s exact email to confirm deletion.');
      const uid2 = u.id;
      // Capture this user's conversation ids BEFORE chats are filtered away, so
      // their messages can be removed by convId (messages carry no userId).
      const deadChatIds = (D.db().chats || []).filter(c => c.userId === uid2).map(c => c.id);
      D.db().users = D.db().users.filter(x => x.id !== uid2);
      D.db().sessions = D.db().sessions.filter(x => x.userId !== uid2);
      // Everything owned by this user. `ledger` and `push_subs` were missing
      // from this list: deleting a user left their append-only money journal
      // rows behind, pointing at an account that no longer exists (and left
      // their web-push subscription in the broadcast list). The orphaned ledger
      // rows also break the invariant that every journal entry belongs to a
      // real account, which is what GET /api/admin/ledger reconciles against —
      // and they violate the ledger.user_id foreign key once Postgres is
      // authoritative (see docs/POSTGRES_MIGRATION.md).
      //
      // Known gap, deliberately NOT handled here: `copy_leaders`. If the deleted
      // user was an approved copy-trading leader, their leader record survives,
      // so the public leader list keeps advertising a deleted account and
      // followers' allocations keep their equity locked against a leader who can
      // never trade again. The correct fix is to stopCopy() every follower
      // allocation first (which settles mirrored positions and refunds equity)
      // and then remove the leader record — but that moves other users' money,
      // so it needs an explicit product decision rather than being slipped into
      // a delete handler. tools/pg-migrate.js reports these as orphans.
      for (const coll of ['wallets','ledger','kyc','positions','orders','trades','transactions','community_apps','alerts','logins','emails','bot_requests','copy_allocations','push_subs','resets','chats','messages']) {
        if (D.db()[coll]) D.db()[coll] = D.db()[coll].filter(x => x.userId !== uid2);
      }
      // `messages` has no userId — it hangs off the conversation, so the filter
      // above is a silent no-op for it and a deleted user's chat messages were
      // left behind pointing at conversations that no longer exist. Remove them
      // by conversation id instead. (Postgres handles this with
      // messages.conv_id ON DELETE CASCADE; the JSON store has no cascade.)
      const deadConvs = new Set(deadChatIds);
      if (deadConvs.size && D.db().messages) {
        D.db().messages = D.db().messages.filter(m => !deadConvs.has(m.convId));
      }
      D.logAudit(admin.id, 'user.delete', uid2, u.email);
      D.save();
      return ok(res, { message: `User ${u.email} and all their records were deleted.` });
    }
    default: return fail(res, 400, 'Unknown action');
  }
  D.save();
  ok(res, { message: 'Action applied' });
};

// ---- super admin: manual P/L adjustment ----
api['POST /api/admin/pnl'] = async (req, res, body, cookies) => {
  const admin = requireAdmin(req, res, cookies); if (!admin) return;
  const amount = Number(body.amount);
  if (!isFinite(amount) || amount === 0) return fail(res, 400, 'Enter a non-zero P/L amount');
  const mode = body.mode === 'demo' ? 'demo' : 'live';
  const w = D.wallet(body.userId, mode, false);
  if (!w) return fail(res, 404, 'Wallet not found');
  w.manualPnl = U.round((w.manualPnl || 0) + amount);
  D.insert('transactions', {
    id: U.uid('tx_'), userId: body.userId, type: 'pnl_adjust', asset: 'USD', amountUsd: U.round(amount),
    status: 'completed', createdAt: Date.now(), updatedAt: Date.now(),
    note: body.note || `P/L adjusted by ${admin.email}`, adminId: admin.id
  });
  D.save();
  D.logAudit(admin.id, 'pnl.adjust', body.userId, `${amount > 0 ? '+' : ''}${amount} ${mode} — ${body.note || ''}`);
  ok(res, { message: `P/L adjusted (${amount > 0 ? '+' : ''}$${U.round(amount)} ${mode}).`, manualPnl: w.manualPnl });
};

// ---- super admin: email a user directly ----
api['POST /api/admin/user-email'] = async (req, res, body, cookies) => {
  const admin = requireAdmin(req, res, cookies); if (!admin) return;
  // Recipient: a picked member (userId) or any typed address (email) — the one
  // place the admin sends a branded email to exactly one person.
  let to = '', who = '';
  if (body.userId) {
    const u = D.find('users', x => x.id === body.userId);
    if (!u) return fail(res, 404, 'User not found');
    to = u.email; who = u.id;
  } else {
    to = String(body.email || '').trim().toLowerCase();
    if (!EMAIL_RE.test(to)) return fail(res, 400, 'Choose a member or enter a valid email address');
  }
  const subject = String(body.subject || '').trim().slice(0, 160);
  const message = String(body.message || '').trim().slice(0, 4000);
  if (!subject || !message) return fail(res, 400, 'Subject and message are required');
  const r = await mailer.sendMail({
    to, subject: subject + ' — Blockchain Bullhorn',
    html: mailer.templates.wrap('📩 Message from Blockchain Bullhorn', message.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\n/g, '<br>'))
  });
  D.logAudit(admin.id, 'user.email', who || to, subject);
  if (r.sent) ok(res, { message: 'Email sent to ' + to });
  else if (r.skipped) ok(res, { message: 'Email suppressed (test-domain recipient)' });
  else return fail(res, 502, 'Send failed: ' + (r.error || 'unknown'));
};

api['GET /api/admin/transactions'] = async (req, res, body, cookies) => {
  const admin = requireAdmin(req, res, cookies); if (!admin) return;
  const txs = D.db().transactions.slice().sort((a, b) => b.createdAt - a.createdAt).map(t => {
    const u = D.find('users', x => x.id === t.userId);
    return Object.assign({}, t, { userEmail: u ? u.email : 'deleted', userName: u ? u.name : '' });
  });
  ok(res, { transactions: txs });
};

api['POST /api/admin/tx'] = async (req, res, body, cookies) => {
  const admin = requireAdmin(req, res, cookies); if (!admin) return;
  const tx = D.find('transactions', t => t.id === body.txId);
  if (!tx || tx.status !== 'pending') return fail(res, 404, 'Pending transaction not found');
  if (body.action === 'approve') {
    if (tx.type === 'deposit') {
      D.creditWallet(tx.userId, 'live', tx.amountUsd);
      tx.status = 'completed';
    } else if (tx.type === 'withdraw') {
      tx.status = 'completed';
    } else if (tx.type === 'product') {
      tx.status = 'completed'; // product unlocked for the buyer
    }
    tx.adminNote = body.note || '';
    tx.updatedAt = Date.now();
    D.save();
    D.logAudit(admin.id, 'tx.approve', tx.id, `${tx.type} $${tx.amountUsd}`);
    const tu = D.find('users', x => x.id === tx.userId);
    if (tu) {
      const tpl = tx.type === 'deposit'
        ? { to: tu.email, subject: '💰 Deposit credited — Blockchain Bullhorn', html: mailer.templates.depositApproved(tu, tx.amountUsd, tx.asset) }
        : tx.type === 'product'
        ? { to: tu.email, subject: `📦 Purchase confirmed — ${tx.productName}`, html: mailer.templates.purchaseApproved(tu, tx.productName) }
        : { to: tu.email, subject: '📤 Withdrawal processed — Blockchain Bullhorn', html: mailer.templates.withdrawDone(tu, tx.amountUsd, tx.asset, tx.address || '') };
      mailer.sendMail(tpl).catch(() => {});
      if (tx.type === 'deposit') telegram.notifyAdmin(`💰 <b>Deposit credited</b>\n$${Number(tx.amountUsd).toFixed(2)} ${telegram.esc(tx.asset)} credited to ${telegram.esc(tu.email)}.`);
      else if (tx.type === 'withdraw') telegram.notifyAdmin(`📤 <b>Withdrawal processed</b>\n$${Number(tx.amountUsd).toFixed(2)} ${telegram.esc(tx.asset)} sent to ${telegram.esc(tu.email)}.`);
      else if (tx.type === 'product') telegram.notifyAdmin(`📦 <b>Purchase confirmed</b>\n${telegram.esc(tx.productName)} unlocked for ${telegram.esc(tu.email)}.`);
    }
    ok(res, { message: 'Transaction approved' });
  } else if (body.action === 'reject') {
    if (tx.type === 'withdraw') D.creditWallet(tx.userId, 'live', tx.amountUsd); // refund hold
    tx.status = 'rejected';
    tx.adminNote = body.note || '';
    tx.updatedAt = Date.now();
    D.save();
    D.logAudit(admin.id, 'tx.reject', tx.id, `${tx.type} $${tx.amountUsd} — ${body.note || ''}`);
    if (tx.type === 'withdraw') {
      const tu = D.find('users', x => x.id === tx.userId);
      if (tu) mailer.sendMail({ to: tu.email, subject: 'Withdrawal declined — Blockchain Bullhorn',
        html: mailer.templates.withdrawRejected(tu, tx.amountUsd, tx.adminNote) }).catch(() => {});
    } else if (tx.type === 'product') {
      const tu = D.find('users', x => x.id === tx.userId);
      if (tu) mailer.sendMail({ to: tu.email, subject: 'Purchase payment not verified — Blockchain Bullhorn',
        html: mailer.templates.purchaseRejected(tu, tx.productName, tx.adminNote) }).catch(() => {});
    }
    if (tx.type === 'withdraw') {
      const tu = D.find('users', x => x.id === tx.userId);
      if (tu) telegram.notifyAdmin(`⚠️ <b>Withdrawal declined</b>\n$${Number(tx.amountUsd).toFixed(2)} returned to ${telegram.esc(tu.email)}'s live wallet. ${telegram.esc(tx.adminNote || '')}`);
    } else if (tx.type === 'deposit') {
      const tu = D.find('users', x => x.id === tx.userId);
      if (tu) telegram.notifyAdmin(`⚠️ <b>Deposit not verified</b>\n$${Number(tx.amountUsd).toFixed(2)} ${telegram.esc(tx.asset)} from ${telegram.esc(tu.email)}. ${telegram.esc(tx.adminNote || 'Contact the member for their TXID.')}`);
    }
    ok(res, { message: 'Transaction rejected' + (tx.type === 'withdraw' ? ' and funds returned to user wallet' : '') });
  } else fail(res, 400, 'Unknown action');
};

api['GET /api/admin/positions'] = async (req, res, body, cookies) => {
  const admin = requireAdmin(req, res, cookies); if (!admin) return;
  const positions = D.db().positions.map(p => {
    const u = D.find('users', x => x.id === p.userId);
    const price = markets.priceOf(p.assetId);
    return Object.assign({}, p, { userEmail: u ? u.email : 'deleted', currentPrice: price, pnl: U.round(trading.positionPnl(p, price)) });
  });
  const trades = D.db().trades.slice().sort((a, b) => b.at - a.at).slice(0, 200).map(t => {
    const u = D.find('users', x => x.id === t.userId);
    return Object.assign({}, t, { userEmail: u ? u.email : 'deleted' });
  });
  ok(res, { positions, trades });
};

api['GET /api/admin/chats'] = async (req, res, body, cookies) => {
  const admin = requireAdmin(req, res, cookies); if (!admin) return;
  const chats = D.db().chats.slice().sort((a, b) => b.lastMsgAt - a.lastMsgAt).map(c => {
    const last = D.filter('messages', m => m.convId === c.id).sort((a, b) => b.at - a.at)[0];
    return { id: c.id, name: c.name, email: c.email, userId: c.userId, unread: c.unreadAdmin, lastMsgAt: c.lastMsgAt, lastText: last ? last.text.slice(0, 80) : '' };
  });
  ok(res, { chats });
};

api['GET /api/admin/chat-messages'] = async (req, res, body, cookies, query) => {
  const admin = requireAdmin(req, res, cookies); if (!admin) return;
  const id = query.get('id');
  const conv = D.find('chats', c => c.id === id);
  if (!conv) return fail(res, 404, 'Conversation not found');
  conv.unreadAdmin = 0;
  D.save();
  const msgs = D.filter('messages', m => m.convId === id).sort((a, b) => a.at - b.at);
  ok(res, { messages: msgs, conv: { id: conv.id, name: conv.name, email: conv.email } });
};

api['POST /api/admin/chat-reply'] = async (req, res, body, cookies) => {
  const admin = requireAdmin(req, res, cookies); if (!admin) return;
  const text = String(body.text || '').trim().slice(0, 2000);
  if (!text) return fail(res, 400, 'Message is empty');
  const conv = D.find('chats', c => c.id === body.convId);
  if (!conv) return fail(res, 404, 'Conversation not found');
  D.insert('messages', { id: U.uid('m_'), convId: conv.id, from: 'admin', text, at: Date.now(), adminName: (admin.name || 'Support').split(' ')[0] });
  conv.lastMsgAt = Date.now();
  D.save();
  const tu = D.find('users', u => u.id === conv.userId);
  if (tu) mailer.sendMail({ to: tu.email, subject: '💬 Support replied — Blockchain Bullhorn',
    html: mailer.templates.ticketReplied(tu, conv.subject || '') }).catch(() => {});
  ok(res, {});
};

// ---- admin: community applications ----
api['GET /api/admin/community-apps'] = async (req, res, body, cookies) => {
  const admin = requireAdmin(req, res, cookies); if (!admin) return;
  const apps = D.db().community_apps.slice().sort((a, b) => b.appliedAt - a.appliedAt).map(a => {
    const u = D.find('users', x => x.id === a.userId);
    return {
      id: a.id, userId: a.userId, status: a.status, experience: a.experience, goals: a.goals,
      quizScore: a.quizScore, appliedAt: a.appliedAt, reviewedAt: a.reviewedAt, reason: a.reason,
      userName: u ? u.name : 'deleted', userEmail: u ? u.email : '', country: u ? u.country : '',
      kyc: (D.find('kyc', k => k.userId === a.userId) || { status: 'not_submitted' }).status
    };
  });
  ok(res, { apps });
};

api['POST /api/admin/community-app'] = async (req, res, body, cookies) => {
  const admin = requireAdmin(req, res, cookies); if (!admin) return;
  const app = D.find('community_apps', a => a.id === body.appId);
  if (!app) return fail(res, 404, 'Application not found');
  if (body.action !== 'approve' && body.action !== 'reject') return fail(res, 400, 'Unknown action');
  app.status = body.action === 'approve' ? 'approved' : 'rejected';
  app.reason = String(body.reason || '').slice(0, 400);
  app.reviewedAt = Date.now();
  if (app.status === 'approved') {
    gamify.grantBadge(app.userId, 'herd_member'); gamify.addXP(app.userId, 60, 'community');
    const cu = D.find('users', u => u.id === app.userId);
    if (cu) mailer.sendMail({ to: cu.email, subject: '🎉 Welcome to The Herd — community approved',
      html: mailer.templates.communityApproved(cu) }).catch(() => {});
  }
  D.save();
  D.logAudit(admin.id, 'community.' + app.status, app.userId, app.reason);
  ok(res, { message: 'Application ' + app.status });
};

// ---- admin: copy trading management ----
api['GET /api/admin/copy'] = async (req, res, body, cookies) => {
  const admin = requireAdmin(req, res, cookies); if (!admin) return;
  const leaders = D.db().copy_leaders.slice().sort((a, b) => (b.approvedAt || 0) - (a.approvedAt || 0)).map(l => {
    const u = D.find('users', x => x.id === l.userId);
    return {
      id: l.id, userId: l.userId, status: l.status, title: l.title, style: l.style, description: l.description,
      userName: u ? u.name : 'deleted', userEmail: u ? u.email : '', avatar: l.avatar || '',
      minBalance: l.minBalance || 0, risk: l.risk || '',
      stats: trading.leaderStats(l), approvedAt: l.approvedAt
    };
  });
  const allocations = D.db().copy_allocations.filter(a => a.active).map(a => {
    const l = D.find('copy_leaders', x => x.id === a.leaderId);
    const u = D.find('users', x => x.id === a.userId);
    const lu = l ? D.find('users', x => x.id === l.userId) : null;
    return {
      id: a.id, mode: a.mode, allocated: a.allocated, equity: a.equity, startedAt: a.startedAt,
      userName: u ? u.name : 'deleted', userEmail: u ? u.email : '', leaderName: lu ? lu.name : 'unknown'
    };
  });
  const requests = D.db().bot_requests.slice().sort((a, b) => b.requestedAt - a.requestedAt).map(r => {
    const u = D.find('users', x => x.id === r.userId);
    const l = D.find('copy_leaders', x => x.id === r.leaderId);
    return {
      id: r.id, status: r.status, key: r.key, requestedAt: r.requestedAt, reviewedAt: r.reviewedAt,
      userName: u ? u.name : 'deleted', userEmail: u ? u.email : '',
      botName: l ? l.title : 'unknown bot', botMin: l ? l.minBalance : 0
    };
  });
  ok(res, { leaders, allocations, requests });
};

api['POST /api/admin/copy-leader'] = async (req, res, body, cookies) => {
  const admin = requireAdmin(req, res, cookies); if (!admin) return;
  const l = D.find('copy_leaders', x => x.id === body.leaderId);
  if (!l) return fail(res, 404, 'Leader record not found');
  const action = body.action;
  if (!['approve', 'reject', 'suspend', 'activate'].includes(action)) return fail(res, 400, 'Unknown action');
  if (action === 'approve' || action === 'activate') {
    l.status = 'active';
    l.approvedAt = Date.now();
  } else if (action === 'reject') l.status = 'rejected';
  else if (action === 'suspend') l.status = 'suspended';
  D.save();
  D.logAudit(admin.id, 'copyleader.' + action, l.userId, l.title);
  ok(res, { message: 'Leader updated' });
};

api['POST /api/admin/bot-key'] = async (req, res, body, cookies) => {
  const admin = requireAdmin(req, res, cookies); if (!admin) return;
  const r = D.find('bot_requests', x => x.id === body.requestId);
  if (!r || r.status !== 'pending') return fail(res, 404, 'Pending key request not found');
  const l = D.find('copy_leaders', x => x.id === r.leaderId);
  const u = D.find('users', x => x.id === r.userId);
  if (body.action === 'approve') {
    r.status = 'approved';
    r.key = 'BB-' + Math.random().toString(36).slice(2, 6).toUpperCase() + '-' + Math.random().toString(36).slice(2, 6).toUpperCase();
    r.reviewedAt = Date.now();
    D.save();
    D.logAudit(admin.id, 'botkey.approve', r.userId, (l ? l.title : '') + ' key ' + r.key);
    if (u && l) mailer.sendMail({ to: u.email, subject: `\u{1F511} Connection key approved — ${l.title}`, html: mailer.templates.botKeyApproved(u, l.title, r.key) }).catch(() => {});
    ok(res, { message: 'Key issued and emailed to the user', key: r.key });
  } else if (body.action === 'reject') {
    r.status = 'rejected';
    r.reviewedAt = Date.now();
    D.save();
    D.logAudit(admin.id, 'botkey.reject', r.userId, l ? l.title : '');
    if (u) mailer.sendMail({ to: u.email, subject: 'Connection key request declined — Blockchain Bullhorn', html: mailer.templates.botKeyRejected(u, l ? l.title : 'the bot') }).catch(() => {});
    ok(res, { message: 'Key request rejected' });
  } else fail(res, 400, 'Unknown action');
};

api['GET /api/admin/settings'] = async (req, res, body, cookies) => {
  const admin = requireAdmin(req, res, cookies); if (!admin) return;
  ok(res, { settings: D.db().settings });
};
api['POST /api/admin/settings'] = async (req, res, body, cookies) => {
  const admin = requireAdmin(req, res, cookies); if (!admin) return;
  const s = D.db().settings;
  const b = body.settings || {};
  if (Array.isArray(b.announcements)) {
    s.announcements = b.announcements.map(x => String(x || '').trim().slice(0, 300)).filter(Boolean).slice(0, 20);
  }
  if (typeof b.smartsuppKey === 'string') {
    let k = b.smartsuppKey.trim();
    // tolerate the full Smartsupp embed snippet being pasted: extract the key
    const m = k.match(/_smartsupp\.key\s*=\s*['"]([a-zA-Z0-9]+)['"]/) || k.match(/smartsupp\(\s*['"]key['"]\s*,\s*['"]([a-zA-Z0-9]+)['"]/) || k.match(/data-key\s*=\s*['"]([a-zA-Z0-9]+)['"]/);
    if (m) k = m[1];
    if (!/^[a-zA-Z0-9]{0,100}$/.test(k)) k = ''; // keys are alphanumeric only
    s.smartsuppKey = k;
  }
  if (b.depositAddresses && typeof b.depositAddresses === 'object') {
    for (const k of Object.keys(s.depositAddresses)) {
      if (typeof b.depositAddresses[k] === 'string') s.depositAddresses[k] = b.depositAddresses[k].trim().slice(0, 120);
    }
  }
  if (b.productPaymentAddresses && typeof b.productPaymentAddresses === 'object') {
    for (const k of Object.keys(s.productPaymentAddresses)) {
      if (typeof b.productPaymentAddresses[k] === 'string') s.productPaymentAddresses[k] = b.productPaymentAddresses[k].trim().slice(0, 120);
    }
  }
  if (isFinite(Number(b.demoStartBalance))) s.demoStartBalance = Math.max(100, Math.min(1000000, Number(b.demoStartBalance)));
  if (isFinite(Number(b.minDeposit))) s.minDeposit = Math.max(1, Number(b.minDeposit));
  if (isFinite(Number(b.minWithdraw))) s.minWithdraw = Math.max(1, Number(b.minWithdraw));
  if (typeof b.supportEmail === 'string') s.supportEmail = b.supportEmail.trim().slice(0, 120);
  if (typeof b.siteUrl === 'string') s.siteUrl = b.siteUrl.trim().slice(0, 200);
  if (b.google && typeof b.google === 'object') {
    s.google = s.google || { clientId: '' };
    if (typeof b.google.clientId === 'string') {
      // A Client ID looks like 123456789-abc123.apps.googleusercontent.com.
      // Keep only characters a real one can contain, so a pasted snippet or a
      // stray URL cannot end up in the page.
      const cid = b.google.clientId.trim().slice(0, 200);
      s.google.clientId = /^[A-Za-z0-9._-]+$/.test(cid) ? cid : '';
    }
  }
  if (b.payments && typeof b.payments === 'object') {
    s.payments = s.payments || {};
    const cur = s.payments.moonpay || {};
    const next = Object.assign({
      enabled: false, apiKey: '', secretKey: '', webhookKey: '', autoCredit: true
    }, cur);
    const src = (b.payments.moonpay && typeof b.payments.moonpay === 'object') ? b.payments.moonpay : null;
    if (src) {
      // Keys are alphanumeric with - and _ only (pk_test_…, sk_live_…, base64 webhook keys).
      for (const k of ['apiKey', 'secretKey', 'webhookKey']) {
        if (typeof src[k] === 'string') {
          const v = src[k].trim().slice(0, 120);
          next[k] = /^[A-Za-z0-9._-]+$/.test(v) ? v : '';
        }
      }
      if (typeof src.enabled === 'boolean') next.enabled = src.enabled;
      if (typeof src.autoCredit === 'boolean') next.autoCredit = src.autoCredit;
      // Never run the checkout without a key to open it or a secret to sign it.
      if (!next.apiKey || !next.secretKey) next.enabled = false;
    }
    s.payments.moonpay = next;
  }
  if (b.trading && typeof b.trading === 'object') {
    s.trading = s.trading || { enabled: true, liveEnabled: true, maxLeverage: 10, maxOrderUsd: 1000000 };
    if (typeof b.trading.enabled === 'boolean') s.trading.enabled = b.trading.enabled;
    if (typeof b.trading.liveEnabled === 'boolean') s.trading.liveEnabled = b.trading.liveEnabled;
    if (isFinite(Number(b.trading.maxLeverage))) s.trading.maxLeverage = Math.max(1, Math.min(100, Number(b.trading.maxLeverage)));
    if (isFinite(Number(b.trading.maxOrderUsd))) s.trading.maxOrderUsd = Math.max(10, Math.min(100000000, Number(b.trading.maxOrderUsd)));
  }
  if (b.contest && typeof b.contest === 'object') {
    s.contest = s.contest || { enabled: true, prize: '' };
    s.contest.enabled = !!b.contest.enabled;
    s.contest.prize = String(b.contest.prize || '').slice(0, 300);
  }
  if (b.email && typeof b.email === 'object') {
    s.email = s.email || { transport: 'smtp', sendgridKey: '', relayUrl: '', relaySecret: '' };
    if (typeof b.email.transport === 'string' && ['smtp', 'sendgrid', 'relay'].includes(b.email.transport)) s.email.transport = b.email.transport;
    for (const k of ['sendgridKey', 'relayUrl', 'relaySecret']) {
      if (typeof b.email[k] === 'string') s.email[k] = b.email[k].trim().slice(0, 500);
    }
  }
  if (b.smtp && typeof b.smtp === 'object') {
    s.smtp = s.smtp || { host: '', port: 587, user: '', pass: '', from: '' };
    if (typeof b.smtp.host === 'string') s.smtp.host = b.smtp.host.trim().slice(0, 200);
    if (isFinite(Number(b.smtp.port))) s.smtp.port = Math.max(1, Math.min(65535, Number(b.smtp.port)));
    if (typeof b.smtp.user === 'string') s.smtp.user = b.smtp.user.trim().slice(0, 200);
    if (typeof b.smtp.pass === 'string') s.smtp.pass = b.smtp.pass.slice(0, 200);
    if (typeof b.smtp.from === 'string') s.smtp.from = b.smtp.from.trim().slice(0, 200);
  }
  D.save();
  D.logAudit(admin.id, 'settings.update', '', '');
  ok(res, { message: 'Settings saved', settings: s });
};

api['GET /api/admin/emails'] = async (req, res, body, cookies) => {
  const admin = requireAdmin(req, res, cookies); if (!admin) return;
  const emails = D.db().emails.slice().sort((a, b) => b.at - a.at).slice(0, 150);
  ok(res, { emails });
};

api['POST /api/admin/test-email'] = async (req, res, body, cookies) => {
  const admin = requireAdmin(req, res, cookies); if (!admin) return;
  const to = String(body.to || admin.email).trim();
  const r = await mailer.sendMail({ to, subject: 'Blockchain Bullhorn — test email',
    html: mailer.templates.wrap('✉️ Test Email', 'Great news — your SMTP settings work! Transactional emails (KYC updates, deposits, withdrawals, security alerts) will now reach your traders\' inboxes.') });
  if (r.skipped) return fail(res, 400, /test-domain/i.test(r.reason || '') || /Test-domain/.test(r.error || '')
    ? 'Not sent: ' + to + ' is a reserved test-domain address (no real inbox). Try a real address.'
    : 'No transport is configured. Set up Email Delivery (relay, SendGrid or SMTP) in Settings first.');
  if (!r.sent) return fail(res, 502, 'Send failed: ' + (r.error || 'unknown error'));
  ok(res, { message: 'Test email sent to ' + to });
};

api['GET /api/admin/ledger'] = async (req, res, body, cookies, query) => {
  const admin = requireAdmin(req, res, cookies); if (!admin) return;
  const userId = String(query.get('userId') || '');
  if (userId) {
    return ok(res, { entries: D.ledgerEntries(userId, query.get('mode') || null, 250),
      reconcile: ['demo','live'].map(mode => D.reconcileWallet(userId, mode)) });
  }
  const rows = D.db().users.filter(u => u.role !== 'admin').map(u => ({
    userId: u.id, email: u.email, demo: D.reconcileWallet(u.id, 'demo'),
    live: D.reconcileWallet(u.id, 'live')
  }));
  ok(res, { entries: D.db().ledger.slice().sort((a,b) => b.createdAt-a.createdAt).slice(0,250), users: rows });
};

api['GET /api/admin/health'] = async (req, res, body, cookies) => {
  const admin = requireAdmin(req, res, cookies); if (!admin) return;
  ok(res, { health: platformHealthSnapshot() });
};

api['GET /api/admin/audit'] = async (req, res, body, cookies) => {
  const admin = requireAdmin(req, res, cookies); if (!admin) return;
  const audit = D.db().audit.slice().sort((a, b) => b.at - a.at).slice(0, 300).map(a => {
    const u = D.find('users', x => x.id === a.adminId);
    return Object.assign({}, a, { adminEmail: u ? u.email : '' });
  });
  ok(res, { audit });
};

// ---------------- Deposit proof serving (admin only, binary) ----------------
function serveProofFile(req, res, cookies, query) {
  const admin = Auth.userFromRequest(req, cookies);
  if (!admin || admin.role !== 'admin') return fail(res, 403, 'Admin access required.');
  const tx = D.find('transactions', t => t.id === query.get('id'));
  if (!tx || !tx.proof) return fail(res, 404, 'No proof file on this transaction.');
  const p = path.join(D.UPLOAD_DIR, tx.userId, tx.proof.file);
  if (fs.existsSync(p)) return serveFile(req, res, p);
  fail(res, 404, 'Proof file not found');
}

// ---------------- KYC file serving (admin only, binary) ----------------
// ---------------- profile picture serving (public, binary) ----------------
// Avatars are shown next to a user's name in the header and on the dashboard,
// so they carry no auth requirement — the file name is unguessable and the URL
// is only ever produced by the account that owns it.
function serveAvatar(req, res, query) {
  const id = String(query.get('u') || '');
  const user = D.find('users', u => u.id === id);
  const p = avatarPath(user);
  if (!p || !fs.existsSync(p)) return fail(res, 404, 'No profile picture');
  return serveFile(req, res, p);
}

function serveKycFile(req, res, cookies, query) {
  const admin = Auth.userFromRequest(req, cookies);
  if (!admin || admin.role !== 'admin') return fail(res, 403, 'Admin access required.');
  const docId = query.get('id');
  for (const k of D.db().kyc) {
    const doc = (k.docs || []).find(d => d.id === docId);
    if (doc) {
      const p = path.join(D.UPLOAD_DIR, k.userId, doc.file);
      if (fs.existsSync(p)) return serveFile(req, res, p);
    }
  }
  fail(res, 404, 'Document not found');
}

// ---------------- request router ----------------
const server = http.createServer(async (req, res) => {
  try {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    // HSTS: tells the browser to refuse any plain-HTTP connection to this host
    // for a year, which closes the initial-HTTP-request downgrade window.
    // Render terminates TLS at its edge, so the app itself sees plain HTTP —
    // gate on the forwarded proto rather than the socket, otherwise the header
    // is either never sent or sent over an insecure connection (which browsers
    // ignore). Deliberately WITHOUT `includeSubDomains`: pinning every subdomain
    // for a year would break any future subdomain that is not served over TLS.
    if (String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https') {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000');
    }
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const pathname = decodeURIComponent(url.pathname);
    const cookies = U.parseCookies(req);

    // ---- health probes ----
    if (req.method === 'GET' && pathname === '/healthz') return json(res, 200, healthSnapshot());
    if (req.method === 'GET' && pathname === '/readyz') {
      const ready = !!D.db() && markets.ASSETS.length > 0;
      return json(res, ready ? 200 : 503, Object.assign(healthSnapshot(), { ready }));
    }

    // ---- API ----
    if (pathname.startsWith('/api/')) {
      // admin binary file route
      if (req.method === 'GET' && pathname === '/api/admin/kyc-file') return serveKycFile(req, res, cookies, url.searchParams);
          if (req.method === 'GET' && pathname === '/api/admin/proof') return serveProofFile(req, res, cookies, url.searchParams);
      // public profile picture (binary) — every avatar URL points here
      if (req.method === 'GET' && pathname === '/api/avatar') return serveAvatar(req, res, url.searchParams);

      const key = `${req.method} ${pathname}`;
      const handler = api[key];
      if (!handler) return fail(res, 404, 'Unknown API endpoint');
      let body = {};
      let rawBody = '';
      if (req.method === 'POST') {
        try { const parsed = await U.readBodyRaw(req); rawBody = parsed.raw; body = parsed.json; }
        catch (e) { return fail(res, 400, e.message === 'Payload too large' ? 'Upload too large (max 8MB)' : 'Invalid request body'); }
      } else if (req.method === 'GET') {
        body = Object.fromEntries(url.searchParams.entries());
      }
      // Throttle the endpoints an anonymous visitor can abuse (signup, password
      // reset, lead capture, chat). Runs AFTER body parsing so a rule can key on
      // the submitted email as well as the client address. Inactive unless
      // NODE_ENV=production or RATE_LIMIT=on — see lib/ratelimit.js.
      const throttled = RateLimit.check(req, key, body);
      if (throttled) {
        // NB: fail()'s 4th argument is merged into the JSON body, not the
        // headers, so Retry-After has to be set on the response directly.
        res.setHeader('Retry-After', String(throttled.retryAfterSec));
        res.setHeader('X-RateLimit-Limit', String(throttled.limit));
        return fail(res, 429, 'Too many requests. Please wait a few minutes and try again.');
      }
      // 6th argument is the raw request text — only signed webhooks need it.
      return await handler(req, res, body, cookies, url.searchParams, rawBody);
    }

    // ---- downloadable files (lead magnets) ----
    if (pathname.startsWith('/downloads/')) {
      const safe = path.normalize(pathname).replace(/^(\.\.[/\\])+/, '');
      const fp = path.join(PUBLIC_DIR, safe);
      const dlRoot = path.join(PUBLIC_DIR, 'downloads');
      if (fp !== dlRoot && !fp.startsWith(dlRoot + path.sep)) return fail(res, 403, 'Forbidden');
      if (fs.existsSync(fp) && fs.statSync(fp).isFile()) {
        const buf = fs.readFileSync(fp);
        const name = path.basename(fp);
        res.writeHead(200, {
          'Content-Type': 'application/pdf',
          'Content-Length': buf.length,
          'Content-Disposition': `inline; filename="${name}"`,
          'Cache-Control': 'public, max-age=3600'
        });
        return res.end(buf);
      }
      return fail(res, 404, 'Not found');
    }

    // ---- static assets ----
    if (pathname.startsWith('/assets/')) {
      const safe = path.normalize(pathname).replace(/^(\.\.[/\\])+/, '');
      const fp = path.join(PUBLIC_DIR, safe);
      if (fp !== PUBLIC_DIR && !fp.startsWith(PUBLIC_DIR + path.sep)) return fail(res, 403, 'Forbidden');
      if (fs.existsSync(fp) && fs.statSync(fp).isFile()) return serveFile(req, res, fp);
      return fail(res, 404, 'Not found');
    }
    if (pathname === '/sw.js') return serveFile(req, res, page('sw.js'));
    if (pathname === '/favicon.ico') return serveFile(req, res, page('favicon.ico'));
    if (pathname === '/favicon.png') return serveFile(req, res, page('assets/img/favicon-64.png'));
    if (pathname === '/apple-touch-icon.png') return serveFile(req, res, page('assets/img/apple-touch-icon.png'));
    if (pathname === '/manifest.webmanifest') return serveFile(req, res, page('manifest.webmanifest'));
    if (pathname === '/robots.txt') {
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      return res.end(`User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /api\nSitemap: ${SITE_URL}/sitemap.xml\n`);
    }
    if (pathname === '/sitemap.xml') return serveFile(req, res, page('sitemap.xml'));

    // ---- unsubscribe (public: it is clicked from an email client) ----
    // Signed with the user id, so no login is needed and no token table exists.
    // Security and account emails keep flowing — this only stops market updates.
    if (pathname === '/unsubscribe') {
      const u = String(url.searchParams.get('u') || '');
      const t = String(url.searchParams.get('t') || '');
      const user = D.db().users.find(x => x.id === u);
      const good = user && t && t === unsubToken(user.id);
      let title, copy, cta = null;
      if (!good) {
        title = 'That link is not valid';
        copy = 'This unsubscribe link is incomplete or has expired. If you keep receiving market updates you do not want, reply to any of our emails and we will remove you by hand.';
        cta = { href: '/contact', text: 'Contact support' };
      } else if (user.unsubscribedAt) {
        title = 'You are already unsubscribed';
        copy = 'You will not receive any further market updates from Blockchain Bullhorn. Security and account emails will still reach you — those are not marketing.';
        cta = { href: '/markets', text: 'Back to markets' };
      } else {
        D.update('users', x => x.id === user.id, { unsubscribedAt: Date.now() });
        title = 'You have been unsubscribed';
        copy = 'You will no longer receive market updates. Your account is untouched, and you will still get the emails you actually need: sign-in alerts, KYC decisions, deposits and withdrawals.';
        cta = { href: '/dashboard', text: 'Open dashboard' };
      }
      const html = mailer.wrap(title, copy, cta && cta.href, cta && cta.text);
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      return res.end(html);
    }

    // ---- pages ----
    if (pathname === '/copy-trading') { // legacy URL → Trading Bots
      res.writeHead(302, { Location: '/trading-bots' });
      return res.end();
    }
    const pageName = ROUTES[pathname];
    if (pageName) return serveFile(req, res, page(pageName));
    if (pathname.endsWith('.html')) {
      const fp = path.join(PUBLIC_DIR, path.basename(pathname));
      if (fs.existsSync(fp)) return serveFile(req, res, fp);
    }
    return serveFile(req, res, page('404.html'), 404);
  } catch (e) {
    console.error('[server]', req.method, req.url, e);
    try { fail(res, 500, 'Internal server error'); } catch (_) {}
  }
});

(async () => {
  // restore data/ from the GitHub backup first (ephemeral hosts), then serve
  await D.init();
  // Gate the backup sync on a verified boot. If the database could not be
  // restored and we only got this far because ALLOW_EMPTY_BOOT=1 was set, the
  // sync must stay OFF: pushing an empty db.json would overwrite the good
  // backup. D.init() exits the process outright in that situation unless the
  // override is present, so this is the last line of defence.
  if (D.verified()) {
    Backup.start();
  } else {
    console.error('[backup] ⚠️  sync DISABLED for this process — the database was not restored from');
    console.error('[backup] ⚠️  backup, so pushing it would overwrite your real data. Fix the');
    console.error('[backup] ⚠️  restore (BACKUP_TOKEN / BACKUP_REPO / BACKUP_BRANCH) and restart.');
  }
  markets.start().catch(() => {});
  bots.start();
  server.listen(PORT, HOST, () => {
    console.log(`Blockchain Bullhorn server running at http://localhost:${PORT} (bound ${HOST})`);
    console.log(`Admin panel: http://localhost:${PORT}/admin`);
  });
})().catch(e => { console.error('Boot failed:', e); process.exit(1); });

// Graceful shutdown, in the order that actually preserves data:
//   1. stop accepting new connections and let in-flight ones drain (capped)
//   2. flush db.json to DATA_DIR synchronously — the authoritative store
//   3. await the off-site GitHub mirror push, if backup is enabled
//   4. only then exit
//
// Step 3 must be awaited. Previously server.close()'s callback called
// process.exit(0) as soon as connections drained, which could land in the middle
// of the backup push and leave the mirror stale. On a container with no
// persistent disk that mirror is the only durable copy, so the race mattered.
async function shutdown(signal) {
  if (shutdown.started) return;
  shutdown.started = true;
  console.log('[server] ' + signal + ' received — shutting down gracefully');

  const DRAIN_MS = 5000;
  await Promise.race([
    new Promise(r => server.close(r)),
    new Promise(r => setTimeout(r, DRAIN_MS))
  ]);

  // Logged on success, not just on failure: this is the line that proves the
  // authoritative store reached DATA_DIR before the process went away, which is
  // what tests/persistence.js asserts across a simulated deploy handover.
  try { D.flush(); console.log('[server] database flushed to disk'); }
  catch (e) { console.error('[server] flush failed:', e.message); }

  if (Backup.enabled && D.verified()) {
    // Capped: if GitHub is unreachable we must still exit, or the platform has
    // to SIGKILL us. db.json is already safely on DATA_DIR from the flush above,
    // so a missed mirror push costs freshness, not data.
    const PUSH_MS = 8000;
    try {
      const pushed = await Promise.race([
        Backup.flushNow().then(() => true),
        new Promise(r => setTimeout(() => r(false), PUSH_MS))
      ]);
      console.log(pushed ? '[backup] final data state pushed'
                         : '[backup] final push timed out after ' + PUSH_MS + 'ms — local db.json is flushed, mirror may be stale');
    } catch (e) { console.error('[backup] final flush failed:', e.message); }
  }
  process.exit(0);
}
shutdown.started = false;
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
