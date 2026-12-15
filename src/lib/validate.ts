// Checks a freshly downloaded history before it replaces the last good one.

import { FIRST_DATE, type Series } from "./data";
import { marketClock, tradingDaysBetween } from "./market";

export const MAX_QQQ_DAILY_MOVE = 0.2;
/** A day's row only counts once its close is this long past (the source updates intraday too). */
const SETTLE_MS = 30 * 60_000;

export interface RefreshCheck {
  ok: boolean;
  problems: string[]; // why the new data was rejected
  notes: string[]; // fine, but worth recording
  series: Series; // the new data, without rows for sessions that haven't closed yet
}

export function checkRefresh(prev: Series | null, next: Series, now: number): RefreshCheck {
  const problems: string[] = [];
  const notes: string[] = [];

  // Drop rows for a session that hasn't officially closed (the source also publishes intraday prices).
  const cutoff = marketClock(now - SETTLE_MS).lastClosedSession;
  const keep = next.dates.findIndex((d) => d > cutoff);
  const series: Series =
    keep < 0
      ? next
      : { dates: next.dates.slice(0, keep), qqq: next.qqq.slice(0, keep), tqqq: next.tqqq.slice(0, keep) };
  if (keep >= 0) notes.push(`Ignored ${next.dates.length - keep} row(s) after ${cutoff}, the last official close.`);

  const n = series.dates.length;
  if (n === 0) return { ok: false, problems: ["No rows on or after " + FIRST_DATE], notes, series };
  const first = series.dates[0];
  const last = series.dates[n - 1];

  if (first !== FIRST_DATE) problems.push(`Data starts on ${first}, expected ${FIRST_DATE}.`);

  // Every trading day present, no extra days.
  const expected = tradingDaysBetween(FIRST_DATE, last);
  const have = new Set(series.dates);
  const missing = expected.filter((d) => !have.has(d));
  const expectedSet = new Set(expected);
  const extra = series.dates.filter((d) => !expectedSet.has(d));
  if (missing.length) problems.push(`Missing ${missing.length} trading day(s): ${list(missing)}.`);
  if (extra.length) problems.push(`Rows on ${extra.length} non-trading day(s): ${list(extra)}.`);

  // Implausible QQQ moves.
  const jumps: string[] = [];
  for (let i = 1; i < n; i++) {
    const move = series.qqq[i] / series.qqq[i - 1] - 1;
    if (Math.abs(move) > MAX_QQQ_DAILY_MOVE) jumps.push(`${series.dates[i]} (${(move * 100).toFixed(1)}%)`);
  }
  if (jumps.length) problems.push(`QQQ moved more than 20% in a day: ${list(jumps)}.`);

  for (const [name, arr] of [["QQQ", series.qqq], ["TQQQ", series.tqqq]] as const) {
    if (arr.some((v) => !Number.isFinite(v) || v <= 0)) problems.push(`${name} has a missing or non-positive price.`);
  }

  if (prev && prev.dates.length) {
    const prevLast = prev.dates[prev.dates.length - 1];
    if (last < prevLast) problems.push(`New data ends on ${last}, before the current data (${prevLast}).`);
    else if (last === prevLast) notes.push(`No new trading day since ${prevLast}.`);
  }
  if (last < cutoff) notes.push(`The source's last close is ${last}; the market's last close was ${cutoff}.`);

  return { ok: problems.length === 0, problems, notes, series };
}

function list(items: string[]): string {
  return items.length <= 5 ? items.join(", ") : `${items.slice(0, 5).join(", ")} and ${items.length - 5} more`;
}
