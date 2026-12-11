# Email deliverability & sender verification checklist

The admin console (Settings → Email Delivery) shows a live version of this
checklist. Items marked **(code)** are enforced by the platform itself; items
marked **(DNS)** can only be done by whoever controls the sending domain.

## What the platform already enforces (code)

| Item | What it means |
| --- | --- |
| Transport configured | SMTP / SendGrid / Gmail Relay selected and usable. |
| Sender identity aligned | Mail is sent **as the authenticated account** (the SMTP username). Gmail rejects or rewrites any other From — and the rejection used to arrive in the owner's real inbox as an error mail. |
| Reply-To → support | Member replies land in the support mailbox. |
| Proper headers | Every message carries `Date`, `Message-ID`, a plain-text alternative part, and `List-Unsubscribe` when the mail has an unsubscribe link. |
| Branded template | Table-based layout: single full-width CTA that can never overlap or overflow, no naked URLs in the body. |

## What makes inboxes show the mail as "verified" (DNS)

For a `@gmail.com` sender (like `blockchainbullhornfaqs@gmail.com`), Google
publishes SPF **and DMARC** for `gmail.com` and signs every message with DKIM
automatically — Gmail/Outlook/Yahoo show the mail as authenticated with no
"via" tag, and there is **no DNS record to publish**, because `gmail.com` is not
a domain you control. The three rows below are informational in that case; the
admin checklist says so explicitly and hides the copy-paste block.

Everything below is only needed if you send **from your own domain**
(e.g. `support@blockchainbullhorn.com`):

1. **SPF** — on the domain, a TXT record:
   `v=spf1 include:_spf.google.com ~all`
2. **DKIM** — enable DKIM in Google Workspace (Admin console → Apps → Google
   Workspace → Gmail → Authenticate email), then publish the TXT key Google
   gives you.
3. **DMARC** — on `_dmarc.<domain>`, a TXT record:
   `v=DMARC1; p=none; rua=mailto:<your address>` (`p=none` only because you are
   still proving alignment; it reports but does not enforce).
   Once SPF+DKIM pass consistently, tighten to `p=quarantine`, then `p=reject`.
4. **BIMI / blue checkmark (optional)** — Gmail's blue verified badge requires
   DMARC at enforcement **plus** a Verified Mark Certificate (VMC) from a paid
   certificate authority (~$1,000+/yr) and an SVG logo. `@gmail.com` senders can
   never display it; switch the sender to your own domain only once you hold a
   VMC.

## Operational notes

- Owner notifications go to **blockchainbullhornfaqs@gmail.com**
  (`settings.notifyEmail`). The old `admin@`/`noreply@blockchainbullhorn.com`
  addresses bounced, and every bounce came back as an error mail in the real
  inbox.
- Test recipients on `@example.com` / `x.com` / `t.com` are suppressed so
  automation never floods the mailbox with bounces.
- The send journal (Settings → Email Delivery → sent/failed counts) records
  every attempt with its SMTP response — check it first when someone says "no
  mail arrived".
- Render's free tier blocks SMTP ports 25/465/587: use the SendGrid API or the
  Gmail Relay (Apps Script) transport there.
