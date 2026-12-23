'use strict';
/**
 * Blockchain Bullhorn — lightweight JSON file database.
 * Collections are plain arrays / objects; every mutation calls db.save()
 * (debounced + atomic write) so data survives restarts.
 */
const fs = require('fs');
const path = require('path');
const Backup = require('./backup');
const { uid, now, hashPassword, round } = require('./utils');
const Ledger = require('./ledger');

const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(__dirname, '..', 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const DEFAULTS = () => ({
  users: [],            // {id,email,passwordHash,name,firstName,lastName,dob,country,phone,experience,sourceOfFunds,role,joinedAt,lastLogin,banned,profile:{avatarColor},avatar,avatarFile,referralCode,referredBy,newsletter}
  sessions: [],         // {token(sid),userId,createdAt,expiresAt}
  wallets: [],          // hot balance read model; every mutation is journaled in ledger
  ledger: [],            // append-only USD money-movement journal
  kyc: [],              // {id,userId,status:'pending'|'approved'|'rejected',idType,docs:[{id,kind,file,origName,mime,size}],submittedAt,reviewedAt,reviewerId,reason}
  positions: [],        // open positions (incl. mirrored copy positions: copyOf, allocId)
  orders: [],           // open limit orders
  trades: [],           // closed/executed trade log
  transactions: [],     // deposits/withdrawals/adjustments/demo top-ups
  chats: [],            // support conversations
  messages: [],         // chat messages
  resets: [],           // password reset tokens
  community_apps: [],   // {id,userId,status:'pending'|'approved'|'rejected',experience,goals,quizScore,rulesAccepted,appliedAt,reviewedAt,reason}
  alerts: [],           // {id,userId,assetId,symbol,dir:'above'|'below',target,status:'active'|'triggered',createdAt,triggeredAt,triggeredPrice,seen}
  logins: [],           // {id,userId,at,ip,ua,deviceKey,newDevice}
  emails: [],           // outbox journal {id,to,subject,status,error,at}
  email_contacts: [],   // external invitation contacts with permission and unsubscribe state
  copy_leaders: [],     // {id,userId,status:'pending'|'active'|'suspended',title,style,description,approvedAt}
  bot_requests: [],     // {id,userId,leaderId,status:'pending'|'approved'|'rejected',key,requestedAt,reviewedAt} — trading-bot connection keys
  push_subs: [],        // web-push subscriptions {id,userId,endpoint,keys:{p256dh,auth},createdAt}
  leads: [],            // newsletter / lead-magnet signups {id,email,source,magnet,createdAt}
  // settings.announcements: string[] — live-feed announcement bar (admin-managed).
  // Seeded with real, useful copy so the bar is visible out of the box; the admin
  // can edit or delete every line in Admin → Settings → Announcement Bar.
  copy_allocations: [], // {id,userId,leaderId,mode,allocated,equity,active,startedAt,stoppedAt}
  audit: [],            // admin audit trail
  settings: {
    siteName: 'Blockchain Bullhorn',
    smartsuppKey: '',
    announcements: [
      '🚀 Free $10,000 demo account — practise live markets with zero risk',
      '📈 160+ markets streaming live prices from CoinGecko & Yahoo Finance',
      '🎁 New: grab the free 5-Step Crypto Quickstart Checklist',
      '🔐 Your account, your keys — deposits go straight to your own wallet'
    ],
    announcement: { enabled: false, text: '' },
    depositAddresses: {
      USDT: '',
      'USDT-ERC20': '',
      BTC: '',
      ETH: '',
      SOL: '',
      BNB: '',
      XRP: '',
      LTC: '',
      DOGE: '',
      TRX: '',
      ZEC: ''
    },
    // dedicated wallet for PRODUCT purchases (USDT ERC-20 only)
    productPaymentAddresses: { 'USDT-ERC20': '' },
    demoStartBalance: 10000,
    minDeposit: 50,
    minWithdraw: 20,
    supportEmail: 'blockchainbullhornfaqs@gmail.com',
    // where owner notifications go (new lead-magnet signups, contact form, alerts).
    // Falls back to supportEmail when blank.
    notifyEmail: 'blockchainbullhornfaqs@gmail.com',
    contest: { enabled: true, prize: '🥇 1st: $200 live credit · 🥈 2nd: $100 · 🥉 3rd: $50' },
    // SMTP relay (Gmail/Workspace, Mailgun, Brevo, etc.)
    smtp: { host: '', port: 587, user: '', pass: '', from: '' },
    // HTTP transports — use these on hosts that block SMTP ports (Render free tier)
    email: { transport: 'smtp', sendgridKey: '', relayUrl: '', relaySecret: '' },
    trading: { enabled: true, liveEnabled: true, maxLeverage: 10, maxOrderUsd: 1000000 },
    // Google sign-in (official "Continue with Google" button). Empty clientId =
    // the button is not rendered anywhere; paste the Client ID in Admin → Settings.
    // Only the Client ID is needed — the ID-token flow never sees a secret.
    google: { clientId: '' },
    // Live funding switch. Turning this off pauses new crypto deposits (the
    // address/instructions stay visible, submissions are refused) without
    // touching withdrawals or trading.
    deposits: { liveEnabled: true }
  }
});

let state = null;
let saveTimer = null;
// Set by init(): false only when a restore was attempted and failed, i.e. the
// process is serving a database whose provenance is unknown. See verified().
let bootVerified = true;

/**
 * Seed wallet addresses from environment variables.
 *
 *   DEPOSIT_ADDRESSES='{"BTC":"bc1...","USDT":"T..."}'   — funding wallets
 *   PRODUCT_PAYMENT_ADDRESSES='{"USDT-ERC20":"0x..."}'    — store checkout wallet
 *   ADDRESS_BTC='bc1...'                                  — per-coin shorthand
 *
 * Env always overrides db.json, so addresses survive redeploys on hosts with an
 * ephemeral filesystem (Render free tier wipes data/ on every deploy).
 */
function applyWalletEnv(settings) {
  const merge = (raw, target, allowed, label) => {
    if (!raw) return;
    let obj;
    try { obj = JSON.parse(raw); } catch (e) {
      console.error(`[db] ${label} is not valid JSON — ignored`);
      return;
    }
    if (!obj || typeof obj !== 'object') return;
    for (const k of Object.keys(obj)) {
      if (allowed && !allowed.includes(k)) { console.error(`[db] ${label}: unknown asset "${k}" ignored`); continue; }
      if (typeof obj[k] === 'string' && obj[k].trim()) target[k] = obj[k].trim().slice(0, 120);
    }
  };
  if (settings.depositAddresses) {
    merge(process.env.DEPOSIT_ADDRESSES, settings.depositAddresses, Object.keys(settings.depositAddresses), 'DEPOSIT_ADDRESSES');
  }
  if (settings.productPaymentAddresses) {
    merge(process.env.PRODUCT_PAYMENT_ADDRESSES, settings.productPaymentAddresses, Object.keys(settings.productPaymentAddresses), 'PRODUCT_PAYMENT_ADDRESSES');
  }
  // per-coin shorthand: ADDRESS_BTC, ADDRESS_USDT, ADDRESS_USDT_ERC20, ...
  for (const k of Object.keys(settings.depositAddresses || {})) {
    const v = (process.env['ADDRESS_' + k.toUpperCase().replace(/-/g, '_')] || '').trim();
    if (v) settings.depositAddresses[k] = v.slice(0, 120);
  }
}

/**
 * Seed the email/SMTP configuration from environment variables.
 *
 * Without this, SMTP entered in Admin → Settings lives only in data/db.json,
 * which is gitignored and wiped on every deploy of an ephemeral host (Render
 * free tier) — so mail silently stops working after each release. Env always
 * wins over db.json, so a redeploy re-applies it automatically.
 *
 *   SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM
 *   EMAIL_TRANSPORT=smtp|sendgrid|relay
 *   SENDGRID_API_KEY
 *   MAIL_RELAY_URL, MAIL_RELAY_SECRET      (Google Apps Script relay)
 *   SUPPORT_EMAIL, NOTIFY_EMAIL            (public address / owner notifications)
 *   SITE_URL                               (links + logo in outgoing mail)
 */
function applyMailEnv(settings) {
  const env = process.env;
  const set = (v) => (v === undefined || v === null ? '' : String(v).trim());
  let touched = false;

  if (settings.smtp) {
    const map = { SMTP_HOST: 'host', SMTP_USER: 'user', SMTP_PASS: 'pass' };
    for (const key of Object.keys(map)) {
      const v = set(env[key]);
      if (v) { settings.smtp[map[key]] = v; touched = true; }
    }
    const from = set(env.SMTP_FROM) || set(env.MAIL_FROM);
    if (from) { settings.smtp.from = from; touched = true; }
    const port = parseInt(set(env.SMTP_PORT), 10);
    if (port > 0) { settings.smtp.port = port; touched = true; }
  }

  if (settings.email) {
    const t = set(env.EMAIL_TRANSPORT).toLowerCase();
    if (['smtp', 'sendgrid', 'relay'].includes(t)) { settings.email.transport = t; touched = true; }
    const sg = set(env.SENDGRID_API_KEY);
    if (sg) { settings.email.sendgridKey = sg; touched = true; }
    const ru = set(env.MAIL_RELAY_URL) || set(env.GMAIL_RELAY_URL);
    if (ru) { settings.email.relayUrl = ru; touched = true; }
    const rs = set(env.MAIL_RELAY_SECRET) || set(env.GMAIL_RELAY_SECRET);
    if (rs) { settings.email.relaySecret = rs; touched = true; }
  }

  const support = set(env.SUPPORT_EMAIL);
  if (support) { settings.supportEmail = support; touched = true; }
  const notify = set(env.NOTIFY_EMAIL) || set(env.ADMIN_NOTIFY_EMAIL);
  if (notify) { settings.notifyEmail = notify; touched = true; }
  if (!settings.notifyEmail) settings.notifyEmail = settings.supportEmail || '';
  // Owner notifications must land in a mailbox that exists. The old
  // admin@/noreply@blockchainbullhorn.com defaults bounced — and every bounce
  // came back as an error mail in the owner's real inbox. Force the working
  // mailbox unless the admin has explicitly set a custom (non-brand-domain) one.
  if (!settings.notifyEmail || /@blockchainbullhorn\.com$/i.test(settings.notifyEmail)) {
    settings.notifyEmail = 'blockchainbullhornfaqs@gmail.com';
    touched = true;
  }

  const siteUrl = set(env.SITE_URL);
  if (siteUrl && /^https?:\/\//.test(siteUrl)) { settings.siteUrl = siteUrl.replace(/\/+$/, ''); touched = true; }

  if (touched) {
    const smtp = settings.smtp || {};
    const em = settings.email || {};
    const ready = em.transport === 'sendgrid' ? !!em.sendgridKey
      : em.transport === 'relay' ? !!em.relayUrl
      : !!(smtp.host && smtp.user && smtp.pass);
    console.log(`[mail] transport=${em.transport || 'smtp'} configured=${ready ? 'yes' : 'no'} from=${smtp.from || smtp.user || settings.supportEmail || '(unset)'}`);
  }
}

function load() {
  try {
    state = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
    const d = DEFAULTS();
    for (const k of Object.keys(d)) if (state[k] === undefined) state[k] = d[k];
    for (const k of Object.keys(d.settings)) if (state.settings[k] === undefined) state.settings[k] = d.settings[k];
    // merge new deposit coins into an existing settings object
    for (const k of Object.keys(d.settings.depositAddresses)) {
      if (state.settings.depositAddresses[k] === undefined) state.settings.depositAddresses[k] = d.settings.depositAddresses[k];
    }
    // same for the product-payment wallets (USDT-ERC20), so a DB written before these
    // settings existed — or before a coin was added — never ends up with a missing key
    if (!state.settings.productPaymentAddresses || typeof state.settings.productPaymentAddresses !== 'object') {
      state.settings.productPaymentAddresses = d.settings.productPaymentAddresses;
    } else {
      for (const k of Object.keys(d.settings.productPaymentAddresses)) {
        if (state.settings.productPaymentAddresses[k] === undefined) state.settings.productPaymentAddresses[k] = d.settings.productPaymentAddresses[k];
      }
    }
    for (const k of ['contest', 'smtp', 'email', 'trading', 'google', 'deposits']) {
      if (state.settings[k] === undefined) state.settings[k] = d.settings[k];
      else state.settings[k] = Object.assign({}, d.settings[k], state.settings[k]);
    }
  } catch (e) {
    state = DEFAULTS();
  }
  // Wallet addresses from the environment apply in BOTH cases (existing DB or fresh one),
  // so a wiped/ephemeral filesystem self-heals on boot. Env always wins over db.json.
  applyWalletEnv(state.settings);
  // Email/SMTP is applied here too: same ephemeral-filesystem problem, same fix.
  applyMailEnv(state.settings);
  // ensure admin account (credentials from env, or a random password printed once)
  if (!state.users.some(u => u.role === 'admin')) {
    const email = (process.env.ADMIN_EMAIL || 'blockchainbullhornfaqs@gmail.com').toLowerCase();
    const pw = process.env.ADMIN_PASSWORD || require('crypto').randomBytes(12).toString('base64url');
    const admin = {
      id: uid('u_'), email,
      passwordHash: hashPassword(pw),
      name: 'Calvin Hill', firstName: 'Calvin', lastName: 'Hill', role: 'admin', banned: false,
      joinedAt: now(), lastLogin: 0, referralCode: 'BB-ADMIN', country: 'United States'
    };
    state.users.push(admin);
    console.log(`[db] Seeded admin account: ${email}`);
    console.log(process.env.ADMIN_PASSWORD
      ? '[db] Admin password taken from ADMIN_PASSWORD env variable.'
      : `[db] Generated admin password (SAVE IT NOW / change after first login): ${pw}`);
  }
  // --- one-time admin access recovery (December 2026) ---
  // The original seeded admin login (admin@blockchainbullhorn.com + a password
  // printed to a log nobody kept) is unreachable, and the owner mailbox moved
  // to blockchainbullhornfaqs@gmail.com. On databases still holding that old
  // default, move the admin account to the working mailbox ONCE and install a
  // one-time recovery password (change it after the first login, or use
  // Forgot Password — the reset mail arrives at the new address). The flag
  // means this never runs again. Env-managed credentials (ADMIN_EMAIL /
  // ADMIN_PASSWORD) are never touched.
  if (!state.settings.adminAccessRecovered && !process.env.ADMIN_PASSWORD && !process.env.ADMIN_EMAIL) {
    const adm = state.users.find(u => u.role === 'admin');
    if (adm && adm.email === 'admin@blockchainbullhorn.com') {
      const RECOVERY_PW = 'BullHorn-Admin-2026!';
      adm.email = 'blockchainbullhornfaqs@gmail.com';
      adm.passwordHash = hashPassword(RECOVERY_PW);
      state.settings.adminAccessRecovered = true;
      console.log('[db] Admin access recovered — login: blockchainbullhornfaqs@gmail.com (recovery password installed; change it after first login)');
    }
  }
  // The operator is Calvin Hill. Rename the seeded admin while it still holds
  // the original placeholder — an admin renamed on purpose is left alone.
  for (const u of state.users) {
    if (u.role === 'admin' && (u.name === 'Platform Administrator' || !u.name)) {
      u.name = 'Calvin Hill';
      u.firstName = u.firstName || 'Calvin';
      u.lastName = u.lastName || 'Hill';
      console.log('[db] Admin account name set to Calvin Hill');
    }
  }
  if (!state.settings.seededTeam) seedTeam();
  migrateToBots();
  migrateBotFollowers();
  migrateBotsV3();
  // Legacy data may predate the ledger. Seed one immutable opening entry per
  // existing wallet exactly once so the hot wallet read model has a baseline.
  if (state.ledger.length === 0) {
    for (const w of state.wallets) {
      if (Number(w.usd) > 0) {
        Ledger.entry(module.exports, { userId: w.userId, mode: w.mode, direction: 'credit',
          amount: round(w.usd), type: 'opening_balance', referenceId: 'migration-v1', note: 'Opening balance migrated from legacy wallet' });
      }
    }
  }
  save(true);
}

/** Seed the community team + copy-trading leaders with a demo track record (once). */
function seedTeam() {
  const mk = (name, email) => {
    const u = {
      id: uid('u_'), email, passwordHash: hashPassword(uid('x') + uid('y')), // random, unknown password
      name, role: 'user', banned: false, joinedAt: now() - 90 * 86400000, lastLogin: now() - 86400000,
      referralCode: 'BB-' + name.split(' ')[0].slice(0, 4).toUpperCase(), country: 'United States',
      avatarColor: '#d3a877', seeded: true
    };
    state.users.push(u);
    state.wallets.push({ userId: u.id, mode: 'demo', usd: 10000 });
    state.wallets.push({ userId: u.id, mode: 'live', usd: 0 });
    return u;
  };
  const calvin = mk('Calvin Hill', 'calvin.hill@blockchainbullhorn.com');
  const maya = mk('Maya Osei', 'maya.osei@blockchainbullhorn.com');
  const diego = mk('Diego Ramirez', 'diego.ramirez@blockchainbullhorn.com');
  const aiko = mk('Aiko Tanaka', 'aiko.tanaka@blockchainbullhorn.com');

  state.settings.seededTeam = true;
  console.log('[db] Seeded community team with demo track records');
}

/** The four platform TRADING BOTS (replace human copy leaders). */
const BOT_DEFS = [
  {
    key: 'scout', name: 'Bull Scout', email: 'bot.scout@blockchainbullhorn.com', emoji: '\u{1F916}', color: '#2E91FC',
    minBalance: 2500, risk: 'Low', title: 'Conservative Momentum Scout', style: 'Systematic',
    description: 'Entry-level bot for smaller portfolios. Scouts steady 24h momentum on BTC, ETH and majors, takes small positions with tight stop-losses and low leverage. Patient, selective, capital-preservation first.',
    avatar: '/assets/img/bots/scout.png',
    universe: ['cg-bitcoin', 'cg-ethereum', 'cg-solana', 'cg-ripple', 'cg-dogecoin', 'cg-chainlink'],
    params: { lev: 2, sizePct: 12, maxPos: 2, momo: 2.5, tpPct: 2.2, slPct: 1.4, cdMin: 4, cdMax: 7 }, winBias: 0.58,
    followers: 1842
  },
  {
    key: 'golden', name: 'Golden Horn', email: 'bot.golden@blockchainbullhorn.com', emoji: '\u{1F947}', color: '#d3a877',
    minBalance: 5000, risk: 'Medium', title: 'Gold & Commodity Swing Engine', style: 'Swing / Position',
    description: 'Specialist bot for the hard-asset aisle: PAX Gold, silver, oil and energy. Slower swing entries on gold/commodity momentum, wider targets, disciplined invalidation. Diversifies a crypto-heavy book.',
    avatar: '/assets/img/bots/golden.png',
    universe: ['cg-pax-gold', 'yh-XAU', 'yh-XAG', 'yh-WTI', 'yh-BRENT'],
    params: { lev: 3, sizePct: 15, maxPos: 3, momo: 1.2, tpPct: 3.5, slPct: 2.0, cdMin: 6, cdMax: 10 }, winBias: 0.55,
    followers: 1106
  },
  {
    key: 'cmf', name: 'CMF Engine', email: 'bot.cmf@blockchainbullhorn.com', emoji: '\u{2699}\u{FE0F}', color: '#1ba94b',
    minBalance: 10000, risk: 'Medium-High', title: 'Compounding Machine (CMF Strategy)', style: 'Systematic',
    description: 'The platform\u2019s flagship compounding engine — built from the Crypto Multiplier Framework. Rides confirmed trends across majors and mega-cap tech, compounds gains with structured position sizing and strict per-trade risk.',
    avatar: '/assets/img/bots/cmf.png',
    universe: ['cg-bitcoin', 'cg-ethereum', 'cg-chainlink', 'yh-AAPL', 'yh-NVDA'],
    params: { lev: 3, sizePct: 18, maxPos: 3, momo: 1.8, tpPct: 4.0, slPct: 2.2, cdMin: 5, cdMax: 8 }, winBias: 0.62,
    followers: 736
  },
  {
    key: 'apex', name: 'Apex Bull', email: 'bot.apex@blockchainbullhorn.com', emoji: '\u{1F402}', color: '#e0324b',
    minBalance: 15000, risk: 'High', title: 'Aggressive Momentum Bull', style: 'Momentum',
    description: 'High-velocity bot for large portfolios. Hunts explosive 24h movers with higher leverage and bigger size, taking profit fast. High reward, high drawdown — size your allocation accordingly.',
    avatar: '/assets/img/bots/apex.png',
    universe: ['cg-solana', 'cg-dogecoin', 'cg-bitcoin', 'cg-ethereum'],
    params: { lev: 5, sizePct: 22, maxPos: 4, momo: 4.0, tpPct: 6.0, slPct: 3.0, cdMin: 3, cdMax: 6 }, winBias: 0.50,
    followers: 389
  }
];

/** Seed the trading bots (users + leader records + demo track records). */
function seedBots() {
  for (const b of BOT_DEFS) {
    if (state.users.some(u => u.email === b.email)) continue;
    const u = {
      id: uid('u_'), email: b.email,
      passwordHash: hashPassword(uid('x') + uid('y')), // random, unknown password
      name: b.name + ' Bot', role: 'user', banned: false, isBot: true, botKey: b.key,
      joinedAt: now() - 90 * 86400000, lastLogin: 0, referralCode: 'BB-BOT-' + b.key.toUpperCase().slice(0, 3),
      country: 'United States', avatarColor: b.color, botEmoji: b.emoji, seeded: true
    };
    state.users.push(u);
    state.wallets.push({ userId: u.id, mode: 'demo', usd: 10000 });
    state.wallets.push({ userId: u.id, mode: 'live', usd: 50000 });
    state.copy_leaders.push({
      id: uid('cl_'), userId: u.id, status: 'active', bot: true, emoji: b.emoji, avatar: b.avatar,
      minBalance: b.minBalance, risk: b.risk, title: b.title, style: b.style, description: b.description,
      universe: b.universe, params: b.params, approvedAt: now() - 60 * 86400000, seeded: true,
      // lifetime follower base for the seeded showcase bots (real sign-ups add to it)
      seedFollowers: b.followers || 0
    });
    seedTrackRecord(u.id, b.winBias);
  }
  console.log('[db] Seeded 4 trading bots (Scout / Golden Horn / CMF / Apex)');
}

/** Seed the follower base onto bots created before it existed. */
function migrateBotFollowers() {
  if (state.settings.botFollowersV1) return;
  for (const b of BOT_DEFS) {
    const u = state.users.find(x => x.botKey === b.key);
    if (!u) continue;
    const l = state.copy_leaders.find(x => x.userId === u.id);
    if (l && l.seedFollowers === undefined) l.seedFollowers = b.followers || 0;
  }
  state.settings.botFollowersV1 = true;
  console.log('[db] Bot follower base seeded');
}

/** v3 migration: updated min balances + generated avatars for existing bots. */
function migrateBotsV3() {
  if (state.settings.botsV3) return;
  for (const b of BOT_DEFS) {
    const u = state.users.find(x => x.botKey === b.key);
    if (!u) continue;
    const l = state.copy_leaders.find(x => x.userId === u.id);
    if (l) { l.minBalance = b.minBalance; l.avatar = b.avatar; l.emoji = b.emoji; }
  }
  state.settings.botsV3 = true;
  console.log('[db] Bot minimum balances updated (Scout $2.5k / Golden $5k / CMF $10k / Apex $15k) + avatars');
}

/** One-time migration: replace human copy leaders with trading bots. */
function migrateToBots() {
  if (state.settings.botsV2) return;
  // refund active allocations (close mirrors at cost, return allocated funds)
  for (const a of state.copy_allocations.filter(x => x.active)) {
    state.positions = state.positions.filter(p => p.allocId !== a.id);
    creditWallet(a.userId, a.mode, a.allocated);
  }
  state.copy_allocations = [];
  state.copy_leaders = state.copy_leaders.filter(l => l.bot);
  seedBots();
  state.settings.botsV2 = true;
  console.log('[db] Migrated copy-trading leaders \u2192 trading bots');
}

function seedTrackRecord(userId, winBias) {
  const ASSETS = [
    ['cg-bitcoin', 'BTC', 'Bitcoin'], ['cg-ethereum', 'ETH', 'Ethereum'], ['cg-solana', 'SOL', 'Solana'],
    ['cg-ripple', 'XRP', 'XRP'], ['cg-dogecoin', 'DOGE', 'Dogecoin'], ['cg-chainlink', 'LINK', 'Chainlink'],
    ['cg-pax-gold', 'PAXG', 'PAX Gold'], ['yh-AAPL', 'AAPL', 'Apple Inc.'], ['yh-NVDA', 'NVDA', 'NVIDIA Corp.']
  ];
  const n = 26 + Math.floor(Math.random() * 14);
  let t = now() - 35 * 86400000;
  for (let i = 0; i < n; i++) {
    t += Math.random() * 30 * 3600 * 1000;
    if (t > now() - 3600 * 1000) break;
    const [assetId, symbol, name] = ASSETS[Math.floor(Math.random() * ASSETS.length)];
    const side = Math.random() > 0.42 ? 'buy' : 'sell';
    const notional = 300 + Math.random() * 2400;
    const leverage = 1 + Math.floor(Math.random() * 4);
    const margin = notional / leverage;
    const price = assetId.startsWith('yh-') ? 100 + Math.random() * 400 : (assetId === 'cg-bitcoin' ? 40000 + Math.random() * 40000 : 50 + Math.random() * 3000);
    const win = Math.random() < winBias;
    const pnlPct = win ? 0.02 + Math.random() * 0.16 : -(0.02 + Math.random() * 0.10);
    const pnl = margin * leverage * pnlPct * 0.5;
    const exit = side === 'buy' ? price * (1 + pnl / notional) : price * (1 - pnl / notional);
    const fee = notional * 0.001 * 2;
    state.trades.push({
      id: uid('t_'), userId, mode: 'demo', assetId, symbol, name, side, type: 'market',
      qty: notional / price, price, notional: Math.round(notional * 100) / 100, fee,
      leverage, at: t, action: 'open', pnl: 0, seeded: true
    });
    state.trades.push({
      id: uid('t_'), userId, mode: 'demo', assetId, symbol, name,
      side: side === 'buy' ? 'sell' : 'buy', type: 'market', qty: notional / price, price: exit,
      notional: Math.round(notional * 100) / 100, fee, leverage, at: t + (2 + Math.random() * 40) * 3600 * 1000,
      action: 'close', reason: win ? 'take-profit' : 'stop-loss',
      pnl: Math.round((pnl - fee) * 100) / 100, entry: price, margin: Math.round(margin * 100) / 100,
      liquidated: false, seeded: true
    });
  }
}

function save(immediate) {
  if (!state) return; // nothing loaded yet — never write a null database
  if (immediate) { flush(); return; }
  if (saveTimer) return;
  saveTimer = setTimeout(() => { saveTimer = null; flush(); }, 250);
}
function flush() {
  if (!state) return; // nothing loaded yet — never write a null database
  try {
    const tmp = DB_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(state));
    fs.renameSync(tmp, DB_FILE);
    Backup.markDirty(); // GitHub data-sync (no-op unless BACKUP_REPO is set)
  } catch (e) { console.error('[db] save failed', e.message); }
}

/** Local database intact? (missing or corrupt → false) */
function dbIntact() {
  try {
    if (!fs.existsSync(DB_FILE)) return false;
    const parsed = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
    return !!(parsed && Array.isArray(parsed.users));
  } catch (e) { return false; }
}

/** Call once at boot (server.js): restores data from the GitHub backup
 *  when running on an ephemeral host with an empty/corrupt data directory. */
async function init() {
  if (state) return;

  if (Backup.enabled && !dbIntact()) {
    console.log('[backup] no local database — restoring from GitHub backup…');
    // Retry before giving up: a single transient GitHub 5xx or a cold DNS
    // lookup must not be enough to abort a boot.
    const attempts = Math.max(1, Number(process.env.RESTORE_ATTEMPTS) || 3);
    let res = null;
    for (let i = 1; i <= attempts; i++) {
      try { res = await Backup.restore(); }
      catch (e) { res = { status: 'failed', error: e.message }; }
      if (res.status !== 'failed') break;
      console.error(`[backup] restore attempt ${i}/${attempts} failed: ${res.error || 'unknown'}`);
      if (i < attempts) await new Promise(r => setTimeout(r, 2000 * i));
    }

    // The dangerous case: the backup holds data (or could not be listed at all)
    // and we still have no database. Loading now would SEED a fresh demo
    // database, and the 10-minute sync would then PUT that empty db.json over
    // the real backup — destroying every user, wallet and ledger entry with no
    // way back. Refuse to boot instead; Render restarts the container and the
    // restore is retried.
    if (!dbIntact() && res && res.status === 'failed') {
      const override = process.env.ALLOW_EMPTY_BOOT === '1';
      console.error('');
      console.error('[boot] ✖ REFUSING TO START ON AN EMPTY DATABASE');
      console.error('[boot]   BACKUP_REPO is configured but the backup could not be restored:');
      console.error('[boot]     ' + (res.error || 'unknown error'));
      if (res.files != null) console.error(`[boot]   the backup holds ${res.files} file(s), so this is NOT a first-ever deploy.`);
      else console.error('[boot]   the backup could not even be listed, so its contents are unknown.');
      console.error('[boot]   Continuing would seed an empty database and then overwrite the real');
      console.error('[boot]   backup with it on the next sync — unrecoverable data loss.');
      console.error('[boot]');
      console.error('[boot]   Check BACKUP_TOKEN (still valid? repo scope?), BACKUP_REPO and');
      console.error('[boot]   BACKUP_BRANCH/BACKUP_DIR, and that the host can reach api.github.com.');
      if (override) {
        console.error('[boot]   ALLOW_EMPTY_BOOT=1 is set — starting anyway. The backup sync is');
        console.error('[boot]   DISABLED for this process so it cannot overwrite your data.');
      } else {
        console.error('[boot]   If — and only if — you are certain this is a brand-new deployment with');
        console.error('[boot]   nothing to lose, set ALLOW_EMPTY_BOOT=1 to start anyway.');
      }
      console.error('');
      bootVerified = false;
      if (!override) process.exit(1);
    }
  }

  load();
  // Do NOT clobber a `false` set by the guard above: load() has just seeded a
  // fresh database, so dbIntact() is now true even though we have no idea where
  // this data came from. That distinction is the whole point of the flag — it is
  // what stops the backup sync from pushing the seeded database over the real
  // one. Only ever tighten it here, never loosen it.
  if (bootVerified) bootVerified = dbIntact();
}

/** True once the process is serving a database whose provenance is known.
 *  server.js uses this to decide whether the backup sync may run at all: an
 *  unverified boot must never be allowed to push over a good backup. */
function verified() { return bootVerified; }

function db() { if (!state) load(); return state; }

// ---- collection helpers ----
function find(col, fn) { return db()[col].find(fn); }
function filter(col, fn) { return db()[col].filter(fn); }
function insert(col, doc) { db()[col].push(doc); save(); return doc; }
function update(col, fn, patch) {
  const doc = db()[col].find(fn);
  if (!doc) return null;
  Object.assign(doc, patch);
  save();
  return doc;
}
function remove(col, fn) {
  const d = db();
  const before = d[col].length;
  d[col] = d[col].filter(x => !fn(x));
  save();
  return before - d[col].length;
}

// wallet helpers
function wallet(userId, mode, create = true) {
  let w = find('wallets', x => x.userId === userId && x.mode === mode);
  if (!w && create) { w = insert('wallets', { userId, mode, usd: 0 }); }
  return w;
}
function creditWallet(userId, mode, amount, meta = {}) {
  const value = round(Number(amount));
  if (!isFinite(value) || value <= 0) throw new Error('Credit amount must be positive');
  const entry = Object.assign({}, meta, { userId, mode, direction: 'credit', amount: value });
  const prior = Ledger.findIdempotent(module.exports, entry, value);
  if (prior) return wallet(userId, mode, false);
  const w = wallet(userId, mode);
  w.usd = round(w.usd + value);
  Ledger.entry(module.exports, Object.assign({
    type: 'credit', referenceId: '', note: ''
  }, entry));
  save();
  return w;
}

function debitWallet(userId, mode, amount, meta = {}) {
  const value = round(Number(amount));
  if (!isFinite(value) || value <= 0) throw new Error('Debit amount must be positive');
  const entry = Object.assign({}, meta, { userId, mode, direction: 'debit', amount: value });
  const prior = Ledger.findIdempotent(module.exports, entry, value);
  if (prior) return wallet(userId, mode, false);
  const w = wallet(userId, mode, false);
  if (!w || w.usd < value) return null;
  w.usd = round(w.usd - value);
  Ledger.entry(module.exports, Object.assign({
    type: 'debit', referenceId: '', note: ''
  }, entry));
  save();
  return w;
}

function ledgerBalance(userId, mode) { return round(Ledger.balance(module.exports, userId, mode)); }
function ledgerEntries(userId, mode, limit) { return Ledger.userEntries(module.exports, userId, mode, limit); }
function reconcileWallet(userId, mode) { return Ledger.reconcile(module.exports, userId, mode); }

function logAudit(adminId, action, target, detail) {
  insert('audit', { id: uid('a_'), adminId, action, target, detail: detail || '', at: now() });
}

process.on('exit', () => { try { flush(); } catch (e) {} });

module.exports = { db, load, save, flush, init, verified, find, filter, insert, update, remove, wallet, creditWallet, debitWallet, ledgerBalance, ledgerEntries, reconcileWallet, logAudit, UPLOAD_DIR, DB_FILE, DEFAULTS };
