// URL state and chart data for the page.

import { REAL_TQQQ_FROM } from "./data";
import { addMonths, type Drop, type HoldResult, type RunResult, type SellRule, type StartKey } from "./engine";

export type RangeKey = "1m" | "1y" | "5y" | "max";
export const RANGES: { key: RangeKey; label: string; months: number | null }[] = [
  { key: "1m", label: "1M", months: 1 },
  { key: "1y", label: "1Y", months: 12 },
  { key: "5y", label: "5Y", months: 60 },
  { key: "max", label: "Max", months: null },
];

export interface ViewState {
  drop: Drop;
  sell: SellRule;
  from: StartKey;
  range: RangeKey;
}

export const DEFAULT_VIEW: ViewState = { drop: 15, sell: "high", from: "2010", range: "max" };

// URL values: ?drop=15&sell=high&from=2010&range=max
const SELL_PARAM: Record<SellRule, string> = { high: "high", gain50: "50", months12: "12m" };

type Params = Record<string, string | string[] | undefined>;

export function parseView(params: Params): ViewState {
  const get = (k: string) => {
    const v = params[k];
    return Array.isArray(v) ? v[0] : v;
  };
  const drop = get("drop") === "20" ? 20 : 15;
  const sellRaw = get("sell");
  const sell = (Object.keys(SELL_PARAM) as SellRule[]).find((k) => SELL_PARAM[k] === sellRaw) ?? "high";
  const from = get("from") === "1999" ? "1999" : "2010";
  const rangeRaw = get("range");
  const range = RANGES.some((r) => r.key === rangeRaw) ? (rangeRaw as RangeKey) : "max";
  return { drop, sell, from, range };
}

export function viewToQuery(v: ViewState): string {
  const p = new URLSearchParams();
  if (v.drop !== DEFAULT_VIEW.drop) p.set("drop", String(v.drop));
  if (v.sell !== DEFAULT_VIEW.sell) p.set("sell", SELL_PARAM[v.sell]);
  if (v.from !== DEFAULT_VIEW.from) p.set("from", v.from);
  if (v.range !== DEFAULT_VIEW.range) p.set("range", v.range);
  const s = p.toString();
  return s ? `?${s}` : "";
}

export interface Point {
  time: string;
  value: number;
}

export interface ChartData {
  mode: "pct" | "log"; // pct: % change from the left edge; log: dollar value on a log scale
  strategy: Point[];
  qqq: Point[];
  tqqq: Point[];
  holdingSpans: Array<{ from: string; to: string }>;
  markers: Array<{ time: string; kind: "buy" | "sell" }>;
  simulatedUntil: string | null; // last date drawn with simulated TQQQ, if any are in view
  rangeKey: RangeKey;
}

/** Index of the first point in the chosen window. */
export function windowStart(dates: string[], range: RangeKey): number {
  const r = RANGES.find((x) => x.key === range)!;
  if (r.months === null) return 0;
  const from = addMonths(dates[dates.length - 1], -r.months);
  const i = dates.findIndex((d) => d >= from);
  return Math.max(0, i);
}

export function buildChartData(run: RunResult, holdQ: HoldResult, holdT: HoldResult, range: RangeKey): ChartData {
  const i0 = windowStart(run.dates, range);
  const dates = run.dates.slice(i0);
  const mode = range === "max" ? "log" : "pct";
  const line = (values: number[]): Point[] => {
    const v = values.slice(i0);
    const base = v[0];
    return dates.map((time, k) => ({ time, value: mode === "pct" ? (v[k] / base - 1) * 100 : v[k] }));
  };

  const first = dates[0];
  const last = dates[dates.length - 1];
  const holdingSpans: ChartData["holdingSpans"] = [];
  const markers: ChartData["markers"] = [];
  for (const t of run.trades) {
    const end = t.sellDate ?? last;
    if (end < first || t.buyDate > last) continue;
    holdingSpans.push({ from: t.buyDate < first ? first : t.buyDate, to: end > last ? last : end });
    if (t.buyDate >= first) markers.push({ time: t.buyDate, kind: "buy" });
    if (t.sellDate && t.sellDate >= first && t.sellDate <= last) markers.push({ time: t.sellDate, kind: "sell" });
  }

  let simulatedUntil: string | null = null;
  if (first < REAL_TQQQ_FROM) {
    const lastSim = [...dates].reverse().find((d) => d < REAL_TQQQ_FROM);
    simulatedUntil = lastSim ?? null;
  }

  return {
    mode,
    strategy: line(run.values),
    qqq: line(holdQ.values),
    tqqq: line(holdT.values),
    holdingSpans,
    markers,
    simulatedUntil,
    rangeKey: range,
  };
}

export interface PriceChartData {
  log: boolean; // log scale for the long view
  qqq: Point[];
  tqqq: Point[];
  holdingSpans: ChartData["holdingSpans"];
  markers: ChartData["markers"];
  simulatedUntil: string | null;
  rangeKey: RangeKey;
}

/** QQQ and TQQQ prices over the same window as the strategy chart, with that version's trades. */
export function buildPriceData(
  series: { dates: string[]; qqq: number[]; tqqq: number[] },
  strategy: ChartData,
): PriceChartData {
  const from = strategy.strategy[0].time;
  const i0 = series.dates.indexOf(from);
  const n = strategy.strategy.length;
  const pts = (arr: number[]) => series.dates.slice(i0, i0 + n).map((time, k) => ({ time, value: arr[i0 + k] }));
  return {
    log: strategy.rangeKey === "max",
    qqq: pts(series.qqq),
    tqqq: pts(series.tqqq),
    holdingSpans: strategy.holdingSpans,
    markers: strategy.markers,
    simulatedUntil: strategy.simulatedUntil,
    rangeKey: strategy.rangeKey,
  };
}
