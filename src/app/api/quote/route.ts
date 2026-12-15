import { fetchQuotes, type QuotesResponse } from "@/lib/quotes";

// One upstream request per ~60 seconds, shared by every visitor:
// Vercel's CDN caches this response for 60 s (Vercel-CDN-Cache-Control), and within
// one server instance concurrent and repeat calls reuse the same result.
// Browsers don't cache it (no-store), so each poll asks the CDN for the shared copy.
const TTL_MS = 60_000;
let cached: { at: number; data: Promise<QuotesResponse> } | null = null;

export const dynamic = "force-dynamic";

export async function GET() {
  const now = Date.now();
  if (!cached || now - cached.at > TTL_MS) {
    cached = { at: now, data: fetchQuotes() };
  }
  const data = await cached.data;
  if (!data.ok) console.error("Quote fetch failed:", data.error);
  if (!data.ok) cached = { at: now - TTL_MS + 15_000, data: cached.data }; // retry failures sooner
  return Response.json(
    { ...data, error: data.ok ? undefined : "Live prices unavailable" }, // upstream details stay in the server log
    {
      headers: {
        "Cache-Control": "no-store",
        "Vercel-CDN-Cache-Control": data.ok ? "max-age=60" : "max-age=15",
      },
    },
  );
}
