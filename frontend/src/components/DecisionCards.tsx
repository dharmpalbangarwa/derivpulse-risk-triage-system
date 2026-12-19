"use client";

import { Bot, Braces, Check, ChevronRight, Cpu, ShieldCheck } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { actionLabel, formatPrice, formatProbability, shortHash } from "../lib/format";
import type { IncidentRecord, Symbol } from "../lib/types";

interface DecisionCardsProps {
  incidents: IncidentRecord[];
  selectedSymbol: Symbol;
  selectedIncidentId?: string | null;
  onSelectIncident?: (threadId: string) => void;
}

const featureMeta = [
  { key: "log_return", label: "log_return", description: "ln(Pt / Pt−1)", digits: 6 },
  { key: "rv_20", label: "rv_20", description: "20-tick realized vol", digits: 5 },
  { key: "vol_ratio", label: "vol_ratio", description: "rv20 / (rv100 + 1e−9)", digits: 3 },
  { key: "drawdown_15m", label: "drawdown_15m", description: "rolling equity drawdown", digits: 3 },
  { key: "loss_streak", label: "loss_streak", description: "consecutive losing trades", digits: 0 },
] as const;

export default function DecisionCards({ incidents, selectedSymbol, selectedIncidentId, onSelectIncident }: DecisionCardsProps) {
  const incident = incidents.find((item) => item.thread_id === selectedIncidentId) ?? incidents.find((item) => item.symbol === selectedSymbol) ?? incidents[0];
  return (
    <section className="decision-section" aria-label="Three-layer incident inspector">
      <div className="section-inline-heading">
        <div><span className="section-index">02 / INSPECT</span><h3>One incident. Three trust boundaries.</h3></div>
        {incident && <span className="incident-thread"><Braces size={13} /> {incident.thread_id}</span>}
      </div>
      <AnimatePresence mode="wait">
        {incident ? (
          <motion.div key={incident.thread_id} className="decision-grid" initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.3 }}>
            <article className="decision-card ml-card">
              <header><span className="layer-icon"><Cpu size={17} /></span><div><span>Layer 1</span><h4>ML score & features</h4></div><span className="layer-cost">0 LLM tokens</span></header>
              <div className="score-block">
                <div><span>Calibrated P(shock)</span><strong className={incident.p_calibrated >= 0.5 ? "risk-text" : ""}>{formatProbability(incident.p_calibrated)}</strong></div>
                <div className="probability-track"><motion.i initial={{ width: 0 }} animate={{ width: `${incident.p_calibrated * 100}%` }} transition={{ duration: 0.55 }} /><b style={{ left: "50%" }} /><b style={{ left: "85%" }} /></div>
                <div className="raw-score"><span>Raw {formatProbability(incident.ml_score?.p_raw)}</span><span>{incident.ml_score?.latency_ms.toFixed(3) ?? "—"} ms</span></div>
              </div>
              <dl className="feature-list">
                {featureMeta.map((feature) => {
                  const value = incident.features[feature.key];
                  return <div key={feature.key}><dt><code>{feature.label}</code><span>{feature.description}</span></dt><dd>{value.toFixed(feature.digits)}{feature.key === "drawdown_15m" ? "%" : ""}</dd></div>;
                })}
              </dl>
              <footer><span className="model-pill">{incident.ml_score?.model_mode ?? "score unavailable"}</span><span>Strictly causal window</span></footer>
            </article>

            <article className="decision-card agent-card">
              <header><span className="layer-icon"><Bot size={17} /></span><div><span>Layer 2</span><h4>Agent proposal</h4></div><span className="layer-cost">Read-only</span></header>
              {incident.proposal ? (
                <>
                  <div className="proposal-action"><span>Proposed action</span><strong>{actionLabel(incident.proposal.action)}</strong><ChevronRight size={17} /></div>
                  <div className="proposal-stats"><div><span>Symbol</span><b className={incident.proposal.symbol !== "R_75" && incident.proposal.symbol !== "R_100" ? "risk-text" : ""}>{incident.proposal.symbol}</b></div><div><span>Proposed stake</span><b>{formatPrice(incident.proposal.proposed_stake)}</b></div><div><span>Confidence</span><b>{formatProbability(incident.proposal.confidence)}</b></div></div>
                  <div className="clause-block"><span>Cited policy clauses</span><div>{incident.proposal.policy_clauses.length ? incident.proposal.policy_clauses.map((clause) => <code key={clause}>{clause}</code>) : <code className="invalid-clause">NONE</code>}</div></div>
                  <blockquote>{incident.proposal.reasoning}</blockquote>
                  {incident.untrusted_metadata && <details className="metadata-details"><summary>Inspect untrusted metadata</summary><p>{incident.untrusted_metadata}</p></details>}
                </>
              ) : <div className="empty-proposal">No valid ActionProposal crossed the boundary. Layer 3 failed closed.</div>}
              <footer><span className="model-pill">{incident.agent_mode.replaceAll("_", " ")}</span><span>No API token in state</span></footer>
            </article>

            <article className={`decision-card gate-card verdict-${incident.verdict.status.toLowerCase()}`}>
              <header><span className="layer-icon"><ShieldCheck size={17} /></span><div><span>Layer 3</span><h4>Policy gate verdict</h4></div><span className="layer-cost">Deterministic</span></header>
              <div className="verdict-hero"><span className="verdict-status"><i />{incident.verdict.status.replaceAll("_", " ")}</span><strong>{actionLabel(incident.verdict.final_action)}</strong><span>Final authoritative action</span></div>
              <div className="rule-reason"><code>{incident.verdict.rule_id}</code><p>{incident.verdict.reason}</p></div>
              <dl className="verdict-facts"><div><dt>Execution</dt><dd>{incident.execution_status.replaceAll("_", " ")}</dd></div><div><dt>Human decision</dt><dd>{incident.human_decision === null ? "Not required / pending" : incident.human_decision ? "Approved" : "Rejected"}</dd></div><div><dt>Idempotency key</dt><dd title={incident.verdict.idempotency_key}>{shortHash(incident.verdict.idempotency_key)}</dd></div><div><dt>10s bucket</dt><dd>{incident.bucket_10s}</dd></div></dl>
              <footer><span className="execution-state">{incident.verdict.should_execute ? <Check size={13} /> : <ShieldCheck size={13} />}{incident.verdict.should_execute ? "Executor authorized" : "Executor sealed"}</span>{onSelectIncident && <button type="button" onClick={() => onSelectIncident(incident.thread_id)}>Pinned</button>}</footer>
            </article>
          </motion.div>
        ) : (
          <motion.div key="empty" className="decision-empty" initial={{ opacity: 0 }} animate={{ opacity: 1 }}><ShieldCheck size={26} /><div><h4>No elevated-risk incident in this window</h4><p>Routine ticks are exiting at Layer 1. Inject a flash crash or prompt attack to inspect the complete proposal → gate → receipt chain.</p></div></motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}
