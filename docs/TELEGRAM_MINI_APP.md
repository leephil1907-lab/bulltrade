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
