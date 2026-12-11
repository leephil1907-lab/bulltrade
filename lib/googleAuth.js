'use strict';
/**
 * Google Identity Services — ID token verification (no dependencies).
 *
 * The browser obtains a signed ID token from Google (the official "Continue
 * with Google" button) and posts it to us. We verify the RS256 signature
 * ourselves against Google's published JWKS with node:crypto, then enforce the
 * claims that make the token usable as proof of email ownership:
 *
 *   alg  = RS256            (no "none", no HS256 downgrade)
 *   iss  ∈ accounts.google.com / https://accounts.google.com
 *   aud  = our own OAuth Client ID
 *   exp  / iat              (90s clock leeway)
 *   email + email_verified  the address must be verified by Google
 *   sub                     stable Google account id (used for linking)
 *
 * No client secret is involved: that is the whole point of the ID-token flow.
 *
 * GOOGLE_JWKS_URL env overrides the key set (the offline test suite points it
 * at a local mock so verification is exercised without internet access).
 */

const crypto = require('crypto');

const DEFAULT_JWKS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
const VALID_ISSUERS = ['accounts.google.com', 'https://accounts.google.com'];
const CLOCK_LEEWAY_SEC = 90;
const DEFAULT_TTL_MS = 60 * 60 * 1000;

let cache = { keys: new Map(), expiresAt: 0, fetchedAt: 0 };
let inflight = null;

function jwksUrl() {
  return String(process.env.GOOGLE_JWKS_URL || DEFAULT_JWKS_URL).trim();
}

/** Test hook — forget cached keys (used between suites). */
function reset() {
  cache = { keys: new Map(), expiresAt: 0, fetchedAt: 0 };
  inflight = null;
}

function b64urlToBuffer(seg) {
  const s = String(seg || '').replace(/-/g, '+').replace(/_/g, '/');
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(s)) throw new Error('bad base64url');
  return Buffer.from(s, 'base64');
}

/** Split a JWT into header / payload / the exact signed bytes / signature. */
function parseToken(token) {
  const parts = String(token || '').trim().split('.');
  if (parts.length !== 3) return null;
  try {
    const header = JSON.parse(b64urlToBuffer(parts[0]).toString('utf8'));
    const payload = JSON.parse(b64urlToBuffer(parts[1]).toString('utf8'));
    if (!header || typeof header !== 'object' || !payload || typeof payload !== 'object') return null;
    return {
      header,
      payload,
      signingInput: Buffer.from(parts[0] + '.' + parts[1], 'utf8'),
      signature: b64urlToBuffer(parts[2])
    };
  } catch (e) {
    return null;
  }
}

/**
 * Load Google's signing keys, honouring the response's Cache-Control max-age.
 * Unknown kids force a refetch (rotated keys), but never more than once every
 * few seconds so a stream of bogus tokens cannot hammer Google.
 */
async function getKeys(force) {
  const now = Date.now();
  const fresh = cache.keys.size > 0 && now < cache.expiresAt;
  if (fresh && !force) return cache.keys;
  if (force && cache.keys.size > 0 && now - cache.fetchedAt < 5000) return cache.keys;
  if (inflight) return inflight;

  inflight = (async () => {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 12000);
    try {
      const res = await fetch(jwksUrl(), { signal: ctl.signal, headers: { accept: 'application/json' } });
      if (!res.ok) throw new Error('JWKS HTTP ' + res.status);
      const body = await res.json();
      const list = Array.isArray(body && body.keys) ? body.keys : [];
      const keys = new Map();
      for (const jwk of list) {
        if (!jwk || !jwk.kid || jwk.kty !== 'RSA') continue;
        try {
          keys.set(jwk.kid, crypto.createPublicKey({ key: jwk, format: 'jwk' }));
        } catch (e) { /* unusable key — skip it, never fail the whole set */ }
      }
      if (!keys.size) throw new Error('JWKS contained no usable RSA keys');
      const maxAge = String(res.headers.get('cache-control') || '').match(/max-age=(\d+)/);
      const ttl = maxAge ? Math.max(60, Math.min(24 * 3600, Number(maxAge[1]))) * 1000 : DEFAULT_TTL_MS;
      cache = { keys, expiresAt: Date.now() + ttl, fetchedAt: Date.now() };
      return keys;
    } finally {
      clearTimeout(timer);
      inflight = null;
    }
  })();
  return inflight;
}

/** Verify a Google ID token. Resolves { ok:true, profile } or { ok:false, error }. */
async function verifyIdToken(credential, clientId) {
  const expectedAud = String(clientId || '').trim();
  if (!expectedAud) return { ok: false, error: 'no_client_id' };

  const parsed = parseToken(credential);
  if (!parsed) return { ok: false, error: 'malformed_token' };
  const { header, payload, signingInput, signature } = parsed;

  if (String(header.alg) !== 'RS256') return { ok: false, error: 'bad_alg' };
  if (!header.kid) return { ok: false, error: 'no_kid' };

  let keys;
  try {
    keys = await getKeys(false);
  } catch (e) {
    return { ok: false, error: 'jwks_unavailable' };
  }
  let key = keys.get(header.kid);
  if (!key) {
    try { key = (await getKeys(true)).get(header.kid); } catch (e) { key = null; }
  }
  if (!key) return { ok: false, error: 'unknown_kid' };

  let signatureOk = false;
  try {
    signatureOk = crypto.verify('RSA-SHA256', signingInput, key, signature);
  } catch (e) {
    signatureOk = false;
  }
  if (!signatureOk) return { ok: false, error: 'bad_signature' };

  const now = Math.floor(Date.now() / 1000);
  if (!VALID_ISSUERS.includes(String(payload.iss || ''))) return { ok: false, error: 'bad_issuer' };
  if (String(payload.aud || '') !== expectedAud) return { ok: false, error: 'bad_audience' };
  if (!Number.isFinite(Number(payload.exp)) || Number(payload.exp) + CLOCK_LEEWAY_SEC < now) {
    return { ok: false, error: 'expired' };
  }
  if (Number(payload.iat) && Number(payload.iat) - CLOCK_LEEWAY_SEC > now) return { ok: false, error: 'issued_in_future' };

  const email = String(payload.email || '').trim().toLowerCase();
  const verified = payload.email_verified === true || payload.email_verified === 'true';
  if (!email) return { ok: false, error: 'no_email' };
  if (!verified) return { ok: false, error: 'email_unverified' };
  const sub = String(payload.sub || '').trim();
  if (!sub) return { ok: false, error: 'no_subject' };

  return {
    ok: true,
    profile: {
      sub,
      email,
      name: String(payload.name || '').trim().slice(0, 80),
      givenName: String(payload.given_name || '').trim().slice(0, 40),
      familyName: String(payload.family_name || '').trim().slice(0, 40),
      locale: String(payload.locale || '').slice(0, 20)
    }
  };
}

module.exports = { verifyIdToken, parseToken, reset, jwksUrl };
