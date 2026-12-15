// The dip-buying strategy, exactly as specified:
//
// - Reference high: QQQ's highest close since the start date, or since the last
//   sale (the close on the sale day counts).
// - Buy signal: QQQ closes `drop` or more below the reference high.
//   Buy TQQQ at the NEXT trading day's close, all in.
// - Sell rules (one per version), checked from the day after the buy:
//     high:     QQQ closes at or above the reference high it fell from
//     gain50:   TQQQ closes at or above 1.5x the buy price
//     months12: first close on or after buy date + 12 calendar months
//   Sell at the NEXT trading day's close.
// - One position at a time, cash earns 0%, no costs.

import type { Series } from "./data";

export type SellRule = "high" | "gain50" | "months12";
export type Drop = 15 | 20;
export type StartKey = "1999" | "2010";

export const START_DATES: Record<StartKey, string> = {
  "1999": "1999-03-10",
  "2010": "2010-02-11",
};
export const DROPS: Drop[] = [15, 20];
export const SELL_RULES: SellRule[] = ["high", "gain50", "months12"];
export const INITIAL = 10_000;

export interface Trade {
  buySignalDate: string;
  buyDate: string;
  buyPrice: number; // TQQQ close on buy date
  refHigh: number; // QQQ reference high the dip fell from
  refHighDate: string;
  sellSignalDate: string | null;
  sellDate: string | null; // null while open
  sellPrice: number | null;
  lastDate: string; // sell date, or the last data date while open
  lastPrice: number; // sell price, or the latest TQQQ close while open
  returnPct: number; // lastPrice / buyPrice - 1
  worstDipPct: number; // lowest TQQQ close during the trade vs buy price (<= 0)
  open: boolean;
}

export type Pending = { kind: "buy" | "sell"; signalDate: string } | null;

export interface StrategyStatus {
  holding: boolean;
  lastDate: string;
  lastQqq: number;
  lastTqqq: number;
  refHigh: number; // current reference high (frozen while holding)
  refHighDate: string;
  pctBelowRef: number; // lastQqq / refHigh - 1
  pending: Pending; // a signal fired at the last close; it executes at the next close
  openTrade: Trade | null;
  /** QQQ close (adjusted terms) at or below which a buy signal fires. Only when in cash with nothing pending. */
  buyTriggerQqq: number | null;
  /** QQQ close at or above which the new-high sell fires. Only for the "high" rule while holding. */
  sellTriggerQqq: number | null;
  /** TQQQ close at or above which the +50% sell fires. Only for "gain50" while holding. */
  sellTriggerTqqq: number | null;
  /** First date whose close fires the 12-month sell. Only for "months12" while holding. */
  sellTriggerDate: string | null;
}

export interface RunResult {
  dates: string[];
  values: number[]; // portfolio value at each close
  holding: boolean[]; // true on days the portfolio holds TQQQ at the close (buy day to sell day inclusive)
  trades: Trade[];
  status: StrategyStatus;
}

export interface StrategyParams {
  drop: Drop;
  sell: SellRule;
  start: string; // ISO date
  initial?: number;
}

/** Add calendar months to an ISO date. Days past the end of the target month clamp to its last day. */
export function addMonths(iso: string, months: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const total = y * 12 + (m - 1) + months;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  const lastDay = new Date(Date.UTC(ny, nm, 0)).getUTCDate();
  const nd = Math.min(d, lastDay);
  return `${ny}-${String(nm).padStart(2, "0")}-${String(nd).padStart(2, "0")}`;
}

function startIndex(series: Series, start: string): number {
  const i = series.dates.findIndex((d) => d >= start);
  if (i < 0) throw new Error(`No data on or after ${start}`);
  return i;
}

export function runStrategy(series: Series, params: StrategyParams): RunResult {
  const { drop, sell } = params;
  const initial = params.initial ?? INITIAL;
  const dropFrac = drop / 100;
  const i0 = startIndex(series, params.start);

  const dates: string[] = [];
  const values: number[] = [];
  const holding: boolean[] = [];
  const trades: Trade[] = [];

  let cash = initial;
  let shares = 0;
  let refHigh = -Infinity;
  let refHighDate = "";
  let pending: Pending = null;
  let open: Trade | null = null;
  let sellDueDate: string | null = null; // months12 rule

  for (let i = i0; i < series.dates.length; i++) {
    const date = series.dates[i];
    const q = series.qqq[i];
    const t = series.tqqq[i];
    let executedToday = false;

    // 1) Execute yesterday's signal at today's close.
    if (pending?.kind === "buy") {
      shares = cash / t;
      cash = 0;
      open = {
        buySignalDate: pending.signalDate,
        buyDate: date,
        buyPrice: t,
        refHigh,
        refHighDate,
        sellSignalDate: null,
        sellDate: null,
        sellPrice: null,
        lastDate: date,
        lastPrice: t,
        returnPct: 0,
        worstDipPct: 0,
        open: true,
      };
      trades.push(open);
      sellDueDate = addMonths(date, 12);
      pending = null;
      executedToday = true; // sell rules are checked from the day after the buy
    } else if (pending?.kind === "sell" && open) {
      cash = shares * t;
      shares = 0;
      open.sellSignalDate = pending.signalDate;
      open.sellDate = date;
      open.sellPrice = t;
      open.open = false;
      updateTrade(open, date, t);
      open = null;
      sellDueDate = null;
      pending = null;
      refHighDate = date;
      refHigh = q; // reference resets: highest close since the sale, including the sale day
      // Falls through: the sale-day close can itself be checked as a buy signal
      // (it can never fire, since the reference high is this close).
    }

    if (open) updateTrade(open, date, t);

    // 2) Check today's close for a new signal.
    if (!executedToday && !pending) {
      if (!open) {
        if (q > refHigh) {
          refHigh = q;
          refHighDate = date;
        }
        if (q <= refHigh * (1 - dropFrac)) pending = { kind: "buy", signalDate: date };
      } else {
        const hit =
          sell === "high"
            ? q >= open.refHigh
            : sell === "gain50"
              ? t >= 1.5 * open.buyPrice
              : date >= sellDueDate!;
        if (hit) pending = { kind: "sell", signalDate: date };
      }
    }

    dates.push(date);
    values.push(cash + shares * t);
    holding.push(open !== null || (trades.length > 0 && trades[trades.length - 1].sellDate === date));
  }

  const last = series.dates.length - 1;
  const lastQ = series.qqq[last];
  const lastT = series.tqqq[last];
  const status: StrategyStatus = {
    holding: open !== null,
    lastDate: series.dates[last],
    lastQqq: lastQ,
    lastTqqq: lastT,
    refHigh: open ? open.refHigh : refHigh,
    refHighDate: open ? open.refHighDate : refHighDate,
    pctBelowRef: lastQ / (open ? open.refHigh : refHigh) - 1,
    pending,
    openTrade: open,
    buyTriggerQqq: !open && !pending ? refHigh * (1 - dropFrac) : null,
    sellTriggerQqq: open && !pending && sell === "high" ? open.refHigh : null,
    sellTriggerTqqq: open && !pending && sell === "gain50" ? 1.5 * open.buyPrice : null,
    sellTriggerDate: open && !pending && sell === "months12" ? sellDueDate : null,
  };

  return { dates, values, holding, trades, status };
}

function updateTrade(tr: Trade, date: string, t: number) {
  tr.lastDate = date;
  tr.lastPrice = t;
  tr.returnPct = t / tr.buyPrice - 1;
  tr.worstDipPct = Math.min(tr.worstDipPct, t / tr.buyPrice - 1);
}

export interface HoldResult {
  dates: string[];
  values: number[];
}

export function runHold(series: Series, which: "qqq" | "tqqq", start: string, initial = INITIAL): HoldResult {
  const i0 = startIndex(series, start);
  const p0 = series[which][i0];
  return {
    dates: series.dates.slice(i0),
    values: series[which].slice(i0).map((p) => (initial * p) / p0),
  };
}

export interface Metrics {
  endValue: number;
  cagr: number; // return per year
  maxDrawdown: number; // worst fall from a peak, <= 0
  trades: number; // includes an open trade
  closedTrades: number;
  won: number; // closed trades with a gain
  openTrade: boolean;
}

const DAY_MS = 86_400_000;

export function metrics(dates: string[], values: number[], trades: Trade[] = []): Metrics {
  const first = values[0];
  const end = values[values.length - 1];
  const days = (Date.parse(dates[dates.length - 1]) - Date.parse(dates[0])) / DAY_MS;
  const years = days / 365.25;
  let peak = -Infinity;
  let mdd = 0;
  for (const v of values) {
    if (v > peak) peak = v;
    mdd = Math.min(mdd, v / peak - 1);
  }
  const closed = trades.filter((t) => !t.open);
  return {
    endValue: end,
    cagr: years > 0 ? Math.pow(end / first, 1 / years) - 1 : 0,
    maxDrawdown: mdd,
    trades: trades.length,
    closedTrades: closed.length,
    won: closed.filter((t) => t.returnPct > 0).length,
    openTrade: trades.some((t) => t.open),
  };
}

export function versionLabel(drop: Drop, sell: SellRule): string {
  return `${drop}% / ${SELL_LABEL[sell]}`;
}

export const SELL_LABEL: Record<SellRule, string> = {
  high: "new high",
  gain50: "+50%",
  months12: "12 months",
};
