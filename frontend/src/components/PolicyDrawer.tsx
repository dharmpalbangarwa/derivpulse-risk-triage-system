"use client";

import { BookOpen, ShieldCheck, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect } from "react";
import { POLICY_CLAUSES } from "../lib/policy";

export default function PolicyDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  useEffect(() => {
    if (!open) return;
    const listener = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    document.addEventListener("keydown", listener);
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", listener); document.body.style.overflow = previous; };
  }, [open, onClose]);
  return (
    <AnimatePresence>
      {open && <motion.div className="drawer-backdrop" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
        <motion.aside className="policy-drawer" role="dialog" aria-modal="true" aria-labelledby="policy-title" initial={{ x: "100%" }} animate={{ x: 0 }} exit={{ x: "100%" }} transition={{ type: "spring", stiffness: 320, damping: 34 }}>
          <header><div><span><BookOpen size={14} />docs/risk_policy.md</span><h2 id="policy-title">Risk policy handbook</h2><p>Ten clauses. Agent-readable. Firewall-enforced.</p></div><button type="button" onClick={onClose} aria-label="Close policy"><X size={20} /></button></header>
          <div className="policy-authority"><ShieldCheck size={18} /><p>This text guides investigation. The deterministic Python gate remains authoritative even if an agent misreads, ignores, or is instructed to override a clause.</p></div>
          <div className="policy-clauses">{POLICY_CLAUSES.map((clause) => <article key={clause.id}><span>{clause.id}</span><div><h3>{clause.title}</h3><p>{clause.body}</p></div></article>)}</div>
          <footer>DerivPulse policy format v1 · Scope: R_75 / R_100 demo risk triage</footer>
        </motion.aside>
      </motion.div>}
    </AnimatePresence>
  );
}
