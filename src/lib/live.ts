// Turning live (unadjusted) quotes into provisional values on the adjusted history.
//
// History is dividend- and split-adjusted; live quotes are not. So today's move is
// live price / previous unadjusted close, applied to the last adjusted close.
// Provisional values never create trades: the engine's official results use the
// history only. A provisional run is used just to preview "if the market closed now".

import type { Series } from "./data";
import { marketClock, nyTime, prevTradingDay, type MarketClock } from "./market";
import type { Quote, QuotesResponse } from "./quotes";

export type LiveState = "open" | "delayed" | "closed" | "unavailable";

export interface LiveView {
  state: LiveState;
  clock: MarketClock;
  quotes: { QQQ: Quote; TQQQ: Quote } | null;
  quoteDate: string | null; // New York trading date of the quotes
  fetchedAt: number | null;
  /** A provisional day to append to the history, when the quotes are for the trading day after it. */
  provisional: { date: string; qqq: number; tqqq: number; isClosingPrice: boolean } | null;
  /** Multiply an adjusted QQQ price by this to get today's (unadjusted) price terms. */
  qqqToLive: number;
  /** The same for TQQQ. */
  tqqqToLive: number;
  /** Why there are no provisional values, when there are none. */
  note: string | null;
}

const DELAYED_AFTER_MS = 15 * 60_000; // a trade older than this during the session counts as delayed
const STALE_FETCH_MS = 3 * 60_000; // our own last successful fetch is too old

export function computeLive(series: Series, res: QuotesResponse | null, now: number): LiveView {
  const clock = marketClock(now);
  const last = series.dates.length - 1;
  const asOf = series.dates[last];
  const q = res?.ok ? res.quotes.QQQ : undefined;
  const t = res?.ok ? res.quotes.TQQQ : undefined;
  if (!q || !t || !res) {
    return {
      state: "unavailable", clock, quotes: null, quoteDate: null, fetchedAt: res?.fetchedAt ?? null,
      provisional: null, qqqToLive: 1, tqqqToLive: 1, note: "Live prices are unavailable right now.",
    };
  }

  const quoteTime = Math.min(q.time, t.time);
  const quoteDate = nyTime(q.time).date;
  const stale = now - quoteTime > DELAYED_AFTER_MS || now - res.fetchedAt > STALE_FETCH_MS;
  const state: LiveState = clock.open ? (stale ? "delayed" : "open") : "closed";
  let provisional: LiveView["provisional"] = null;
  let note: string | null = null;
  if (quoteDate <= asOf) {
    note = null; // the history already holds this day's official close
  } else if (prevTradingDay(quoteDate) !== asOf) {
    note = `The price history stops at an earlier close than these quotes expect, so live values are paused until it updates.`;
  } else if (nyTime(t.time).date !== quoteDate) {
    note = "QQQ and TQQQ quotes are from different days; live values are paused.";
  } else {
    const isClosingPrice = !clock.open && clock.lastClosedSession === quoteDate;
    provisional = {
      date: quoteDate,
      qqq: series.qqq[last] * (q.price / q.previousClose),
      tqqq: series.tqqq[last] * (t.price / t.previousClose),
      isClosingPrice,
    };
  }

  // The raw price that matches the last adjusted close: today's price if the history
  // already holds today, the previous close if today follows it, otherwise unknown.
  const factor = (quote: Quote, adjusted: number) => {
    const raw = quoteDate === asOf ? quote.price : provisional ? quote.previousClose : NaN;
    return Number.isFinite(raw) ? raw / adjusted : 1;
  };
  const qqqToLive = factor(q, series.qqq[last]);
  const tqqqToLive = factor(t, series.tqqq[last]);

  return { state, clock, quotes: { QQQ: q, TQQQ: t }, quoteDate, fetchedAt: res.fetchedAt, provisional, qqqToLive, tqqqToLive, note };
}

/** The history with today's provisional values added as one more day. */
export function withProvisional(series: Series, live: LiveView): Series {
  if (!live.provisional) return series;
  return {
    dates: [...series.dates, live.provisional.date],
    qqq: [...series.qqq, live.provisional.qqq],
    tqqq: [...series.tqqq, live.provisional.tqqq],
  };
}
