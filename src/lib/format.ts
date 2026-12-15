const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-11-20" -> "20 Nov 2026" */
export function fmtDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const [y, m, d] = iso.split("-").map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

/** "2026-11-20" -> "Nov 2026" */
export function fmtMonth(iso: string): string {
  const [y, m] = iso.split("-").map(Number);
  return `${MONTHS[m - 1]} ${y}`;
}

export function fmtMoney(v: number): string {
  return "$" + Math.round(v).toLocaleString("en-US");
}

/** Compact dollars for axes: $1.2k, $2.1M */
export function fmtMoneyShort(v: number): string {
  const a = Math.abs(v);
  if (a >= 1e6) return `$${(v / 1e6).toFixed(a >= 1e7 ? 0 : 1)}M`;
  if (a >= 1e3) return `$${(v / 1e3).toFixed(a >= 1e4 ? 0 : 1)}k`;
  return `$${Math.round(v)}`;
}

export function fmtPrice(v: number): string {
  return "$" + v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** 0.1234 -> "+12.3%" (sign always shown unless `signed` is false) */
export function fmtPct(v: number, digits = 1, signed = true): string {
  // Never round a loss short of -100% up to "-100%": add digits until it shows.
  while (digits < 3 && v > -1 && Number((v * 100).toFixed(digits)) <= -100) digits++;
  const s = (v * 100).toFixed(digits);
  const clean = s === `-${(0).toFixed(digits)}` ? (0).toFixed(digits) : s; // no "-0.0%"
  const sign = signed && v > 0 && Number(clean) !== 0 ? "+" : "";
  return `${sign}${clean.replace("-", "−")}%`;
}

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** "2026-12-15" -> "Tue 15 Dec" */
export function fmtDay(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return `${DAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]} ${d} ${MONTHS[m - 1]}`;
}

const etFmt = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" });

/** An instant as New York clock time: "9:30 AM ET" */
export function fmtTimeET(ms: number): string {
  return `${etFmt.format(new Date(ms))} ET`;
}
