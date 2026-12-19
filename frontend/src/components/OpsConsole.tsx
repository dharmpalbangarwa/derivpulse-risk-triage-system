"use client";

import { Activity, CirclePause, CirclePlay, Download, Gauge, Radio, RefreshCw, RotateCcw, ShieldCheck, Zap } from "lucide-react";
import { useState } from "react";
import { downloadJson, formatPrice, formatProbability } from "../lib/format";
import type { useDerivPulse } from "../lib/useDerivPulse";
import ApprovalBar from "./ApprovalBar";
import DecisionCards from "./DecisionCards";
import IncidentLedger from "./IncidentLedger";
import TelemetryChart from "./TelemetryChart";

type Controller = ReturnType<typeof useDerivPulse>;

export default function OpsConsole({ controller }: { controller: Controller }) {
  const { snapshot, selectedSymbol, mode } = controller;
  const [selectedThread, setSelectedThread] = useState<string | null>(null);
  const tick = snapshot.ticks[selectedSymbol];
  const score = snapshot.scores[selectedSymbol];
  const points = snapshot.history[selectedSymbol] ?? [];
  const modelIsLive = score?.model_mode === "xgboost_isotonic";

  return (
    <section id="console" className="ops-section">
      <div className="ops-shell">
        <div className="ops-title-row">
          <div><span className="section-index">01 / LIVE OPERATIONS</span><h2>Risk command center</h2><p>Every signal, proposal, override, approval, and receipt—one shared state.</p></div>
          <div className={`system-status status-${snapshot.alert_state.toLowerCase()}`}><span className="pulse-dot" /><div><b>{snapshot.alert_state.replaceAll("_", " ")}</b><small>{mode === "fastapi" ? "FastAPI checkpoint store" : mode === "replay" ? "Local safety rehearsal" : "Negotiating source"}</small></div></div>
        </div>

        <div className="console-toolbar">
          <div className="symbol-switch" aria-label="Synthetic index">
            {(["R_75", "R_100"] as const).map((symbol) => <button type="button" key={symbol} className={selectedSymbol === symbol ? "active" : ""} onClick={() => controller.setSelectedSymbol(symbol)}><span>{symbol}</span><small>{snapshot.ticks[symbol] ? formatPrice(snapshot.ticks[symbol].quote) : "waiting"}</small></button>)}
          </div>
          <div className="toolbar-spacer" />
          <div className="source-switch" aria-label="Telemetry source">
            <button type="button" className={controller.preference === "auto" ? "active" : ""} onClick={() => controller.choosePreference("auto")}>Auto</button>
            <button type="button" className={controller.preference === "fastapi" ? "active" : ""} onClick={() => controller.choosePreference("fastapi")}>FastAPI</button>
            <button type="button" className={controller.preference === "replay" ? "active" : ""} onClick={() => controller.choosePreference("replay")}>Safety replay</button>
          </div>
          <button type="button" className="icon-text-button" onClick={() => controller.setPaused(!controller.paused)}>{controller.paused ? <CirclePlay size={15} /> : <CirclePause size={15} />}{controller.paused ? "Resume" : "Freeze"}</button>
          <label className="speed-control"><Gauge size={14} /><select value={controller.speed} onChange={(event) => controller.setSpeed(Number(event.target.value))} disabled={mode !== "replay"} aria-label="Replay speed"><option value={1}>1×</option><option value={4}>4×</option><option value={10}>10×</option></select></label>
          {mode === "replay" && <button type="button" className="square-button" onClick={controller.resetReplay} title="Reset replay evidence"><RotateCcw size={15} /></button>}
          <button type="button" className="square-button" title="Export full console snapshot" onClick={() => downloadJson("derivpulse-console-snapshot.json", snapshot)}><Download size={15} /></button>
        </div>

        <div className={`source-notice ${mode === "fastapi" ? "live" : "replay"}`}>
          <Radio size={14} /><span><b>{mode === "fastapi" ? (snapshot.source === "deriv" ? "Deriv public feed" : "FastAPI synthetic fallback") : mode === "replay" ? "Offline safety replay" : "Connecting to FastAPI"}</b> · {snapshot.source_detail}</span>
          {controller.connectionError && <div className="connection-remedy"><span>{controller.connectionError}</span><button type="button" onClick={controller.retryConnection}><RefreshCw size={12} />Retry</button>{controller.preference !== "replay" && <button type="button" onClick={() => controller.choosePreference("replay")}>Use replay</button>}</div>}
        </div>

        <div className="metric-strip">
          <article><span><Activity size={14} />{selectedSymbol} quote</span><strong>{formatPrice(tick?.quote)}</strong><small>{tick?.source === "deriv" ? "Deriv WebSocket" : "Synthetic tick"} · seq {tick?.sequence ?? "—"}</small></article>
          <article><span><Zap size={14} />Calibrated P(shock)</span><strong className={(score?.p_calibrated ?? 0) >= 0.5 ? "risk-text" : ""}>{formatProbability(score?.p_calibrated)}</strong><small>Triage at 50% · mandatory halt at 85%</small></article>
          <article><span><ShieldCheck size={14} />Routine Layer 1 exits</span><strong>{formatProbability(snapshot.metrics.routine_exit_rate)}</strong><small>{snapshot.metrics.routine_exits.toLocaleString()} / {snapshot.metrics.ticks_scored.toLocaleString()} ticks · {snapshot.metrics.triage_count} triages</small></article>
          <article><span><Gauge size={14} />P95 scoring latency</span><strong>{snapshot.metrics.score_p95_ms.toFixed(3)} <em>ms</em></strong><small>{modelIsLive ? "XGBoost + isotonic artifact" : "Browser heuristic; not model evidence"}{snapshot.metrics.calibration?.ece_10bin_test !== undefined ? ` · ECE ${(snapshot.metrics.calibration.ece_10bin_test * 100).toFixed(2)}%` : ""}</small></article>
        </div>

        <div className="live-grid">
          <TelemetryChart points={points} tick={tick} score={score} range={controller.chartRange} onRangeChange={controller.setChartRange} />
          <ApprovalBar approvals={snapshot.approvals} onResolve={controller.resolveApproval} onFlashCrash={controller.flashCrash} onPromptAttack={controller.promptAttack} busyAction={controller.busyAction} disabled={mode === "connecting"} />
        </div>

        <DecisionCards incidents={snapshot.incidents} selectedSymbol={selectedSymbol} selectedIncidentId={selectedThread} onSelectIncident={setSelectedThread} />
        <IncidentLedger snapshot={snapshot} selectedThread={selectedThread} onSelect={setSelectedThread} />
      </div>
    </section>
  );
}
