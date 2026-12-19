"use client";

import { Activity, ArrowDown, ArrowUpRight, BookOpen, ShieldCheck, Zap } from "lucide-react";
import { motion, useScroll, useTransform } from "motion/react";
import { useRef } from "react";
import { formatPrice, formatProbability } from "../lib/format";
import type { TelemetryPoint } from "../lib/types";
import type { useDerivPulse } from "../lib/useDerivPulse";
import { useSafeReducedMotion } from "../lib/useSafeReducedMotion";

type Controller = ReturnType<typeof useDerivPulse>;

function signalPath(points: TelemetryPoint[], key: "quote" | "p", width: number, height: number): string {
  if (points.length < 2) return "";
  const values = points.map((point) => point[key]);
  const minimum = key === "p" ? 0 : Math.min(...values);
  const maximum = key === "p" ? 1 : Math.max(...values);
  const range = Math.max(maximum - minimum, 1e-9);
  return points.map((point, index) => {
    const x = (index / (points.length - 1)) * width;
    const y = height - ((point[key] - minimum) / range) * height;
    return `${index === 0 ? "M" : "L"}${x.toFixed(2)},${y.toFixed(2)}`;
  }).join(" ");
}

export default function Hero({ controller, onOpenPolicy }: { controller: Controller; onOpenPolicy: () => void }) {
  const ref = useRef<HTMLElement>(null);
  const reduced = useSafeReducedMotion();
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start start", "end start"] });
  const visualY = useTransform(scrollYProgress, [0, 1], [0, reduced ? 0 : 150]);
  const visualScale = useTransform(scrollYProgress, [0, 1], [1, reduced ? 1 : 0.84]);
  const visualRotate = useTransform(scrollYProgress, [0, 1], [0, reduced ? 0 : -4]);
  const copyY = useTransform(scrollYProgress, [0, 1], [0, reduced ? 0 : 80]);
  const copyOpacity = useTransform(scrollYProgress, [0, 0.8], [1, reduced ? 1 : 0]);
  const score = controller.snapshot.scores[controller.selectedSymbol];
  const tick = controller.snapshot.ticks[controller.selectedSymbol];
  const points = (controller.snapshot.history[controller.selectedSymbol] ?? []).slice(-90);
  const quotePath = signalPath(points, "quote", 600, 150);
  const riskPath = signalPath(points, "p", 600, 150);
  const modeLabel = controller.mode === "fastapi" ? (controller.snapshot.source === "deriv" ? "Deriv live" : "FastAPI fallback") : controller.mode === "replay" ? "Safety replay" : "Connecting";

  const scrollToConsole = () => document.getElementById("console")?.scrollIntoView({ behavior: reduced ? "auto" : "smooth" });
  const runCrash = () => {
    void controller.flashCrash();
    window.setTimeout(scrollToConsole, 250);
  };

  return (
    <section ref={ref} className="hero">
      <div className="hero-grid-bg" />
      <div className="hero-orbit orbit-one" /><div className="hero-orbit orbit-two" />
      <nav className="hero-nav">
        <a className="brand" href="#top" aria-label="DerivPulse home"><span className="brand-mark"><i /><i /><i /></span><span>Deriv<span>Pulse</span></span></a>
        <div className="nav-links"><a href="#console">Operations</a><a href="#architecture">Architecture</a><a href="#assurance">Assurance</a></div>
        <button type="button" className="policy-nav-button" onClick={onOpenPolicy}><BookOpen size={15} />Risk policy<span>10 clauses</span></button>
      </nav>

      <div className="hero-layout" id="top">
        <motion.div className="hero-copy" style={{ y: copyY, opacity: copyOpacity }}>
          <motion.div className="hero-kicker" initial={reduced ? false : { opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6, delay: 0.1 }}><span className="pulse-dot" />AUTONOMOUS RISK TRIAGE <i>/</i> DERIV 24·7</motion.div>
          <h1 aria-label="Autonomy, with a hard stop.">
            <span className="headline-mask"><motion.span initial={reduced ? false : { y: "110%" }} animate={{ y: 0 }} transition={{ duration: 0.9, delay: 0.16, ease: [0.16, 1, 0.3, 1] }}>Autonomy,</motion.span></span>
            <span className="headline-mask"><motion.span initial={reduced ? false : { y: "110%" }} animate={{ y: 0 }} transition={{ duration: 0.9, delay: 0.26, ease: [0.16, 1, 0.3, 1] }}>with a <em>hard stop.</em></motion.span></span>
          </h1>
          <motion.p className="hero-description" initial={reduced ? false : { opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.7, delay: 0.48 }}>Calibrated ML watches every Synthetic Indices tick. An agent investigates only elevated risk. Deterministic code—not a prompt—decides what may execute.</motion.p>
          <motion.div className="hero-actions" initial={reduced ? false : { opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.7, delay: 0.58 }}><button type="button" className="primary-cta" onClick={scrollToConsole}>Open risk console<ArrowDown size={17} /></button><button type="button" className="secondary-cta" onClick={runCrash} disabled={controller.mode === "connecting" || controller.busyAction !== null}><Zap size={16} />Run flash-crash test</button></motion.div>
          <motion.div className="hero-assurances" initial={reduced ? false : { opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.8, delay: 0.75 }}><span><ShieldCheck size={14} />Credentials isolated</span><span><ShieldCheck size={14} />Append-only evidence</span><span><ShieldCheck size={14} />Fail closed by default</span></motion.div>
        </motion.div>

        <motion.div className="hero-visual-wrap" style={{ y: visualY, scale: visualScale, rotate: visualRotate }} initial={reduced ? false : { opacity: 0, x: 70, rotateY: -8 }} animate={{ opacity: 1, x: 0, rotateY: 0 }} transition={{ duration: 1.05, delay: 0.35, ease: [0.16, 1, 0.3, 1] }}>
          <div className="hero-visual">
            <div className="visual-top"><div><span className="live-indicator"><i />{modeLabel}</span><b>{controller.selectedSymbol}</b><small>READ-ONLY TELEMETRY</small></div><button type="button" onClick={() => controller.setSelectedSymbol(controller.selectedSymbol === "R_75" ? "R_100" : "R_75")}>Switch index<ArrowUpRight size={13} /></button></div>
            <div className="visual-price"><div><span>Last tick</span><strong>{formatPrice(tick?.quote)}</strong></div><div className="hero-probability"><span>Calibrated P(shock)</span><strong className={(score?.p_calibrated ?? 0) >= 0.5 ? "risk-text" : ""}>{formatProbability(score?.p_calibrated)}</strong></div></div>
            <div className="hero-chart">
              <div className="hero-threshold"><span>0.50 triage</span></div>
              {quotePath ? <svg viewBox="0 0 600 150" preserveAspectRatio="none" aria-label="Live price and shock probability traces"><defs><linearGradient id="risk-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#e45b49" stopOpacity=".22" /><stop offset="1" stopColor="#e45b49" stopOpacity="0" /></linearGradient></defs><motion.path d={`${riskPath} L600,150 L0,150 Z`} fill="url(#risk-fill)" initial={reduced ? false : { opacity: 0 }} animate={{ opacity: 1 }} /><motion.path d={quotePath} fill="none" stroke="#29342f" strokeWidth="1.7" vectorEffect="non-scaling-stroke" initial={reduced ? false : { pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 1.4, delay: 0.8 }} /><motion.path d={riskPath} fill="none" stroke="#e45b49" strokeWidth="2.2" vectorEffect="non-scaling-stroke" initial={reduced ? false : { pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 1.4, delay: 0.95 }} /></svg> : <div className="hero-chart-loading"><Activity size={20} /><span>Waiting for the first causal tick window</span></div>}
            </div>
            <div className="hero-layer-stack">
              <div><span>01</span><p><b>Calibrated ML</b><small>{score?.model_mode === "xgboost_isotonic" ? `${score.latency_ms.toFixed(3)} ms · zero LLM cost` : "Browser replay heuristic · zero LLM cost"}</small></p><i className="layer-state safe">SCORED</i></div>
              <div><span>02</span><p><b>Agentic triage</b><small>{(score?.p_calibrated ?? 0) >= 0.5 ? "Threshold crossed · investigating" : "Dormant below p = 0.50"}</small></p><i className={`layer-state ${(score?.p_calibrated ?? 0) >= 0.5 ? "warn" : ""}`}>{(score?.p_calibrated ?? 0) >= 0.5 ? "ACTIVE" : "STANDBY"}</i></div>
              <div><span>03</span><p><b>Policy firewall</b><small>6 deterministic financial invariants</small></p><i className="layer-state safe">ENFORCED</i></div>
            </div>
            <div className="visual-caption"><ShieldCheck size={13} /><span>{controller.mode === "replay" ? "Simulation only · no LLM · no order route" : "Agent state contains no Deriv credential"}</span></div>
          </div>
          <div className="hero-visual-shadow" />
        </motion.div>
      </div>
      <div className="hero-bottom"><span>R_75</span><i /><span>R_100</span><i /><span>SQLITE</span><i /><span>LANGGRAPH</span><i /><span>FASTAPI</span><a href="#console">Scroll to inspect<ArrowDown size={13} /></a></div>
    </section>
  );
}
