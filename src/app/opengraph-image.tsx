import { ImageResponse } from "next/og";
import { metrics, runStrategy, START_DATES } from "@/lib/engine";
import { fmtDate, fmtMoney, fmtPct } from "@/lib/format";
import { loadHistory } from "@/lib/history";

export const alt = "Road to Radiant: current status of the TQQQ dip-buying strategy";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

// Preview card for shared links (WhatsApp, iMessage, Slack...). Rebuilt with each data update.
export default function Image() {
  const h = loadHistory();
  const run2010 = runStrategy(h, { drop: 15, sell: "high", start: START_DATES["2010"] });
  const run1999 = runStrategy(h, { drop: 15, sell: "high", start: START_DATES["1999"] });
  const m2010 = metrics(run2010.dates, run2010.values, run2010.trades);
  const m1999 = metrics(run1999.dates, run1999.values, run1999.trades);
  const s = run2010.status;
  const state = s.holding
    ? `Holding TQQQ since ${fmtDate(s.openTrade!.buyDate)} (${fmtPct(s.openTrade!.returnPct)})`
    : `In cash · QQQ ${fmtPct(s.pctBelowRef)} vs its high`;

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          background: "#ffffff",
          padding: "60px 70px",
          fontFamily: "sans-serif",
          color: "#191919",
        }}
      >
        <div style={{ fontSize: 68, fontWeight: 700, letterSpacing: -1 }}>Road to Radiant</div>
        <div style={{ fontSize: 32, color: "#666666", marginTop: 8 }}>
          Buy TQQQ after QQQ falls 15%, sell at a new high
        </div>
        <div style={{ display: "flex", alignItems: "center", marginTop: 44, fontSize: 40, fontWeight: 600 }}>
          <div
            style={{
              width: 26,
              height: 26,
              borderRadius: 13,
              background: s.holding ? "#257de0" : "#ffffff",
              border: s.holding ? "none" : "4px solid #666666",
              marginRight: 18,
            }}
          />
          <div>{state}</div>
        </div>
        <div style={{ display: "flex", marginTop: 44, gap: 28 }}>
          {[
            ["From 2010", m2010.endValue],
            ["From 1999", m1999.endValue],
          ].map(([label, v]) => (
            <div
              key={label as string}
              style={{
                display: "flex",
                flexDirection: "column",
                border: "2px solid #e7e7e7",
                borderRadius: 16,
                padding: "18px 28px",
                width: 380,
              }}
            >
              <div style={{ fontSize: 26, color: "#666666" }}>{`${label}, $10,000 became`}</div>
              <div style={{ fontSize: 54, fontWeight: 700, color: (v as number) < 10000 ? "#c62f30" : "#191919" }}>
                {fmtMoney(v as number)}
              </div>
            </div>
          ))}
        </div>
        <div style={{ marginTop: "auto", fontSize: 24, color: "#666666" }}>
          {`Data to ${fmtDate(h.asOf)} · Past performance, partly simulated · Not financial advice`}
        </div>
      </div>
    ),
    size,
  );
}
