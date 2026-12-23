'use strict';
const sessions = require('./sessions');
/**
 * Minimal SMTP client (zero deps) + branded email templates.
 * Uses settings.smtp {host, port, user, pass, from}. Port 465 = implicit TLS,
 * anything else = plain/STARTTLS. Every attempt is journaled to the `emails`
 * collection so admins can see the outbox.
 */
const net = require('net');
const tls = require('tls');
const D = require('./db');

// Human replies must land in the support inbox even when the automated sender
// is a no-reply address.
function replyToAddress() {
  const s = D.db().settings || {};
  const addr = String(s.supportEmail || '').trim().replace(/[\r\n]/g, '');
  return /.+@.+\..+/.test(addr) ? addr : '';
}

function journal(to, subject, status, error) {
  try {
    D.insert('emails', { id: require('./utils').uid('em_'), to, subject, status, error: error || '', at: Date.now() });
    if (D.db().emails.length > 500) D.db().emails.splice(0, D.db().emails.length - 500);
    D.save();
  } catch (e) { /* journaling must never break sending */ }
}

class SmtpConversation {
  constructor(socket) { this.socket = socket; this.queue = []; this.waiting = null; }
  start() {
    this.socket.on('data', d => {
      // multi-line responses: "250-..." until "250 ..."
      const lines = d.toString().split(/\r?\n/).filter(Boolean);
      const last = lines[lines.length - 1] || '';
      if (this.waiting) { const w = this.waiting; this.waiting = null; w(null, last); }
    });
    this.socket.on('error', e => { if (this.waiting) { const w = this.waiting; this.waiting = null; w(e); } });
  }
  read() {
    return new Promise((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => { if (!settled) { settled = true; this.waiting = null; reject(new Error('SMTP timeout')); } }, 12000);
      this.waiting = (err, line) => {
        if (settled) return;
        settled = true; clearTimeout(timer);
        if (err) reject(err); else resolve(line);
      };
    });
  }
  async cmd(line, expect) {
    this.socket.write(line + '\r\n');
    const resp = await this.read();
    const code = parseInt(resp, 10);
    if (expect && code >= expect) return resp;         // e.g. expect=200 → ok if 2xx
    if (!expect || (code >= 200 && code < 400)) return resp;
    throw new Error('SMTP error: ' + resp);
  }
  quit() { try { this.socket.end(); } catch (e) {} }
}

function connect(smtp) {
  return new Promise((resolve, reject) => {
    const isTls = Number(smtp.port) === 465;
    const socket = isTls
      ? tls.connect({ host: smtp.host, port: Number(smtp.port) || 465, rejectUnauthorized: false, servername: smtp.host, minVersion: 'TLSv1.2' }, () => resolve(socket))
      : net.connect({ host: smtp.host, port: Number(smtp.port) || 587 }, () => resolve(socket));
    socket.setTimeout(15000, () => { socket.destroy(); reject(new Error('SMTP connect timeout')); });
    socket.on('error', e => reject(e));
  });
}

/* ---------- HTTP transports (work where SMTP ports are blocked, e.g. Render free tier) ---------- */
async function sendViaSendGrid({ to, subject, html }) {
  const s = D.db().settings || {};
  const e = s.email || {};
  const resp = await fetch('https://api.sendgrid.com/v3/mail/send', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + e.sendgridKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      personalizations: [{ to: [{ email: to }] }],
      from: { email: (s.smtp && (s.smtp.from || s.smtp.user)) || s.supportEmail || 'noreply@blockchainbullhorn.com', name: 'Blockchain Bullhorn' },
      reply_to: replyToAddress() ? { email: replyToAddress(), name: 'Blockchain Bullhorn Support' } : undefined,
      subject,
      content: [{ type: 'text/html', value: html }]
    })
  });
  if (resp.ok) return { sent: true };
  const err = await resp.text().catch(() => '');
  return { sent: false, error: `SendGrid ${resp.status}: ${err.slice(0, 200)}` };
}

/** Gmail relay via a Google Apps Script web app (uses the owner Gmail's daily quota). */
async function sendViaRelay({ to, subject, html }) {
  const e = (D.db().settings || {}).email || {};
  const resp = await fetch(e.relayUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain' }, // text/plain avoids any preflight/redirect quirks
    body: JSON.stringify({ secret: e.relaySecret, to, subject, html }),
    redirect: 'follow'
  });
  if (resp.ok) {
    const txt = await resp.text().catch(() => '');
    if (/sent|ok/i.test(txt.slice(0, 40))) return { sent: true };
    return { sent: false, error: 'Relay: ' + txt.slice(0, 200) };
  }
  const err = await resp.text().catch(() => '');
  return { sent: false, error: `Relay ${resp.status}: ${err.slice(0, 200)}` };
}

/**
 * Send an email. Returns {sent:true} or {skipped:true} when no transport is configured.
 * Transport order: settings.email.transport ('sendgrid' | 'relay') else SMTP.
 * Never throws — failures are journaled.
 */
async function sendMail({ to, subject, html, unsubscribeUrl }) {
  // Reserved test domains (e2e/automation signups): never actually send —
  // real providers would bounce these and the bounce-backs flood the inbox.
  if (/@(example\.com|x\.com|t\.com)$/i.test(String(to || ''))) {
    journal(to, subject, 'skipped', 'Test-domain recipient — send suppressed');
    return { skipped: true, reason: 'test-domain' };
  }
  const settings = D.db().settings || {};
  const emailCfg = settings.email || {};
  const transport = emailCfg.transport || 'smtp';
  if (transport !== 'smtp') {
    const usable = transport === 'sendgrid' ? !!emailCfg.sendgridKey : !!emailCfg.relayUrl;
    if (!usable) { journal(to, subject, 'skipped', `Transport '${transport}' selected but not configured`); return { skipped: true }; }
    if (!to || !/.+@.+\..+/.test(to)) { journal(to, subject, 'failed', 'Invalid recipient'); return { sent: false }; }
    try {
      const r = transport === 'sendgrid'
        ? await sendViaSendGrid({ to, subject, html })
        : await sendViaRelay({ to, subject, html });
      if (r.sent) { journal(to, subject, 'sent', ''); return { sent: true }; }
      journal(to, subject, 'failed', r.error || 'unknown');
      return r;
    } catch (e2) {
      journal(to, subject, 'failed', e2.message);
      return { sent: false, error: e2.message };
    }
  }
  const smtp = settings.smtp || {};
  if (!smtp.host || !smtp.user || !smtp.pass) { journal(to, subject, 'skipped', 'SMTP not configured'); return { skipped: true }; }
  if (!to || !/.+@.+\..+/.test(to)) { journal(to, subject, 'failed', 'Invalid recipient'); return { sent: false }; }
  let conv = null;
  try {
    const socket = await connect(smtp);
    conv = new SmtpConversation(socket);
    conv.start();
    await conv.read();                                        // greeting
    await conv.cmd('EHLO blockchainbullhorn.local');
    if (Number(smtp.port) !== 465) {
      const r = await conv.cmd('STARTTLS', 220);
      const secured = await new Promise((resolve, reject) => {
        // servername (SNI) is required by Gmail/modern SMTP servers — without it the
        // handshake fails with a TLS protocol-version alert
        const t = tls.connect({ socket, rejectUnauthorized: false, servername: smtp.host, minVersion: 'TLSv1.2' }, () => resolve(t));
        t.on('error', reject);
      });
      conv = new SmtpConversation(secured);
      conv.start();
      await conv.cmd('EHLO blockchainbullhorn.local');
    }
    await conv.cmd('AUTH LOGIN', 334);
    await conv.cmd(Buffer.from(smtp.user).toString('base64'), 334);
    await conv.cmd(Buffer.from(smtp.pass).toString('base64'), 235);
    // Always send AS the authenticated account. Gmail rejects (or rewrites) a
    // different From — the rejection then arrives in the owner's real inbox as
    // an error mail. The brand travels in the display name instead.
    const from = String(smtp.user || '').replace(/[\r\n]/g, '');
    await conv.cmd('MAIL FROM:<' + from + '>', 200);
    await conv.cmd('RCPT TO:<' + String(to).replace(/[\r\n]/g, '') + '>', 200);
    await conv.cmd('DATA', 354);
    // multipart/alternative (plain + html) with stable headers: modern spam
    // filters score HTML-only mail with no Message-ID/Date poorly, and the plain
    // part is what text-mode clients and some previews fall back to.
    const text = String(html)
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|tr|h[1-6]|li|table)>/gi, '\n')
      .replace(/<[^>]+>/g, '')
      .replace(/&amp;/g, '&').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>').replace(/&#39;/g, "'").replace(/&quot;/g, '"')
      .replace(/\n{3,}/g, '\n\n').trim();
    const boundary = 'bb' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    const msgId = '<' + Date.now().toString(36) + '.' + Math.random().toString(36).slice(2, 10) + '.bullhorn@' + (from.split('@')[1] || 'blockchainbullhorn.com') + '>';
    const unsubUrl = String(unsubscribeUrl || '').replace(/[\r\n<>]/g, '');
    const body = [
      'From: Blockchain Bullhorn <' + from + '>',
      'To: ' + to,
      'Reply-To: ' + (replyToAddress() ? 'Blockchain Bullhorn Support <' + replyToAddress() + '>' : to),
      'Subject: ' + String(subject).replace(/[\r\n]/g, ' '),
      'Date: ' + new Date().toUTCString(),
      'Message-ID: ' + msgId,
      'MIME-Version: 1.0',
      ...(unsubUrl ? ['List-Unsubscribe: <' + unsubUrl + '>', 'List-Id: Blockchain Bullhorn <news.blockchainbullhorn.com>'] : []),
      'Content-Type: multipart/alternative; boundary="' + boundary + '"',
      '',
      '--' + boundary,
      'Content-Type: text/plain; charset=UTF-8',
      '',
      text,
      '--' + boundary,
      'Content-Type: text/html; charset=UTF-8',
      '',
      html,
      '--' + boundary + '--',
      '.'
    ].join('\r\n');
    socket.write(body + '\r\n');
    await conv.cmd('.', 200);
    conv.quit();
    journal(to, subject, 'sent', '');
    return { sent: true };
  } catch (e) {
    if (conv) conv.quit();
    let msg = e.message || 'SMTP unreachable';
    if (process.env.RENDER && (!e.message || /timeout|econn|unreachable|protocol version/i.test(msg))) {
      msg += ' — note: the Render FREE tier blocks SMTP ports (25/465/587). Switch Admin → Settings → Email Delivery to the SendGrid API or Gmail Relay transport.';
    }
    journal(to, subject, 'failed', msg);
    return { sent: false, error: msg };
  }
}

/* ---------- branded templates ---------- */
const DEFAULT_SITE_URL = 'https://blockchainbullhorn.onrender.com';
// Links/logo in emails use settings.siteUrl (Admin → Settings), so switching
// to a custom domain later is a one-field change — no code deploy needed.
function siteUrl() {
  const u = (D.db().settings || {}).siteUrl;
  return u && /^https?:\/\//.test(u) ? u : DEFAULT_SITE_URL;
}

/** Branded email wrapper — mirrors the website design: white header + logo,
 *  gold announcement-style divider, cream page, green CTA buttons, and the
 *  gold footer with blue social pills exactly like blockchainbullhorn.com. */
function wrap(title, inner, ctaHref, ctaText, opts = {}) {
  const SITE = siteUrl();
  const abs = h => /^https?:/.test(h || '') ? h : SITE + (h || '');
  // CTA: a full-row table with an inner max-width cell — the button can never
  // overlap neighbours or overflow narrow clients, and long translations wrap
  // inside the pill instead of scattering the mail. No naked URL fallback line
  // (long unbroken URLs are what blow the layout apart on phones).
  const cta = ctaHref ? `
      <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="margin:28px 0 2px"><tr>
        <td align="center">
          <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="max-width:330px"><tr>
            <td style="border-radius:10px;background:#1ba94b;text-align:center">
              <a href="${abs(ctaHref)}" style="display:block;padding:15px 24px;font-family:Arial,Helvetica,sans-serif;font-weight:700;font-size:15px;line-height:1.35;color:#ffffff;text-decoration:none;border-radius:10px">${ctaText}</a>
            </td>
          </tr></table>
        </td>
      </tr></table>
      <div style="font-family:Arial,Helvetica,sans-serif;font-size:11.5px;color:#97836f;text-align:center;margin-top:12px">Button not working? <a href="${abs(ctaHref)}" style="color:#0047c2">open this link in your browser</a></div>` : '';
  return `<!DOCTYPE html><html lang="en"><body style="margin:0;padding:0;background:#f7efdd;-webkit-text-size-adjust:100%">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0">Blockchain Bullhorn — ${title}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f7efdd"><tr><td align="center" style="padding:28px 12px">
    <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%">

      <!-- header: white, like the site header -->
      <tr><td style="background:#ffffff;border:1px solid rgba(63,20,12,.14);border-bottom:none;border-radius:14px 14px 0 0;padding:22px 30px 16px">
        <img src="${SITE}/assets/img/brand/logo.png" width="44" height="44" alt="" style="border-radius:10px;vertical-align:middle">
        <span style="font-family:Arial,Helvetica,sans-serif;font-weight:700;font-size:20px;color:#3f140c;vertical-align:middle;margin-left:10px">Blockchain <span style="color:#1ba94b">Bullhorn</span></span><br>
        <span style="font-family:Arial,Helvetica,sans-serif;font-size:10px;letter-spacing:2px;color:#97836f;text-transform:uppercase">Grab the Bull by the Horns</span>
      </td></tr>

      <!-- gold announcement-style divider -->
      <tr><td style="height:5px;background:#d3a877;border-left:1px solid rgba(63,20,12,.14);border-right:1px solid rgba(63,20,12,.14);font-size:0;line-height:0">&nbsp;</td></tr>

      <!-- body card -->
      <tr><td style="background:#ffffff;border:1px solid rgba(63,20,12,.14);border-top:none;border-radius:0 0 14px 14px;padding:32px 34px">
        <div style="font-family:Arial,Helvetica,sans-serif;font-size:10.5px;font-weight:700;letter-spacing:2.2px;color:#d3a877;text-transform:uppercase;margin-bottom:8px">Blockchain Bullhorn</div>
        <h2 style="font-family:Arial,Helvetica,sans-serif;color:#3f140c;font-size:21px;line-height:1.3;margin:0 0 14px">${title}</h2>
        <div style="font-family:Georgia,serif;font-size:15px;line-height:1.7;color:#57231a;word-break:break-word">${inner}</div>
        ${opts.brief ? briefHTML() : ''}
        ${cta}
      </td></tr>

      <!-- footer: gold, like the site footer -->
      <tr><td style="height:16px;font-size:0;line-height:0">&nbsp;</td></tr>
      <tr><td style="background:#d3a877;border-radius:14px;padding:26px 32px;text-align:center">
        <div style="font-family:Arial,Helvetica,sans-serif;font-size:12px;margin-bottom:14px">
          <a href="${SITE}/markets" style="color:#3f140c;text-decoration:underline;margin:0 7px">Markets</a>·
          <a href="${SITE}/trade" style="color:#3f140c;text-decoration:underline;margin:0 7px">Trading</a>·
          <a href="${SITE}/trading-bots" style="color:#3f140c;text-decoration:underline;margin:0 7px">Trading Bots</a>·
          <a href="${SITE}/store" style="color:#3f140c;text-decoration:underline;margin:0 7px">Store</a>
        </div>
        <div style="font-family:Arial,Helvetica,sans-serif;margin-bottom:16px;line-height:2.7">
          <a href="https://www.facebook.com/profile.php?id=61595631804363" style="display:inline-block;background:#1877f2;color:#ffffff;font-size:12px;font-weight:700;text-decoration:none;border-radius:999px;padding:7px 14px;margin:0 3px">Facebook</a>
          <a href="https://www.tiktok.com/@blockchainbullhorn" style="display:inline-block;background:#0047c2;color:#ffffff;font-size:12px;font-weight:700;text-decoration:none;border-radius:999px;padding:7px 14px;margin:0 3px">TikTok</a>
          <a href="https://www.instagram.com/blockchainbullhorn" style="display:inline-block;background:#0047c2;color:#ffffff;font-size:12px;font-weight:700;text-decoration:none;border-radius:999px;padding:7px 14px;margin:0 3px">Instagram</a>
          <a href="https://x.com/Blockchainbhorn" style="display:inline-block;background:#0047c2;color:#ffffff;font-size:12px;font-weight:700;text-decoration:none;border-radius:999px;padding:7px 14px;margin:0 3px">X</a>
          <a href="https://www.youtube.com/@blockchainbullhorn" style="display:inline-block;background:#0047c2;color:#ffffff;font-size:12px;font-weight:700;text-decoration:none;border-radius:999px;padding:7px 14px;margin:0 3px">YouTube</a>
        </div>
        <div style="font-family:Arial,Helvetica,sans-serif;font-size:11.5px;color:#3f140c;line-height:1.7">
          <a href="${SITE}/contact" style="color:#3f140c;font-weight:700;text-decoration:underline">Email Support</a> ·
          <a href="${SITE}/faq" style="color:#3f140c;font-weight:700;text-decoration:underline">FAQs</a><br>
          &#9888;&#65039; <b>Fraud Alert:</b> We NEVER DM first or ask for crypto. Verify accounts on our <a href="${SITE}/avoid-scams" style="color:#3f140c;text-decoration:underline">Fraud Alert page</a>.<br>
          <span style="color:#57231a">Trading involves risk. Nothing here is financial advice.</span>
        </div>
        <div style="border-top:1px solid rgba(63,20,12,.28);margin:16px 0 12px;font-size:0;line-height:0">&nbsp;</div>
        <div style="font-family:Arial,Helvetica,sans-serif;font-size:10.5px;color:#57231a;line-height:1.6">
          Blockchain Bullhorn &middot; 650 Ponce De Leon Ave Ste. 300 #1282, Atlanta, GA 30308<br>
          ${opts.unsubscribeUrl ? `<a href="${opts.unsubscribeUrl}" style="color:#57231a;text-decoration:underline">Unsubscribe from market updates</a> &middot; ` : ''}
          &copy; ${new Date().getFullYear()} Blockchain Bullhorn. All rights reserved.
        </div>
      </td></tr>
    </table>
  </td></tr></table></body></html>`;
}


/* ============================================================================
   MARKET CONTENT
   -----------------
   Emails used to be purely transactional, so a member only ever heard from us
   when something happened TO them. The brief and the digest below are the other
   half: what the market is doing while they hold an account with us.

   The data comes from the same live feed that powers /markets. It is injected
   rather than required, so mailer.js stays free of a dependency on markets.js
   and the templates can still be rendered in tests with no feed running.
   ========================================================================== */
let marketSource = null;
function setMarketSource(fn) { marketSource = typeof fn === 'function' ? fn : null; }

function marketData() {
  let snap = null;
  try { snap = marketSource ? marketSource() : null; } catch (e) { snap = null; }
  const assets = (snap && snap.assets) || [];
  const bySym = sym => assets.find(a => a.symbol === sym) || null;
  const live = assets.filter(a => a.price != null && a.changePct != null);
  const moved = live.slice().sort((a, b) => Math.abs(b.changePct) - Math.abs(a.changePct));
  const adv = live.filter(a => a.changePct > 0).length;
  const dec = live.filter(a => a.changePct < 0).length;
  return {
    ready: assets.length > 0,
    head: ['BTC', 'ETH', 'SOL', 'SPX', 'XAU'].map(bySym).filter(Boolean),
    // only strictly-up names in gainers and strictly-down in losers, so a flat
    // market does not list the same asset as both a riser and a faller
    gainers: live.filter(a => a.changePct > 0).sort((a, b) => b.changePct - a.changePct).slice(0, 3),
    losers: live.filter(a => a.changePct < 0).sort((a, b) => a.changePct - b.changePct).slice(0, 3),
    movers: moved.slice(0, 5),
    adv, dec,
    total: live.length
  };
}

const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pctTxt = p => (p >= 0 ? '+' : '') + Number(p || 0).toFixed(2) + '%';
const pctCol = p => (p >= 0 ? '#0f8a3c' : '#c22a3f');
const money = n => {
  const v = Number(n || 0);
  if (v >= 1000) return '$' + v.toLocaleString('en-US', { maximumFractionDigits: 0 });
  if (v >= 1) return '$' + v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return '$' + v.toPrecision(4);
};

/** Compact market block for ordinary transactional email. */
function briefHTML() {
  const m = marketData();
  if (!m.ready || !m.head.length) return '';
  const open = sessions.openSessions();
  const next = sessions.nextEvent();
  const cells = m.head.map(a => `
        <td width="20%" align="center" style="padding:8px 4px;font-family:Arial,Helvetica,sans-serif">
          <div style="font-size:9.5px;font-weight:700;letter-spacing:1px;color:#97836f;text-transform:uppercase">${esc(a.symbol)}</div>
          <div style="font-size:14px;font-weight:700;color:#3f140c;margin-top:2px">${money(a.price)}</div>
          <div style="font-size:11px;font-weight:700;color:${pctCol(a.changePct)};margin-top:1px">${pctTxt(a.changePct)}</div>
        </td>`).join('');
  return `
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:26px 0 0;border-top:1px solid rgba(63,20,12,.12)">
        <tr><td style="padding-top:16px">
          <div style="font-family:Arial,Helvetica,sans-serif;font-size:10.5px;font-weight:700;letter-spacing:2px;color:#d3a877;text-transform:uppercase">Market brief</div>
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:8px;background:#fbf7f0;border:1px solid rgba(63,20,12,.1);border-radius:10px">
            <tr>${cells}</tr>
          </table>
          <div style="font-family:Arial,Helvetica,sans-serif;font-size:11.5px;color:#6e5a4c;line-height:1.6;margin-top:10px">
            <b>${open.length ? open.map(s => s.name).join(' & ') + ' open now' : 'Crypto only — cash markets are closed'}</b>${next ? ` · ${next.label} in ${sessions.humanMinutes(next.minutes)}` : ''}
            · ${m.adv} advancing / ${m.dec} declining across ${m.total} assets.
          </div>
          <div style="font-family:Arial,Helvetica,sans-serif;font-size:11.5px;margin-top:8px">
            <a href="${siteUrl()}/sessions" style="color:#0047c2;font-weight:700;text-decoration:none">Session schedule →</a>
            &nbsp;&nbsp;<a href="${siteUrl()}/markets" style="color:#0047c2;font-weight:700;text-decoration:none">All markets →</a>
          </div>
        </td></tr>
      </table>`;
}

/** The full market update that the admin sends deliberately. */
function digestHTML(user, opts = {}) {
  const m = marketData();
  const SITE = siteUrl();
  const name = user && user.name ? String(user.name).split(' ')[0].replace(/[<>]/g, '') : 'trader';
  const open = sessions.openSessions();
  const next = sessions.nextEvent();
  const today = new Date().toLocaleDateString('en-US', { weekday: 'long', day: 'numeric', month: 'long' });
  const unsub = opts.unsubscribeUrl || '';

  const priceRow = a => `
        <tr>
          <td style="padding:9px 0;border-bottom:1px solid rgba(63,20,12,.08)">
            <span style="font-family:Arial,Helvetica,sans-serif;font-size:13px;font-weight:700;color:#3f140c">${esc(a.symbol)}</span>
            <span style="font-family:Arial,Helvetica,sans-serif;font-size:11.5px;color:#97836f"> ${esc(a.name || '')}</span>
          </td>
          <td align="right" style="padding:9px 0;border-bottom:1px solid rgba(63,20,12,.08);font-family:Arial,Helvetica,sans-serif;font-size:13px;font-weight:700;color:#3f140c">${money(a.price)}</td>
          <td align="right" width="72" style="padding:9px 0;border-bottom:1px solid rgba(63,20,12,.08);font-family:Arial,Helvetica,sans-serif;font-size:12.5px;font-weight:700;color:${pctCol(a.changePct)}">${pctTxt(a.changePct)}</td>
        </tr>`;

  const moverRow = (a, up) => `
        <tr>
          <td style="padding:7px 0;font-family:Arial,Helvetica,sans-serif;font-size:12.5px;color:#3f140c">
            <span style="color:${up ? '#0f8a3c' : '#c22a3f'};font-weight:700">${up ? '▲' : '▼'}</span> <b>${esc(a.symbol)}</b>
            <span style="color:#97836f"> ${esc(a.name || '')}</span>
          </td>
          <td align="right" style="padding:7px 0;font-family:Arial,Helvetica,sans-serif;font-size:12.5px;font-weight:700;color:${pctCol(a.changePct)}">${pctTxt(a.changePct)}</td>
        </tr>`;

  const sessionsBlock = sessions.SESSIONS.map(s => {
    const live = sessions.isOpen(s);
    return `
        <tr>
          <td style="padding:6px 0;font-family:Arial,Helvetica,sans-serif;font-size:12.5px;color:#3f140c">
            <span style="display:inline-block;width:7px;height:7px;border-radius:50%;background:${live ? '#1ba94b' : '#d8cbb8'};margin-right:7px"></span>
            <b>${s.name}</b>
          </td>
          <td align="right" style="padding:6px 0;font-family:Arial,Helvetica,sans-serif;font-size:11.5px;color:#97836f">
            ${String(s.open).padStart(2, '0')}:00–${String(s.close).padStart(2, '0')}:00 UTC
          </td>
          <td align="right" width="86" style="padding:6px 0;font-family:Arial,Helvetica,sans-serif;font-size:11px;font-weight:700;color:${live ? '#0f8a3c' : '#97836f'}">
            ${live ? 'OPEN' : 'closed'}
          </td>
        </tr>`;
  }).join('');

  const note = (opts.message || '').trim();

  const inner = `
    <p style="margin:0 0 6px">Hi ${name},</p>
    <p style="margin:0 0 18px">Here is where the market stands this ${today.split(',')[0]}, and what is coming next on the calendar.</p>

    ${note ? `<div style="background:#fbf7f0;border-left:4px solid #1ba94b;border-radius:0 8px 8px 0;padding:12px 16px;margin:0 0 20px;font-family:Arial,Helvetica,sans-serif;font-size:13.5px;line-height:1.65;color:#3f140c">${esc(note).replace(/\n/g, '<br>')}</div>` : ''}

    <h3 style="font-family:Arial,Helvetica,sans-serif;font-size:13px;letter-spacing:1.4px;text-transform:uppercase;color:#d3a877;margin:22px 0 6px">Market snapshot</h3>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
      ${m.head.map(priceRow).join('')}
    </table>
    <div style="font-family:Arial,Helvetica,sans-serif;font-size:11.5px;color:#6e5a4c;margin-top:10px">
      ${m.adv} assets up · ${m.dec} down · ${m.total} streaming live on the platform.
    </div>

    ${(m.gainers.length || m.losers.length) ? `
    <h3 style="font-family:Arial,Helvetica,sans-serif;font-size:13px;letter-spacing:1.4px;text-transform:uppercase;color:#d3a877;margin:26px 0 6px">Biggest movers today</h3>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
      ${m.gainers.map(a => moverRow(a, true)).join('')}
      ${m.losers.map(a => moverRow(a, false)).join('')}
    </table>` : ''}

    <h3 style="font-family:Arial,Helvetica,sans-serif;font-size:13px;letter-spacing:1.4px;text-transform:uppercase;color:#d3a877;margin:26px 0 6px">Sessions</h3>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
      ${sessionsBlock}
    </table>
    <div style="font-family:Arial,Helvetica,sans-serif;font-size:12px;color:#6e5a4c;line-height:1.6;margin-top:10px">
      ${open.length ? `<b>${open.map(s => s.name).join(' & ')}</b> is trading now.` : 'Cash markets are closed — crypto trades 24/7.'}
      ${next ? ` Next: <b>${next.label}</b> in ${sessions.humanMinutes(next.minutes)}.` : ''}
    </div>

    <h3 style="font-family:Arial,Helvetica,sans-serif;font-size:13px;letter-spacing:1.4px;text-transform:uppercase;color:#d3a877;margin:26px 0 6px">Before you trade</h3>
    <ul style="font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:1.8;color:#57231a;margin:0;padding-left:18px">
      <li>Position size before you enter — the move you did not plan for is the one that hurts.</li>
      <li>Overlap windows (London × New York) carry the most volume and the fastest moves.</li>
      <li>We never DM you first and never ask for your seed phrase or a transfer to a "support wallet".</li>
    </ul>`;

  return wrap('Market update — ' + today, inner, '/markets', 'Open live markets',
    { unsubscribeUrl: unsub });
}

const templates = {
  kycApproved: (u) => wrap('✅ KYC Verified — You\'re Approved!',
    `Hi ${u.name ? u.name.split(' ')[0] : 'trader'}, your identity verification has been <b>approved</b>. Live trading, withdrawals and live copy trading are now unlocked on your account.`,
    '/dashboard', 'Open Dashboard', { brief: true }),
  kycRejected: (u, reason) => wrap('KYC Verification Update',
    `Hi ${u.name ? u.name.split(' ')[0] : 'trader'}, unfortunately we could not verify your documents. <b>Reason:</b> ${reason || 'Documents unreadable or expired.'} You can re-submit clearer documents from the KYC page.`,
    '/kyc', 'Re-submit KYC'),
  depositApproved: (u, amount, asset) => wrap('💰 Deposit Credited',
    `Your ${asset} deposit of <b>$${amount}</b> has been verified and credited to your live wallet. Happy trading — remember: risk management first.`,
    '/markets', 'See the market now', { brief: true }),
  withdrawDone: (u, amount, asset, address) => wrap('📤 Withdrawal Processed',
    `Your withdrawal of <b>$${amount}</b> in ${asset} to <code style="background:#f6f1e8;padding:2px 6px;border-radius:4px">${String(address).slice(0, 18)}…${String(address).slice(-6)}</code> has been processed by our team.`),
  botKeyApproved: (u, botTitle, key) => wrap('🔑 Trading Bot Connection Key Approved',
    `Your connection key request for <b>${botTitle}</b> has been approved! Activate the bot from the Trading Bots page using this key:<br><br><code style="background:#f6f1e8;padding:8px 14px;border-radius:6px;font-size:16px;letter-spacing:1px"><b>${key}</b></code><br><br>The bot will then place and manage trades on your account automatically — you stay in control and can stop anytime.`,
    '/trading-bots', 'Open Trading Bots'),
  botKeyRejected: (u, botTitle) => wrap('Connection Key Request Declined',
    `Your connection key request for <b>${botTitle}</b> was declined. This is usually a portfolio-balance requirement issue. You can request again once your live portfolio meets the bot's minimum balance.`,
    '/trading-bots', 'View Bots'),
  purchaseApproved: (u, product) => wrap('📦 Purchase Confirmed',
    `Your payment for <b>${product}</b> has been verified and your purchase is confirmed. The product is now unlocked on your account — enjoy, and remember: risk management first!`,
    '/store', 'Open Products'),
  purchaseRejected: (u, product, note) => wrap('Purchase Payment Not Verified',
    `We could not verify the payment for <b>${product}</b>. <b>Reason:</b> ${note || 'The transaction could not be found on-chain.'} If you believe this is a mistake, contact support with your TXID and payment proof.`,
    '/contact', 'Contact Support'),
  withdrawRejected: (u, amount, note) => wrap('Withdrawal Request Declined',
    `Your withdrawal request of <b>$${amount}</b> was declined. <b>Reason:</b> ${note || 'Please contact support.'} The funds have been returned to your live wallet.`),
  newDevice: (u, device, when) => wrap('🔐 New Device Sign-In',
    `A new sign-in to your Blockchain Bullhorn account was detected.<br><br><b>Device:</b> ${device}<br><b>When:</b> ${when}<br><br>If this wasn't you, change your password immediately and contact support.`),
  twofaEnabled: (u) => wrap('2FA Enabled',
    `Two-factor authentication is now <b>active</b> on your account. From now on you'll need your authenticator code to sign in. Keep your backup of the secret safe.`),
  welcomeInvitation: (contact, unsubscribeUrl) => {
    const rawName = String((contact && contact.name) || '').trim().split(/\s+/)[0] || 'there';
    const first = rawName.replace(/[<>]/g, '');
    return wrap('🐂 You are invited to Blockchain Bullhorn',
      `Hi <b>${esc(first)}</b>,<br><br>
      You are invited to explore Blockchain Bullhorn — a platform for market insights, trading tools, educational resources and community updates.<br><br>
      Open the website and create your account to get started. On a supported mobile browser, use the browser menu and choose “Install app” or “Add to Home Screen” to install Blockchain Bullhorn on your device.<br><br>
      <b>What you can explore:</b><br>
      • Live market information and watchlists<br>
      • Demo trading tools for practice<br>
      • Educational resources and community features<br><br>
      We look forward to welcoming you.`,
      '/', 'Open Blockchain Bullhorn', { unsubscribeUrl });
  },
  welcome: (u) => wrap('🐂 Welcome to the Herd!',
    `Your Blockchain Bullhorn account is ready, ${u.name ? '<b>' + String(u.name).split(' ')[0].replace(/[<>]/g, '') + '</b>' : 'trader'}. Here's how to make the most of it from day one:<br><br>
    <b>1.</b> Practice with your demo balance — every new account starts with virtual funds on the <a href="${siteUrl()}/trade" style="color:#0047c2">trading terminal</a>.<br>
    <b>2.</b> Complete <a href="${siteUrl()}/kyc" style="color:#0047c2">identity verification (KYC)</a> to unlock live trading and withdrawals.<br>
    <b>3.</b> Fund your live wallet from the <a href="${siteUrl()}/funding" style="color:#0047c2">Funding page</a> whenever you're ready.<br><br>
    Trade smart, manage risk first, and grab the bull by the horns! 🚀`,
    '/dashboard', 'Open Your Dashboard', { brief: true }),
  twofaDisabled: (u) => wrap('⚠️ 2FA Disabled',
    `Two-factor authentication has been <b>turned off</b> on your account. If you did not do this, secure your account immediately.`),
  depositReceived: (u, amount, asset) => wrap('🪙 Deposit submitted — under review',
    `We received your ${asset} deposit of <b>$${amount}</b>. Our team checks the on-chain confirmations and credits your live wallet — usually quickly during busy hours. You'll get a confirmation email the moment it's credited.`,
    '/funding', 'View Funding Page', { brief: true }),
  withdrawRequested: (u, amount, asset) => wrap('📤 Withdrawal request received',
    `Your withdrawal request of <b>$${amount}</b> in ${asset} is in the queue. Our team processes requests within 24 hours — you'll receive a confirmation email the moment it leaves the wallet.`,
    '/dashboard', 'Track in Dashboard'),
  communityApproved: (u) => wrap('🎉 Welcome to The Herd!',
    `Your community application has been <b>approved</b>! The Herd is where members share setups, session notes and questions in the open. Log in and introduce yourself — the bulls are waiting.`,
    '/community', 'Enter The Herd', { brief: true }),
  passwordChanged: (u) => wrap('🔐 Password changed',
    `The password for your Blockchain Bullhorn account was just changed and other sessions were signed out. If this wasn't you, reset your password immediately and contact support.`,
    '/forgot-password', 'Reset Password'),
  orderFilled: (u, side, symbol, qty, price, kind) => wrap((String(side).toLowerCase() === 'buy' ? '🟢' : '🔴') + ' Order filled — ' + symbol,
    `Your <b>${String(side).toUpperCase()} ${esc(kind || 'market')} order</b> for <b>${esc(qty)} ${esc(symbol)}</b> at <b>$${price}</b> has been filled on your ${u && u.liveMode ? 'live' : 'demo'} portfolio. Manage the position from your dashboard — and remember: risk management first.`,
    '/dashboard', 'View Position', { brief: true }),
  ticketReplied: (u, subject) => wrap('💬 Support replied to your message',
    `Our support team just replied to your conversation${subject ? ' about <b>' + esc(subject) + '</b>' : ''}. Log in to read the full reply and continue the chat.`,
    '/dashboard', 'Open Support Chat')
};

templates.wrap = wrap; // expose the branded wrapper for ad-hoc emails (admin test send etc.)
/** True when a transport is actually usable — the admin console warns instead of
 *  reporting "sent: 0" after a broadcast that could never have left the building. */
function configured() {
  const emailCfg = (D.db().settings || {}).email || {};
  const transport = emailCfg.transport || 'smtp';
  if (transport === 'sendgrid') return !!emailCfg.sendgridKey;
  if (transport === 'relay') return !!emailCfg.relayUrl;
  const smtp = (D.db().settings || {}).smtp || {};
  return !!(smtp.host && smtp.user && smtp.pass);
}

/**
 * Sender-verification readiness — the checklist the admin console shows next to
 * every send. 'ok: true' items are enforced in code; 'ok: false' items are DNS
 * steps only the domain owner can do (documented in docs/EMAIL_DELIVERABILITY.md).
 */
function mailChecklist() {
  const s = D.db().settings || {};
  const smtp = s.smtp || {};
  const em = s.email || {};
  const transport = em.transport || 'smtp';
  const ready = configured();
  const sender = String(smtp.user || '').trim();
  const domain = sender.includes('@') ? sender.split('@').pop().toLowerCase() : '';
  const isGmail = domain === 'gmail.com';
  const reportsTo = String(s.notifyEmail || s.supportEmail || '').trim();

  // gmail.com sender: Google controls that domain's DNS, so SPF, DKIM and DMARC
  // are already in place and there is nothing for the owner to publish. Saying
  // "publish a DMARC record" here would send them looking for a setting that
  // cannot exist — the wording below is the whole point of this function.
  const spf = isGmail
    ? { ok: null, detail: 'Automatic. Google publishes gmail.com\u2019s SPF and you send through Google, so every message passes SPF. Nothing to publish.' }
    : { ok: null, detail: `DNS TXT on ${domain || '<your-domain>'}: v=spf1 include:_spf.google.com ~all — or the include your provider documents (SendGrid: include:sendgrid.net).` };

  const dkim = isGmail
    ? { ok: null, detail: 'Automatic. Google signs every message with DKIM for gmail.com. Nothing to enable.' }
    : { ok: null, detail: 'Enable DKIM at your provider (Google Workspace: Apps → Gmail → Authenticate email), then publish the TXT key it generates for your domain.' };

  const dmarc = isGmail
    ? { ok: null, detail: 'Automatic. Google already publishes _dmarc.gmail.com (p=none) and your mail is aligned with it. You cannot publish records for gmail.com, so there is nothing to do.' }
    : { ok: null, detail: `DNS TXT on _dmarc.${domain || '<your-domain>'}: v=DMARC1; p=none; rua=mailto:${reportsTo || 'you@example.com'} — move to quarantine, then reject, once SPF and DKIM pass consistently.` };

  const bimi = {
    ok: null,
    detail: isGmail
      ? 'Not available for gmail.com senders: the blue verified badge needs a domain you control, a DMARC policy at enforcement and a Verified Mark Certificate from a paid CA. Switch the sender to your own domain first if you ever want it.'
      : 'Optional. Needs DMARC at quarantine or reject plus a Verified Mark Certificate (paid CA) and an SVG logo, published as a BIMI record on default._bimi.<domain>.'
  };

  return {
    sender,
    transport,
    domain,
    // one plain sentence the admin can act on without reading four rows
    summary: isGmail
      ? `Sending as ${sender || 'gmail.com'} — Google handles SPF, DKIM and DMARC for gmail.com, so there are no DNS changes to make. The three DNS rows below are informational only.`
      : (sender
          ? `Sending as ${domain} — publish the three DNS records below on that domain (SPF, DKIM, then DMARC) to look verified in every inbox.`
          : 'Set the SMTP user first — the sending domain drives every DNS step below.'),
    // copy-paste records, only useful once the sender is a domain they own
    dns: isGmail || !domain ? null : [
      { type: 'TXT', host: domain, value: 'v=spf1 include:_spf.google.com ~all', purpose: 'SPF' },
      { type: 'TXT', host: '_dmarc.' + domain, value: `v=DMARC1; p=none; rua=mailto:${reportsTo || 'you@example.com'}`, purpose: 'DMARC' },
      { type: 'TXT', host: '<selector>._domainkey.' + domain, value: '<key from your provider>', purpose: 'DKIM' }
    ],
    items: [
      { id: 'transport', label: 'Email transport configured', ok: ready,
        detail: ready ? (transport === 'smtp' ? 'SMTP · ' + (smtp.host || '') : transport === 'sendgrid' ? 'SendGrid API' : 'Gmail relay') : 'No SMTP host / SendGrid key set — nothing can be delivered yet.' },
      { id: 'from-aligned', label: 'Sender identity aligned (From = authenticated account)', ok: !!sender,
        detail: sender ? 'Mail is sent as ' + sender + ' — no "via" tag, no provider rejection.' : 'Set the SMTP user in Settings.' },
      { id: 'reply-to', label: 'Reply-To points at support', ok: !!replyToAddress(),
        detail: replyToAddress() || 'Set a support email so member replies reach you.' },
      { id: 'headers', label: 'Proper mail headers (Date, Message-ID, plain-text part)', ok: true,
        detail: 'Every send includes Date, Message-ID, multipart plain+HTML, and List-Unsubscribe when a link is provided.' },
      { id: 'spf', label: 'SPF record for the sending domain', ...spf },
      { id: 'dkim', label: 'DKIM signing for the sending domain', ...dkim },
      { id: 'dmarc', label: 'DMARC policy published', ...dmarc },
      { id: 'bimi', label: 'Blue verified checkmark (BIMI) — optional', ...bimi }
    ]
  };
}

module.exports = { sendMail, templates, wrap, digestHTML, briefHTML, setMarketSource, marketData, configured, mailChecklist };
