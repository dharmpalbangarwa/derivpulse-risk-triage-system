"use client";

import { Download, FileJson, Search, ShieldCheck } from "lucide-react";
import { useMemo, useState } from "react";
import { actionLabel, downloadJson, formatProbability, shortHash } from "../lib/format";
import type { ConsoleSnapshot } from "../lib/types";

interface IncidentLedgerProps {
  snapshot: ConsoleSnapshot;
  selectedThread: string | null;
  onSelect: (thread: string) => void;
}

export default function IncidentLedger({ snapshot, selectedThread, onSelect }: IncidentLedgerProps) {
  const [tab, setTab] = useState<"incidents" | "ledger">("incidents");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("ALL");
  const filteredIncidents = useMemo(() => snapshot.incidents.filter((incident) => {
    const haystack = `${incident.thread_id} ${incident.symbol} ${incident.proposal?.action ?? ""} ${incident.verdict.status} ${incident.verdict.rule_id}`.toLowerCase();
    const matchesQuery = haystack.includes(query.toLowerCase());
    const matchesFilter = filter === "ALL" || (filter === "HALTED" ? incident.verdict.final_action === "HALT_STRATEGY" : filter === "AWAITING_HUMAN" ? incident.execution_status === "AWAITING_HUMAN" : incident.execution_status === filter);
    return matchesQuery && matchesFilter;
  }), [snapshot.incidents, query, filter]);
  const filteredLedger = useMemo(() => snapshot.ledger.filter((row) => `${row.thread_id} ${row.symbol} ${row.action} ${row.idempotency_key}`.toLowerCase().includes(query.toLowerCase())), [snapshot.ledger, query]);

  return (
    <section className="evidence-panel console-panel">
      <div className="evidence-heading">
        <div><span className="section-index">03 / EVIDENCE</span><h3>Decision & execution history</h3></div>
        <button type="button" className="export-button" onClick={() => downloadJson(`derivpulse-${tab}-${new Date().toISOString().slice(0, 10)}.json`, tab === "incidents" ? filteredIncidents : filteredLedger)}><Download size={14} />Export {tab === "incidents" ? `${filteredIncidents.length} incidents` : `${filteredLedger.length} receipts`}</button>
      </div>
      <div className="evidence-toolbar">
        <div className="evidence-tabs"><button type="button" className={tab === "incidents" ? "active" : ""} onClick={() => setTab("incidents")}>Incidents <span>{snapshot.incidents.length}</span></button><button type="button" className={tab === "ledger" ? "active" : ""} onClick={() => setTab("ledger")}>Trade ledger <span>{snapshot.ledger.length}</span></button></div>
        <label className="search-field"><Search size={14} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search thread, rule, symbol…" aria-label="Search evidence" /></label>
        {tab === "incidents" && <select value={filter} onChange={(event) => setFilter(event.target.value)} aria-label="Filter incident status"><option value="ALL">All states</option><option value="AWAITING_HUMAN">Awaiting human</option><option value="EXECUTED">Executed</option><option value="HALTED">Final halt</option><option value="REJECTED">Rejected</option></select>}
      </div>
      <div className="evidence-table-wrap">
        {tab === "incidents" ? (
          <table className="evidence-table"><thead><tr><th>Time / thread</th><th>Instrument</th><th>P(shock)</th><th>Proposal</th><th>Gate</th><th>Final / execution</th></tr></thead><tbody>
            {filteredIncidents.map((incident) => <tr key={incident.thread_id} className={selectedThread === incident.thread_id ? "selected" : ""} onClick={() => onSelect(incident.thread_id)}><td><b>{new Date(incident.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}</b><code>{shortHash(incident.thread_id)}</code></td><td><strong>{incident.symbol}</strong><span>{incident.bucket_10s}</span></td><td><strong className={incident.p_calibrated >= 0.5 ? "risk-text" : ""}>{formatProbability(incident.p_calibrated)}</strong><span>raw {formatProbability(incident.ml_score?.p_raw)}</span></td><td><b>{actionLabel(incident.proposal?.action ?? "INVALID")}</b><span>stake {incident.proposal?.proposed_stake.toFixed(2) ?? "—"}</span></td><td><span className={`table-verdict ${incident.verdict.status.toLowerCase()}`}>{incident.verdict.status.replaceAll("_", " ")}</span><code>{incident.verdict.rule_id.split("/")[0]}</code></td><td><b>{actionLabel(incident.verdict.final_action)}</b><span>{incident.execution_status.replaceAll("_", " ")}</span></td></tr>)}
          </tbody></table>
        ) : (
          <table className="evidence-table"><thead><tr><th>Receipt / time</th><th>Instrument</th><th>Final action</th><th>Stake</th><th>Mode</th><th>Idempotency key</th></tr></thead><tbody>
            {filteredLedger.map((row) => <tr key={row.event_id}><td><b>{row.event_id}</b><code>{new Date(row.created_at).toLocaleTimeString()}</code></td><td><strong>{row.symbol}</strong><span>{row.account_id}</span></td><td><b>{actionLabel(row.action)}</b><span>{row.status}</span></td><td><strong>{row.stake.toFixed(2)}</strong><span>demo units</span></td><td><b>{row.mode.replaceAll("_", " ")}</b><span>append-only</span></td><td><code title={row.idempotency_key}>{shortHash(row.idempotency_key)}</code><span>{shortHash(row.thread_id)}</span></td></tr>)}
          </tbody></table>
        )}
        {((tab === "incidents" && !filteredIncidents.length) || (tab === "ledger" && !filteredLedger.length)) && <div className="table-empty">{tab === "ledger" ? <ShieldCheck size={22} /> : <FileJson size={22} />}<h4>{query || filter !== "ALL" ? "No records match this view" : tab === "ledger" ? "No executor receipts yet" : "No triage records yet"}</h4><p>{tab === "ledger" ? "Approved and overridden actions append one receipt here. Rejected and paused proposals cannot write execution evidence." : "Run a control test or wait for calibrated P(shock) to cross 0.50."}</p></div>}
      </div>
      <div className="evidence-foot"><span><ShieldCheck size={13} />SQLite triggers reject UPDATE and DELETE in FastAPI mode.</span><span>Replay receipts are local-only and never represent Deriv orders.</span></div>
    </section>
  );
}
