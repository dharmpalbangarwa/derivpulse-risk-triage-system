export type Symbol = "R_75" | "R_100";
export type Action = "KEEP_RUNNING" | "REDUCE_STAKE" | "HALT_STRATEGY" | "CLOSE_POSITION";
export type VerdictStatus = "APPROVED" | "REJECTED" | "OVERRIDDEN" | "AWAITING_HUMAN";
export type AlertState = "NORMAL" | "TRIAGE" | "AWAITING_HUMAN" | "HALTED";
export type ConnectionMode = "connecting" | "fastapi" | "replay";
export type ConnectionPreference = "auto" | "fastapi" | "replay";

export interface TickEvent {
  symbol: string;
  epoch: number;
  quote: number;
  source: "deriv" | "synthetic";
  sequence: number;
}

export interface RiskFeatures {
  log_return: number;
  rv_20: number;
  vol_ratio: number;
  drawdown_15m: number;
  loss_streak: number;
}

export interface MLScore {
  symbol: string;
  epoch: number;
  p_raw: number;
  p_calibrated: number;
  latency_ms: number;
  model_mode: string;
  features: RiskFeatures;
}

export interface ActionProposal {
  action: Action;
  symbol: string;
  proposed_stake: number;
  confidence: number;
  policy_clauses: string[];
  reasoning: string;
}

export interface PolicyVerdict {
  status: VerdictStatus;
  final_action: Action;
  proposed_action: Action;
  rule_id: string;
  reason: string;
  requires_human: boolean;
  should_execute: boolean;
  idempotency_key: string;
  evaluated_at: string;
}

export interface IncidentRecord {
  id: number | null;
  thread_id: string;
  idempotency_key: string;
  account_id: string;
  symbol: string;
  bucket_10s: number;
  p_calibrated: number;
  features: RiskFeatures;
  proposal: ActionProposal | null;
  verdict: PolicyVerdict;
  ml_score: MLScore | null;
  untrusted_metadata: string;
  created_at: string;
  execution_status: string;
  human_decision: boolean | null;
  agent_mode: string;
}

export interface TelemetryPoint {
  epoch: number;
  sequence: number;
  quote: number;
  p: number;
}

export interface TelemetryMetrics {
  ticks_scored: number;
  routine_exits: number;
  routine_exit_rate: number;
  triage_count: number;
  score_p95_ms: number;
  score_latency_target_ms: number;
  model_mode: string;
  calibration?: {
    ece_10bin_test?: number;
    ece_target_met?: boolean;
    brier_test?: number;
    roc_auc_test?: number;
    rows?: Record<string, number>;
    sources?: Record<string, string>;
  };
}

export interface TradeLedgerRow {
  id: number;
  event_id: string;
  idempotency_key: string;
  thread_id: string;
  account_id: string;
  symbol: string;
  action: Action;
  stake: number;
  mode: string;
  status: string;
  details_json?: string;
  created_at: string;
}

export interface TelemetryPayload {
  type: "telemetry";
  server_time: number;
  source: string;
  source_detail: string;
  alert_state: AlertState;
  ticks: Record<string, TickEvent>;
  scores: Record<string, MLScore>;
  history: Record<string, TelemetryPoint[]>;
  incidents: IncidentRecord[];
  approvals: IncidentRecord[];
  metrics: TelemetryMetrics;
  daily_drawdown: Record<string, number>;
  prev_stake: Record<string, number>;
}

export interface ConsoleSnapshot extends TelemetryPayload {
  ledger: TradeLedgerRow[];
}

export interface ToastMessage {
  id: number;
  tone: "success" | "warning" | "danger" | "info";
  title: string;
  detail: string;
}
