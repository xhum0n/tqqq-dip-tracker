"use client";

import {
  createChart,
  createSeriesMarkers,
  CrosshairMode,
  LineSeries,
  LineStyle,
  type IChartApi,
  type ISeriesApi,
  type ISeriesMarkersPluginApi,
  type Time,
} from "lightweight-charts";
import { useEffect, useRef, useState } from "react";
import { fmtDate } from "@/lib/format";
import type { PriceChartData } from "@/lib/view";
import { BandsPrimitive, readPalette, type Band, type Palette } from "./Chart";

/** "$631.80", "$44.06", "$0.031" */
function fmtPx(v: number): string {
  if (v >= 100) return `$${v.toFixed(0)}`;
  if (v >= 1) return `$${v.toFixed(2)}`;
  return `$${v.toPrecision(2)}`;
}

/**
 * Label for a value plotted as log10(price). The library's own log scale leaves an axis
 * unlabelled when it spans several decades (simulated TQQQ went from $277 to 5 cents), so
 * Max plots log10 prices on a linear scale. Axis ticks land on round log steps and get
 * short labels ($1, $10, $32); any other value (last price, crosshair) is a price.
 */
function fmtLog(v: number): string {
  const p = 10 ** v;
  if (Math.abs(v * 20 - Math.round(v * 20)) > 1e-7) return fmtPx(p);
  const r = Number(p.toPrecision(2));
  return r >= 1 ? `$${r.toLocaleString("en-US")}` : `$${r.toFixed(2)}`;
}

type Pane = { series: ISeriesApi<"Line">; markers: ISeriesMarkersPluginApi<Time>; bands: BandsPrimitive };

/** QQQ and TQQQ prices in two stacked panes, each with its own scale, sharing the time axis. */
export default function PriceChart({ data, height = 380 }: { data: PriceChartData; height?: number }) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const ref = useRef<{ chart: IChartApi; qqq: Pane; tqqq: Pane; palette: Palette; log: boolean } | null>(null);
  const dataRef = useRef(data);
  dataRef.current = data;
  const [tip, setTip] = useState<{ x: number; index: number; data: PriceChartData } | null>(null);

  useEffect(() => {
    const el = wrapRef.current!;
    const palette = readPalette(el);
    const chart = createChart(el.querySelector<HTMLDivElement>(".chart-canvas")!, {
      autoSize: true,
      layout: {
        background: { color: "transparent" },
        textColor: palette.textSecondary,
        fontFamily: "system-ui, -apple-system, 'Segoe UI', sans-serif",
        fontSize: 11,
        attributionLogo: false,
        panes: { separatorColor: palette.axis, enableResize: false },
      },
      grid: { vertLines: { visible: false }, horzLines: { color: palette.grid } },
      rightPriceScale: { borderVisible: false, scaleMargins: { top: 0.12, bottom: 0.08 } },
      timeScale: { borderColor: palette.axis, minBarSpacing: 0.01, fixLeftEdge: true, fixRightEdge: true, lockVisibleTimeRangeOnResize: true },
      crosshair: {
        mode: CrosshairMode.Normal,
        horzLine: { visible: false, labelVisible: false },
        vertLine: { color: palette.textSecondary, width: 1, style: LineStyle.Solid, labelVisible: false },
      },
      handleScroll: false,
      handleScale: false,
    });
    const make = (color: string, pane: number, title: string): Pane => {
      const series = chart.addSeries(
        LineSeries,
        {
          color,
          lineWidth: 2,
          priceLineVisible: false,
          lastValueVisible: true,
          title,
          crosshairMarkerRadius: 4,
          priceFormat: {
            type: "custom",
            minMove: 0.0001,
            formatter: (v: number) => (ref.current?.log ? fmtLog(v) : fmtPx(v)),
          },
        },
        pane,
      );
      const bands = new BandsPrimitive();
      series.attachPrimitive(bands);
      return { series, bands, markers: createSeriesMarkers(series, []) };
    };
    const qqq = make(palette.qqq, 0, "QQQ");
    const tqqq = make(palette.tqqq, 1, "TQQQ");
    for (const pane of chart.panes()) pane.setStretchFactor(1); // equal heights
    ref.current = { chart, qqq, tqqq, palette, log: false };

    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onScheme = () => {
      const p = readPalette(el);
      ref.current!.palette = p;
      chart.applyOptions({
        layout: { textColor: p.textSecondary, panes: { separatorColor: p.axis } },
        grid: { horzLines: { color: p.grid } },
        timeScale: { borderColor: p.axis },
        crosshair: { vertLine: { color: p.textSecondary } },
      });
      qqq.series.applyOptions({ color: p.qqq });
      tqqq.series.applyOptions({ color: p.tqqq });
      apply(dataRef.current);
    };
    mq.addEventListener("change", onScheme);
    return () => {
      mq.removeEventListener("change", onScheme);
      chart.remove();
      ref.current = null;
    };
  }, []);

  function apply(d: PriceChartData) {
    const c = ref.current;
    if (!c) return;
    const p = c.palette;
    c.log = d.log;
    const y = (v: number) => (d.log ? Math.log10(v) : v);
    const marks = d.markers.map((m) =>
      m.kind === "buy"
        ? { time: m.time as Time, position: "belowBar" as const, shape: "arrowUp" as const, color: p.strategy, size: 1 }
        : { time: m.time as Time, position: "aboveBar" as const, shape: "arrowDown" as const, color: p.sellMarker, size: 1 },
    );
    const bands: Band[] = d.holdingSpans.map((s) => ({ ...s, kind: "hold" as const }));
    for (const [pane, pts, sim] of [
      [c.qqq, d.qqq, false],
      [c.tqqq, d.tqqq, true],
    ] as const) {
      pane.series.setData(pts.map((x) => ({ time: x.time as Time, value: y(x.value) })));
      pane.markers.setMarkers(marks);
      pane.bands.colors = { hold: p.holdFill, sim: p.simFill, simText: p.textSecondary };
      pane.bands.set(
        sim && d.simulatedUntil ? [{ from: pts[0].time, to: d.simulatedUntil, kind: "sim" }, ...bands] : bands,
      );
    }
    c.chart.timeScale().fitContent();
  }

  useEffect(() => {
    apply(data);
    setTip(null);
    ref.current?.chart.clearCrosshairPosition();
  }, [data]);

  function onPointer(e: React.PointerEvent<HTMLDivElement>) {
    const c = ref.current;
    if (!c) return;
    const x = e.clientX - e.currentTarget.getBoundingClientRect().left;
    if (x > c.chart.timeScale().width()) return;
    const logical = c.chart.timeScale().coordinateToLogical(x);
    if (logical === null) return;
    const d = dataRef.current;
    const index = Math.min(d.qqq.length - 1, Math.max(0, Math.round(logical)));
    const v = d.qqq[index].value;
    c.chart.setCrosshairPosition(d.log ? Math.log10(v) : v, d.qqq[index].time as Time, c.qqq.series);
    setTip({ x: c.chart.timeScale().logicalToCoordinate(index as never) ?? x, index, data: d });
  }
  function clearTip() {
    setTip(null);
    ref.current?.chart.clearCrosshairPosition();
  }

  const t = tip && tip.data === data ? tip : null;
  const tipWidth = 170;
  let left = 0;
  if (t) {
    const w = wrapRef.current?.clientWidth ?? 360;
    left = t.x + 14 + tipWidth > w ? t.x - 14 - tipWidth : t.x + 14;
    left = Math.max(0, Math.min(left, w - tipWidth));
  }
  const time = t ? data.qqq[t.index].time : "";

  return (
    <div className="chart-wrap" ref={wrapRef} style={{ height }}>
      <div className="chart-canvas" style={{ height }} />
      <div
        className="chart-touch"
        onPointerDown={onPointer}
        onPointerMove={onPointer}
        onPointerLeave={(e) => e.pointerType === "mouse" && clearTip()}
        onPointerCancel={clearTip}
        role="img"
        aria-label="QQQ and TQQQ prices, adjusted for dividends and splits"
      />
      {t && (
        <div className="chart-tip" style={{ left, width: tipWidth }} aria-hidden="true">
          <div className="tip-date">
            {fmtDate(time)}
            {data.simulatedUntil && time <= data.simulatedUntil && <span className="tip-tag">simulated</span>}
          </div>
          <div className="tip-row">
            <span className="key key-line key-qqq" />
            <span className="tip-value">{fmtPx(data.qqq[t.index].value)}</span>
            <span className="tip-label">QQQ</span>
          </div>
          <div className="tip-row">
            <span className="key key-line key-tqqq" />
            <span className="tip-value">{fmtPx(data.tqqq[t.index].value)}</span>
            <span className="tip-label">TQQQ</span>
          </div>
        </div>
      )}
    </div>
  );
}
