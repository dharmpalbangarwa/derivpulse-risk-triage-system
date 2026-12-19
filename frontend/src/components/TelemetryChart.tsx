"use client";

import { Activity, ArrowDownRight, ArrowUpRight } from "lucide-react";
import { useMemo } from "react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { formatPrice, formatProbability, formatTime } from "../lib/format";
import type { MLScore, TelemetryPoint, TickEvent } from "../lib/types";

interface TelemetryChartProps {
  points: TelemetryPoint[];
  tick?: TickEvent;
  score?: MLScore;
  range: "1m" | "5m" | "15m";
  onRangeChange: (range: "1m" | "5m" | "15m") => void;
}

export default function TelemetryChart({ points, tick, score, range, onRangeChange }: TelemetryChartProps) {
  const visible = useMemo(() => points.slice(-({ "1m": 90, "5m": 220, "15m": 360 }[range])), [points, range]);
  const first = visible[0]?.quote;
  const last = visible.at(-1)?.quote;
  const change = first && last ? ((last - first) / first) * 100 : 0;
  const rising = change >= 0;

  return (
    <section className="console-panel chart-panel" aria-label="Live tick price and calibrated shock probability">
      <div className="panel-heading chart-heading">
        <div>
          <div className="eyebrow"><Activity size={13} /> Read-only signal</div>
          <h3>{tick?.symbol ?? "Waiting for symbol"} <span>/ tick + P(shock)</span></h3>
        </div>
        <div className="range-control" aria-label="Chart range">
          {(["1m", "5m", "15m"] as const).map((item) => (
            <button key={item} type="button" className={range === item ? "active" : ""} onClick={() => onRangeChange(item)}>{item}</button>
          ))}
        </div>
      </div>
      <div className="chart-summary">
        <div>
          <span className="summary-label">Last quote</span>
          <strong>{formatPrice(tick?.quote)}</strong>
          <span className={rising ? "delta positive" : "delta negative"}>
            {rising ? <ArrowUpRight size={13} /> : <ArrowDownRight size={13} />}{Math.abs(change).toFixed(3)}%
          </span>
        </div>
        <div className="probability-summary">
          <span className="summary-label">Calibrated shock probability</span>
          <strong className={(score?.p_calibrated ?? 0) >= 0.5 ? "risk-text" : ""}>{formatProbability(score?.p_calibrated)}</strong>
          <span className="model-caption">{score?.model_mode === "xgboost_isotonic" ? "XGBoost + isotonic" : "Replay heuristic"}</span>
        </div>
      </div>
      <div className="chart-canvas">
        {visible.length > 1 ? (
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={visible} margin={{ top: 14, right: 8, left: -12, bottom: 0 }}>
              <CartesianGrid vertical={false} stroke="#e8e7e2" strokeDasharray="2 5" />
              <XAxis dataKey="sequence" tickFormatter={(value: number) => formatTime(visible.find((point) => point.sequence === value)?.epoch)} minTickGap={65} tick={{ fill: "#8a8c88", fontSize: 10 }} axisLine={false} tickLine={false} />
              <YAxis yAxisId="price" domain={["auto", "auto"]} tick={{ fill: "#8a8c88", fontSize: 10 }} axisLine={false} tickLine={false} tickFormatter={(value: number) => value.toFixed(1)} width={65} />
              <YAxis yAxisId="risk" orientation="right" domain={[0, 1]} ticks={[0, 0.5, 0.85, 1]} tick={{ fill: "#8a8c88", fontSize: 10 }} axisLine={false} tickLine={false} tickFormatter={(value: number) => value.toFixed(2)} width={40} />
              <ReferenceArea yAxisId="risk" y1={0.5} y2={0.65} fill="#d59b36" fillOpacity={0.055} />
              <ReferenceArea yAxisId="risk" y1={0.85} y2={1} fill="#e34d3f" fillOpacity={0.06} />
              <ReferenceLine yAxisId="risk" y={0.5} stroke="#c68b2d" strokeWidth={1.2} strokeDasharray="5 4" label={{ value: "TRIAGE 0.50", position: "insideTopLeft", fill: "#a57120", fontSize: 9 }} />
              <ReferenceLine yAxisId="risk" y={0.85} stroke="#dd5145" strokeWidth={1} strokeDasharray="3 5" />
              <Tooltip
                cursor={{ stroke: "#c8c7c1", strokeWidth: 1 }}
                contentStyle={{ background: "#ffffff", border: "1px solid #deddd7", borderRadius: 10, boxShadow: "0 12px 32px rgba(24,27,24,.1)", fontSize: 12 }}
                labelFormatter={(label: unknown) => formatTime(visible.find((point) => point.sequence === label)?.epoch)}
                formatter={(value: unknown, name: unknown) => name === "P(shock)" ? [formatProbability(Number(value)), "P(shock)"] : [formatPrice(Number(value)), "Quote"]}
              />
              <Line yAxisId="price" type="monotone" dataKey="quote" name="Quote" stroke="#1c2521" strokeWidth={1.8} dot={false} isAnimationActive={false} />
              <Line yAxisId="risk" type="monotone" dataKey="p" name="P(shock)" stroke="#e05445" strokeWidth={2} dot={false} isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        ) : (
          <div className="chart-empty"><span className="loading-line" />Negotiating the first tick window…</div>
        )}
      </div>
      <div className="chart-legend"><span><i className="legend-line ink" /> Tick quote</span><span><i className="legend-line coral" /> Calibrated P(shock)</span><span className="chart-note">Thresholds are policy inputs, not chart decorations.</span></div>
    </section>
  );
}
