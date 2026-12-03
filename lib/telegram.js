'use strict';
/**
 * Telegram notifications (Bot API).
 *
 * The bot is a delivery channel beside email, not a replacement: a member links
 * their Telegram once from the dashboard and every alert we already email
 * (KYC results, deposits, withdrawals, trade fills, price alerts) also arrives
 * as a Telegram message. Unlinked members are completely unaffected.
 *
 * Configuration lives in settings.telegram { token, username, webhookSecret } and
 * is written from Admin → Telegram. The token is never sent to browsers.
 */
const D = require('./db');
const U = require('./utils');

const API = 'https://api.telegram.org';
const LINK_TTL = 15 * 60 * 1000;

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

function sendMessage(chatId, html) {
  return call('sendMessage', {
    chat_id: String(chatId),
    text: String(html).slice(0, 4000),
    parse_mode: 'HTML',
    disable_web_page_preview: true
  });
}

/**
 * Send a message to one member. Returns {sent} or {skipped} — never throws,
 * because a Telegram outage must not break a trade, a deposit or a login.
 */
async function notifyUser(user, html) {
  if (!user || !user.telegramChatId || !configured()) return { skipped: true };
  try {
    await sendMessage(user.telegramChatId, html);
    return { sent: true };
  } catch (e) {
    // 403 "bot was blocked" / "chat not found": drop the link so we stop trying
    if (/blocked|chat not found|deactivated|kicked|user not found/i.test(e.message)) {
      user.telegramChatId = null;
      user.telegramUnlinkedAt = Date.now();
      D.save();
    }
    return { sent: false, error: e.message };
  }
}

/** Send the same message to every linked member. */
async function broadcast(html) {
  const users = D.filter('users', u => u.telegramChatId && !u.banned);
  let sent = 0, failed = 0;
  for (const u of users) {
    const r = await notifyUser(u, html);
    if (r.sent) sent++;
    else if (!r.skipped) failed++;
  }
  return { sent, failed, total: users.length };
}

/** Create a one-time code and the t.me deep link the member opens. */
function linkCode(user) {
  const code = U.token(9);
  user.telegramLink = { code, at: Date.now(), expiresAt: Date.now() + LINK_TTL };
  D.save();
  return {
    code,
    deepLink: `https://t.me/${cfg().username}?start=${code}`,
    expiresAt: user.telegramLink.expiresAt
  };
}

function status(user) {
  const c = cfg();
  const link = user && user.telegramLink && user.telegramLink.expiresAt > Date.now() ? user.telegramLink : null;
  return {
    configured: configured(),
    botUsername: c.username || '',
    linked: !!(user && user.telegramChatId),
    chatId: user && user.telegramChatId ? '••••' + String(user.telegramChatId).slice(-4) : '',
    linkedAt: (user && user.telegramLinkedAt) || 0,
    username: (user && user.telegramUsername) || '',
    code: link ? link.code : '',
    deepLink: link ? `https://t.me/${c.username}?start=${link.code}` : '',
    expiresAt: link ? link.expiresAt : 0
  };
}

module.exports = {
  configured, status, linkCode, notifyUser, broadcast, sendMessage,
  getMe, setWebhook, esc, cfg
};
