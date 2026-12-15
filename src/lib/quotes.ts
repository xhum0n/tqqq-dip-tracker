// Live quotes for QQQ and TQQQ. Server-side only (the Finnhub key must never reach the browser).
//
// Sources, tried in order:
//   1. Finnhub (official free tier, real-time US quotes) when FINNHUB_API_KEY is set
//   2. Yahoo Finance chart endpoint (no key; unofficial, can change or block without notice)

export const SYMBOLS = ["QQQ", "TQQQ"] as const;
export type Symbol = (typeof SYMBOLS)[number];

export interface Quote {
  price: number; // latest trade, not adjusted
  previousClose: number; // previous official close, not adjusted
  time: number; // ms of the latest trade
}

export interface QuotesResponse {
  ok: boolean;
  source: "finnhub" | "yahoo" | null;
  fetchedAt: number; // ms
  quotes: Partial<Record<Symbol, Quote>>;
  error?: string;
}

const TIMEOUT_MS = 6000;

async function getJson(url: string, init?: RequestInit): Promise<unknown> {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS), cache: "no-store" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

function check(q: Quote, symbol: string): Quote {
  const ok =
    Number.isFinite(q.price) && q.price > 0 &&
    Number.isFinite(q.previousClose) && q.previousClose > 0 &&
    Number.isFinite(q.time) && q.time > 0 &&
    Math.abs(q.price / q.previousClose - 1) < 0.5; // a 50% day means bad data
  if (!ok) throw new Error(`Implausible quote for ${symbol}`);
  return q;
}

export async function finnhubQuote(symbol: Symbol, key: string): Promise<Quote> {
  const url = `https://finnhub.io/api/v1/quote?symbol=${symbol}`;
  const j = (await getJson(url, { headers: { "X-Finnhub-Token": key } })) as { c: number; pc: number; t: number };
  return check({ price: j.c, previousClose: j.pc, time: j.t * 1000 }, symbol);
}

interface YahooChart {
  chart: {
    result?: Array<{ meta: { regularMarketPrice: number; previousClose?: number; chartPreviousClose?: number; regularMarketTime: number } }>;
    error?: unknown;
  };
}

export async function yahooQuote(symbol: Symbol): Promise<Quote> {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${symbol}?interval=1d&range=1d`;
  const j = (await getJson(url, { headers: { "User-Agent": "Mozilla/5.0", Accept: "application/json" } })) as YahooChart;
  const m = j.chart.result?.[0]?.meta;
  if (!m) throw new Error(`No Yahoo data for ${symbol}`);
  return check(
    { price: m.regularMarketPrice, previousClose: m.previousClose ?? m.chartPreviousClose ?? NaN, time: m.regularMarketTime * 1000 },
    symbol,
  );
}

async function both(get: (s: Symbol) => Promise<Quote>): Promise<Record<Symbol, Quote>> {
  const [qqq, tqqq] = await Promise.all(SYMBOLS.map(get));
  return { QQQ: qqq, TQQQ: tqqq };
}

export async function fetchQuotes(env: Record<string, string | undefined> = process.env): Promise<QuotesResponse> {
  const errors: string[] = [];
  const key = env.FINNHUB_API_KEY;
  if (key) {
    try {
      return { ok: true, source: "finnhub", fetchedAt: Date.now(), quotes: await both((s) => finnhubQuote(s, key)) };
    } catch (e) {
      errors.push(`finnhub: ${(e as Error).message}`);
    }
  }
  try {
    return { ok: true, source: "yahoo", fetchedAt: Date.now(), quotes: await both(yahooQuote) };
  } catch (e) {
    errors.push(`yahoo: ${(e as Error).message}`);
  }
  return { ok: false, source: null, fetchedAt: Date.now(), quotes: {}, error: errors.join("; ") };
}
