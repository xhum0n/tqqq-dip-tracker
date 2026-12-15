import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchQuotes } from "../src/lib/quotes";

const yahoo = (price: number, prev: number) => ({
  chart: { result: [{ meta: { regularMarketPrice: price, previousClose: prev, regularMarketTime: 1797282000 } }] },
});
const finnhub = (c: number, pc: number) => ({ c, pc, t: 1797282000, d: c - pc, dp: 0 });

function mockFetch(handler: (url: string, init?: RequestInit) => unknown) {
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const body = handler(url, init);
    if (body instanceof Error) return new Response("nope", { status: 500 });
    return new Response(JSON.stringify(body), { status: 200 });
  }));
}

afterEach(() => vi.unstubAllGlobals());

describe("fetchQuotes", () => {
  it("uses Yahoo when no Finnhub key is set", async () => {
    mockFetch((url) => (url.includes("QQQ?") && !url.includes("TQQQ") ? yahoo(631.8, 640.57) : yahoo(44.06, 45.92)));
    const r = await fetchQuotes({});
    expect(r.ok).toBe(true);
    expect(r.source).toBe("yahoo");
    expect(r.quotes.QQQ).toEqual({ price: 631.8, previousClose: 640.57, time: 1797282000000 });
    expect(r.quotes.TQQQ?.price).toBe(44.06);
  });

  it("prefers Finnhub when a key is set, sending the key in a header, not the URL", async () => {
    const seen: Array<{ url: string; key: string | null }> = [];
    mockFetch((url, init) => {
      seen.push({ url, key: new Headers(init?.headers).get("X-Finnhub-Token") });
      return url.includes("=TQQQ") ? finnhub(44.06, 45.92) : finnhub(631.8, 640.57);
    });
    const r = await fetchQuotes({ FINNHUB_API_KEY: "test-key" });
    expect(r.source).toBe("finnhub");
    expect(r.quotes.QQQ?.price).toBe(631.8);
    expect(seen.every((s) => s.key === "test-key" && !s.url.includes("test-key"))).toBe(true);
  });

  it("falls back to Yahoo when Finnhub fails", async () => {
    mockFetch((url) => (url.includes("finnhub") ? new Error("down") : url.includes("/TQQQ") ? yahoo(44, 45) : yahoo(630, 640)));
    const r = await fetchQuotes({ FINNHUB_API_KEY: "k" });
    expect(r.source).toBe("yahoo");
  });

  it("rejects implausible quotes and reports failure", async () => {
    mockFetch(() => yahoo(1000, 400)); // +150% in a day
    const r = await fetchQuotes({});
    expect(r.ok).toBe(false);
    expect(r.quotes).toEqual({});
  });
});
