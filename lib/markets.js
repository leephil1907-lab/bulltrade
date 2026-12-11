'use strict';
/**
 * Live market data engine for Blockchain Bullhorn.
 * - Crypto  : CoinGecko public API (prices, 24h change, 7d sparkline, market caps, history)
 * - Stocks / Commodities (RWA) / Indices : Yahoo Finance (spark + chart candles)
 * Refreshes every 45s; caches to disk so restarts serve instantly; stale-while-error.
 */
const path = require('path');
const fs = require('fs');
const { fetchJSON, now } = require('./utils');

// ---------------- Asset universe ----------------
const CRYPTO = [
  ['bitcoin', 'BTC', 'Bitcoin'], ['ethereum', 'ETH', 'Ethereum'], ['tether', 'USDT', 'Tether'],
  ['binancecoin', 'BNB', 'BNB'], ['solana', 'SOL', 'Solana'], ['ripple', 'XRP', 'XRP'],
  ['cardano', 'ADA', 'Cardano'], ['dogecoin', 'DOGE', 'Dogecoin'], ['avalanche-2', 'AVAX', 'Avalanche'],
  ['polkadot', 'DOT', 'Polkadot'], ['chainlink', 'LINK', 'Chainlink'], ['litecoin', 'LTC', 'Litecoin'],
  ['tron', 'TRX', 'TRON'], ['polygon-ecosystem-token', 'POL', 'POL (ex-MATIC)'],
  ['uniswap', 'UNI', 'Uniswap'], ['shiba-inu', 'SHIB', 'Shiba Inu'], ['bitcoin-cash', 'BCH', 'Bitcoin Cash'],
  ['near', 'NEAR', 'NEAR Protocol'], ['aptos', 'APT', 'Aptos'], ['arbitrum', 'ARB', 'Arbitrum'],
  ['optimism', 'OP', 'Optimism'], ['sui', 'SUI', 'Sui'],
  ['usd-coin', 'USDC', 'USDC'], ['dai', 'DAI', 'Dai'], ['wrapped-bitcoin', 'WBTC', 'Wrapped Bitcoin'],
  ['the-open-network', 'GRAM', 'Gram (prev. Toncoin)'], ['internet-computer', 'ICP', 'Internet Computer'],
  ['hedera-hashgraph', 'HBAR', 'Hedera'], ['stellar', 'XLM', 'Stellar'], ['monero', 'XMR', 'Monero'],
  ['ethereum-classic', 'ETC', 'Ethereum Classic'], ['filecoin', 'FIL', 'Filecoin'], ['cosmos', 'ATOM', 'Cosmos Hub'],
  ['crypto-com-chain', 'CRO', 'Cronos'], ['immutable-x', 'IMX', 'Immutable'], ['aave', 'AAVE', 'Aave'],
  ['lido-dao', 'LDO', 'Lido DAO'], ['the-sandbox', 'SAND', 'The Sandbox'], ['decentraland', 'MANA', 'Decentraland'],
  ['axie-infinity', 'AXS', 'Axie Infinity'], ['algorand', 'ALGO', 'Algorand'], ['tezos', 'XTZ', 'Tezos'],
  ['flow', 'FLOW', 'Flow'], ['the-graph', 'GRT', 'The Graph'], ['ethereum-name-service', 'ENS', 'Ethereum Name Service'],
  ['injective-protocol', 'INJ', 'Injective'], ['fetch-ai', 'FET', 'Artificial Superintelligence Alliance'],
  ['sei-network', 'SEI', 'Sei'], ['celestia', 'TIA', 'Celestia'], ['kaspa', 'KAS', 'Kaspa'],
  ['blockstack', 'STX', 'Stacks'], ['worldcoin-wld', 'WLD', 'Worldcoin'], ['hyperliquid', 'HYPE', 'Hyperliquid'],
  ['pepe', 'PEPE', 'Pepe'], ['bonk', 'BONK', 'Bonk'], ['dogwifcoin', 'WIF', 'dogwifhat'],
  ['floki', 'FLOKI', 'FLOKI'], ['jasmycoin', 'JASMY', 'JasmyCoin'], ['zksync', 'ZK', 'ZKsync'],
  ['starknet', 'STRK', 'Starknet'], ['ondo-finance', 'ONDO', 'Ondo'], ['thorchain', 'RUNE', 'THORChain'],
  ['render-token', 'RENDER', 'Render'], ['leo-token', 'LEO', 'LEO Token'], ['zcash', 'ZEC', 'Zcash'],
  ['vechain', 'VET', 'VeChain'], ['maker', 'MKR', 'Maker'], ['curve-dao-token', 'CRV', 'Curve DAO'],
  ['theta-token', 'THETA', 'Theta Network'], ['elrond-erd-2', 'EGLD', 'MultiversX'], ['eos', 'EOS', 'EOS'],
  ['okb', 'OKB', 'OKB'], ['mantle', 'MNT', 'Mantle'], ['pancakeswap-token', 'CAKE', 'PancakeSwap'],
  ['gala', 'GALA', 'GALA'], ['chiliz', 'CHZ', 'Chiliz'], ['quant-network', 'QNT', 'Quant'],
  ['compound-governance-token', 'COMP', 'Compound'], ['enjincoin', 'ENJ', 'Enjin'], ['fantom', 'FTM', 'Fantom']
];
const RWA_CRYPTO = [
  ['pax-gold', 'PAXG', 'PAX Gold'], ['tether-gold', 'XAUT', 'Tether Gold']
];
const STOCKS = [
  ['AAPL', 'Apple Inc.'], ['MSFT', 'Microsoft Corp.'], ['GOOGL', 'Alphabet Inc.'], ['AMZN', 'Amazon.com Inc.'],
  ['NVDA', 'NVIDIA Corp.'], ['TSLA', 'Tesla Inc.'], ['META', 'Meta Platforms'], ['NFLX', 'Netflix Inc.'],
  ['AMD', 'Advanced Micro Devices'], ['INTC', 'Intel Corp.'], ['ORCL', 'Oracle Corp.'], ['CRM', 'Salesforce Inc.'],
  ['JPM', 'JPMorgan Chase'], ['V', 'Visa Inc.'], ['MA', 'Mastercard Inc.'], ['KO', 'Coca-Cola Co.'],
  ['PEP', 'PepsiCo Inc.'], ['DIS', 'Walt Disney Co.'], ['NKE', 'Nike Inc.'], ['BA', 'Boeing Co.'],
  ['XOM', 'Exxon Mobil'], ['CVX', 'Chevron Corp.'], ['JNJ', 'Johnson & Johnson'], ['PG', 'Procter & Gamble'],
  ['WMT', 'Walmart Inc.'], ['COST', 'Costco Wholesale'],
  ['ADBE', 'Adobe Inc.'], ['AVGO', 'Broadcom Inc.'], ['TXN', 'Texas Instruments'], ['QCOM', 'Qualcomm Inc.'],
  ['MU', 'Micron Technology'], ['AMAT', 'Applied Materials'], ['LRCX', 'Lam Research'], ['PYPL', 'PayPal Holdings'],
  ['UBER', 'Uber Technologies'], ['ABNB', 'Airbnb Inc.'], ['SBUX', 'Starbucks Corp.'], ['MCD', "McDonald's Corp."],
  ['TGT', 'Target Corp.'], ['HD', 'Home Depot'], ['LOW', "Lowe's Companies"], ['F', 'Ford Motor Co.'],
  ['GM', 'General Motors'], ['T', 'AT&T Inc.'], ['VZ', 'Verizon Communications'], ['PFE', 'Pfizer Inc.'],
  ['MRK', 'Merck & Co.'], ['LLY', 'Eli Lilly & Co.'], ['UNH', 'UnitedHealth Group'], ['TMO', 'Thermo Fisher Scientific'],
  ['ABBV', 'AbbVie Inc.'], ['BAC', 'Bank of America'], ['GS', 'Goldman Sachs'], ['MS', 'Morgan Stanley'],
  ['BLK', 'BlackRock Inc.'], ['CAT', 'Caterpillar Inc.'], ['DE', 'Deere & Co.'], ['GE', 'GE Aerospace'],
  ['HON', 'Honeywell International'], ['LMT', 'Lockheed Martin'], ['RTX', 'RTX Corp.'], ['IBM', 'IBM Corp.'],
  ['CSCO', 'Cisco Systems'], ['CMCSA', 'Comcast Corp.'], ['TMUS', 'T-Mobile US'], ['DELL', 'Dell Technologies'],
  ['PLTR', 'Palantir Technologies'], ['COIN', 'Coinbase Global'], ['BABA', 'Alibaba Group'], ['HOOD', 'Robinhood Markets']
];
// Newer names ship without a photo asset, so they use the drawn bank glyph
// instead of a broken <img>.
const MORE_STOCKS = [
  ['TSM', 'Taiwan Semiconductor'], ['ASML', 'ASML Holding'], ['ARM', 'Arm Holdings'], ['SHOP', 'Shopify Inc.'],
  ['MSTR', 'MicroStrategy Inc.'], ['MARA', 'MARA Holdings'], ['RIOT', 'Riot Platforms'], ['BRK-B', 'Berkshire Hathaway'],
  ['SAP', 'SAP SE'], ['TM', 'Toyota Motor Corp.'], ['SONY', 'Sony Group Corp.'], ['NVO', 'Novo Nordisk'],
  ['AZN', 'AstraZeneca'], ['HSBC', 'HSBC Holdings']
];
// ETFs trade through the same Yahoo quote/chart path as stocks, so they live in
// the Stocks tab with an ETF tag instead of a separate feed.
const ETFS = [
  ['SPY', 'SPDR S&P 500 ETF'], ['QQQ', 'Invesco QQQ Trust'], ['IWM', 'iShares Russell 2000 ETF'],
  ['DIA', 'SPDR Dow Jones Industrial Average ETF'], ['GLD', 'SPDR Gold Shares'], ['SLV', 'iShares Silver Trust'],
  ['USO', 'United States Oil Fund'], ['TLT', 'iShares 20+ Year Treasury Bond ETF'], ['ARKK', 'ARK Innovation ETF'],
  ['XLE', 'Energy Select Sector SPDR Fund'], ['XLF', 'Financial Select Sector SPDR Fund'],
  ['SMH', 'VanEck Semiconductor ETF'], ['VTI', 'Vanguard Total Stock Market ETF'],
  ['EEM', 'iShares MSCI Emerging Markets ETF'], ['FXI', 'iShares China Large-Cap ETF']
];
// Yahoo FX tickers (EURUSD=X). The display symbol is the market convention
// EUR/USD; the TradingView mapping strips the slash to FX:EURUSD.
const FOREX = [
  ['EURUSD=X', 'EUR/USD', 'Euro / US Dollar'], ['GBPUSD=X', 'GBP/USD', 'British Pound / US Dollar'],
  ['USDJPY=X', 'USD/JPY', 'US Dollar / Japanese Yen'], ['AUDUSD=X', 'AUD/USD', 'Australian Dollar / US Dollar'],
  ['USDCAD=X', 'USD/CAD', 'US Dollar / Canadian Dollar'], ['USDCHF=X', 'USD/CHF', 'US Dollar / Swiss Franc'],
  ['NZDUSD=X', 'NZD/USD', 'New Zealand Dollar / US Dollar'], ['EURGBP=X', 'EUR/GBP', 'Euro / British Pound'],
  ['EURJPY=X', 'EUR/JPY', 'Euro / Japanese Yen'], ['GBPJPY=X', 'GBP/JPY', 'British Pound / Japanese Yen']
];
const COMMODITIES = [
  ['GC=F', 'Gold', 'XAU'], ['SI=F', 'Silver', 'XAG'], ['PL=F', 'Platinum', 'XPT'],
  ['PA=F', 'Palladium', 'XPD'], ['HG=F', 'Copper', 'HG'], ['CL=F', 'Crude Oil WTI', 'WTI'],
  ['BZ=F', 'Brent Crude', 'BRENT'], ['NG=F', 'Natural Gas', 'NG'],
  ['ZW=F', 'Wheat', 'WHEAT'], ['ZC=F', 'Corn', 'CORN'], ['ZS=F', 'Soybeans', 'SOY'], ['KC=F', 'Coffee', 'COFFEE'],
  ['ALI=F', 'Aluminum', 'ALI'], ['CC=F', 'Cocoa', 'CC'], ['SB=F', 'Sugar', 'SB'], ['CT=F', 'Cotton', 'CT'],
  ['LE=F', 'Live Cattle', 'LE'], ['HE=F', 'Lean Hogs', 'HE'], ['HO=F', 'Heating Oil', 'HO'], ['RB=F', 'RBOB Gasoline', 'RB']
];
const INDICES = [
  ['^GSPC', 'S&P 500', 'SPX'], ['^NDX', 'Nasdaq 100', 'NDX'],
  ['^DJI', 'Dow Jones 30', 'DJI'], ['^RUT', 'Russell 2000', 'RUT'],
  ['^FTSE', 'FTSE 100', 'FTSE'], ['^GDAXI', 'DAX 40', 'DAX'], ['^FCHI', 'CAC 40', 'CAC'],
  ['^N225', 'Nikkei 225', 'NIKKEI'], ['^HSI', 'Hang Seng', 'HSI'], ['^NSEI', 'Nifty 50', 'NIFTY'],
  ['^AXJO', 'S&P/ASX 200', 'ASX'], ['^VIX', 'CBOE Volatility Index', 'VIX'],
  ['^IXIC', 'Nasdaq Composite', 'IXIC'], ['^NYA', 'NYSE Composite', 'NYA'],
  ['^STOXX50E', 'Euro Stoxx 50', 'STOXX50E'], ['^KS11', 'KOSPI Composite', 'KOSPI'],
  ['^TWII', 'TAIEX', 'TAIEX'], ['^BVSP', 'Bovespa', 'BVSP'], ['^MXX', 'IPC Mexico', 'IPC']
];

// Commodities and indices used to ship with no artwork at all, so those two tabs
// rendered as bare letter circles. They now have generated SVG marks (see
// public/assets/img/sym/); this map only covers codes whose filename differs
// from the display symbol (Nikkei's Yahoo ticker is ^N225, its code is NIKKEI).
const SYM_LOGO = { NIKKEI: 'nikkei' };

// logo version is bumped whenever the artwork is replaced, so browsers don't serve a stale icon
const LOGO_V = 3;
// A coin only advertises a logo when the artwork file actually exists — assets
// without artwork fall back to the drawn SVG glyph set (like commodities do),
// so a missing PNG can never render as a broken image.
const COIN_LOGO_DIR = path.join(__dirname, '..', 'public', 'assets', 'img', 'coins');
function coinLogo(id) {
  return fs.existsSync(path.join(COIN_LOGO_DIR, `${id}.png`))
    ? `/assets/img/coins/${id}.png?v=${LOGO_V}` : undefined;
}

const ASSETS = [];
for (const [id, sym, name] of CRYPTO) ASSETS.push({ id: 'cg-' + id, cgId: id, symbol: sym, name, category: 'crypto', logo: coinLogo(id), tradable: true, maxLeverage: 20 });
for (const [id, sym, name] of RWA_CRYPTO) ASSETS.push({ id: 'cg-' + id, cgId: id, symbol: sym, name, category: 'rwa', logo: coinLogo(id), tradable: true, maxLeverage: 10, tag: 'Tokenized' });
for (const [sym, name] of STOCKS) ASSETS.push({ id: 'yh-' + sym, yhSymbol: sym, symbol: sym, name, category: 'stocks', logo: `/assets/img/stocks/${sym}.png?v=${LOGO_V}`, tradable: true, maxLeverage: 10 });
for (const [sym, name] of MORE_STOCKS) ASSETS.push({ id: 'yh-' + sym, yhSymbol: sym, symbol: sym, name, category: 'stocks', icon: 'etf', tradable: true, maxLeverage: 10 });
for (const [sym, name] of ETFS) ASSETS.push({ id: 'yh-' + sym, yhSymbol: sym, symbol: sym, name, category: 'stocks', tag: 'ETF', icon: 'etf', tradable: true, maxLeverage: 10 });
for (const [sym, code, name] of FOREX) ASSETS.push({ id: 'yh-' + code.replace('/', ''), yhSymbol: sym, symbol: code, name, category: 'forex', icon: 'fx', tradable: true, maxLeverage: 20 });
for (const [sym, name, code] of COMMODITIES) ASSETS.push({ id: 'yh-' + code, yhSymbol: sym, symbol: code, name, category: 'rwa', logo: `/assets/img/sym/${SYM_LOGO[code] || code.toLowerCase()}.svg?v=${LOGO_V}`, icon: 'rwa-' + code.toLowerCase(), tradable: true, maxLeverage: 10, tag: 'Real World' });
for (const [sym, name, code] of INDICES) ASSETS.push({ id: 'yh-' + code, yhSymbol: sym, symbol: code, name, category: 'indices', logo: `/assets/img/sym/${SYM_LOGO[code] || code.toLowerCase()}.svg?v=${LOGO_V}`, icon: 'idx-' + code.toLowerCase(), tradable: true, maxLeverage: 10 });
const byId = {}; ASSETS.forEach(a => byId[a.id] = a);

// ---------------- State ----------------
const quotes = {};   // id -> {price, change24h, changePct, spark:[], marketCap, volume24h, high24h, low24h, prevClose, updated}
let lastRefresh = 0;
let lastError = '';
const CACHE_FILE = path.join(process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(__dirname, '..', 'data'), 'market-cache.json');
const candleCache = new Map(); // key -> {data, at}
const candleErrCache = new Map(); // key -> time of last failure (short backoff so clients don't hammer a rate-limited API)
let backoffUntil = 0; // market-feed rate-limit cooldown

try {
  const c = JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8'));
  if (c.quotes) Object.assign(quotes, c.quotes);
  if (c.lastRefresh) lastRefresh = c.lastRefresh;
} catch (e) {}

function persist() {
  try {
    fs.writeFileSync(CACHE_FILE, JSON.stringify({ quotes, lastRefresh }));
  } catch (e) {}
}

const REFRESH_MS = 45000;
let refreshing = false;
let started = false;

async function start() {
  if (started) return;
  started = true;
  refresh().catch(() => {});
  setInterval(() => refresh().catch(() => {}), REFRESH_MS);
}

async function refresh() {
  if (refreshing) return;
  if (backoffUntil > now()) return; // cooling down after a 429 rate-limit
  refreshing = true;
  try {
    // each feed updates quotes independently so one failing doesn't block the other
    const results = await Promise.allSettled([refreshCrypto(), refreshYahoo()]);
    lastRefresh = now();
    const errs = results.filter(r => r.status === 'rejected').map(r => String(r.reason && r.reason.message || r.reason));
    lastError = errs.join('; ');
    if (errs.length) console.error('[markets] partial refresh error:', lastError);
    if (results.length && results.every(r => r.status === 'rejected') && errs.some(e => e.includes('429'))) backoffUntil = now() + REFRESH_MS; // all feeds rate-limited → skip one cycle
    persist();
    engineTick();
  } catch (e) {
    lastError = e.message;
    console.error('[markets] refresh error:', e.message);
  } finally { refreshing = false; }
}

async function refreshCrypto() {
  const ids = ASSETS.filter(a => a.cgId).map(a => a.cgId).join(',');
  let data;
  try {
    data = await fetchJSON(`https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&ids=${ids}&sparkline=true&price_change_percentage=24h`, { timeout: 15000 });
  } catch (e) {
    // CoinGecko rate-limits shared datacenter IPs hard (Render free tier). Fall back to
    // Yahoo crypto quotes (BTC-USD, ETH-USD, …) so prices never go dark.
    const saved = await cryptoViaYahoo();
    if (saved > 0) { console.error('[markets] CoinGecko failed (' + e.message + ') — served ' + saved + ' crypto quotes via Yahoo fallback'); return; }
    throw e;
  }
  for (const c of data) {
    const id = 'cg-' + c.id;
    if (!byId[id]) continue;
    let spark = (c.sparkline_in_7d && c.sparkline_in_7d.price) || [];
    if (spark.length > 42) { // downsample
      const step = Math.floor(spark.length / 42);
      spark = spark.filter((_, i) => i % step === 0);
    }
    quotes[id] = {
      price: c.current_price, change24h: c.price_change_24h,
      changePct: c.price_change_percentage_24h,
      spark, marketCap: c.market_cap, volume24h: c.total_volume,
      high24h: c.high_24h, low24h: c.low_24h, prevClose: c.current_price - (c.price_change_24h || 0),
      updated: now()
    };
  }
}

/** Build a normalized quote from a Yahoo spark result. */
function quoteFromSpark(r) {
  const resp = (r.response && r.response[0]) || {};
  const meta = resp.meta || {};
  const closes = (resp.indicators && resp.indicators.quote && resp.indicators.quote[0] && resp.indicators.quote[0].close) || [];
  const price = meta.regularMarketPrice;
  const prev = meta.chartPreviousClose || meta.previousClose;
  if (typeof price !== 'number') return null;
  let spark = closes.filter(x => typeof x === 'number');
  if (spark.length > 42) { const step = Math.floor(spark.length / 42); spark = spark.filter((_, i) => i % step === 0); }
  const chg = price - (typeof prev === 'number' ? prev : price);
  return {
    price, change24h: chg, changePct: prev ? (chg / prev) * 100 : 0,
    spark, marketCap: 0, volume24h: 0,
    high24h: meta.regularMarketDayHigh, low24h: meta.regularMarketDayLow, prevClose: prev,
    marketState: meta.marketState || '', updated: now()
  };
}

/** Crypto quotes via Yahoo (BTC-USD, ETH-USD, …) — fallback when CoinGecko is rate-limited. */
async function cryptoViaYahoo() {
  const cgAssets = ASSETS.filter(a => a.cgId && a.symbol);
  const results = [];
  for (let i = 0; i < cgAssets.length; i += 20) { // spark caps at 20 symbols/request
    const batch = cgAssets.slice(i, i + 20).map(a => a.symbol + '-USD');
    const enc = batch.map(s => encodeURIComponent(s)).join(',');
    try {
      const data = await fetchJSON(`https://query1.finance.yahoo.com/v7/finance/spark?symbols=${enc}&range=1d&interval=5m`, { timeout: 15000 });
      results.push(...((data.spark && data.spark.result) || []));
    } catch (e) { /* keep partial results */ }
  }
  let saved = 0;
  for (const r of results) {
    const sym = String(r.symbol || '').replace(/-USD$/, '');
    const asset = cgAssets.find(a => a.symbol === sym);
    if (!asset) continue;
    const q = quoteFromSpark(r);
    if (!q) continue;
    quotes[asset.id] = q;
    saved++;
  }
  return saved;
}

async function refreshYahoo() {
  const syms = ASSETS.filter(a => a.yhSymbol).map(a => a.yhSymbol);
  const results = [];
  // Yahoo spark caps at 20 symbols per request — batch and merge
  for (let i = 0; i < syms.length; i += 20) {
    const batch = syms.slice(i, i + 20);
    const enc = batch.map(s => encodeURIComponent(s)).join(',');
    try {
      const data = await fetchJSON(`https://query1.finance.yahoo.com/v7/finance/spark?symbols=${enc}&range=1d&interval=5m`, { timeout: 15000 });
      results.push(...((data.spark && data.spark.result) || []));
    } catch (e) { /* keep partial results */ }
  }
  for (const r of results) {
    const asset = ASSETS.find(a => a.yhSymbol === r.symbol);
    if (!asset) continue;
    const q = quoteFromSpark(r);
    if (q) quotes[asset.id] = q;
  }
}

// ---------------- Public snapshot ----------------
function snapshot() {
  const list = ASSETS.map(a => {
    const q = quotes[a.id] || {};
    return {
      id: a.id, symbol: a.symbol, name: a.name, category: a.category,
      logo: a.logo || null, icon: a.icon || null, tag: a.tag || null,
      tradable: a.tradable, maxLeverage: a.maxLeverage,
      price: q.price != null ? q.price : null,
      changePct: q.changePct != null ? q.changePct : null,
      change24h: q.change24h != null ? q.change24h : null,
      spark: q.spark || [],
      marketCap: q.marketCap || null, volume24h: q.volume24h || null,
      high24h: q.high24h || null, low24h: q.low24h || null,
      marketState: q.marketState || ''
    };
  });
  return { assets: list, updated: lastRefresh, error: lastError, serverTime: now() };
}
function priceOf(id) {
  const q = quotes[id];
  return q ? q.price : null;
}

// ---------------- Candles ----------------
const RANGES = {
  '1D': { cgDays: 1, yh: { interval: '5m', range: '1d' }, bucketMs: 5 * 60 * 1000 },
  '1W': { cgDays: 7, yh: { interval: '30m', range: '5d' }, bucketMs: 60 * 60 * 1000 },
  '1M': { cgDays: 30, yh: { interval: '1h', range: '1mo' }, bucketMs: 4 * 3600 * 1000 },
  '3M': { cgDays: 90, yh: { interval: '1d', range: '3mo' }, bucketMs: 12 * 3600 * 1000 },
  '1Y': { cgDays: 365, yh: { interval: '1d', range: '1y' }, bucketMs: 24 * 3600 * 1000 }
};

async function candles(assetId, range) {
  const asset = byId[assetId];
  if (!asset) throw Object.assign(new Error('Unknown asset'), { status: 404 });
  const R = RANGES[range] || RANGES['1D'];
  const key = assetId + ':' + range;
  const hit = candleCache.get(key);
  if (hit && now() - hit.at < (range === '1D' ? 30000 : 5 * 60000)) return hit.data;
  const errHit = candleErrCache.get(key);
  if (errHit && now() - errHit < 20000) throw Object.assign(new Error('Market data temporarily unavailable (cooling down)'), { status: 503 });
  let data = null, lastErr = null;
  // layer 1 — primary source
  try { data = asset.cgId ? await cgCandles(asset.cgId, R) : await yhCandles(asset.yhSymbol, R, range); } catch (e) { lastErr = e; }
  // layer 2 — cross-source fallback: crypto candles also exist on Yahoo (BTC-USD, ETH-USD, …)
  if ((!data || !data.length) && asset.cgId && asset.symbol) {
    try { data = await yhCandles(asset.symbol + '-USD', R, range); } catch (e) { lastErr = e; }
  }
  // layer 3 — rebuild from the live snapshot's 7-day sparkline (real prices, re-bucketed)
  if (!data || !data.length) data = sparkCandles(assetId, R);
  // NOTE: there is deliberately no synthetic fallback. A chart must never show invented
  // prices — if every real source is down we surface an error and the UI shows "unavailable".
  if (!data || !data.length) {
    candleErrCache.set(key, now());
    throw Object.assign(new Error(lastErr ? `Market data temporarily unavailable (${lastErr.message})` : 'Market data temporarily unavailable'), { status: 502 });
  }
  candleCache.set(key, { data, at: now() });
  return data;
}

/** Candles rebuilt from the cached 7-day sparkline (hourly points). */
function sparkCandles(assetId, R) {
  const q = quotes[assetId];
  const spark = (q && q.spark) || [];
  if (spark.length < 4) return null;
  const end = (q.updated || now()), step = 7 * 86400000 / spark.length;
  const prices = spark.map((p, i) => [end - (spark.length - 1 - i) * step, p]);
  const out = bucketPrices(prices, R.bucketMs);
  return out.length >= 3 ? out : null;
}

async function cgCandles(cgId, R) {
  // Real OHLC candles first — CoinGecko returns [t, o, h, l, c] per bucket, so the chart
  // shows genuine open/high/low/close instead of a flat line derived from price points.
  try {
    const o = await fetchJSON(`https://api.coingecko.com/api/v3/coins/${cgId}/ohlc?vs_currency=usd&days=${R.cgDays}`, { timeout: 15000 });
    const rows = Array.isArray(o) ? o : [];
    const out = [];
    for (const r of rows) {
      const [t, op, hi, lo, cl] = r;
      if ([t, op, hi, lo, cl].some(x => typeof x !== 'number')) continue;
      out.push({ t, o: op, h: hi, l: lo, c: cl, v: 0 });
    }
    if (out.length) return out;
  } catch (e) { /* fall through to the price-point series */ }
  // Fallback: price points only (no true OHLC available for this range)
  const j = await fetchJSON(`https://api.coingecko.com/api/v3/coins/${cgId}/market_chart?vs_currency=usd&days=${R.cgDays}`, { timeout: 15000 });
  const prices = j.prices || [];
  return bucketPrices(prices, R.bucketMs);
}
async function yhCandles(sym, R, range) {
  const y = R.yh;
  const enc = encodeURIComponent(sym);
  const j = await fetchJSON(`https://query1.finance.yahoo.com/v8/finance/chart/${enc}?interval=${y.interval}&range=${y.range}&includePrePost=false`, { timeout: 15000 });
  const res = j.chart && j.chart.result && j.chart.result[0];
  if (!res) throw new Error('No chart data');
  const ts = (res.timestamp || []);
  const q = res.indicators.quote[0];
  const out = [];
  for (let i = 0; i < ts.length; i++) {
    const o = q.open[i], h = q.high[i], l = q.low[i], c = q.close[i], v = q.volume[i];
    if ([o, h, l, c].some(x => x == null)) continue;
    out.push({ t: ts[i] * 1000, o, h, l, c, v: v || 0 });
  }
  return out;
}
function bucketPrices(prices, bucketMs) {
  const map = new Map();
  for (const [t, p] of prices) {
    const b = Math.floor(t / bucketMs) * bucketMs;
    if (!map.has(b)) map.set(b, { t: b, o: p, h: p, l: p, c: p, v: 0 });
    const k = map.get(b);
    k.h = Math.max(k.h, p); k.l = Math.min(k.l, p); k.c = p;
  }
  return [...map.values()].sort((a, b) => a.t - b.t);
}

// ---------------- Trading engine tick (limit orders / TP / SL / liquidation) ----------------
let engineTick = () => {};
function onTick(fn) { engineTick = fn; }

module.exports = { start, refresh, snapshot, priceOf, candles, byId, ASSETS, onTick, get lastRefresh() { return lastRefresh; } };
