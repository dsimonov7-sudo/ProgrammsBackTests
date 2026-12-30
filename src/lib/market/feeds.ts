// Провайдеры исторических данных (публичные API бирж, без ключей).
// Единый интерфейс: список инструментов, страница свечей «до момента X» (листание назад), история фандинга.

export type AssetClass = "crypto" | "forex" | "metals" | "commodities" | "stocks" | "indices";
export type Bar = [number, number, number, number, number]; // t, o, h, l, c

export const CLASS_LABELS: Record<AssetClass, string> = {
  crypto: "Криптовалюты",
  forex: "Форекс",
  metals: "Металлы",
  commodities: "Сырьё / энергоносители",
  stocks: "Акции",
  indices: "Индексы",
};

export interface Instrument {
  symbol: string; // нативный символ биржи
  base: string;
  quote: string;
  cls: AssetClass;
  key: string; // нормализованный ключ BASE/QUOTE для объединения источников
  label: string;
}

export interface Feed {
  id: string;
  label: string;
  kind: "spot" | "perp";
  hasFunding: boolean;
  delayMs: number;
  maxPerPage: number;
  minuteDeep?: boolean; // минутная история глубже, чем старшие интервалы — качаем 1м и агрегируем
  list(): Promise<Instrument[]>;
  page(symbol: string, intervalMin: number, endExclusive: number): Promise<Bar[]>;
  funding?(symbol: string, fromMs: number, toMs: number): Promise<[number, number][]>;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function getJson(hosts: string[], path: string, tries = 4): Promise<any> {
  let lastErr: unknown;
  for (let a = 0; a < tries; a++) {
    for (const h of hosts) {
      try {
        const res = await fetch(h + path, {
          signal: AbortSignal.timeout(25000),
          headers: { "user-agent": "Mozilla/5.0 (compatible; BacktestLab/1.0)", accept: "application/json" },
          cache: "no-store",
        });
        if (res.status === 429 || res.status === 418 || res.status === 403) {
          lastErr = new Error(`HTTP ${res.status} (${h})`);
          await sleep(1500 * (a + 1));
          continue;
        }
        if (!res.ok) {
          lastErr = new Error(`HTTP ${res.status} (${h})`);
          continue;
        }
        return await res.json();
      } catch (e) {
        lastErr = e;
      }
    }
    await sleep(500 * (a + 1));
  }
  throw lastErr instanceof Error ? lastErr : new Error("Сеть недоступна");
}

// ---------------------------------------------------------------------------------------------------------------------
// Классификация и нормализация инструментов
// ---------------------------------------------------------------------------------------------------------------------
const FIAT = new Set(["USD", "EUR", "GBP", "JPY", "CHF", "AUD", "NZD", "CAD", "SGD", "NOK", "SEK", "ZAR", "TRY", "MXN", "BRL", "DKK", "ILS", "CNH", "HKD", "PLN", "CZK", "HUF", "KRW", "INR", "RUB"]);
const METALS = new Set(["XAU", "XAG", "XPT", "XPD", "GOLD", "SILVER", "PLATINUM", "PALLADIUM"]);
const COMMOD = new Set(["OIL", "BRENT", "WTI", "NATGAS", "COPPER", "ALUMINIUM", "NICKEL", "ZINC", "LEAD", "HEATINGOIL", "CRUDE", "COCOA", "COFFEE", "SUGAR", "WHEAT", "CORN", "SOYBEAN", "COTTON", "CL", "NG"]);
const INDICES = new Set(["NASDAQ100", "SP500", "NIKKEI225", "RUSSELL2000", "DOWJONES", "DXY", "US30", "US500", "NAS100", "GER40", "UK100", "JP225", "SPX", "NDX", "DJI"]);
const ALIAS: Record<string, string> = { GOLD: "XAU", SILVER: "XAG", PLATINUM: "XPT", PALLADIUM: "XPD", "1OILBRENT": "BRENT", "1OILWTI": "WTI", "7241NATGAS": "NATGAS", "724COPPER": "COPPER" };
const USD_LIKE = new Set(["USDT", "USDC", "USD", "BUSD", "FDUSD"]);

export function classify(base: string, quote: string, hint?: AssetClass): AssetClass {
  const b = ALIAS[base] ?? base;
  if (METALS.has(b) || METALS.has(base)) return "metals";
  if (COMMOD.has(b) || COMMOD.has(base)) return "commodities";
  if (INDICES.has(base)) return "indices";
  if (hint && hint !== "crypto") return hint;
  if (FIAT.has(base) && (FIAT.has(quote) || USD_LIKE.has(quote))) return "forex";
  return "crypto";
}

function makeInst(symbol: string, baseRaw: string, quoteRaw: string, hint?: AssetClass, suffix = ""): Instrument {
  const base = ALIAS[baseRaw] ?? baseRaw;
  const cls = classify(baseRaw, quoteRaw, hint);
  const quote = cls !== "crypto" && USD_LIKE.has(quoteRaw) ? "USD" : quoteRaw;
  return { symbol, base, quote, cls, key: `${base}/${quote}`, label: `${base}/${quote}${suffix}` };
}

const num = (x: unknown) => Number(x);
function goodBar(b: Bar): boolean {
  return b.every((v) => Number.isFinite(v)) && b[0] > 0 && b[1] > 0 && b[2] > 0 && b[3] > 0 && b[4] > 0;
}

// ---------------------------------------------------------------------------------------------------------------------
// Bybit v5
// ---------------------------------------------------------------------------------------------------------------------
const BYBIT = ["https://api.bybit.com", "https://api.bytick.com"];
function bybit(category: "linear" | "spot"): Feed {
  return {
    id: category === "linear" ? "bybit_linear" : "bybit_spot",
    label: category === "linear" ? "Bybit · USDT/USDC перпетуалы" : "Bybit · спот",
    kind: category === "linear" ? "perp" : "spot",
    hasFunding: category === "linear",
    delayMs: 110,
    maxPerPage: 1000,
    async list() {
      const out: Instrument[] = [];
      let cursor = "";
      for (let g = 0; g < 10; g++) {
        const j = await getJson(BYBIT, `/v5/market/instruments-info?category=${category}&limit=1000${cursor ? "&cursor=" + encodeURIComponent(cursor) : ""}`);
        for (const x of j.result?.list ?? []) {
          if (x.status !== "Trading") continue;
          if (category === "linear" && x.contractType !== "LinearPerpetual") continue;
          out.push(makeInst(x.symbol, String(x.baseCoin), String(x.quoteCoin)));
        }
        cursor = j.result?.nextPageCursor ?? "";
        if (!cursor) break;
      }
      return out;
    },
    async page(symbol, iv, endExcl) {
      const j = await getJson(BYBIT, `/v5/market/kline?category=${category}&symbol=${symbol}&interval=${iv}&end=${endExcl - 1}&limit=1000`);
      if (j.retCode !== undefined && j.retCode !== 0) throw new Error(`Bybit: ${j.retMsg ?? j.retCode}`);
      const list: string[][] = j.result?.list ?? [];
      const bars = list.map((r) => [num(r[0]), num(r[1]), num(r[2]), num(r[3]), num(r[4])] as Bar).filter(goodBar);
      bars.sort((a, b) => a[0] - b[0]);
      return bars;
    },
    async funding(symbol, fromMs, toMs) {
      const out: [number, number][] = [];
      let end = toMs;
      for (let g = 0; g < 400 && end > fromMs; g++) {
        const j = await getJson(BYBIT, `/v5/market/funding/history?category=linear&symbol=${symbol}&endTime=${end}&limit=200`);
        const list: { fundingRate: string; fundingRateTimestamp: string }[] = j.result?.list ?? [];
        if (!list.length) break;
        let oldest = end;
        for (const r of list) {
          const t = num(r.fundingRateTimestamp);
          out.push([t, num(r.fundingRate)]);
          if (t < oldest) oldest = t;
        }
        if (oldest >= end) break;
        end = oldest - 1;
        await sleep(110);
      }
      return out;
    },
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Binance (spot и USDT-M фьючерсы)
// ---------------------------------------------------------------------------------------------------------------------
const BN_SPOT = ["https://api.binance.com", "https://data-api.binance.vision", "https://api1.binance.com", "https://api-gcp.binance.com"];
const BN_FUT = ["https://fapi.binance.com", "https://fapi1.binance.com", "https://fapi2.binance.com"];
const BN_IV: Record<number, string> = { 1: "1m", 3: "3m", 5: "5m", 15: "15m" };
const binanceSpot: Feed = {
  id: "binance_spot",
  label: "Binance · спот",
  kind: "spot",
  hasFunding: false,
  delayMs: 120,
  maxPerPage: 1000,
  async list() {
    const j = await getJson(BN_SPOT, "/api/v3/exchangeInfo");
    const out: Instrument[] = [];
    const okQ = new Set(["USDT", "USDC", "FDUSD", "BTC", "ETH", "EUR"]);
    for (const s of j.symbols ?? []) {
      if (s.status !== "TRADING" || !okQ.has(s.quoteAsset)) continue;
      out.push(makeInst(s.symbol, s.baseAsset, s.quoteAsset));
    }
    return out;
  },
  async page(symbol, iv, endExcl) {
    const j = await getJson(BN_SPOT, `/api/v3/klines?symbol=${symbol}&interval=${BN_IV[iv]}&endTime=${endExcl - 1}&limit=1000`);
    return (j as string[][]).map((r) => [num(r[0]), num(r[1]), num(r[2]), num(r[3]), num(r[4])] as Bar).filter(goodBar);
  },
};
const binanceFut: Feed = {
  id: "binance_fut",
  label: "Binance · USDT-M фьючерсы",
  kind: "perp",
  hasFunding: true,
  delayMs: 150,
  maxPerPage: 1500,
  async list() {
    const j = await getJson(BN_FUT, "/fapi/v1/exchangeInfo");
    const out: Instrument[] = [];
    for (const s of j.symbols ?? []) {
      if (s.status !== "TRADING" || s.contractType !== "PERPETUAL") continue;
      const ut = String(s.underlyingType ?? "");
      const hint: AssetClass | undefined = ut === "COMMODITY" ? "commodities" : ut === "EQUITY" ? "stocks" : ut === "INDEX" ? "indices" : undefined;
      out.push(makeInst(s.symbol, s.baseAsset, s.quoteAsset, hint));
    }
    return out;
  },
  async page(symbol, iv, endExcl) {
    const j = await getJson(BN_FUT, `/fapi/v1/klines?symbol=${symbol}&interval=${BN_IV[iv]}&endTime=${endExcl - 1}&limit=1500`);
    return (j as string[][]).map((r) => [num(r[0]), num(r[1]), num(r[2]), num(r[3]), num(r[4])] as Bar).filter(goodBar);
  },
  async funding(symbol, fromMs, toMs) {
    const out: [number, number][] = [];
    let start = fromMs;
    for (let g = 0; g < 200 && start < toMs; g++) {
      const j = await getJson(BN_FUT, `/fapi/v1/fundingRate?symbol=${symbol}&startTime=${start}&endTime=${toMs}&limit=1000`);
      const list: { fundingTime: number; fundingRate: string }[] = Array.isArray(j) ? j : [];
      if (!list.length) break;
      for (const r of list) out.push([num(r.fundingTime), num(r.fundingRate)]);
      const last = num(list[list.length - 1].fundingTime);
      if (last < start) break;
      start = last + 1;
      if (list.length < 1000) break;
      await sleep(150);
    }
    return out;
  },
};

// ---------------------------------------------------------------------------------------------------------------------
// BingX (перпетуалы: крипта, форекс, металлы, сырьё, акции, индексы)
// ---------------------------------------------------------------------------------------------------------------------
const BINGX = ["https://open-api.bingx.com"];
const bingx: Feed = {
  id: "bingx_swap",
  label: "BingX · перпетуалы (крипта, форекс, металлы, сырьё, акции, индексы)",
  kind: "perp",
  hasFunding: true,
  delayMs: 250,
  maxPerPage: 1440,
  minuteDeep: true,
  async list() {
    const j = await getJson(BINGX, "/openApi/swap/v2/quote/contracts");
    const out: Instrument[] = [];
    for (const c of j.data ?? []) {
      if (c.status !== 1) continue;
      const sym = String(c.symbol);
      const m = sym.match(/^NC(FX|CO|SK|SI)(.+?)2(.+)-USDT$/);
      if (m) {
        const hint: AssetClass = m[1] === "FX" ? "forex" : m[1] === "CO" ? "commodities" : m[1] === "SK" ? "stocks" : "indices";
        out.push(makeInst(sym, m[2], m[3], hint));
      } else {
        const [b, q] = sym.split("-");
        if (b && q) out.push(makeInst(sym, b, q));
      }
    }
    return out;
  },
  async page(symbol, iv, endExcl) {
    const j = await getJson(BINGX, `/openApi/swap/v3/quote/klines?symbol=${symbol}&interval=${iv}m&endTime=${endExcl - 1}&limit=1440`);
    if (j.code !== undefined && j.code !== 0) throw new Error(`BingX: ${j.msg || j.code}`);
    const list: { time: number; open: string; high: string; low: string; close: string }[] = j.data ?? [];
    const bars = list.map((r) => [num(r.time), num(r.open), num(r.high), num(r.low), num(r.close)] as Bar).filter(goodBar);
    bars.sort((a, b) => a[0] - b[0]);
    return bars;
  },
  async funding(symbol, fromMs, toMs) {
    const out: [number, number][] = [];
    let end = toMs;
    for (let g = 0; g < 200 && end > fromMs; g++) {
      // первый запрос — без endTime (BingX возвращает пусто, если endTime позже последней выплаты)
      const j = await getJson(BINGX, `/openApi/swap/v2/quote/fundingRate?symbol=${symbol}&limit=1000${g > 0 ? `&endTime=${end}` : ""}`);
      const list: { fundingRate: string; fundingTime: number }[] = j.data ?? [];
      if (!list.length) break;
      let oldest = end;
      for (const r of list) {
        const t = num(r.fundingTime);
        out.push([t, num(r.fundingRate)]);
        if (t < oldest) oldest = t;
      }
      if (g === 0) end = Infinity;
      if (oldest >= end) break;
      end = oldest - 1;
      await sleep(200);
    }
    return out;
  },
};

// ---------------------------------------------------------------------------------------------------------------------
// OKX
// ---------------------------------------------------------------------------------------------------------------------
const OKX = ["https://www.okx.com", "https://aws.okx.com"];
function okx(type: "SWAP" | "SPOT"): Feed {
  return {
    id: type === "SWAP" ? "okx_swap" : "okx_spot",
    label: type === "SWAP" ? "OKX · перпетуалы (100 свечей/запрос — 1м-история качается долго)" : "OKX · спот (100 свечей/запрос — долго на 1м)",
    kind: type === "SWAP" ? "perp" : "spot",
    hasFunding: false,
    delayMs: 130,
    maxPerPage: 100,
    async list() {
      const j = await getJson(OKX, `/api/v5/public/instruments?instType=${type}`);
      const out: Instrument[] = [];
      for (const x of j.data ?? []) {
        if (x.state !== "live") continue;
        if (type === "SWAP") {
          const [b, q, s] = String(x.instId).split("-");
          if (s === "SWAP" && b && q) out.push(makeInst(x.instId, b, q));
        } else out.push(makeInst(x.instId, String(x.baseCcy), String(x.quoteCcy)));
      }
      return out;
    },
    async page(symbol, iv, endExcl) {
      const j = await getJson(OKX, `/api/v5/market/history-candles?instId=${symbol}&bar=${iv}m&after=${endExcl}&limit=100`);
      if (j.code !== undefined && String(j.code) !== "0") throw new Error(`OKX: ${j.msg || j.code}`);
      const list: string[][] = j.data ?? [];
      const bars = list.map((r) => [num(r[0]), num(r[1]), num(r[2]), num(r[3]), num(r[4])] as Bar).filter(goodBar);
      bars.sort((a, b) => a[0] - b[0]);
      return bars;
    },
  };
}

export const FEEDS: Feed[] = [bingx, bybit("linear"), bybit("spot"), binanceFut, binanceSpot, okx("SWAP"), okx("SPOT")];
export const feedById = (id: string) => FEEDS.find((f) => f.id === id);

const instCache = new Map<string, { at: number; list: Instrument[] }>();
export async function listInstruments(feedId: string): Promise<Instrument[]> {
  const f = feedById(feedId);
  if (!f) throw new Error("Неизвестный источник");
  const c = instCache.get(feedId);
  if (c && Date.now() - c.at < 10 * 60000) return c.list;
  const list = await f.list();
  instCache.set(feedId, { at: Date.now(), list });
  return list;
}
