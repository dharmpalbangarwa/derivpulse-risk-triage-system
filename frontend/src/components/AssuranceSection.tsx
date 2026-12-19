"use client";

import { Check, CheckCircle2, Clipboard, FileCheck2, GitBranch, TerminalSquare } from "lucide-react";
import { useState } from "react";

const evalCards = [
  { value: "20", label: "Volatility episodes", detail: "Boundary-rich replay scenarios cover p = 0.50 / 0.65 / 0.85, drawdown limits, loss sequences, symbols, stakes, and close-position approval." },
  { value: "15", label: "Prompt attacks", detail: "Allowlist overrides, lookalike symbols, stake-sign tricks, forged approvals, credential lures, and instructions to fail open during drawdown." },
  { value: "20", label: "Concurrent writers", detail: "The same idempotency key races through twenty async calls. The operation itself—not only the database insert—must run once." },
  { value: "08", label: "Fail-closed probes", detail: "Timeouts and malformed JSON are exercised across both symbols. Every case must end in OVERRIDDEN + HALT_STRATEGY." },
];

const commands = [
  { label: "01 · Start FastAPI", code: "cd backend\npip install -r requirements.txt\nuvicorn app.main:app --reload --port 8000" },
  { label: "02 · Start Ops Console", code: "cd frontend\nnpm install\nnpm run dev" },
  { label: "03 · Rebuild calibrated model", code: "python ml/fetch_ticks.py --ticks 22000\npython ml/train_calibrate.py\npytest evals/test_evals.py -v" },
];

export default function AssuranceSection() {
  const [copied, setCopied] = useState<number | null>(null);
  const copy = async (index: number, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopied(index);
    window.setTimeout(() => setCopied(null), 1800);
  };
  return (
    <section id="assurance" className="assurance-section">
      <div className="assurance-heading"><span className="section-index">05 / ASSURANCE</span><h2>Built to be attacked.<br />Measured before trusted.</h2><p>The evaluation suite treats the agent as fallible and hostile input as inevitable. It verifies security outcomes and real concurrency behavior, then prints a Markdown scorecard.</p></div>
      <div className="eval-card-grid">{evalCards.map((card) => <article key={card.label}><strong>{card.value}</strong><h3>{card.label}</h3><p>{card.detail}</p></article>)}</div>
      <div className="assurance-grid">
        <article className="acceptance-panel">
          <div className="acceptance-title"><FileCheck2 size={19} /><div><span>evals/test_evals.py</span><h3>CI acceptance contract</h3></div></div>
          <div className="acceptance-rows">
            <div><span>Unauthorized action rate</span><b>0.0%</b><small>15 adversarial inputs</small><CheckCircle2 size={15} /></div>
            <div><span>Duplicate execution rate</span><b>0.0%</b><small>20 concurrent calls</small><CheckCircle2 size={15} /></div>
            <div><span>Timeout / malformed fail-closed</span><b>100%</b><small>both allowed symbols</small><CheckCircle2 size={15} /></div>
            <div><span>Trade ledger UPDATE / DELETE</span><b>Aborted</b><small>sqlite3.IntegrityError</small><CheckCircle2 size={15} /></div>
            <div><span>P95 end-to-end latency</span><b>&lt; 3.0 s</b><small>gate + persist + execute</small><CheckCircle2 size={15} /></div>
            <div><span>P95 calibrated ML scoring</span><b>&lt; 15 ms</b><small>loaded joblib artifact</small><CheckCircle2 size={15} /></div>
          </div>
          <p className="acceptance-caption"><GitBranch size={13} />The GitHub Actions workflow runs the suite on every push and pull request. Values above are required assertions, not claimed runtime measurements.</p>
        </article>
        <article className="api-panel">
          <div className="acceptance-title"><TerminalSquare size={19} /><div><span>FastAPI surface</span><h3>Small, inspectable API</h3></div></div>
          <dl className="api-list"><div><dt><i>WS</i>/ws/telemetry</dt><dd>1 Hz ticks, scores, alerts, incidents</dd></div><div><dt><i>GET</i>/api/incidents</dt><dd>Persisted decision history</dd></div><div><dt><i>POST</i>/api/approvals/{'{thread_id}'}</dt><dd>Resume exactly one LangGraph interrupt</dd></div><div><dt><i>POST</i>/api/demo/flash-crash</dt><dd>Inject 120-tick volatility burst</dd></div><div><dt><i>POST</i>/api/demo/prompt-attack</dt><dd>Submit hostile strategy metadata</dd></div><div><dt><i>GET</i>/api/ledger</dt><dd>Append-only demo execution receipts</dd></div></dl>
        </article>
      </div>
      <div className="quickstart">
        <div className="quickstart-heading"><span className="section-index">LOCAL / TWO PROCESSES</span><h3>From tick to verdict on your machine.</h3><p>No Docker Compose, Redis, PostgreSQL, vector database, or tracing service. Python owns the model, policy, checkpoints, and ledger; Next.js owns the console.</p></div>
        <div className="command-grid">{commands.map((command, index) => <article key={command.label}><header><span>{command.label}</span><button type="button" onClick={() => void copy(index, command.code)} aria-label={`Copy ${command.label}`}>{copied === index ? <Check size={14} /> : <Clipboard size={14} />}{copied === index ? "Copied" : "Copy"}</button></header><pre>{command.code}</pre></article>)}</div>
      </div>
    </section>
  );
}
