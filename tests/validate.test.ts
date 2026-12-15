import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { seriesFromTsv, type Series } from "../src/lib/data";
import { nyInstant } from "../src/lib/market";
import { checkRefresh } from "../src/lib/validate";

const fixture = (name: string) => readFileSync(join(import.meta.dirname, "fixtures", name), "utf8");
const good = seriesFromTsv(fixture("qqq-2026-12-14.tsv"), fixture("tqqq-2026-12-14.tsv"));
const n = good.dates.length;
// 15 Dec 2026, 6:15 pm New York: the 15 Dec close has happened.
const evening = nyInstant("2026-12-15", 18 * 60 + 15);

const copy = (s: Series): Series => ({ dates: [...s.dates], qqq: [...s.qqq], tqqq: [...s.tqqq] });
const withDay = (s: Series, date: string, q: number, t: number): Series => ({
  dates: [...s.dates, date],
  qqq: [...s.qqq, q],
  tqqq: [...s.tqqq, t],
});

describe("refresh checks", () => {
  it("accepts the fixed copy and a normal new day", () => {
    expect(checkRefresh(null, good, evening).ok).toBe(true);
    const next = withDay(good, "2026-12-15", good.qqq[n - 1] * 1.01, good.tqqq[n - 1] * 1.03);
    const r = checkRefresh(good, next, evening);
    expect(r.ok).toBe(true);
    expect(r.series.dates.at(-1)).toBe("2026-12-15");
  });

  it("accepts changed old prices (new dividend adjustments)", () => {
    const adjusted = copy(good);
    adjusted.qqq = adjusted.qqq.map((p) => p * 0.995);
    expect(checkRefresh(good, adjusted, evening).ok).toBe(true);
  });

  it("rejects a missing trading day", () => {
    const s = copy(good);
    const i = s.dates.indexOf("2020-03-16");
    s.dates.splice(i, 1);
    s.qqq.splice(i, 1);
    s.tqqq.splice(i, 1);
    const r = checkRefresh(good, s, evening);
    expect(r.ok).toBe(false);
    expect(r.problems.join(" ")).toMatch(/Missing 1 trading day.*2020-03-16/);
  });

  it("rejects a QQQ move over 20%", () => {
    const s = copy(good);
    s.qqq[n - 1] = s.qqq[n - 2] * 1.25;
    const r = checkRefresh(good, s, evening);
    expect(r.ok).toBe(false);
    expect(r.problems.join(" ")).toMatch(/more than 20%.*2026-12-14/);
  });

  it("rejects data that ends earlier than the current data", () => {
    const shorter: Series = { dates: good.dates.slice(0, -1), qqq: good.qqq.slice(0, -1), tqqq: good.tqqq.slice(0, -1) };
    expect(checkRefresh(good, shorter, evening).problems.join(" ")).toMatch(/before the current data/);
  });

  it("rejects rows on non-trading days", () => {
    const s = withDay(good, "2026-12-19", good.qqq[n - 1], good.tqqq[n - 1]); // a Saturday
    expect(checkRefresh(good, s, nyInstant("2026-12-21", 19 * 60)).ok).toBe(false);
  });

  it("ignores an intraday row for a session that hasn't closed", () => {
    const s = withDay(good, "2026-12-15", good.qqq[n - 1], good.tqqq[n - 1]);
    const midday = nyInstant("2026-12-15", 12 * 60);
    const r = checkRefresh(good, s, midday);
    expect(r.ok).toBe(true);
    expect(r.series.dates.at(-1)).toBe("2026-12-14");
    // Just after the close it still waits 30 minutes.
    expect(checkRefresh(good, s, nyInstant("2026-12-15", 16 * 60 + 10)).series.dates.at(-1)).toBe("2026-12-14");
    expect(checkRefresh(good, s, nyInstant("2026-12-15", 16 * 60 + 45)).series.dates.at(-1)).toBe("2026-12-15");
  });
});
