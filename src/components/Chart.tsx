"use client";

import {
  createChart,
  createSeriesMarkers,
  CrosshairMode,
  LineSeries,
  LineStyle,
  PriceScaleMode,
  type IChartApi,
  type ISeriesApi,
  type ISeriesMarkersPluginApi,
  type ISeriesPrimitive,
  type IPrimitivePaneRenderer,
  type IPrimitivePaneView,
  type SeriesAttachedParameter,
  type Time,
} from "lightweight-charts";
import { useEffect, useRef, useState } from "react";
import { fmtDate, fmtMoney, fmtMoneyShort, fmtPct } from "@/lib/format";
import type { ChartData } from "@/lib/view";

export type Palette = {
  surface: string;
  text: string;
  textSecondary: string;
  grid: string;
  axis: string;
  strategy: string;
  qqq: string;
  tqqq: string;
  holdFill: string;
  simFill: string;
  sellMarker: string;
};

export function readPalette(el: HTMLElement): Palette {
  const cs = getComputedStyle(el);
  const v = (name: string) => cs.getPropertyValue(name).trim();
  return {
    surface: v("--surface-1"),
    text: v("--text-primary"),
    textSecondary: v("--text-secondary"),
    grid: v("--grid"),
    axis: v("--axis"),
    strategy: v("--series-strategy"),
    qqq: v("--series-qqq"),
    tqqq: v("--series-tqqq"),
    holdFill: v("--hold-fill"),
    simFill: v("--sim-fill"),
    sellMarker: v("--text-primary"),
  };
}

// ---- Background bands: shading while holding TQQQ, and the simulated-TQQQ era ----

export type Band = { from: string; to: string; kind: "hold" | "sim" };

export class BandsPrimitive implements ISeriesPrimitive<Time> {
  bands: Band[] = [];
  colors = { hold: "rgba(37,125,224,0.12)", sim: "rgba(0,0,0,0.06)", simText: "#666" };
  private chart: IChartApi | null = null;
  private requestUpdate: (() => void) | null = null;
  private readonly view: IPrimitivePaneView;

  constructor() {
    const renderer: IPrimitivePaneRenderer = {
      draw: () => {},
      drawBackground: (target) => {
        const chart = this.chart;
        if (!chart) return;
        const ts = chart.timeScale();
        const spacing = ts.options().barSpacing;
        target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
          for (const b of this.bands) {
            const x1 = ts.timeToCoordinate(b.from as Time);
            const x2 = ts.timeToCoordinate(b.to as Time);
            if (x1 === null || x2 === null) continue;
            const left = Math.max(0, x1 - spacing / 2);
            const right = Math.min(mediaSize.width, x2 + spacing / 2);
            if (right <= left) continue;
            if (b.kind === "hold") {
              ctx.fillStyle = this.colors.hold;
              ctx.fillRect(left, 0, right - left, mediaSize.height);
            } else {
              ctx.save();
              ctx.beginPath();
              ctx.rect(left, 0, right - left, mediaSize.height);
              ctx.clip();
              ctx.strokeStyle = this.colors.sim;
              ctx.lineWidth = 1;
              for (let x = left - mediaSize.height; x < right; x += 8) {
                ctx.beginPath();
                ctx.moveTo(x, mediaSize.height);
                ctx.lineTo(x + mediaSize.height, 0);
                ctx.stroke();
              }
              ctx.restore();
              ctx.fillStyle = this.colors.simText;
              ctx.font = "12px system-ui, -apple-system, 'Segoe UI', sans-serif";
              ctx.textBaseline = "top";
              const label = "TQQQ simulated";
              if (right - left > ctx.measureText(label).width + 12) ctx.fillText(label, left + 6, 6);
            }
          }
        });
      },
    };
    this.view = { renderer: () => renderer, zOrder: () => "bottom" };
  }

  attached(p: SeriesAttachedParameter<Time>) {
    this.chart = p.chart as IChartApi;
    this.requestUpdate = p.requestUpdate;
  }
  detached() {
    this.chart = null;
    this.requestUpdate = null;
  }
  paneViews() {
    return [this.view];
  }
  set(bands: Band[]) {
    this.bands = bands;
    this.requestUpdate?.();
  }
}

// ---- The chart ----

interface Tip {
  x: number;
  index: number;
  data: ChartData; // the data the index refers to; a tip for older data is ignored
}

export default function Chart({ data, height = 320 }: { data: ChartData; height?: number }) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<{
    chart: IChartApi;
    strategy: ISeriesApi<"Line">;
    qqq: ISeriesApi<"Line">;
    tqqq: ISeriesApi<"Line">;
    markers: ISeriesMarkersPluginApi<Time>;
    bands: BandsPrimitive;
    palette: Palette;
  } | null>(null);
  const dataRef = useRef(data);
  dataRef.current = data;
  const [tip, setTip] = useState<Tip | null>(null);

  // Create once.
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
        attributionLogo: false, // credited in the page footer instead
      },
      grid: { vertLines: { visible: false }, horzLines: { color: palette.grid } },
      rightPriceScale: { borderVisible: false, scaleMargins: { top: 0.12, bottom: 0.06 } },
      timeScale: { borderColor: palette.axis, fixLeftEdge: true, fixRightEdge: true, lockVisibleTimeRangeOnResize: true },
      crosshair: {
        mode: CrosshairMode.Normal,
        horzLine: { visible: false, labelVisible: false },
        vertLine: { color: palette.textSecondary, width: 1, style: LineStyle.Solid, labelVisible: false },
      },
      // Range buttons replace pan and zoom; touch input drives the tooltip instead.
      handleScroll: false,
      handleScale: false,
    });
    const common = { priceLineVisible: false, lastValueVisible: false, crosshairMarkerRadius: 4 } as const;
    const qqq = chart.addSeries(LineSeries, { ...common, color: palette.qqq, lineWidth: 2 });
    const tqqq = chart.addSeries(LineSeries, { ...common, color: palette.tqqq, lineWidth: 2 });
    const strategy = chart.addSeries(LineSeries, { ...common, color: palette.strategy, lineWidth: 3 });
    const bands = new BandsPrimitive();
    strategy.attachPrimitive(bands);
    const markers = createSeriesMarkers(strategy, []);
    chartRef.current = { chart, strategy, qqq, tqqq, markers, bands, palette };

    // Follow the light/dark setting.
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onScheme = () => {
      const p = readPalette(el);
      chartRef.current!.palette = p;
      chart.applyOptions({
        layout: { textColor: p.textSecondary },
        grid: { horzLines: { color: p.grid } },
        timeScale: { borderColor: p.axis },
        crosshair: { vertLine: { color: p.textSecondary } },
      });
      qqq.applyOptions({ color: p.qqq });
      tqqq.applyOptions({ color: p.tqqq });
      strategy.applyOptions({ color: p.strategy });
      applyData(dataRef.current);
    };
    mq.addEventListener("change", onScheme);
    return () => {
      mq.removeEventListener("change", onScheme);
      chart.remove();
      chartRef.current = null;
    };
  }, []);

  function applyData(d: ChartData) {
    const c = chartRef.current;
    if (!c) return;
    const p = c.palette;
    const fmt = d.mode === "pct" ? (v: number) => fmtPct(v / 100, Math.abs(v) < 10 ? 1 : 0) : fmtMoneyShort;
    c.chart.applyOptions({
      localization: { priceFormatter: fmt },
      rightPriceScale: { mode: d.mode === "log" ? PriceScaleMode.Logarithmic : PriceScaleMode.Normal },
    });
    const toLine = (pts: ChartData["strategy"]) => pts.map((x) => ({ time: x.time as Time, value: x.value }));
    c.strategy.setData(toLine(d.strategy));
    c.qqq.setData(toLine(d.qqq));
    c.tqqq.setData(toLine(d.tqqq));
    const withText = d.rangeKey === "1m" || d.rangeKey === "1y";
    c.markers.setMarkers(
      d.markers.map((m) =>
        m.kind === "buy"
          ? { time: m.time as Time, position: "belowBar", shape: "arrowUp", color: p.strategy, size: 1, text: withText ? "Buy" : "" }
          : { time: m.time as Time, position: "aboveBar", shape: "arrowDown", color: p.sellMarker, size: 1, text: withText ? "Sell" : "" },
      ),
    );
    c.bands.colors = { hold: p.holdFill, sim: p.simFill, simText: p.textSecondary };
    const bands: Band[] = d.holdingSpans.map((s) => ({ ...s, kind: "hold" as const }));
    if (d.simulatedUntil) bands.unshift({ from: d.strategy[0].time, to: d.simulatedUntil, kind: "sim" });
    c.bands.set(bands);
    c.chart.timeScale().fitContent();
  }

  useEffect(() => {
    applyData(data);
    setTip(null);
    chartRef.current?.chart.clearCrosshairPosition();
  }, [data]);

  // Pointer (mouse, pen and touch) drives the crosshair and tooltip.
  function onPointer(e: React.PointerEvent<HTMLDivElement>) {
    const c = chartRef.current;
    if (!c) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const paneWidth = c.chart.timeScale().width();
    if (x > paneWidth) return;
    const logical = c.chart.timeScale().coordinateToLogical(x);
    if (logical === null) return;
    const n = dataRef.current.strategy.length;
    const index = Math.min(n - 1, Math.max(0, Math.round(logical)));
    const pt = dataRef.current.strategy[index];
    c.chart.setCrosshairPosition(pt.value, pt.time as Time, c.strategy);
    const xi = c.chart.timeScale().logicalToCoordinate(index as never) ?? x;
    setTip({ x: xi, index, data: dataRef.current });
  }
  function clearTip() {
    setTip(null);
    chartRef.current?.chart.clearCrosshairPosition();
  }

  const tipData = tip && tip.data === data ? describePoint(data, tip.index) : null;
  const tipWidth = 212;
  let tipLeft = 0;
  if (tip) {
    const w = wrapRef.current?.clientWidth ?? 360;
    tipLeft = tip.x + 14 + tipWidth > w ? tip.x - 14 - tipWidth : tip.x + 14;
    tipLeft = Math.max(0, Math.min(tipLeft, w - tipWidth));
  }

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
        aria-label="Chart of the strategy against holding QQQ and holding TQQQ. Values are listed in the tables below."
      />
      {tipData && (
        <div className="chart-tip" style={{ left: tipLeft, width: tipWidth }} aria-hidden="true">
          <div className="tip-date">
            {fmtDate(tipData.time)}
            {tipData.simulated && <span className="tip-tag">simulated</span>}
          </div>
          {tipData.rows.map((r) => (
            <div className="tip-row" key={r.key}>
              <span className={`key key-line key-${r.key}`} />
              <span className="tip-value">{r.value}</span>
              <span className="tip-label">{r.label}</span>
            </div>
          ))}
          <div className="tip-state">{tipData.holding ? "Strategy holding TQQQ" : "Strategy in cash"}</div>
        </div>
      )}
    </div>
  );
}

function describePoint(d: ChartData, i: number) {
  const time = d.strategy[i].time;
  const f = (v: number) => (d.mode === "pct" ? fmtPct(v / 100) : fmtMoney(v));
  const holding = d.holdingSpans.some((s) => time >= s.from && time <= s.to);
  return {
    time,
    simulated: d.simulatedUntil !== null && time <= d.simulatedUntil,
    holding,
    rows: [
      { key: "strategy", label: "Strategy", value: f(d.strategy[i].value) },
      { key: "qqq", label: "Hold QQQ", value: f(d.qqq[i].value) },
      { key: "tqqq", label: "Hold TQQQ", value: f(d.tqqq[i].value) },
    ],
  };
}
