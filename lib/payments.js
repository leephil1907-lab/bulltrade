'use strict';
/**
 * Card / bank on-ramp — HOSTED CHECKOUT ONLY.
 *
 * No card number, expiry or CVV ever touches our servers: the user is handed
 * to the provider's own hosted page (MoonPay), which collects payment details,
 * runs its own KYC/AML and pays out the coins. We only ever see:
 *   - an API key (publishable)     — public, used to open the checkout
 *   - a secret key                 — signs our checkout URLs, server-side only
 *   - a webhook key                — authenticates the provider's callbacks
 *
 * Two purchase flows, both through the same hosted page:
 *   1. "Fund my Bullhorn balance"  — coins are delivered to the platform's
 *      deposit address and the verified webhook credits the live wallet.
 *      (We additionally require our own KYC for this, exactly like a manual
 *      deposit.) The user can then withdraw it as crypto like any balance.
 *   2. "Send coins to my wallet"   — the user pastes their own address and
 *      MoonPay delivers straight there; only MoonPay's KYC applies. This is
 *      how someone buys real, self-custodied coins that we never hold.
 *
 * Nothing here is provider-exclusive: Transak (or any hosted-checkout
 * provider with signed webhooks) can be added behind the same settings shape.
 *
 * Env overrides exist purely so the offline test suite can point at a local
 * mock: MOONPAY_WIDGET_BASE, MOONPAY_API_BASE.
 */

const crypto = require('crypto');
const U = require('./utils');

const WIDGET_BASE = () => String(process.env.MOONPAY_WIDGET_BASE || 'https://buy.moonpay.com').replace(/\/+$/, '');
const API_BASE = () => String(process.env.MOONPAY_API_BASE || 'https://api.moonpay.com').replace(/\/+$/, '');

/**
 * Coins we expose on the funding page, with the provider's currency codes.
 * Kept in one place so the list can be tuned without touching any UI code.
 * (`USDT` on Ethereum is `usdt_erc20`; BNB is `bnb_bsc` — the provider's own
 * checkout validates the code and simply won't offer an unsupported one.)
 */
const COINS = [
  { asset: 'BTC', code: 'btc', name: 'Bitcoin' },
  { asset: 'ETH', code: 'eth', name: 'Ethereum' },
  { asset: 'USDT', code: 'usdt_erc20', name: 'Tether (ERC-20)' },
  { asset: 'BNB', code: 'bnb_bsc', name: 'BNB (BSC)' },
  { asset: 'SOL', code: 'sol', name: 'Solana' },
  { asset: 'XRP', code: 'xrp', name: 'XRP' },
  { asset: 'ADA', code: 'ada', name: 'Cardano' },
  { asset: 'DOGE', code: 'doge', name: 'Dogecoin' },
  { asset: 'LTC', code: 'ltc', name: 'Litecoin' },
  { asset: 'DOT', code: 'dot', name: 'Polkadot' },
  { asset: 'AVAX', code: 'avax_cchain', name: 'Avalanche (C-Chain)' },
  { asset: 'LINK', code: 'link', name: 'Chainlink' }
];

function coin(asset) {
  const a = String(asset || '').toUpperCase();
  return COINS.find(c => c.asset === a) || null;
}

/** Loose sanity check — a real address check happens on the provider's side. */
function looksLikeAddress(addr) {
  const s = String(addr || '').trim();
  if (s.length < 20 || s.length > 120) return false;
  if (!/^[A-Za-z0-9:_-]+$/.test(s)) return false;
  // reject obvious placeholders so a typo cannot silently lose funds
  if (/^(0+|x+|test|abc|address|wallet|xxx+)$/i.test(s)) return false;
  return true;
}

function hmacBase64(text, secret) {
  return crypto.createHmac('sha256', String(secret)).update(String(text), 'utf8').digest('base64');
}

/**
 * Sign a query string the way MoonPay's hosted checkout expects:
 * base64(HMAC-SHA256(secret, queryStringWithoutSignature)).
 */
function signQuery(queryString, secretKey) {
  return hmacBase64(queryString, secretKey);
}

/**
 * Build a signed checkout URL. `externalTransactionId` is our own reference,
 * echoed back on the webhook so a payment can always be matched to one order.
 */
function widgetUrl(opts) {
  const o = opts || {};
  const params = new URLSearchParams();
  params.set('apiKey', String(o.apiKey || ''));
  if (o.currencyCode) params.set('currencyCode', String(o.currencyCode));
  if (o.walletAddress) params.set('walletAddress', String(o.walletAddress));
  // Our balances are USD, so price the purchase in USD: the provider still
  // offers every local card / wallet / bank method it supports.
  params.set('baseCurrencyCode', String(o.baseCurrencyCode || 'usd'));
  if (o.amountUsd) params.set('baseCurrencyAmount', String(o.amountUsd));
  if (o.externalTransactionId) params.set('externalTransactionId', String(o.externalTransactionId));
  if (o.externalCustomerId) params.set('externalCustomerId', String(o.externalCustomerId));
  if (o.email) params.set('email', String(o.email));
  if (o.redirectUrl) params.set('redirectURL', String(o.redirectUrl));
  if (o.lockAmount) params.set('lockAmount', 'true');

  let query = params.toString();
  let url = `${WIDGET_BASE()}/?${query}`;
  const secret = String(o.secretKey || '').trim();
  if (secret) {
    const sig = encodeURIComponent(signQuery(url, secret));
    url += `&signature=${sig}`;
  }
  return url;
}

/**
 * Verify a webhook signature. Accepts the digest as base64 or hex (providers
 * differ between API versions) and compares in constant time. Both candidate
 * encodings are derived from the same secret, so accepting either costs
 * nothing in security.
 */
function verifyWebhook(rawBody, signatureHeader, secret) {
  const provided = String(signatureHeader || '').trim().replace(/^sha256=/i, '');
  const key = String(secret || '').trim();
  if (!provided || !key) return false;
  const raw = typeof rawBody === 'string' ? rawBody : Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : '';
  if (!raw) return false;

  const digests = ['base64', 'hex'].map(enc => crypto.createHmac('sha256', key).update(raw, 'utf8').digest(enc));
  let ok = false;
  for (const candidate of digests) {
    const a = Buffer.from(candidate, 'utf8');
    const b = Buffer.from(provided, 'utf8');
    if (a.length !== b.length) continue;
    try { if (crypto.timingSafeEqual(a, b)) ok = true; } catch (e) { /* keep checking */ }
  }
  return ok;
}

/**
 * Re-read the transaction from the provider before we credit anything. The
 * webhook body alone is never trusted: a forged-but-signed replay, a stale
 * event or a webhook sent for a pending purchase must not move money.
 */
async function fetchTransaction(providerTxId, apiKey, secretKey) {
  const id = String(providerTxId || '').trim();
  if (!id || !/^[A-Za-z0-9_-]{4,80}$/.test(id)) throw new Error('Bad transaction id');
  let url = `${API_BASE()}/v1/transactions/${encodeURIComponent(id)}?apiKey=${encodeURIComponent(String(apiKey || ''))}`;
  const secret = String(secretKey || '').trim();
  if (secret) url += `&signature=${encodeURIComponent(signQuery(url, secret))}`;
  return U.fetchJSON(url, { timeout: 12000 }, 2);
}

/** A purchase only counts once the provider says it completed. */
function isCompleted(tx) {
  return !!tx && String(tx.status || '').toLowerCase() === 'completed';
}

module.exports = {
  COINS, coin, looksLikeAddress, signQuery, widgetUrl, verifyWebhook, fetchTransaction, isCompleted
};
