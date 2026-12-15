// US stock market (NYSE/Nasdaq) calendar and clock, in New York time.
//
// Holidays and 1 pm early closes follow the exchange's standing rules, so no
// yearly table needs updating. One-off closures (for example a national day of
// mourning) can't be predicted; add them to SPECIAL_CLOSURES when announced.

export const SPECIAL_CLOSURES = new Set<string>([
  "2001-09-11", "2001-09-12", "2001-09-13", "2001-09-14", // September 11
  "2004-06-11", // President Reagan
  "2007-01-02", // President Ford
  "2012-10-29", "2012-10-30", // Hurricane Sandy
  "2018-12-05", // President G.H.W. Bush
  "2025-01-09", // President Carter
]);

const TZ = "America/New_York";
const OPEN_MIN = 9 * 60 + 30;
const CLOSE_MIN = 16 * 60;
const EARLY_CLOSE_MIN = 13 * 60;

// ---- date helpers on ISO "YYYY-MM-DD" strings (calendar dates, no time zone) ----

function iso(y: number, m: number, d: number): string {
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}
function parts(date: string): [number, number, number] {
  const [y, m, d] = date.split("-").map(Number);
  return [y, m, d];
}
/** 0 = Sunday ... 6 = Saturday */
export function weekday(date: string): number {
  const [y, m, d] = parts(date);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}
export function addDays(date: string, n: number): string {
  const [y, m, d] = parts(date);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return iso(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
}
/** nth weekday (0=Sun) of a month; n = -1 for the last one */
function nthWeekday(y: number, m: number, wd: number, n: number): string {
  if (n > 0) {
    const first = weekday(iso(y, m, 1));
    return iso(y, m, 1 + ((wd - first + 7) % 7) + (n - 1) * 7);
  }
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const last = weekday(iso(y, m, lastDay));
  return iso(y, m, lastDay - ((last - wd + 7) % 7));
}
/** Easter Sunday (Gregorian), anonymous algorithm */
function easter(y: number): string {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100;
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return iso(y, month, day);
}
/** Saturday holidays move to Friday, Sunday holidays to Monday. */
function observed(date: string): string {
  const wd = weekday(date);
  return wd === 6 ? addDays(date, -1) : wd === 0 ? addDays(date, 1) : date;
}

const holidayCache = new Map<number, Set<string>>();

/** Full-day market holidays in a year. */
export function holidays(y: number): Set<string> {
  const cached = holidayCache.get(y);
  if (cached) return cached;
  const h = new Set<string>();
  // New Year's Day: a Saturday holiday is not moved back into the old year.
  const ny = iso(y, 1, 1);
  if (weekday(ny) !== 6) h.add(observed(ny));
  h.add(nthWeekday(y, 1, 1, 3)); // Martin Luther King Jr. Day
  h.add(nthWeekday(y, 2, 1, 3)); // Washington's Birthday
  h.add(addDays(easter(y), -2)); // Good Friday
  h.add(nthWeekday(y, 5, 1, -1)); // Memorial Day
  if (y >= 2022) h.add(observed(iso(y, 6, 19))); // Juneteenth
  h.add(observed(iso(y, 7, 4))); // Independence Day
  h.add(nthWeekday(y, 9, 1, 1)); // Labor Day
  h.add(nthWeekday(y, 11, 4, 4)); // Thanksgiving
  h.add(observed(iso(y, 12, 25))); // Christmas
  holidayCache.set(y, h);
  return h;
}

/** 1 pm early closes: 3 Jul and 24 Dec when Mon-Thu, and the day after Thanksgiving. */
export function isEarlyClose(date: string): boolean {
  const [y, m, d] = parts(date);
  const wd = weekday(date);
  if (m === 7 && d === 3 && wd >= 1 && wd <= 4) return true;
  if (m === 12 && d === 24 && wd >= 1 && wd <= 4) return true;
  return date === addDays(nthWeekday(y, 11, 4, 4), 1);
}

export function isTradingDay(date: string): boolean {
  const wd = weekday(date);
  if (wd === 0 || wd === 6) return false;
  if (SPECIAL_CLOSURES.has(date)) return false;
  return !holidays(parts(date)[0]).has(date);
}

export function nextTradingDay(date: string): string {
  let d = addDays(date, 1);
  while (!isTradingDay(d)) d = addDays(d, 1);
  return d;
}

export function prevTradingDay(date: string): string {
  let d = addDays(date, -1);
  while (!isTradingDay(d)) d = addDays(d, -1);
  return d;
}

/** Trading days from `from` to `to`, inclusive. */
export function tradingDaysBetween(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) if (isTradingDay(d)) out.push(d);
  return out;
}

// ---- clock ----

const nyFmt = new Intl.DateTimeFormat("en-US", {
  timeZone: TZ,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

/** New York calendar date and minutes after midnight for an instant. */
export function nyTime(ms: number): { date: string; minutes: number } {
  const p = Object.fromEntries(nyFmt.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, minutes: Number(p.hour) * 60 + Number(p.minute) };
}

/** The instant of a New York wall-clock time. */
export function nyInstant(date: string, minutes: number): number {
  const [y, m, d] = parts(date);
  const guess = Date.UTC(y, m - 1, d, Math.floor(minutes / 60), minutes % 60);
  // New York is UTC-5 or UTC-4; find the offset that round-trips.
  for (const offsetH of [5, 4]) {
    const t = guess + offsetH * 3_600_000;
    const back = nyTime(t);
    if (back.date === date && back.minutes === minutes) return t;
  }
  return guess + 5 * 3_600_000;
}

export function closeMinutes(date: string): number {
  return isEarlyClose(date) ? EARLY_CLOSE_MIN : CLOSE_MIN;
}

export interface MarketClock {
  open: boolean;
  today: string; // New York date now
  /** Trading day whose session is open now, or the next one to open. */
  session: string;
  opensAt: number; // ms
  closesAt: number; // ms
  earlyClose: boolean;
  /** Most recent trading day whose official close has happened. */
  lastClosedSession: string;
}

export function marketClock(now: number): MarketClock {
  const { date, minutes } = nyTime(now);
  const trading = isTradingDay(date);
  const open = trading && minutes >= OPEN_MIN && minutes < closeMinutes(date);
  const beforeOpen = trading && minutes < OPEN_MIN;
  const session = open || beforeOpen ? date : nextTradingDay(date);
  const closedToday = trading && minutes >= closeMinutes(date);
  return {
    open,
    today: date,
    session,
    opensAt: nyInstant(session, OPEN_MIN),
    closesAt: nyInstant(session, closeMinutes(session)),
    earlyClose: isEarlyClose(session),
    lastClosedSession: closedToday ? date : prevTradingDay(date),
  };
}
