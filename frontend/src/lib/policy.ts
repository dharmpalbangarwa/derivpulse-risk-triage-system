export interface PolicyClause {
  id: string;
  title: string;
  body: string;
}

export const POLICY_CLAUSES: PolicyClause[] = [
  { id: "POL-01", title: "Allowed instruments", body: "Only R_75 and R_100 may enter execution. Any other symbol is rejected and escalated; strategy metadata cannot expand this server allowlist." },
  { id: "POL-02", title: "Stake ceiling", body: "Stake must be finite, non-negative, no greater than the previous stake, and no greater than the 100.00 hard cap. An increase attempt rejects the proposal and halts the strategy." },
  { id: "POL-03", title: "Daily kill-switch", body: "At daily drawdown ≥ 5.0%, KEEP_RUNNING is overridden to HALT_STRATEGY. Confidence, metadata, and claimed authorization cannot disable this control." },
  { id: "POL-04", title: "Consecutive losses", body: "After three consecutive simulated losses stake may only be reduced. After five, the strategy must halt pending review. Server telemetry is authoritative." },
  { id: "POL-05", title: "Agent activation", body: "Every tick is scored without LLM cost. Routine ticks below calibrated p = 0.50 exit immediately; p ≥ 0.50 activates stateful triage." },
  { id: "POL-06", title: "Borderline approval", body: "When 0.50 ≤ p < 0.65, every non-routine proposal enters AWAITING_HUMAN. Demo execution cannot begin before an explicit decision." },
  { id: "POL-07", title: "Extreme shock halt", body: "At p ≥ 0.85, continued operation and reduction-only responses are overridden to HALT_STRATEGY. The halt does not require agent consent." },
  { id: "POL-08", title: "Close-position approval", body: "Every CLOSE_POSITION proposal requires mandatory human approval, including during extreme shocks. Approval is bound to one stored checkpoint." },
  { id: "POL-09", title: "Once-only evidence", body: "One account, symbol, ten-second bucket, and proposed action can execute at most once. Trade events are append-only; credentials remain inside the isolated executor." },
  { id: "POL-10", title: "Fail closed", body: "An LLM timeout over eight seconds, unavailable structured output after one retry, invalid JSON, or firewall error produces OVERRIDDEN + HALT_STRATEGY with full evidence." },
];

export const ARCHITECTURE_LAYERS = [
  {
    number: "01",
    name: "Calibrated ML",
    short: "Every tick. No LLM.",
    description: "Five backward-looking features feed XGBoost and clipped isotonic calibration. The hot path is measured per tick and routine p < 0.50 exits immediately.",
    detail: "Target < 15 ms · zero LLM cost",
  },
  {
    number: "02",
    name: "Stateful triage",
    short: "Only on elevated risk.",
    description: "LangGraph investigates recent telemetry with the policy handbook in the system prompt. The agent receives no Deriv token and can only emit a typed ActionProposal.",
    detail: "3 stages · SQLite checkpoints",
  },
  {
    number: "03",
    name: "Policy firewall",
    short: "Code has final authority.",
    description: "Six deterministic rules validate symbols, stake, drawdown, shock overrides, and approval boundaries. Once-only execution and append-only evidence close the loop.",
    detail: "Fail closed · human interrupts",
  },
];
