// Parsing and checking the price files.
// Source files are tab-separated with a header row: "Date\tClose",
// dates like "12/14/2026 16:00:00" (US month/day/year).

export const FIRST_DATE = "1999-03-10"; // QQQ launch; earlier rows are ignored
export const REAL_TQQQ_FROM = "2010-02-11"; // TQQQ launch; earlier TQQQ prices are simulated

export interface Series {
  dates: string[]; // ISO "YYYY-MM-DD", ascending, one per trading day
  qqq: number[];
  tqqq: number[];
}

export interface History extends Series {
  asOf: string; // last date in the data
  fetchedAt: string; // when the files were downloaded (ISO timestamp)
}

/** Parse one source file into a date -> close map. Throws on malformed rows. */
export function parseTsv(text: string): Map<string, number> {
  const out = new Map<string, number>();
  const lines = text.split(/\r?\n/);
  const header = lines[0]?.split("\t").map((s) => s.trim().toLowerCase());
  if (!header || header[0] !== "date" || header[1] !== "close") {
    throw new Error(`Unexpected header: ${lines[0]}`);
  }
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    const [rawDate, rawClose] = line.split("\t");
    const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(rawDate ?? "");
    if (!m) throw new Error(`Bad date on line ${i + 1}: ${rawDate}`);
    const iso = `${m[3]}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}`;
    const close = Number(rawClose);
    if (!Number.isFinite(close) || close <= 0) {
      throw new Error(`Bad close on line ${i + 1}: ${rawClose}`);
    }
    if (out.has(iso)) throw new Error(`Duplicate date ${iso}`);
    out.set(iso, close);
  }
  return out;
}

/** Join the two files on date, keeping rows from FIRST_DATE on. Dates must match exactly. */
export function joinSeries(qqq: Map<string, number>, tqqq: Map<string, number>): Series {
  const qDates = [...qqq.keys()].filter((d) => d >= FIRST_DATE).sort();
  const tDates = new Set([...tqqq.keys()].filter((d) => d >= FIRST_DATE));
  const missing = qDates.filter((d) => !tDates.has(d));
  if (missing.length || tDates.size !== qDates.length) {
    throw new Error(
      `QQQ and TQQQ dates differ (${qDates.length} vs ${tDates.size}; e.g. ${missing.slice(0, 3).join(", ")})`,
    );
  }
  return {
    dates: qDates,
    qqq: qDates.map((d) => qqq.get(d)!),
    tqqq: qDates.map((d) => tqqq.get(d)!),
  };
}

export function seriesFromTsv(qqqText: string, tqqqText: string): Series {
  return joinSeries(parseTsv(qqqText), parseTsv(tqqqText));
}
