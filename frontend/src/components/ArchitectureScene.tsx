"use client";

import { ArrowRight, Bot, Braces, Cpu, Database, KeyRound, ShieldCheck } from "lucide-react";
import { motion, useScroll, useTransform } from "motion/react";
import { useRef } from "react";
import { ARCHITECTURE_LAYERS } from "../lib/policy";
import { useSafeReducedMotion } from "../lib/useSafeReducedMotion";

const icons = [Cpu, Bot, ShieldCheck];

export default function ArchitectureScene() {
  const ref = useRef<HTMLElement>(null);
  const reduced = useSafeReducedMotion();
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start end", "end start"] });
  const convergence = useTransform(scrollYProgress, [0.12, 0.48], [0, 1]);
  const xLeft = useTransform(convergence, [0, 1], [reduced ? 0 : -75, 0]);
  const xRight = useTransform(convergence, [0, 1], [reduced ? 0 : 75, 0]);
  const yMiddle = useTransform(convergence, [0, 1], [reduced ? 0 : 95, 0]);
  const rotateLeft = useTransform(convergence, [0, 1], [reduced ? 0 : -5, 0]);
  const rotateRight = useTransform(convergence, [0, 1], [reduced ? 0 : 5, 0]);
  const cardScale = useTransform(convergence, [0, 1], [reduced ? 1 : 0.88, 1]);
  const railClip = useTransform(convergence, [0, 1], ["inset(0 50% 0 50%)", "inset(0 0% 0 0%)"]);

  return (
    <section id="architecture" ref={ref} className="architecture-section">
      <div className="architecture-heading reveal-heading"><span className="section-index">04 / SYSTEM DESIGN</span><h2>The model can recommend.<br /><em>Only code can permit.</em></h2><p>DerivPulse deliberately separates statistical judgment, language-model reasoning, and financial authority. A persuasive agent is still just an untrusted proposer.</p></div>
      <div className="architecture-stage">
        <motion.div className="architecture-rail" style={{ clipPath: railClip }}><span>TELEMETRY</span><i /><span>PROPOSAL</span><i /><span>AUTHORITY</span></motion.div>
        <div className="architecture-grid">
          {ARCHITECTURE_LAYERS.map((layer, index) => {
            const Icon = icons[index];
            const style = index === 0 ? { x: xLeft, rotate: rotateLeft, scale: cardScale } : index === 1 ? { y: yMiddle, scale: cardScale } : { x: xRight, rotate: rotateRight, scale: cardScale };
            return <motion.article key={layer.number} style={style} className={`architecture-card architecture-card-${index + 1}`}><header><span>{layer.number}</span><Icon size={22} /></header><small>{layer.short}</small><h3>{layer.name}</h3><p>{layer.description}</p><footer><i />{layer.detail}</footer></motion.article>;
          })}
        </div>
      </div>
      <div className="trust-boundary-grid">
        <article className="trust-diagram">
          <div className="trust-node"><Braces size={19} /><span><b>ActionProposal</b><small>Typed JSON · no secrets</small></span></div><ArrowRight size={18} /><div className="trust-node firewall"><ShieldCheck size={19} /><span><b>Policy gate</b><small>Hard-coded invariants</small></span></div><ArrowRight size={18} /><div className="trust-node"><Database size={19} /><span><b>SQLite receipt</b><small>Once-only · append-only</small></span></div>
        </article>
        <article className="credential-note"><KeyRound size={22} /><div><h3>The token never enters the graph.</h3><p><code>DERIV_DEMO_TOKEN</code> is read directly inside <code>demo_exec.py</code> after authorization. It is absent from prompts, checkpoints, incidents, WebSocket packets, and execution receipts.</p></div></article>
      </div>
    </section>
  );
}
