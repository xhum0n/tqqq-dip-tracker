"use client";

import { useEffect, useMemo, useState } from "react";
import type { Series } from "@/lib/data";
import { REAL_TQQQ_FROM } from "@/lib/data";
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
import { buildChartData, RANGES, viewToQuery, type ViewState } from "@/lib/view";
import Chart from "./Chart";
import { useLive } from "./useLive";

const STARTS: StartKey[] = ["2010", "1999"];
const START_LABEL: Record<StartKey, string> = { "2010": "From 2010", "1999": "From 1999" };
const SELL_LONG: Record<SellRule, string> = {
  high: "sell when QQQ is back at its high",
  gain50: "sell when TQQQ is up 50%",
  months12: "sell after 12 months",
};

type Key = `${Drop}-${SellRule}-${StartKey}`;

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

  // Keep the URL in step so a shared link opens the same view.
  useEffect(() => {
    const url = `${window.location.pathname}${viewToQuery(view)}${window.location.hash}`;
    window.history.replaceState(null, "", url);
  }, [view]);

  // All 12 runs and both holds from both start dates (a few ms).
  const all = useMemo(() => {
    const runs = new Map<Key, { run: RunResult; m: Metrics }>();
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
    ) as Record<StartKey, { q: ReturnType<typeof runHold>; t: ReturnType<typeof runHold>; mq: Metrics; mt: Metrics }>;
    return { runs, holds };
  }, [series]);

  const sel = all.runs.get(`${view.drop}-${view.sell}-${view.from}`)!;
  const hold = all.holds[view.from];
  const chartData = useMemo(
    () => buildChartData(sel.run, hold.q, hold.t, view.range),
    [sel, hold, view.range],
  );
  const live = useLive(series);
  const preview = useMemo(
    () =>
      live?.provisional
        ? runStrategy(withProvisional(series, live), { drop: view.drop, sell: view.sell, start: START_DATES[view.from] })
        : null,
    [live, series, view.drop, view.sell, view.from],
  );
  const update = (patch: Partial<ViewState>) => setView((v) => ({ ...v, ...patch }));
  const versionName = `${view.drop}% drop, ${SELL_LONG[view.sell]}`;

  return (
    <>
      <header className="page-head">
        <h1>TQQQ dip tracker</h1>
        <p className="lede">
          Buy TQQQ after QQQ falls {view.drop}% from its high. Sell by a fixed rule. Tracked from 1999 and from 2010.
        </p>
        <p className="warning" role="note">
          <strong>Past performance, partly simulated. Not financial advice.</strong> TQQQ prices before 11 Feb 2010 are
          simulated, and the strategy lost money from 1999.
        </p>
      </header>

      {!dataStatus.ok && (
        <p className="data-warning" role="alert">
          <strong>Price data not updated.</strong> The data update
          {dataStatus.failedOn ? ` on ${fmtDate(dataStatus.failedOn)}` : ""} was rejected
          {dataStatus.message ? `: ${dataStatus.message}` : "."} Everything below uses the last good data, to the{" "}
          {fmtDate(asOf)} close.
        </p>
      )}
      <Status
        run={sel.run}
        preview={preview}
        live={live}
        view={view}
        versionName={versionName}
        asOf={asOf}
        all={all.runs}
      />

      <section className="card" aria-labelledby="chart-h">
        <div className="section-head">
          <h2 id="chart-h">Growth</h2>
          <div className="seg" role="group" aria-label="Chart range">
            {RANGES.map((r) => (
              <button key={r.key} aria-pressed={view.range === r.key} onClick={() => update({ range: r.key })}>
                {r.label}
              </button>
            ))}
          </div>
        </div>
        <Legend />
        <Chart data={chartData} />
        <p className="fine">
          {chartData.mode === "pct"
            ? "% change over the period; every line starts at 0% on the left."
            : `Value of $10,000 from ${fmtDate(START_DATES[view.from])}, log scale.`}{" "}
          Shaded: strategy holds TQQQ. Arrows: buys and sells.
          {chartData.simulatedUntil && " Hatched: TQQQ simulated (before 11 Feb 2010)."} Touch or hover for values.
        </p>
      </section>

      <section className="card" id="settings" aria-labelledby="settings-h">
        <h2 id="settings-h">Version</h2>
        <div className="controls">
          <Control label="Buy after QQQ falls">
            {DROPS.map((d) => (
              <button key={d} aria-pressed={view.drop === d} onClick={() => update({ drop: d })}>
                {d}%
              </button>
            ))}
          </Control>
          <Control label="Sell when">
            {SELL_RULES.map((s) => (
              <button key={s} aria-pressed={view.sell === s} onClick={() => update({ sell: s })}>
                {s === "high" ? "New high" : s === "gain50" ? "+50%" : "12 months"}
              </button>
            ))}
          </Control>
          <Control label="Start">
            {STARTS.map((s) => (
              <button key={s} aria-pressed={view.from === s} onClick={() => update({ from: s })}>
                {START_LABEL[s]}
              </button>
            ))}
          </Control>
        </div>
        <p className="fine">The link in your address bar opens this same view.</p>
      </section>

      <Results all={all} view={view} onPick={(drop, sell) => update({ drop, sell })} />

      <Trades trades={sel.run.trades} versionName={versionName} from={view.from} />

      <Rules />

      <footer className="foot">
        <p>
          <strong>Past performance, partly simulated. Not financial advice.</strong> Prices are dividend- and
          split-adjusted daily closes from the{" "}
          <a href="https://github.com/bumbeishvili/tqqq.networthcast.com">tqqq.networthcast.com data files</a>. Data to
          the {fmtDate(asOf)} close.
        </p>
        <p>
          Charts by <a href="https://www.tradingview.com/">TradingView</a> Lightweight Charts.
        </p>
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

function Legend() {
  return (
    <ul className="legend">
      <li>
        <span className="key key-line key-strategy" /> Strategy
      </li>
      <li>
        <span className="key key-line key-qqq" /> Hold QQQ
      </li>
      <li>
        <span className="key key-line key-tqqq" /> Hold TQQQ
      </li>
      <li>
        <span className="key key-box key-hold" /> Holding TQQQ
      </li>
    </ul>
  );
}

// ---- 1. Status ----

function Status({
  run,
  preview,
  live,
  view,
  versionName,
  asOf,
  all,
}: {
  run: RunResult;
  preview: RunResult | null;
  live: LiveView | null;
  view: ViewState;
  versionName: string;
  asOf: string;
  all: Map<Key, { run: RunResult; m: Metrics }>;
}) {
  const s = run.status;
  const t = s.openTrade;
  const other = (from: StartKey) => all.get(`${view.drop}-${view.sell}-${from}`)!.m;
  const toLive = live?.qqqToLive ?? 1;

  let headline: string;
  if (s.pending?.kind === "buy") headline = "Buy signal";
  else if (s.pending?.kind === "sell") headline = "Sell signal";
  else headline = s.holding ? "Holding TQQQ" : "In cash";

  return (
    <section className="card status" aria-labelledby="status-h">
      <MarketBadge live={live} asOf={asOf} />
      <p className="eyebrow">
        {versionName} · {START_LABEL[view.from]} · <a href="#settings">change</a>
      </p>
      <h2 id="status-h" className={`state ${s.holding ? "state-hold" : "state-cash"}`}>
        {headline}
      </h2>

      {s.pending && (
        <p className="pending">
          QQQ closed {s.pending.kind === "buy" ? `${view.drop}% or more below its high` : "past the sell rule"} on{" "}
          {fmtDate(s.pending.signalDate)}. The strategy {s.pending.kind === "buy" ? "buys TQQQ" : "sells TQQQ"} at the
          close on {fmtDay(nextTradingDay(s.pending.signalDate))}.
        </p>
      )}

      <dl className="facts">
        {t && (
          <>
            <div>
              <dt>Bought</dt>
              <dd>
                {fmtDate(t.buyDate)} at {fmtPrice(t.buyPrice)}
              </dd>
            </div>
            <div>
              <dt>Gain so far</dt>
              <dd>
                <span className={t.returnPct >= 0 ? "up" : "down"}>{fmtPct(t.returnPct)}</span>{" "}
                <span className="sub">at the {fmtDate(asOf)} close</span>
              </dd>
            </div>
          </>
        )}
        <div>
          <dt>QQQ vs reference high</dt>
          <dd>
            {fmtPct(s.pctBelowRef)}{" "}
            <span className="sub">
              at the {fmtDate(asOf)} close (high {fmtPrice(s.refHigh * toLive)} on {fmtDate(s.refHighDate)})
            </span>
          </dd>
        </div>
        <div>
          <dt>Next signal</dt>
          <dd>
            <NextTrigger s={s} live={live} />
          </dd>
        </div>
      </dl>

      {live && <LiveBlock live={live} run={run} preview={preview} />}

      <div className="both-starts" aria-label="This version from both start dates">
        {STARTS.map((from) => {
          const m = other(from);
          return (
            <div key={from} className={from === view.from ? "is-current" : ""}>
              <span className="sub">{START_LABEL[from]}</span>
              <strong className={m.endValue >= 10_000 ? "" : "down"}>{fmtMoney(m.endValue)}</strong>
              <span className="sub">from $10,000 · {fmtPct(m.cagr)}/yr</span>
            </div>
          );
        })}
      </div>

      <p className="fine">
        Trades and results use official closes only, to the {fmtDate(asOf)} close. Prices on this card are in
        today&rsquo;s terms; older prices in the tables are adjusted for dividends and splits.
      </p>
    </section>
  );
}

function MarketBadge({ live, asOf }: { live: LiveView | null; asOf: string }) {
  if (!live) {
    return <p className="market market-unknown">Checking live prices…</p>;
  }
  const c = live.clock;
  const qTime = live.quotes ? Math.min(live.quotes.QQQ.time, live.quotes.TQQQ.time) : null;
  let label: string;
  let detail: string;
  switch (live.state) {
    case "open":
      label = "Market open";
      detail = `prices at ${fmtTimeET(qTime!)}${c.earlyClose ? ` · closes early at ${fmtTimeET(c.closesAt)}` : ` · closes ${fmtTimeET(c.closesAt)}`}`;
      break;
    case "delayed":
      label = "Market open · prices delayed";
      detail = qTime ? `last price ${fmtTimeET(qTime)}` : "no recent price";
      break;
    case "closed":
      label = "Market closed";
      detail = `opens ${fmtDay(c.session)}, ${fmtTimeET(c.opensAt)}${c.earlyClose ? ` (closes early at ${fmtTimeET(c.closesAt)})` : ""}`;
      break;
    default:
      label = "Live prices unavailable";
      detail = `showing the ${fmtDate(asOf)} close`;
  }
  return (
    <p className={`market market-${live.state}`} role="status">
      <span className="market-dot" aria-hidden="true" />
      <strong>{label}</strong>
      <span className="sub market-detail">{detail}</span>
    </p>
  );
}

function LiveBlock({ live, run, preview }: { live: LiveView; run: RunResult; preview: RunResult | null }) {
  if (!live.quotes) return null;
  const q = live.quotes.QQQ;
  const tq = live.quotes.TQQQ;
  const p = live.provisional;
  const ps = preview?.status;
  const s = run.status;
  const title = p
    ? p.isClosingPrice
      ? `Today’s close (${fmtDay(p.date)}), waiting for the official data`
      : `Today so far (${fmtDay(p.date)}), provisional`
    : `Latest prices`;

  let outlook: React.ReactNode = null;
  if (p && ps) {
    const word = p.isClosingPrice ? "At today’s close" : "If the market closed now";
    if (s.pending) {
      // Yesterday's signal executes at today's close.
      outlook = (
        <>
          {s.pending.kind === "buy" ? "Buying" : "Selling"} TQQQ at today&rsquo;s close, about{" "}
          <strong>{fmtPrice(tq.price)}</strong> now.
        </>
      );
    } else if (ps.pending?.signalDate === p.date) {
      outlook = (
        <>
          {word}: <strong>{ps.pending.kind === "buy" ? "buy signal" : "sell signal"}</strong>. The strategy would{" "}
          {ps.pending.kind === "buy" ? "buy" : "sell"} TQQQ at the close on {fmtDay(nextTradingDay(p.date))}. Not a trade until
          the official close is in the data.
        </>
      );
    } else {
      outlook = <>{word}: no signal.</>;
    }
  }

  return (
    <div className="live" aria-label="Live prices">
      <p className="live-title">{title}</p>
      <div className="live-prices">
        <LivePrice symbol="QQQ" q={q} />
        <LivePrice symbol="TQQQ" q={tq} />
      </div>
      {p && ps && (
        <dl className="facts">
          {s.openTrade && ps.openTrade && (
            <div>
              <dt>Gain so far</dt>
              <dd className={ps.openTrade.returnPct >= 0 ? "up" : "down"}>{fmtPct(ps.openTrade.returnPct)}</dd>
            </div>
          )}
          <div>
            <dt>QQQ vs reference high</dt>
            <dd>{fmtPct(ps.pctBelowRef)}</dd>
          </div>
        </dl>
      )}
      {outlook && <p className="outlook">{outlook}</p>}
      {live.note && <p className="fine">{live.note}</p>}
      {live.fetchedAt && (
        <p className="fine">
          Updated {fmtTimeET(live.fetchedAt)} · refreshes every minute
        </p>
      )}
    </div>
  );
}

function LivePrice({ symbol, q }: { symbol: string; q: { price: number; previousClose: number } }) {
  const move = q.price / q.previousClose - 1;
  return (
    <div>
      <span className="sub">{symbol}</span>
      <strong>{fmtPrice(q.price)}</strong>
      <span className={move >= 0 ? "up" : "down"}>{fmtPct(move, 2)}</span>
    </div>
  );
}

function NextTrigger({ s, live }: { s: RunResult["status"]; live: LiveView | null }) {
  const k = live?.qqqToLive ?? 1;
  const nowQ = live?.quotes?.QQQ.price ?? s.lastQqq * k;
  const nowT = live?.quotes?.TQQQ.price ?? s.lastTqqq;
  const from = live?.quotes ? "from now" : "from last close";
  // Distance to a trigger, or a note that the price is already past it.
  const dist = (move: number, past: boolean) => (past ? "already past it now" : `${fmtPct(move)} ${from}`);
  if (s.pending) return <>Already fired: trade at the next close.</>;
  if (s.buyTriggerQqq !== null) {
    const p = s.buyTriggerQqq * k;
    return (
      <>
        Buy if QQQ closes at or below <strong>{fmtPrice(p)}</strong>{" "}
        <span className="sub">({dist(p / nowQ - 1, nowQ <= p)})</span>
      </>
    );
  }
  if (s.sellTriggerQqq !== null) {
    const p = s.sellTriggerQqq * k;
    return (
      <>
        Sell if QQQ closes at or above <strong>{fmtPrice(p)}</strong>{" "}
        <span className="sub">({dist(p / nowQ - 1, nowQ >= p)})</span>
      </>
    );
  }
  if (s.sellTriggerTqqq !== null) {
    const p = s.sellTriggerTqqq * (live?.tqqqToLive ?? 1); // the buy price is adjusted; convert to today's terms
    const tMove = p / nowT - 1;
    const qApprox = nowQ * (1 + tMove / 3);
    return (
      <>
        Sell if TQQQ closes at or above <strong>{fmtPrice(p)}</strong>{" "}
        <span className="sub">
          ({nowT >= p ? "already past it now" : `${fmtPct(tMove)} ${from}; about QQQ ${fmtPrice(qApprox)} if it happened in one day`})
        </span>
      </>
    );
  }
  if (s.sellTriggerDate) {
    return (
      <>
        Sell at the first close on or after <strong>{fmtDate(s.sellTriggerDate)}</strong>{" "}
        <span className="sub">(time rule: no price trigger)</span>
      </>
    );
  }
  return <>—</>;
}

// ---- 4. Results ----

function Results({
  all,
  view,
  onPick,
}: {
  all: {
    runs: Map<Key, { run: RunResult; m: Metrics }>;
    holds: Record<StartKey, { mq: Metrics; mt: Metrics }>;
  };
  view: ViewState;
  onPick: (drop: Drop, sell: SellRule) => void;
}) {
  return (
    <section className="card" aria-labelledby="results-h">
      <h2 id="results-h">All versions</h2>
      <p className="fine">$10,000 invested at the start. Tap a version to show it above.</p>
      <div className="table-scroll">
        <table className="results">
          <thead>
            <tr>
              <th scope="col">Version</th>
              {STARTS.map((s) => (
                <th scope="col" key={s}>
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
                        {drop}% drop
                        <br />
                        <span className="sub">sell at {SELL_LABEL[sell]}</span>
                      </button>
                    </th>
                    {STARTS.map((from) => (
                      <ResultCell key={from} m={all.runs.get(`${drop}-${sell}-${from}`)!.m} strategy />
                    ))}
                  </tr>
                );
              }),
            )}
            <tr className="hold-row">
              <th scope="row">Hold QQQ</th>
              {STARTS.map((from) => (
                <ResultCell key={from} m={all.holds[from].mq} />
              ))}
            </tr>
            <tr className="hold-row">
              <th scope="row">
                Hold TQQQ
                <span className="sub"> (simulated before 2010)</span>
              </th>
              {STARTS.map((from) => (
                <ResultCell key={from} m={all.holds[from].mt} />
              ))}
            </tr>
          </tbody>
        </table>
      </div>
      <p className="fine">
        Per year: compound annual return. Worst fall: biggest drop from a previous peak. Won: closed trades that made money
        (an open trade is shown separately).
      </p>
    </section>
  );
}

function ResultCell({ m, strategy = false }: { m: Metrics; strategy?: boolean }) {
  return (
    <td>
      <strong className={m.endValue >= 10_000 ? "" : "down"}>{fmtMoney(m.endValue)}</strong>
      <span className="cell-line">{fmtPct(m.cagr)}/yr</span>
      <span className="cell-line">worst {fmtPct(m.maxDrawdown, 0)}</span>
      {strategy && (
        <span className="cell-line">
          {m.won}/{m.closedTrades} won{m.openTrade ? ", 1 open" : ""}
        </span>
      )}
    </td>
  );
}

// ---- 5. Trades ----

function Trades({ trades, versionName, from }: { trades: Trade[]; versionName: string; from: StartKey }) {
  const rows = [...trades].reverse();
  return (
    <section className="card" aria-labelledby="trades-h">
      <h2 id="trades-h">Trades</h2>
      <p className="fine">
        {versionName}, {START_LABEL[from].toLowerCase()}. Newest first. {trades.length} trade
        {trades.length === 1 ? "" : "s"}.
      </p>
      {rows.length === 0 ? (
        <p>No trades yet.</p>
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
                  <td>
                    {fmtDate(t.buyDate)}
                    {t.buyDate < REAL_TQQQ_FROM && <span className="tag">sim</span>}
                    <span className="cell-line">{fmtPrice(t.buyPrice)}</span>
                  </td>
                  <td>
                    {t.open ? (
                      <>
                        <span className="tag tag-open">open</span>
                        <span className="cell-line">at {fmtDate(t.lastDate)}</span>
                      </>
                    ) : (
                      <>
                        {fmtDate(t.sellDate)}
                        <span className="cell-line">{fmtPrice(t.sellPrice!)}</span>
                      </>
                    )}
                  </td>
                  <td className={`num ${t.returnPct >= 0 ? "up" : "down"}`}>
                    {fmtPct(t.returnPct)}
                    {t.open && <span className="cell-line">so far</span>}
                  </td>
                  <td className="num">{fmtPct(t.worstDipPct, 0)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="fine">
        Result: TQQQ sell price vs buy price. Worst dip: lowest TQQQ close during the trade vs the buy price. Prices are
        adjusted for dividends and splits, so they differ from prices quoted at the time.
      </p>
    </section>
  );
}

// ---- 6. Rules ----

function Rules() {
  return (
    <section className="card rules" aria-labelledby="rules-h">
      <h2 id="rules-h">Rules and assumptions</h2>
      <ol>
        <li>
          <strong>Reference high.</strong> QQQ&rsquo;s highest close since the start date, or since the last sale
          (counting the close on the sale day). While TQQQ is held, the reference high stays where it was when the dip
          began.
        </li>
        <li>
          <strong>Buy.</strong> When QQQ closes 15% (or 20%) or more below the reference high, the strategy puts
          everything into TQQQ at the next trading day&rsquo;s close.
        </li>
        <li>
          <strong>Sell.</strong> Each version uses one of three rules, checked from the day after the buy:
          <ul>
            <li>New high: QQQ closes at or above the reference high it fell from.</li>
            <li>+50%: TQQQ closes at or above 1.5 times the buy price.</li>
            <li>
              12 months: the first close on or after the buy date plus 12 calendar months (for a buy on 29 Feb, 28 Feb
              the next year).
            </li>
          </ul>
          The sale happens at the next trading day&rsquo;s close.
        </li>
        <li>
          <strong>One position at a time.</strong> Cash earns nothing. No taxes, fees or currency costs.
        </li>
        <li>
          <strong>Two starts, $10,000 each.</strong> From 1999 starts on 10 Mar 1999, the day QQQ launched. From 2010
          starts on 11 Feb 2010, the day TQQQ launched.
        </li>
        <li>
          <strong>Simulated TQQQ.</strong> TQQQ did not exist before 11 Feb 2010. Before then its prices are rebuilt from
          the Nasdaq-100: three times each day&rsquo;s move, less fees and borrowing costs. The From 1999 results depend on
          those simulated prices.
        </li>
        <li>
          <strong>Prices.</strong> Daily closes, adjusted for dividends and splits, so holding includes dividends. Signals
          only count at the official close.
        </li>
        <li>
          <strong>End value</strong> includes an open trade at the latest close.
        </li>
        <li>
          <strong>Live prices.</strong> During US market hours the status card shows prices refreshed about once a
          minute. They are provisional: today&rsquo;s move (live price against yesterday&rsquo;s close) is applied to the
          adjusted history, and nothing counts as a signal or a trade until the official close is in the data. Market
          hours follow the US exchange calendar, including holidays and 1 pm early closes.
        </li>
      </ol>
    </section>
  );
}
