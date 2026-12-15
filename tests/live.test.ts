import { describe, expect, it } from "vitest";
import type { Series } from "../src/lib/data";
import { runStrategy } from "../src/lib/engine";
import { computeLive, withProvisional } from "../src/lib/live";
import { nyInstant } from "../src/lib/market";
import type { QuotesResponse } from "../src/lib/quotes";

// Adjusted history ending Mon 14 Dec 2026. Adjusted closes differ from raw ones
// (here by a factor of 0.98, as after a dividend).
const series: Series = {
  dates: ["2026-12-10", "2026-12-11", "2026-12-14"],
  qqq: [98, 98, 98],
  tqqq: [49, 49, 49],
};
const at = (date: string, hh: number, mm: number) => nyInstant(date, hh * 60 + mm);
const quotes = (time: number, qPrice: number, tPrice: number, fetchedAt = time): QuotesResponse => ({
  ok: true,
  source: "yahoo",
  fetchedAt,
  quotes: {
    QQQ: { price: qPrice, previousClose: 100, time },
    TQQQ: { price: tPrice, previousClose: 50, time },
  },
});

describe("live view", () => {
  it("applies today's raw move to the last adjusted close", () => {
    const now = at("2026-12-15", 11, 0);
    const live = computeLive(series, quotes(now - 5_000, 90, 35), now);
    expect(live.state).toBe("open");
    expect(live.provisional?.date).toBe("2026-12-15");
    expect(live.provisional?.qqq).toBeCloseTo(98 * 0.9); // -10% on the adjusted close
    expect(live.provisional?.tqqq).toBeCloseTo(49 * 0.7);
    expect(live.qqqToLive).toBeCloseTo(100 / 98);
  });

  it("marks quotes older than 15 minutes during the session as delayed", () => {
    const now = at("2026-12-15", 11, 0);
    expect(computeLive(series, quotes(now - 20 * 60_000, 99, 49), now).state).toBe("delayed");
  });

  it("is closed overnight, and uses no provisional day once the history has that close", () => {
    const now = at("2026-12-14", 20, 0);
    const live = computeLive(series, quotes(at("2026-12-14", 16, 0), 100, 50), now);
    expect(live.state).toBe("closed");
    expect(live.provisional).toBeNull();
  });

  it("pauses live values when the history is behind", () => {
    const now = at("2026-12-16", 11, 0);
    const live = computeLive(series, quotes(now, 99, 49), now);
    expect(live.provisional).toBeNull();
    expect(live.note).toMatch(/paused/);
  });

  it("reports unavailable without quotes", () => {
    const live = computeLive(series, { ok: false, source: null, fetchedAt: 0, quotes: {} }, at("2026-12-15", 11, 0));
    expect(live.state).toBe("unavailable");
  });

  it("previews a signal without recording a trade in the official run", () => {
    const now = at("2026-12-15", 11, 0);
    const live = computeLive(series, quotes(now, 84, 30), now); // QQQ -16% from its high
    const official = runStrategy(series, { drop: 15, sell: "high", start: "2026-12-10" });
    const preview = runStrategy(withProvisional(series, live), { drop: 15, sell: "high", start: "2026-12-10" });
    expect(official.status.pending).toBeNull();
    expect(official.trades).toHaveLength(0);
    expect(preview.status.pending).toEqual({ kind: "buy", signalDate: "2026-12-15" });
    expect(preview.trades).toHaveLength(0);
  });
});
