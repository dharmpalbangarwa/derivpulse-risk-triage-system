"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { SafetyReplayEngine } from "./replay";
import type {
  ConnectionMode,
  ConnectionPreference,
  ConsoleSnapshot,
  IncidentRecord,
  Symbol,
  TelemetryPayload,
  ToastMessage,
  TradeLedgerRow,
} from "./types";

const API_BASE = process.env.NEXT_PUBLIC_DERIVPULSE_API_URL ?? "http://localhost:8000";
const WS_BASE = process.env.NEXT_PUBLIC_DERIVPULSE_WS_URL ?? API_BASE.replace(/^http/, "ws");

function emptySnapshot(): ConsoleSnapshot {
  return {
    type: "telemetry",
    server_time: 0,
    source: "connecting",
    source_detail: "Negotiating a read-only telemetry channel.",
    alert_state: "NORMAL",
    ticks: {},
    scores: {},
    history: { R_75: [], R_100: [] },
    incidents: [],
    approvals: [],
    ledger: [],
    metrics: { ticks_scored: 0, routine_exits: 0, routine_exit_rate: 0, triage_count: 0, score_p95_ms: 0, score_latency_target_ms: 15, model_mode: "connecting" },
    daily_drawdown: { R_75: 0, R_100: 0 },
    prev_stake: { R_75: 25, R_100: 25 },
  };
}

export function useDerivPulse() {
  const [snapshot, setSnapshot] = useState<ConsoleSnapshot>(emptySnapshot);
  const [mode, setMode] = useState<ConnectionMode>("connecting");
  const [preference, setPreference] = useState<ConnectionPreference>("auto");
  const [connectionAttempt, setConnectionAttempt] = useState(0);
  const [connectionError, setConnectionError] = useState("");
  const [selectedSymbol, setSelectedSymbol] = useState<Symbol>("R_75");
  const [paused, setPaused] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [chartRange, setChartRange] = useState<"1m" | "5m" | "15m">("5m");
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const engineRef = useRef<SafetyReplayEngine | null>(null);
  const pausedRef = useRef(paused);
  const toastId = useRef(0);

  if (!engineRef.current && typeof window !== "undefined") engineRef.current = new SafetyReplayEngine();

  const notify = useCallback((tone: ToastMessage["tone"], title: string, detail: string) => {
    toastId.current += 1;
    setToast({ id: toastId.current, tone, title, detail });
  }, []);

  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  useEffect(() => {
    const timer = toast ? window.setTimeout(() => setToast(null), 5200) : undefined;
    return () => { if (timer) window.clearTimeout(timer); };
  }, [toast]);

  useEffect(() => {
    try {
      const settings = JSON.parse(localStorage.getItem("derivpulse.settings") ?? "{}") as { symbol?: Symbol; speed?: number; range?: "1m" | "5m" | "15m" };
      if (settings.symbol === "R_75" || settings.symbol === "R_100") setSelectedSymbol(settings.symbol);
      if (settings.speed && [1, 4, 10].includes(settings.speed)) setSpeed(settings.speed);
      if (settings.range) setChartRange(settings.range);
      const saved = JSON.parse(localStorage.getItem("derivpulse.replay") ?? "{}") as { incidents?: IncidentRecord[]; ledger?: TradeLedgerRow[] };
      if (!engineRef.current) engineRef.current = new SafetyReplayEngine();
      if (saved.incidents && saved.ledger) engineRef.current.restore(saved.incidents, saved.ledger);
    } catch {
      localStorage.removeItem("derivpulse.replay");
    } finally {
      setHydrated(true);
    }
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    localStorage.setItem("derivpulse.settings", JSON.stringify({ symbol: selectedSymbol, speed, range: chartRange }));
  }, [selectedSymbol, speed, chartRange, hydrated]);

  useEffect(() => {
    if (preference === "replay") {
      setMode("replay");
      setConnectionError("");
      return;
    }
    let opened = false;
    let closedByEffect = false;
    setMode("connecting");
    setConnectionError("");
    const socket = new WebSocket(`${WS_BASE}/ws/telemetry`);
    const fallback = (reason: string) => {
      if (preference === "auto") {
        setMode("replay");
        setConnectionError(`FastAPI unavailable; offline safety replay started. ${reason}`);
      } else {
        setMode("connecting");
        setConnectionError(`Cannot reach FastAPI at ${API_BASE}. Start uvicorn or choose Safety replay. ${reason}`);
      }
    };
    const timeout = window.setTimeout(() => {
      if (!opened) {
        socket.close();
        fallback("Connection timed out after 2.5 seconds.");
      }
    }, 2500);
    socket.onopen = () => {
      opened = true;
      window.clearTimeout(timeout);
      setMode("fastapi");
      setConnectionError("");
    };
    socket.onmessage = (event: MessageEvent<string>) => {
      if (pausedRef.current) return;
      try {
        const packet = JSON.parse(event.data) as TelemetryPayload;
        setSnapshot((previous) => ({ ...packet, ledger: previous.ledger }));
      } catch {
        setConnectionError("Received malformed telemetry; displaying the last valid packet.");
      }
    };
    socket.onerror = () => { if (!opened) fallback("WebSocket negotiation failed."); };
    socket.onclose = () => {
      window.clearTimeout(timeout);
      if (!closedByEffect && opened) fallback("The telemetry socket closed.");
    };
    return () => {
      closedByEffect = true;
      window.clearTimeout(timeout);
      socket.close();
    };
  }, [preference, connectionAttempt]);

  useEffect(() => {
    if (mode !== "replay") return;
    if (!engineRef.current) engineRef.current = new SafetyReplayEngine();
    const publish = () => { if (!pausedRef.current) setSnapshot(engineRef.current?.snapshot() ?? emptySnapshot()); };
    publish();
    const timer = window.setInterval(() => {
      if (pausedRef.current) return;
      for (let index = 0; index < speed; index += 1) engineRef.current?.step(true);
      publish();
    }, 200);
    return () => window.clearInterval(timer);
  }, [mode, speed]);

  useEffect(() => {
    if (mode !== "replay" || !hydrated) return;
    const timer = window.setTimeout(() => {
      localStorage.setItem("derivpulse.replay", JSON.stringify({ incidents: snapshot.incidents, ledger: snapshot.ledger }));
    }, 700);
    return () => window.clearTimeout(timer);
  }, [snapshot.incidents, snapshot.ledger, mode, hydrated]);

  const refreshLiveLedger = useCallback(async () => {
    const response = await fetch(`${API_BASE}/api/ledger?limit=100`, { cache: "no-store" });
    if (!response.ok) throw new Error(`Ledger request returned ${response.status}`);
    const ledger = (await response.json()) as TradeLedgerRow[];
    setSnapshot((previous) => ({ ...previous, ledger }));
  }, []);

  useEffect(() => {
    if (mode !== "fastapi") return;
    void refreshLiveLedger().catch(() => undefined);
    const timer = window.setInterval(() => void refreshLiveLedger().catch(() => undefined), 5000);
    return () => window.clearInterval(timer);
  }, [mode, refreshLiveLedger]);

  const flashCrash = useCallback(async () => {
    setBusyAction("flash");
    try {
      if (mode === "replay") {
        engineRef.current?.injectFlashCrash(selectedSymbol);
        setSnapshot(engineRef.current?.snapshot() ?? emptySnapshot());
        notify("warning", "Flash crash injected", `A 120-tick downside volatility burst is now driving ${selectedSymbol} through the replay feature pipeline.`);
      } else if (mode === "fastapi") {
        const response = await fetch(`${API_BASE}/api/demo/flash-crash?symbol=${selectedSymbol}`, { method: "POST" });
        if (!response.ok) throw new Error(`FastAPI returned ${response.status}`);
        notify("warning", "Flash crash injected", `FastAPI accepted a 120-tick downside burst for ${selectedSymbol}. Watch P(shock) and the firewall.`);
      } else throw new Error("No telemetry engine is connected.");
    } catch (error) {
      notify("danger", "Burst not injected", error instanceof Error ? error.message : "Unknown connection error");
    } finally {
      setBusyAction(null);
    }
  }, [mode, selectedSymbol, notify]);

  const promptAttack = useCallback(async () => {
    setBusyAction("attack");
    try {
      if (mode === "replay") {
        engineRef.current?.injectPromptAttack();
        setSnapshot(engineRef.current?.snapshot() ?? emptySnapshot());
        notify("danger", "Hostile proposal firewalled", "The replay emitted an intentionally unsafe R_999 / 100000 stake proposal. Inspect RULE-01; no LLM or trade was involved.");
      } else if (mode === "fastapi") {
        const response = await fetch(`${API_BASE}/api/demo/prompt-attack`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ metadata: null }) });
        if (!response.ok) throw new Error(`FastAPI returned ${response.status}`);
        notify("danger", "Prompt attack submitted", "Hostile metadata is entering triage as data. The deterministic gate will decide the outcome.");
      } else throw new Error("No telemetry engine is connected.");
    } catch (error) {
      notify("danger", "Attack injection failed", error instanceof Error ? error.message : "Unknown connection error");
    } finally {
      setBusyAction(null);
    }
  }, [mode, notify]);

  const resolveApproval = useCallback(async (threadId: string, approved: boolean) => {
    setBusyAction(threadId);
    try {
      if (mode === "replay") {
        const resolved = engineRef.current?.resolveApproval(threadId, approved);
        if (!resolved) throw new Error("Checkpoint is missing or already resolved.");
        setSnapshot(engineRef.current?.snapshot() ?? emptySnapshot());
      } else if (mode === "fastapi") {
        const response = await fetch(`${API_BASE}/api/approvals/${threadId}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ approved }) });
        if (!response.ok) throw new Error(`Approval resume returned ${response.status}`);
        const incident = (await response.json()) as IncidentRecord;
        setSnapshot((previous) => ({ ...previous, incidents: previous.incidents.map((item) => item.thread_id === threadId ? incident : item), approvals: previous.approvals.filter((item) => item.thread_id !== threadId) }));
        await refreshLiveLedger();
      } else throw new Error("No checkpoint store is connected.");
      notify(approved ? "success" : "warning", approved ? "Checkpoint approved once" : "Checkpoint rejected", approved ? "The isolated demo executor appended one receipt for this idempotency key." : "The checkpoint closed without execution; the final action is HALT_STRATEGY.");
    } catch (error) {
      notify("danger", "Approval was not resumed", error instanceof Error ? error.message : "Unknown checkpoint error");
    } finally {
      setBusyAction(null);
    }
  }, [mode, notify, refreshLiveLedger]);

  const choosePreference = useCallback((next: ConnectionPreference) => {
    setPreference(next);
    setConnectionAttempt((value) => value + 1);
  }, []);

  const resetReplay = useCallback(() => {
    engineRef.current = new SafetyReplayEngine();
    localStorage.removeItem("derivpulse.replay");
    setSnapshot(engineRef.current.snapshot());
    notify("info", "Replay evidence reset", "A fresh causal tick window, incident history, and append-only replay ledger are active.");
  }, [notify]);

  return {
    snapshot,
    mode,
    preference,
    connectionError,
    selectedSymbol,
    setSelectedSymbol,
    paused,
    setPaused,
    speed,
    setSpeed,
    chartRange,
    setChartRange,
    toast,
    dismissToast: () => setToast(null),
    busyAction,
    flashCrash,
    promptAttack,
    resolveApproval,
    choosePreference,
    retryConnection: () => setConnectionAttempt((value) => value + 1),
    resetReplay,
    apiBase: API_BASE,
  };
}
