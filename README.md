# Road to Radiant

A TQQQ dip-buying strategy tracker.

A public page that tracks a TQQQ dip-buying strategy: buy TQQQ after QQQ closes
15% (or 20%) below its reference high, sell by one of three rules. Six versions,
run from 1999 (TQQQ simulated before 2010-02-11) and from 2010, compared with
holding QQQ and holding TQQQ.

Next.js + TypeScript, no database. The price history lives in `data/history.json`.

## Run it

```bash
npm install
npm test          # engine checks against the reference results
npm run dev       # http://localhost:3000
```

## Layout

| Path | |
|---|---|
| `src/lib/engine.ts` | The strategy rules, buy and hold, metrics |
| `src/lib/data.ts` | Parsing and joining the two source files |
| `src/lib/market.ts` | US market calendar (holidays, early closes) and clock |
| `src/lib/quotes.ts`, `src/app/api/quote/` | Live quotes (Finnhub, Yahoo fallback) |
| `src/lib/live.ts` | Provisional values from live quotes |
| `src/lib/view.ts` | URL state (`?drop=20&sell=12m&from=1999&range=5y`) and chart data |
| `src/components/` | The page (`Tracker.tsx`) and the chart (`Chart.tsx`) |
| `src/app/opengraph-image.tsx` | Preview image for shared links |
| `data/history.json` | Last good price history |
| `data/status.json` | Result of the latest refresh |
| `scripts/refresh-data.ts` | The daily refresh |
| `tests/fixtures/` | Fixed copy of the source files to 2026-12-14, used by the tests |

## Live prices

`/api/quote` returns QQQ and TQQQ quotes, fetched on the server and shared by all
visitors for about 60 seconds. It uses Finnhub when `FINNHUB_API_KEY` is set (free
key from finnhub.io; set it in Vercel's environment variables, never in the repo)
and falls back to Yahoo Finance's public chart endpoint, which needs no key but is
unofficial and can change or block requests without notice.

Live values are provisional: the page applies today's move (live price / previous
unadjusted close) to the last adjusted close, and never records a trade from them.

## Daily data refresh

`.github/workflows/refresh-data.yml` runs after each US market close (three
scheduled runs to cover daylight saving and a late source; it can also be run by
hand from the Actions tab). It reloads both source files in full, because
dividends and splits change old prices, then checks them (`src/lib/validate.ts`):

- every trading day since 1999-03-10 is present, and none extra (US market calendar)
- no QQQ daily move over 20%
- the data doesn't end earlier than the current data
- rows for a session that hasn't closed yet are ignored

If the checks pass, it commits `data/history.json`, which redeploys the site. If
not, it keeps the last good data, records the reason in `data/status.json` (the
page then shows a notice with the date of the data in use), and the run fails, so
GitHub emails the repo owner.

To run it locally: `npm run data:refresh`.

## Data

Dividend- and split-adjusted daily closes from
[bumbeishvili/tqqq.networthcast.com](https://github.com/bumbeishvili/tqqq.networthcast.com)
(`data/synthetic-qqq.tsv`, `data/synthetic-tqqq.tsv`). That repo has no licence
file.

Past performance, partly simulated. Not financial advice.
