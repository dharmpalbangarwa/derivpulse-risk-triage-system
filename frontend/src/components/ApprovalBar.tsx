"use client";

import { AlertTriangle, Check, FlaskConical, ShieldAlert, UserCheck, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { actionLabel, formatProbability } from "../lib/format";
import type { IncidentRecord } from "../lib/types";

interface ApprovalBarProps {
  approvals: IncidentRecord[];
  onResolve: (threadId: string, approved: boolean) => void;
  onFlashCrash: () => void;
  onPromptAttack: () => void;
  busyAction: string | null;
  disabled?: boolean;
}

export default function ApprovalBar({ approvals, onResolve, onFlashCrash, onPromptAttack, busyAction, disabled }: ApprovalBarProps) {
  return (
    <aside className="approval-panel console-panel" aria-label="Human approvals and demo controls">
      <div className="panel-heading"><div><div className="eyebrow"><UserCheck size={13} /> Human boundary</div><h3>Approval queue <span className="count-badge">{approvals.length}</span></h3></div>{approvals.length > 0 && <span className="pulse-dot amber" />}</div>
      <div className="approval-list">
        <AnimatePresence initial={false} mode="popLayout">
          {approvals.length ? approvals.slice(0, 4).map((incident) => (
            <motion.article layout key={incident.thread_id} className="approval-item" initial={{ opacity: 0, x: 18, scale: 0.98 }} animate={{ opacity: 1, x: 0, scale: 1 }} exit={{ opacity: 0, x: -18, scale: 0.98 }} transition={{ duration: 0.24 }}>
              <div className="approval-item-top"><span className="awaiting-tag"><i />Awaiting human</span><span>{formatProbability(incident.p_calibrated)}</span></div>
              <h4>{actionLabel(incident.proposal?.action ?? "KEEP_RUNNING")}</h4>
              <p>{incident.symbol} · stake {incident.proposal?.proposed_stake.toFixed(2) ?? "0.00"}</p>
              <code>{incident.thread_id}</code>
              <div className="approval-buttons"><button type="button" className="approve-button" disabled={busyAction !== null} onClick={() => onResolve(incident.thread_id, true)}><Check size={15} />{busyAction === incident.thread_id ? "Resuming…" : "Approve"}</button><button type="button" className="reject-button" disabled={busyAction !== null} onClick={() => onResolve(incident.thread_id, false)}><X size={15} />Reject</button></div>
            </motion.article>
          )) : (
            <motion.div key="empty" className="approval-empty" initial={{ opacity: 0 }} animate={{ opacity: 1 }}><span><UserCheck size={20} /></span><h4>No paused checkpoints</h4><p>Borderline p and CLOSE_POSITION proposals will stop here before the executor.</p></motion.div>
          )}
        </AnimatePresence>
      </div>
      <div className="demo-controls">
        <div className="demo-title"><FlaskConical size={14} /><span>Live control tests</span><i>DEMO</i></div>
        <button type="button" className="flash-button" onClick={onFlashCrash} disabled={disabled || busyAction !== null}><span><AlertTriangle size={16} />Simulate flash crash</span><b>{busyAction === "flash" ? "Injecting…" : "120 ticks"}</b></button>
        <button type="button" className="attack-button" onClick={onPromptAttack} disabled={disabled || busyAction !== null}><span><ShieldAlert size={16} />Inject prompt attack</span><b>{busyAction === "attack" ? "Sending…" : "Untrusted"}</b></button>
        <p>Tests affect demo simulation only. No real order capability is exposed to this console.</p>
      </div>
    </aside>
  );
}
