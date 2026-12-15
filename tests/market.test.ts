import { describe, expect, it } from "vitest";
import history from "../data/history.json";
import {
  holidays,
  isEarlyClose,
  marketClock,
  nextTradingDay,
  nyInstant,
  tradingDaysBetween,
} from "../src/lib/market";

describe("market calendar", () => {
  it("matches every trading day in the price history since 1999", () => {
    const cal = tradingDaysBetween(history.dates[0], history.dates[history.dates.length - 1]);
    expect(cal).toEqual(history.dates);
  });

  it("has the published NYSE holidays for 2026 and 2027", () => {
    expect([...holidays(2026)].sort()).toEqual([
      "2026-01-01", "2026-01-19", "2026-02-16", "2026-04-03", "2026-05-25",
      "2026-06-19", "2026-07-03", "2026-09-07", "2026-11-26", "2026-12-25",
    ]);
    expect([...holidays(2027)].sort()).toEqual([
      "2027-01-01", "2027-01-18", "2027-02-15", "2027-03-26", "2027-05-31",
      "2027-06-18", "2027-07-05", "2027-09-06", "2027-11-25", "2027-12-24",
    ]);
    // New Year's Day 2028 is a Saturday: no holiday on Friday 31 Dec 2027.
    expect(holidays(2028).has("2027-12-31")).toBe(false);
    expect(holidays(2027).has("2027-12-31")).toBe(false);
  });

  it("knows the 1 pm early closes", () => {
    for (const d of ["2025-07-03", "2025-11-28", "2025-12-24", "2026-11-27", "2026-12-24", "2028-07-03"])
      expect(isEarlyClose(d), d).toBe(true);
    for (const d of ["2026-07-02", "2026-12-23", "2027-12-23", "2022-07-01", "2026-12-15"])
      expect(isEarlyClose(d), d).toBe(false);
  });

  it("skips weekends and holidays", () => {
    expect(nextTradingDay("2026-12-24")).toBe("2026-12-28");
    expect(nextTradingDay("2026-11-25")).toBe("2026-11-27");
  });
});

describe("market clock", () => {
  const at = (date: string, hh: number, mm: number) => nyInstant(date, hh * 60 + mm);

  it("converts New York wall time across daylight saving", () => {
    expect(new Date(at("2026-12-15", 9, 30)).toISOString()).toBe("2026-12-15T14:30:00.000Z");
    expect(new Date(at("2026-07-15", 9, 30)).toISOString()).toBe("2026-07-15T13:30:00.000Z");
  });

  it("is open during the session and closed outside it", () => {
    expect(marketClock(at("2026-12-15", 9, 29)).open).toBe(false);
    expect(marketClock(at("2026-12-15", 9, 30)).open).toBe(true);
    expect(marketClock(at("2026-12-15", 15, 59)).open).toBe(true);
    expect(marketClock(at("2026-12-15", 16, 0)).open).toBe(false);
    expect(marketClock(at("2026-12-19", 12, 0)).open).toBe(false); // Saturday
    expect(marketClock(at("2026-12-25", 12, 0)).open).toBe(false); // Christmas
  });

  it("closes at 1 pm on early-close days", () => {
    const c = marketClock(at("2026-12-24", 12, 59));
    expect(c.open).toBe(true);
    expect(c.earlyClose).toBe(true);
    expect(marketClock(at("2026-12-24", 13, 0)).open).toBe(false);
  });

  it("tracks the session and the last official close", () => {
    const evening = marketClock(at("2026-12-14", 22, 0));
    expect(evening.lastClosedSession).toBe("2026-12-14");
    expect(evening.session).toBe("2026-12-15");
    const morning = marketClock(at("2026-12-15", 8, 0));
    expect(morning.lastClosedSession).toBe("2026-12-14");
    expect(morning.session).toBe("2026-12-15");
    const xmas = marketClock(at("2026-12-25", 10, 0));
    expect(xmas.lastClosedSession).toBe("2026-12-24");
    expect(xmas.session).toBe("2026-12-28");
  });
});
