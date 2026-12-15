// Daily data refresh: download both source files in full, check them, and only
// then replace data/history.json. On any problem the last good history stays,
// data/status.json records why, and the script exits with code 1 so the
// scheduled job shows as failed.
//
//   tsx scripts/refresh-data.ts
//
// Whole files are reloaded each time because dividends and splits change old prices.

import { readFileSync, writeFileSync } from "node:fs";
import { seriesFromTsv, type History, type Series } from "../src/lib/data";
import { nyTime } from "../src/lib/market";
import type { DataStatus } from "../src/lib/history";
import { checkRefresh } from "../src/lib/validate";

// DATA_SOURCE overrides the source folder, for testing the checks against a local copy.
const SOURCE = process.env.DATA_SOURCE ?? "https://raw.githubusercontent.com/bumbeishvili/tqqq.networthcast.com/main/data";
const FILES = { qqq: `${SOURCE}/synthetic-qqq.tsv`, tqqq: `${SOURCE}/synthetic-tqqq.tsv` };
const HISTORY = "data/history.json";
const STATUS = "data/status.json";


async function download(url: string): Promise<string> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(30_000), cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
      return await res.text();
    } catch (e) {
      lastError = e;
      await new Promise((r) => setTimeout(r, attempt * 5_000));
    }
  }
  throw lastError;
}

function readJson<T>(path: string): T | null {
  try {
    return JSON.parse(readFileSync(path, "utf8")) as T;
  } catch {
    return null;
  }
}

function writeJsonIfChanged(path: string, value: unknown, compare: (old: unknown) => boolean): boolean {
  const old = readJson<unknown>(path);
  if (old !== null && compare(old)) return false;
  writeFileSync(path, JSON.stringify(value) + (path === STATUS ? "\n" : ""));
  return true;
}

function sameSeries(a: Series, b: Series): boolean {
  return (
    a.dates.length === b.dates.length &&
    a.dates.every((d, i) => d === b.dates[i] && a.qqq[i] === b.qqq[i] && a.tqqq[i] === b.tqqq[i])
  );
}

async function main() {
  const now = Date.now();
  const prev = readJson<History>(HISTORY);
  let status: DataStatus;

  try {
    const [qText, tText] = await Promise.all([download(FILES.qqq), download(FILES.tqqq)]);
    const check = checkRefresh(prev, seriesFromTsv(qText, tText), now);
    for (const n of check.notes) console.log("note:", n);
    if (!check.ok) throw new Error(check.problems.join(" "));

    const s = check.series;
    const history: History = { asOf: s.dates[s.dates.length - 1], fetchedAt: new Date(now).toISOString(), ...s };
    const changed = writeJsonIfChanged(HISTORY, history, (old) => sameSeries(old as Series, s));
    console.log(changed ? `Updated history to the ${history.asOf} close.` : "History unchanged.");
    status = { ok: true, asOf: history.asOf, failedOn: null, message: null };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    console.error("Refresh rejected, keeping the last good data:", message);
    status = { ok: false, asOf: prev?.asOf ?? "", failedOn: nyTime(now).date, message };
  }

  writeJsonIfChanged(STATUS, status, (old) => JSON.stringify(old) === JSON.stringify(status));
  if (!status.ok) process.exit(1);
}

main();
