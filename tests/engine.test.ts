import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { seriesFromTsv, type Series } from "../src/lib/data";
import {
  addMonths,
  metrics,
  runHold,
  runStrategy,
  START_DATES,
  type Drop,
  type SellRule,
  type StartKey,
} from "../src/lib/engine";

// Fixed copy of the source files as downloaded on 2026-12-15 (last row 2026-12-14).
const fixture = (name: string) => readFileSync(join(import.meta.dirname, "fixtures", name), "utf8");
const series = seriesFromTsv(fixture("qqq-2026-12-14.tsv"), fixture("tqqq-2026-12-14.tsv"));

const TOLERANCE = 0.005; // within 0.5%

// Expected end values of $10,000 and trade counts (including open trades).
const EXPECTED: Array<[Drop, SellRule, StartKey, number, number]> = [
  [15, "high", "1999", 1_305, 8],
  [15, "high", "2010", 116_726, 8],
  [15, "gain50", "1999", 5_667, 2],
  [15, "gain50", "2010", 206_857, 8],
  [15, "months12", "1999", 2_920, 15],
  [15, "months12", "2010", 469_178, 8],
  [20, "high", "1999", 1_353, 5],
  [20, "high", "2010", 66_755, 4],
  [20, "gain50", "1999", 4_041, 1],
  [20, "gain50", "2010", 59_418, 4],
  [20, "months12", "1999", 245, 8],
  [20, "months12", "2010", 127_992, 4],
];

describe("fixture data", () => {
  it("starts at QQQ launch and ends on 2026-12-14", () => {
    expect(series.dates[0]).toBe("1999-03-10");
    expect(series.dates.at(-1)).toBe("2026-12-14");
    expect(series.qqq.length).toBe(series.dates.length);
    expect(series.tqqq.length).toBe(series.dates.length);
  });
});

describe("strategy end values match the reference results", () => {
  it.each(EXPECTED)("%i%% / %s from %s -> $%i, %i trades", (drop, sell, start, value, trades) => {
    const run = runStrategy(series, { drop, sell, start: START_DATES[start] });
    const m = metrics(run.dates, run.values, run.trades);
    expect(Math.abs(m.endValue / value - 1)).toBeLessThan(TOLERANCE);
    expect(m.trades).toBe(trades);
  });
});

describe("buy and hold match the reference results", () => {
  it.each([
    ["qqq", "1999", 146_991],
    ["qqq", "2010", 167_042],
    ["tqqq", "1999", 11_299],
    ["tqqq", "2010", 2_147_328],
  ] as const)("hold %s from %s -> $%i", (which, start, value) => {
    const h = runHold(series, which, START_DATES[start]);
    expect(Math.abs(h.values.at(-1)! / value - 1)).toBeLessThan(TOLERANCE);
  });
});

describe("15% / new high from 2010 trades", () => {
  it("has the reference buy and sell dates", () => {
    const run = runStrategy(series, { drop: 15, sell: "high", start: START_DATES["2010"] });
    expect(run.trades.map((t) => [t.buyDate, t.sellDate])).toEqual([
      ["2010-07-01", "2010-10-14"],
      ["2011-08-09", "2012-01-19"],
      ["2016-02-09", "2016-07-28"],
      ["2018-12-18", "2019-04-15"],
      ["2020-03-10", "2020-06-04"],
      ["2022-01-28", "2023-12-14"],
      ["2025-04-04", "2025-06-25"],
      ["2026-11-20", null],
    ]);
    expect(run.status.holding).toBe(true);
    expect(run.status.openTrade?.buyDate).toBe("2026-11-20");
  });
});

describe("rule mechanics", () => {
  it("buys at the close of the trading day after the signal", () => {
    for (const drop of [15, 20] as Drop[]) {
      const run = runStrategy(series, { drop, sell: "high", start: START_DATES["1999"] });
      for (const t of run.trades) {
        const i = series.dates.indexOf(t.buySignalDate);
        expect(series.dates[i + 1]).toBe(t.buyDate);
        expect(t.buyPrice).toBe(series.tqqq[i + 1]);
        expect(series.qqq[i]).toBeLessThanOrEqual(t.refHigh * (1 - drop / 100));
      }
    }
  });

  it("sells at the close of the trading day after the sell signal, never before the day after the buy", () => {
    for (const sell of ["high", "gain50", "months12"] as SellRule[]) {
      const run = runStrategy(series, { drop: 15, sell, start: START_DATES["1999"] });
      for (const t of run.trades.filter((x) => !x.open)) {
        const s = series.dates.indexOf(t.sellSignalDate!);
        expect(series.dates[s + 1]).toBe(t.sellDate);
        expect(t.sellSignalDate! > t.buyDate).toBe(true);
        if (sell === "high") expect(series.qqq[s]).toBeGreaterThanOrEqual(t.refHigh);
        if (sell === "gain50") expect(series.tqqq[s]).toBeGreaterThanOrEqual(1.5 * t.buyPrice);
        if (sell === "months12") {
          expect(t.sellSignalDate! >= addMonths(t.buyDate, 12)).toBe(true);
          expect(series.dates[s - 1] < addMonths(t.buyDate, 12)).toBe(true);
        }
      }
    }
  });

  it("resets the reference high to the sale-day close", () => {
    // Tiny synthetic series: peak 100, drop to 80 (signal), buy, recover to 100 (sell signal), sell at 101.
    const s: Series = {
      dates: ["2020-01-01", "2020-01-02", "2020-01-03", "2020-01-06", "2020-01-07", "2020-01-08", "2020-01-09"],
      qqq: [100, 84, 85, 100, 101, 90, 86],
      tqqq: [10, 6, 6.2, 9, 9.3, 7, 6],
    };
    const run = runStrategy(s, { drop: 15, sell: "high", start: "2020-01-01" });
    expect(run.trades[0].buyDate).toBe("2020-01-03");
    expect(run.trades[0].sellDate).toBe("2020-01-07");
    // New reference = 101 (sale-day close). 86 is 14.9% below it: no signal yet.
    expect(run.status.refHigh).toBe(101);
    expect(run.status.pending).toBeNull();
    expect(run.status.buyTriggerQqq).toBeCloseTo(85.85);
  });

  it("records a pending signal from the last close without trading on it", () => {
    const s: Series = {
      dates: ["2020-01-01", "2020-01-02"],
      qqq: [100, 85],
      tqqq: [10, 6],
    };
    const run = runStrategy(s, { drop: 15, sell: "high", start: "2020-01-01" });
    expect(run.trades).toHaveLength(0);
    expect(run.status.pending).toEqual({ kind: "buy", signalDate: "2020-01-02" });
    expect(run.values.at(-1)).toBe(10_000);
  });

  it("clamps 12 months to the end of shorter months", () => {
    expect(addMonths("2020-02-29", 12)).toBe("2021-02-28");
    expect(addMonths("2025-04-04", 12)).toBe("2026-04-04");
    expect(addMonths("2019-12-31", 2)).toBe("2020-02-29");
  });
});

describe("metrics", () => {
  it("computes return per year and worst fall", () => {
    const m = metrics(["2020-01-01", "2021-01-01", "2022-01-01"], [100, 50, 121]);
    expect(m.maxDrawdown).toBeCloseTo(-0.5);
    expect(m.cagr).toBeCloseTo(0.1, 2);
  });
});

describe("formatting", async () => {
  const { fmtPct } = await import("../src/lib/format");
  it("never shows a partial loss as -100%", () => {
    expect(fmtPct(-0.9963, 0)).toBe("−99.6%");
    expect(fmtPct(-1, 0)).toBe("−100%");
    expect(fmtPct(0.123)).toBe("+12.3%");
    expect(fmtPct(-0.00001)).toBe("0.0%");
  });
});
