'use strict';
/**
 * Telegram notifications (Bot API) — ADMIN CHANNEL.
 *
 * This bot is an operations channel for the site owner, not a member feature.
 * The admin pastes a token from @BotFather in Admin → Telegram, then connects
 * their own Telegram chat once (Admin → Telegram → Connect my Telegram). From
 * then on every site event that matters — signups, KYC submissions and
 * decisions, deposits, withdrawals, purchases, trade activity, triggered price
 * alerts — is delivered to that single admin chat.
 *
 * Nothing here is required for the platform to work: with no token saved, or
 * with no chat linked yet, every notify call is a silent no-op and the site
 * behaves exactly as before.
 *
 * Configuration lives in settings.telegram { token, username, webhookSecret,
 * adminChatId, adminUsername, adminLinkAt }. The token is never sent to browsers.
 */
const D = require('./db');
const U = require('./utils');

const API = 'https://api.telegram.org';
const LINK_TTL = 15 * 60 * 1000;
const WEBAPP_MAX_AGE = 24 * 60 * 60;

function cfg() {
  return (D.db().settings || {}).telegram || {};
}

function configured() {
  const c = cfg();
  return !!(c.token && c.username);
}

function esc(v) {
  return String(v == null ? '' : v)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

async function call(method, payload, tokenOverride) {
  const c = cfg();
  const tk = tokenOverride || c.token;
  if (!tk) throw new Error('Telegram bot token is not configured');
  const resp = await fetch(`${API}/bot${tk}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload || {})
  });
  const data = await resp.json().catch(() => ({}));
  if (!data.ok) throw new Error(data.description || `Telegram ${method} failed (${resp.status})`);
  return data.result;
}

function getMe(tokenOverride) {
  return call('getMe', {}, tokenOverride);
}

function setWebhook(url, secret) {
  return call('setWebhook', {
    url,
    secret_token: secret,
    allowed_updates: ['message'],
    drop_pending_updates: false
  });
}

function sendMessage(chatId, html, extra) {
  return call('sendMessage', Object.assign({
    chat_id: String(chatId),
    text: String(html).slice(0, 4000),
    parse_mode: 'HTML',
    disable_web_page_preview: true
  }, extra || {}));
}

function setMenuButton(url) {
  return call('setChatMenuButton', {
    menu_button: { type: 'web_app', text: 'Open Bullhorn', web_app: { url } }
  });
}

function setCommands() {
  return call('setMyCommands', { commands: [
    { command: 'start', description: 'Launch Blockchain Bullhorn' },
    { command: 'app', description: 'Open the trading Mini App' },
    { command: 'markets', description: 'View live market movers' },
    { command: 'brief', description: 'Get a live market breadth brief' },
    { command: 'price', description: 'Check an asset price, e.g. /price BTC' },
    { command: 'status', description: 'Platform operations snapshot (admin)' },
    { command: 'help', description: 'Show bot commands' }
  ] });
}

/** Verify Telegram Mini App initData using the bot token; never trust initDataUnsafe. */
function verifyWebAppInitData(raw, maxAgeSeconds = WEBAPP_MAX_AGE) {
  const token = cfg().token;
  if (!token || typeof raw !== 'string' || !raw || raw.length > 8192) return null;
  try {
    const params = new URLSearchParams(raw);
    const hash = params.get('hash');
    if (!hash || !/^[a-f0-9]{64}$/i.test(hash)) return null;
    const fields = [];
    for (const [key, value] of params.entries()) if (key !== 'hash') fields.push([key, value]);
    fields.sort((a, b) => a[0].localeCompare(b[0]));
    const check = fields.map(([key, value]) => `${key}=${value}`).join('\n');
    const secret = U.crypto.createHmac('sha256', token).update('WebAppData').digest();
    const expected = U.crypto.createHmac('sha256', secret).update(check).digest();
    const supplied = Buffer.from(hash, 'hex');
    if (supplied.length !== expected.length || !U.crypto.timingSafeEqual(supplied, expected)) return null;
    const authDate = Number(params.get('auth_date') || 0);
    const now = Math.floor(Date.now() / 1000);
    if (!Number.isFinite(authDate) || authDate > now + 60 || now - authDate > maxAgeSeconds) return null;
    const user = JSON.parse(params.get('user') || 'null');
    if (!user || !Number.isSafeInteger(Number(user.id))) return null;
    return { user, authDate, queryId: params.get('query_id') || '' };
  } catch (e) { return null; }
}

/* ------------------------------- admin chat ------------------------------- */

/** The linked admin chat id, or ''. */
function adminChatId() {
  return String(cfg().adminChatId || '');
}

function adminLinked() {
  return !!adminChatId() && configured();
}

/**
 * Create a one-time code the admin sends to the bot to link their chat.
 * Stored on settings.telegram.adminLink, replaced on every request.
 */
function adminLinkCode() {
  const c = cfg();
  if (!c.token || !c.username) throw new Error('Connect the bot token first');
  const code = U.token(9);
  const s = D.db().settings;
  s.telegram.adminLink = { code, at: Date.now(), expiresAt: Date.now() + LINK_TTL };
  D.save();
  return {
    code,
    deepLink: `https://t.me/${c.username}?start=${code}`,
    expiresAt: s.telegram.adminLink.expiresAt
  };
}

/** Drop the admin link (and any pending code). */
function unlinkAdmin() {
  const s = D.db().settings;
  if (!s.telegram) return false;
  s.telegram.adminChatId = '';
  s.telegram.adminUsername = '';
  s.telegram.adminLinkAt = 0;
  s.telegram.adminLink = null;
  D.save();
  return true;
}

/**
 * Deliver one message to the admin chat. Never throws, because a Telegram
 * outage must not break a signup, a deposit or a trade.
 */
async function notifyAdmin(html) {
  if (!configured()) return { skipped: true };
  const chatId = adminChatId();
  if (!chatId) return { skipped: true };
  try {
    await sendMessage(chatId, html);
    return { sent: true };
  } catch (e) {
    // 403 "bot was blocked by the user" / "chat not found": drop the link so
    // every later event is a no-op instead of a failing request.
    if (/blocked|chat not found|deactivated|kicked|user not found/i.test(e.message)) {
      unlinkAdmin();
    }
    return { sent: false, error: e.message };
  }
}

function status() {
  const c = cfg();
  const code = c.adminLink && c.adminLink.expiresAt > Date.now() ? c.adminLink : null;
  return {
    configured: configured(),
    botUsername: c.username || '',
    linked: adminLinked(),
    chatId: c.adminChatId ? '••••' + String(c.adminChatId).slice(-4) : '',
    username: c.adminUsername || '',
    linkedAt: c.adminLinkAt || 0,
    code: code ? code.code : '',
    deepLink: code ? `https://t.me/${c.username}?start=${code.code}` : '',
    expiresAt: code ? code.expiresAt : 0
  };
}

module.exports = {
  configured, status, adminChatId, adminLinked, adminLinkCode, unlinkAdmin,
  notifyAdmin, sendMessage, getMe, setWebhook, setMenuButton, setCommands, verifyWebAppInitData, esc, cfg
};
