"use client";

import { ArrowUp, CheckCircle2, Info, ShieldAlert, X } from "lucide-react";
import { AnimatePresence, motion, useScroll, useSpring } from "motion/react";
import { useCallback, useState } from "react";
import { useDerivPulse } from "../lib/useDerivPulse";
import ArchitectureScene from "./ArchitectureScene";
import AssuranceSection from "./AssuranceSection";
import Hero from "./Hero";
import OpsConsole from "./OpsConsole";
import PolicyDrawer from "./PolicyDrawer";

export default function DerivPulseApp() {
  const controller = useDerivPulse();
  const [policyOpen, setPolicyOpen] = useState(false);
  const { scrollYProgress } = useScroll();
  const progress = useSpring(scrollYProgress, { stiffness: 120, damping: 28, restDelta: 0.001 });
  const closePolicy = useCallback(() => setPolicyOpen(false), []);
  const toast = controller.toast;
  return (
    <main>
      <motion.div className="page-progress" style={{ scaleX: progress }} />
      <Hero controller={controller} onOpenPolicy={() => setPolicyOpen(true)} />
      <OpsConsole controller={controller} />
      <ArchitectureScene />
      <AssuranceSection />
      <footer className="site-footer"><div className="brand"><span className="brand-mark"><i /><i /><i /></span><span>Deriv<span>Pulse</span></span></div><p>Autonomous risk triage with deterministic financial authority.<br />Demo simulation only. Synthetic Indices are complex products; this is not financial advice.</p><div><button type="button" onClick={() => setPolicyOpen(true)}>Risk policy</button><a href="#console">Operations</a><a href="#top" aria-label="Back to top"><ArrowUp size={16} /></a></div></footer>
      <PolicyDrawer open={policyOpen} onClose={closePolicy} />
      <AnimatePresence>
        {toast && <motion.div key={toast.id} className={`ops-toast toast-${toast.tone}`} role="status" initial={{ opacity: 0, y: 24, scale: 0.96 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 12, scale: 0.98 }} transition={{ type: "spring", stiffness: 360, damping: 28 }}><span className="toast-icon">{toast.tone === "success" ? <CheckCircle2 size={19} /> : toast.tone === "info" ? <Info size={19} /> : <ShieldAlert size={19} />}</span><div><b>{toast.title}</b><p>{toast.detail}</p></div><button type="button" onClick={controller.dismissToast} aria-label="Dismiss notification"><X size={15} /></button></motion.div>}
      </AnimatePresence>
    </main>
  );
}
