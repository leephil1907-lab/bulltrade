# Telegram Mini App

The Telegram Mini App is served by the existing Blockchain Bullhorn Node server at
`/telegram`. It uses the existing JSON database, market feed, wallet read models,
trading engine, price-alert routes, education pages and Telegram bot configuration.
It does not create a second trading account or ledger.

## Identity and account linking

1. Open the Mini App from the configured Telegram bot.
2. If the Telegram account has not been linked, sign in with the existing website
   email/password in the Mini App.
3. If the account uses TOTP, enter the authenticator code.
4. The server validates the raw Telegram `initData` HMAC and its `auth_date`,
   then stores the Telegram numeric user ID on the signed-in account.
5. Future launches authenticate against the verified Telegram ID and create a
   normal revocable Blockchain Bullhorn session.

The browser's `initDataUnsafe` object is never used for authentication. The raw
`initData` string is sent to the server and verified using the bot token held in
`settings.telegram.token`. A Telegram ID can be linked to only one platform
account. The account-link endpoint requires an existing authenticated website
session as well as valid Telegram initData.

## Launch configuration

The Telegram bot token must already be configured under Admin → Telegram. After
the Mini App release is deployed, save/reconnect the bot token once in that page.
The configuration flow will set:

- Webhook: `/api/telegram/webhook`
- Menu button: `Open Bullhorn` → `https://blockchainbullhorn.onrender.com/telegram`
- Bot commands: `/start`, `/app`, `/markets`, `/brief`, `/price`, `/status`, `/help`

The Mini App is also available from the `/app` bot command and the `/start`
welcome button.

## Existing backend endpoints used

- `POST /api/telegram/miniapp/auth` — authenticate a previously linked Telegram ID.
- `POST /api/telegram/miniapp/link` — link the verified Telegram ID to a signed-in account.
- `POST /api/telegram/miniapp/unlink` — unlink the current Telegram identity.
- `GET /api/telegram/miniapp/overview` — account, equity, positions, orders and recent trades.
- `GET /api/markets` — existing live market snapshot.
- `GET /api/trading/state?mode=demo|live` — existing trading book.
- `POST /api/trading/order` — existing trading execution and validation.
- `GET|POST /api/alerts` and `POST /api/alerts/delete` — existing price alerts.

The Mini App defaults to demo trading. Live trading remains subject to the existing
KYC and platform trading controls. No exchange or blockchain private keys are
collected by the Mini App. Triggered price alerts are sent to the linked member's
Telegram account.

## Deployment checklist

1. Merge the feature branch into `main`; Render is configured to auto-deploy from
   the repository's production branch.
2. Wait for the Render deploy and verify `/healthz`.
3. Open `https://blockchainbullhorn.onrender.com/telegram` from Telegram, not a
   regular browser, so Telegram supplies signed initData.
4. In Admin → Telegram, save/reconnect the existing bot token once to register
   the Mini App menu button and commands.
5. Test account linking with a non-admin test account, then verify dashboard
   balances, market data, demo orders, positions and alerts.
6. Verify that a Telegram ID cannot be linked to a second platform account and
   that expired/tampered initData is rejected.

## Notes

The Mini App currently provides the account dashboard, market browsing, demo/live
book viewing, quick market orders, price alerts, compounding projections and
links into the existing Academy and community pages. The compounding calculator
is a planning tool; it does not promise or execute compounding returns.

## Main-site Telegram shell (adapter)

The bot's compact app is `/telegram`, but the full marketing/trading site is also
Telegram-aware. `public/assets/js/telegram-adapter.js` is injected into every
HTML response by the server (same transform as `premium.css`) and exits
immediately on the ordinary website — outside Telegram it changes nothing.
Inside Telegram it provides:

- **Detection** — Telegram launch parameters in the URL (`tgWebAppData`,
  `tgWebAppStartParam`, …), the `Telegram` user agent, and a `sessionStorage`
  flag so the shell survives in-app navigations. The official
  `telegram-web-app.js` SDK is loaded only for Telegram sessions.
- **Chrome control** — `ready()`, `expand()`, `disableVerticalSwipes()`, and the
  **BackButton** (hidden on `/`, `history.back()` / `close()` elsewhere).
- **Brand theme** — the site identity (cream `#f8f1e0`, espresso `#3f140c`,
  bull green `#1ba94b`, gold `#d3a877`) is applied to `setHeaderColor` /
  `setBackgroundColor` and the `--tg-*` CSS variables. The palette is
  deliberately **brand-locked** and does not follow Telegram's dark themes —
  the same treatment as the `/telegram` app.
- **Safe areas** — `safeAreaInset` + `contentSafeAreaInset` (Bot API 8.0) are
  mapped to `--tg-safe-t/r/b/l` for the sticky ticker, bottom nav and the CMF
  projection bar.
- **Bottom navigation** — 5 tabs (Home / Markets / Trade / CMF / Account) with
  active state, injected only inside Telegram (`telegram.css`).
- **Deep links** — `https://t.me/BBullhornBot/app?startapp=<key>` (or
  `?tgWebAppStartParam=<key>`) routes to a fixed whitelist of site paths:
  `markets → /markets`, `trade/terminal → /trade`, `cmf → /cmf-engine`,
  `bots → /trading-bots`, `dashboard/account/portfolio → /dashboard`,
  `store → /store`, `signup → /signup`, `community → /community`,
  `mentorship → /mentorship`, `academy/learn → /academy`,
  `sessions → /sessions`, `funding → /funding`. Unknown keys are ignored —
  `start_param` is untrusted input and can never steer to arbitrary URLs.
  The router also runs on `/telegram`, so a deep link lands on the full page
  while the menu button (no `startapp`) still opens the compact app.

Telegram-only polish lives in `public/assets/css/telegram.css` (never fetched on
the open web): hidden site header/chat launcher/install banner, sticky ticker,
compact paddings, the dashboard quick-actions row (Trade / CMF / Bots / Learn)
and the CMF engine's two-panel layout with a sticky projection summary above the
bottom nav.

## CMF engine refinements (main site)

The interactive engine on `/cmf-engine` supports, per the planning spec:

- **Per-trade result override** — `Auto / Win / Loss` per trade for scenario
  planning (`forceResult` in the exported plan JSON).
- **Drawdown path tracking** — `dd = (peak − equity) ÷ peak` on the projected
  equity curve, reported as **Max drawdown reached** next to the limit.
- **Hard stop** — when the path drawdown breaches the Max Drawdown limit the
  sequence stops at that trade; later trades are marked *not taken* and excluded
  from every total.
- **Full per-trade outputs** — `riskAmount`, `positionSize`, `notionalValue`,
  `potentialProfit`, `rrRatio`, `capitalBefore`, `capitalAfter`, `result`,
  `outcome` (Export JSON mirrors the plan data model and is the future payload
  for account-level plan storage).

Account-level plan persistence (server-side `user.cmfPlans`, Dashboard plan
cards with live P&L vs projection, pause/adjust/close lifecycle) is the next
roadmap phase; the export payload above is designed to be its request body.
