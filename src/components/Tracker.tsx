"use client";

import { useEffect, useMemo, useState } from "react";
import type { Series } from "@/lib/data";
import {
  DROPS,
  metrics,
  runHold,
  runStrategy,
  SELL_LABEL,
  SELL_RULES,
  START_DATES,
  type Drop,
  type Metrics,
  type RunResult,
  type SellRule,
  type StartKey,
  type Trade,
} from "@/lib/engine";
import { fmtDate, fmtDay, fmtMoney, fmtPct, fmtPrice, fmtTimeET } from "@/lib/format";
import type { DataStatus } from "@/lib/history";
import { withProvisional, type LiveView } from "@/lib/live";
import { nextTradingDay } from "@/lib/market";
import { buildChartData, buildPriceData, RANGES, viewToQuery, type ViewState } from "@/lib/view";
import Chart from "./Chart";
import PriceChart from "./PriceChart";
import { useLive } from "./useLive";

const STARTS: StartKey[] = ["2010", "1999"];
const START_LABEL: Record<StartKey, string> = { "2010": "From 2010", "1999": "From 1999" };
const SELL_BUTTON: Record<SellRule, string> = { high: "New high", gain50: "+50%", months12: "12 months" };

type Key = `${Drop}-${SellRule}-${StartKey}`;
type Runs = Map<Key, { run: RunResult; m: Metrics }>;
type Holds = Record<StartKey, { q: ReturnType<typeof runHold>; t: ReturnType<typeof runHold>; mq: Metrics; mt: Metrics }>;

export default function Tracker({
  series,
  asOf,
  dataStatus,
  initialView,
}: {
  series: Series;
  asOf: string;
  dataStatus: DataStatus;
  initialView: ViewState;
}) {
  const [view, setView] = useState<ViewState>(initialView);
  const update = (patch: Partial<ViewState>) => setView((v) => ({ ...v, ...patch }));

  // Keep the URL in step so a shared link opens the same view.
  useEffect(() => {
    window.history.replaceState(null, "", `${window.location.pathname}${viewToQuery(view)}${window.location.hash}`);
  }, [view]);

  // All 12 runs and both holds from both start dates (a few ms).
  const { runs, holds } = useMemo(() => {
    const runs: Runs = new Map();
    for (const from of STARTS)
      for (const drop of DROPS)
        for (const sell of SELL_RULES) {
          const run = runStrategy(series, { drop, sell, start: START_DATES[from] });
          runs.set(`${drop}-${sell}-${from}`, { run, m: metrics(run.dates, run.values, run.trades) });
        }
    const holds = Object.fromEntries(
      STARTS.map((from) => {
        const q = runHold(series, "qqq", START_DATES[from]);
        const t = runHold(series, "tqqq", START_DATES[from]);
        return [from, { q, t, mq: metrics(q.dates, q.values), mt: metrics(t.dates, t.values) }];
      }),
    ) as Holds;
    return { runs, holds };
  }, [series]);

  const sel = runs.get(`${view.drop}-${view.sell}-${view.from}`)!;
  const hold = holds[view.from];
  const chartData = useMemo(() => buildChartData(sel.run, hold.q, hold.t, view.range), [sel, hold, view.range]);
  const priceData = useMemo(() => buildPriceData(series, chartData), [series, chartData]);

  const live = useLive(series);
  const preview = useMemo(
    () =>
      live?.provisional
        ? runStrategy(withProvisional(series, live), { drop: view.drop, sell: view.sell, start: START_DATES[view.from] })
        : null,
    [live, series, view.drop, view.sell, view.from],
  );

  const rangeButtons = (
    <div className="seg seg-sm" role="group" aria-label="Chart range">
      {RANGES.map((r) => (
        <button key={r.key} aria-pressed={view.range === r.key} onClick={() => update({ range: r.key })}>
          {r.label}
        </button>
      ))}
    </div>
  );

  return (
    <>
      <header className="page-head">
        <h1>Road to Radiant</h1>
        <p className="tagline">
          Buy TQQQ when QQQ drops {view.drop}% from its high · <strong>past performance, partly simulated, not financial advice</strong>
        </p>
      </header>

      {!dataStatus.ok && (
        <p className="data-warning" role="alert">
          <strong>Price data not updated</strong> ({dataStatus.message ?? "refresh rejected"}). Showing data to the{" "}
          {fmtDate(asOf)} close.
        </p>
      )}

      <Now run={sel.run} preview={preview} live={live} asOf={asOf} />

      <section className="card controls" aria-label="Version">
        <Control label="Drop">
          {DROPS.map((d) => (
            <button key={d} aria-pressed={view.drop === d} onClick={() => update({ drop: d })}>
              {d}%
            </button>
          ))}
        </Control>
        <Control label="Sell at">
          {SELL_RULES.map((s) => (
            <button key={s} aria-pressed={view.sell === s} onClick={() => update({ sell: s })}>
              {SELL_BUTTON[s]}
            </button>
          ))}
        </Control>
        <Control label="Start">
          {STARTS.map((s) => (
            <button key={s} aria-pressed={view.from === s} onClick={() => update({ from: s })}>
              {s}
            </button>
          ))}
        </Control>
      </section>

      <section className="card" aria-labelledby="chart-h">
        <div className="section-head">
          <h2 id="chart-h">{chartData.mode === "pct" ? "Change" : "Growth of $10,000"}</h2>
          {rangeButtons}
        </div>
        <ul className="legend">
          <li>
            <span className="key key-line key-strategy" /> Strategy
          </li>
          <li>
            <span className="key key-line key-qqq" /> QQQ
          </li>
          <li>
            <span className="key key-line key-tqqq" /> TQQQ
          </li>
          <li>
            <span className="key key-box key-hold" /> In TQQQ
          </li>
          {chartData.simulatedUntil && (
            <li>
              <span className="key key-box key-sim" /> Simulated
            </li>
          )}
        </ul>
        <Chart data={chartData} />
      </section>

      <Results runs={runs} holds={holds} view={view} onPick={(drop, sell) => update({ drop, sell })} />

      <section className="card" aria-labelledby="prices-h">
        <div className="section-head">
          <h2 id="prices-h">QQQ and TQQQ</h2>
          {rangeButtons}
        </div>
        <PriceChart data={priceData} />
        <p className="fine">Prices adjusted for dividends and splits. Arrows: this version&rsquo;s buys and sells.</p>
      </section>

      <Trades trades={sel.run.trades} />

      <details className="card rules">
        <summary>
          <h2>Rules</h2>
        </summary>
        <ul>
          <li>
            <strong>Reference high:</strong> QQQ&rsquo;s highest close since the start, or since the last sale.
          </li>
          <li>
            <strong>Buy:</strong> QQQ closes 15% (or 20%) below it. Buy TQQQ, all in, at the next day&rsquo;s close.
          </li>
          <li>
            <strong>Sell</strong> at the next day&rsquo;s close after one of: QQQ back at the high it fell from (new
            high); TQQQ up 50%; or 12 months after the buy.
          </li>
          <li>One position at a time. Cash earns nothing. No fees or taxes. $10,000 from 10 Mar 1999 or 11 Feb 2010.</li>
          <li>TQQQ before 11 Feb 2010 is simulated from the Nasdaq-100 (3× daily, less costs).</li>
          <li>
            Live prices are provisional: today&rsquo;s move is applied to the last official close, and nothing counts
            until the close is in the data.
          </li>
        </ul>
      </details>

      <footer className="foot">
        Data to the {fmtDate(asOf)} close, from{" "}
        <a href="https://github.com/bumbeishvili/tqqq.networthcast.com">tqqq.networthcast.com</a>. Charts by{" "}
        <a href="https://www.tradingview.com/">TradingView</a>.
      </footer>
    </>
  );
}

function Control({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="control">
      <span className="control-label">{label}</span>
      <div className="seg" role="group" aria-label={label}>
        {children}
      </div>
    </div>
  );
}

// ---- Now: current position, next signal, live prices ----

function Now({ run, preview, live, asOf }: { run: RunResult; preview: RunResult | null; live: LiveView | null; asOf: string }) {
  const s = run.status;
  const t = s.openTrade;
  const k = live?.qqqToLive ?? 1;
  const kt = live?.tqqqToLive ?? 1;

  let headline = s.holding ? "Holding TQQQ" : "In cash";
  if (s.pending) headline = s.pending.kind === "buy" ? "Buying TQQQ" : "Selling TQQQ";

  let trigger: { label: string; value: string };
  if (s.pending) trigger = { label: "Trades at close", value: fmtDay(nextTradingDay(s.pending.signalDate)) };
  else if (s.buyTriggerQqq !== null) trigger = { label: "Buy if QQQ closes ≤", value: fmtPrice(s.buyTriggerQqq * k) };
  else if (s.sellTriggerQqq !== null) trigger = { label: "Sell if QQQ closes ≥", value: fmtPrice(s.sellTriggerQqq * k) };
  else if (s.sellTriggerTqqq !== null) trigger = { label: "Sell if TQQQ closes ≥", value: fmtPrice(s.sellTriggerTqqq * kt) };
  else trigger = { label: "Sell at close on or after", value: fmtDate(s.sellTriggerDate) };

  return (
    <section className="card now" aria-labelledby="now-h">
      <div className="now-top">
        <h2 id="now-h" className={`state ${s.holding ? "state-hold" : "state-cash"}`}>
          {headline}
        </h2>
        <MarketBadge live={live} />
      </div>
      <div className="tiles">
        {t ? (
          <div>
            <span className="tile-label">Gain since {fmtDate(t.buyDate)}</span>
            <strong className={t.returnPct >= 0 ? "up" : "down"}>{fmtPct(t.returnPct)}</strong>
          </div>
        ) : null}
        <div>
          <span className="tile-label">QQQ from its high</span>
          <strong>{fmtPct(s.pctBelowRef)}</strong>
        </div>
        <div>
          <span className="tile-label">{trigger.label}</span>
          <strong>{trigger.value}</strong>
        </div>
      </div>
      {live && <LiveLine live={live} run={run} preview={preview} />}
      <p className="fine">At the {fmtDate(asOf)} close.</p>
    </section>
  );
}

function MarketBadge({ live }: { live: LiveView | null }) {
  if (!live) return <span className="market market-unknown">Checking prices…</span>;
  const c = live.clock;
  const qTime = live.quotes ? Math.min(live.quotes.QQQ.time, live.quotes.TQQQ.time) : null;
  const text =
    live.state === "open"
      ? `Open · ${fmtTimeET(qTime!)}${c.earlyClose ? ` · closes ${fmtTimeET(c.closesAt)}` : ""}`
      : live.state === "delayed"
        ? `Delayed · ${qTime ? fmtTimeET(qTime) : "no recent price"}`
        : live.state === "closed"
          ? `Closed · opens ${fmtDay(c.session).slice(0, 3)} ${fmtTimeET(c.opensAt)}`
          : "Live prices unavailable";
  return (
    <span className={`market market-${live.state}`} role="status">
      <span className="market-dot" aria-hidden="true" />
      {text}
    </span>
  );
}

function LiveLine({ live, run, preview }: { live: LiveView; run: RunResult; preview: RunResult | null }) {
  if (!live.quotes) return null;
  const q = live.quotes.QQQ;
  const t = live.quotes.TQQQ;
  const p = live.provisional;
  const ps = preview?.status;
  const move = (x: { price: number; previousClose: number }) => x.price / x.previousClose - 1;

  let outlook: string | null = null;
  if (p && ps) {
    const when = p.isClosingPrice ? "At today’s close" : "If it closed now";
    if (run.status.pending) outlook = null;
    else if (ps.pending?.signalDate === p.date)
      outlook = `${when}: ${ps.pending.kind} signal (not final until the official close)`;
    else outlook = `${when}: no signal`;
  }

  return (
    <div className="live-line">
      <span>
        QQQ <strong>{fmtPrice(q.price)}</strong>{" "}
        <span className={move(q) >= 0 ? "up" : "down"}>{fmtPct(move(q), 2)}</span>
      </span>
      <span>
        TQQQ <strong>{fmtPrice(t.price)}</strong>{" "}
        <span className={move(t) >= 0 ? "up" : "down"}>{fmtPct(move(t), 2)}</span>
      </span>
      {ps?.openTrade && <span>Gain now {fmtPct(ps.openTrade.returnPct)}</span>}
      {outlook && <span className="outlook">{outlook}</span>}
      {live.note && <span className="fine">{live.note}</span>}
    </div>
  );
}

// ---- Backtest results ----

function Results({
  runs,
  holds,
  view,
  onPick,
}: {
  runs: Runs;
  holds: Holds;
  view: ViewState;
  onPick: (drop: Drop, sell: SellRule) => void;
}) {
  const cur = (from: StartKey) => runs.get(`${view.drop}-${view.sell}-${from}`)!.m;
  const m = cur(view.from);
  return (
    <section className="card" aria-labelledby="results-h">
      <h2 id="results-h">Backtest: $10,000 became</h2>
      <div className="tiles tiles-2">
        {STARTS.map((from) => {
          const x = cur(from);
          return (
            <div key={from} className={from === view.from ? "is-current" : ""}>
              <span className="tile-label">{START_LABEL[from]}</span>
              <strong className={`big ${x.endValue < 10_000 ? "down" : ""}`}>{fmtMoney(x.endValue)}</strong>
              <span className="tile-sub">{fmtPct(x.cagr)} a year</span>
              <span className="tile-sub">worst fall {fmtPct(x.maxDrawdown, 0)}</span>
            </div>
          );
        })}
      </div>
      <p className="fine">
        {START_LABEL[view.from]}: {m.trades} trade{m.trades === 1 ? "" : "s"}, {m.won} of {m.closedTrades} closed trades won
        {m.openTrade ? ", 1 open" : ""}.
      </p>

      <div className="table-scroll">
        <table className="results">
          <thead>
            <tr>
              <th scope="col">All versions</th>
              {STARTS.map((s) => (
                <th scope="col" key={s} className="num">
                  {START_LABEL[s]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {DROPS.flatMap((drop) =>
              SELL_RULES.map((sell) => {
                const current = view.drop === drop && view.sell === sell;
                return (
                  <tr key={`${drop}-${sell}`} className={current ? "is-current" : ""}>
                    <th scope="row">
                      <button className="link-btn" onClick={() => onPick(drop, sell)} aria-pressed={current}>
                        {drop}% · {SELL_LABEL[sell]}
                      </button>
                    </th>
                    {STARTS.map((from) => (
                      <Cell key={from} m={runs.get(`${drop}-${sell}-${from}`)!.m} />
                    ))}
                  </tr>
                );
              }),
            )}
            <tr className="hold-row">
              <th scope="row">Hold QQQ</th>
              {STARTS.map((from) => (
                <Cell key={from} m={holds[from].mq} />
              ))}
            </tr>
            <tr className="hold-row">
              <th scope="row">Hold TQQQ</th>
              {STARTS.map((from) => (
                <Cell key={from} m={holds[from].mt} />
              ))}
            </tr>
          </tbody>
        </table>
      </div>
      <p className="fine">End value, then return per year. Worst: biggest fall from a peak. Tap a version to show it.</p>
    </section>
  );
}

function Cell({ m }: { m: Metrics }) {
  return (
    <td className="num">
      <strong className={m.endValue < 10_000 ? "down" : ""}>{fmtMoney(m.endValue)}</strong>
      <span className="cell-line">{fmtPct(m.cagr)}/yr</span>
    </td>
  );
}

// ---- Trades ----

function Trades({ trades }: { trades: Trade[] }) {
  const rows = [...trades].reverse();
  return (
    <section className="card" aria-labelledby="trades-h">
      <h2 id="trades-h">Trades</h2>
      {rows.length === 0 ? (
        <p className="fine">No trades.</p>
      ) : (
        <div className="table-scroll">
          <table className="trades">
            <thead>
              <tr>
                <th scope="col">Bought</th>
                <th scope="col">Sold</th>
                <th scope="col" className="num">
                  Result
                </th>
                <th scope="col" className="num">
                  Worst dip
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((t) => (
                <tr key={t.buyDate}>
                  <td>{fmtDate(t.buyDate)}</td>
                  <td>{t.open ? <span className="tag tag-open">open</span> : fmtDate(t.sellDate)}</td>
                  <td className={`num ${t.returnPct >= 0 ? "up" : "down"}`}>{fmtPct(t.returnPct, 0)}</td>
                  <td className="num">{fmtPct(t.worstDipPct, 0)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
