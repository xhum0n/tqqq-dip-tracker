"use client";

import { useEffect, useState } from "react";
import type { Series } from "@/lib/data";
import { computeLive, type LiveView } from "@/lib/live";
import type { QuotesResponse } from "@/lib/quotes";

const POLL_MS = 60_000;
const TICK_MS = 30_000;

/** Polls /api/quote about once a minute while the page is visible. Null until the first answer. */
export function useLive(series: Series): LiveView | null {
  const [res, setRes] = useState<QuotesResponse | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [now, setNow] = useState<number | null>(null);

  useEffect(() => {
    let stop = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = async () => {
      try {
        const r = await fetch("/api/quote", { cache: "no-store" });
        const j = (await r.json()) as QuotesResponse;
        // Keep the last good quotes if a later fetch fails; they will show as delayed.
        if (!stop) setRes((prev) => (j.ok || !prev?.ok ? j : prev));
      } catch {
        if (!stop) setRes((prev) => prev ?? { ok: false, source: null, fetchedAt: Date.now(), quotes: {} });
      } finally {
        if (!stop) {
          setLoaded(true);
          setNow(Date.now());
        }
      }
    };
    const schedule = () => {
      clearTimeout(timer);
      timer = setTimeout(async () => {
        if (document.visibilityState === "visible") await load();
        if (!stop) schedule();
      }, POLL_MS);
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") {
        load();
        schedule();
      }
    };
    load();
    schedule();
    const tick = setInterval(() => setNow(Date.now()), TICK_MS);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stop = true;
      clearTimeout(timer);
      clearInterval(tick);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  if (!loaded || now === null) return null;
  return computeLive(series, res, now);
}
