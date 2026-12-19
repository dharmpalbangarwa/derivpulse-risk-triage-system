# Architecture Decision Records — DerivPulse

Concise record of the key modeling, validation, security, and scaling decisions behind DerivPulse's three-layer risk-triage architecture.

---

## ADR-01 — Drawdown-Barrier Target Reformulation + Scale-Invariant OOD Guard

**Status:** Accepted  
**Files:** `ml/train_calibrate.py`, `backend/app/ml_service/scorer.py`

### Context
Deriv's public synthetic indices are constant-volatility, i.i.d. geometric Brownian motion sampled on 2-second ticks (`43,200 ticks/day`):
- `R_75`: $\sigma \approx 0.75 / \sqrt{365 \times 43{,}200} \approx 0.000189$
- `R_100`: $\sigma \approx 1.00 / \sqrt{365 \times 43{,}200} \approx 0.000252$

Predicting future 60-tick realized-volatility *spikes* on stationary i.i.d. returns yields **~0.47 ROC AUC** (indistinguishable from chance). When passed to `IsotonicRegression`, uninformative raw probabilities collapse toward the constant base rate (~0.06), which silently clips genuine out-of-distribution (OOD) flash crashes below the `0.50` triage threshold and disables Layer 2/3 protection.

### Decision
1. **Stateful risk-barrier target:** Reformulated the supervised target to predict whether the causal rolling simulated drawdown breaches an empirical risk barrier within the next 60 ticks (`future_max_drawdown_60 >= pooled_train_q95_drawdown_15m`). This directly tracks cumulative strategy risk while remaining strictly causal in all five input features.
2. **Calibration diagnostics:** Logged `uncalibrated_ece_10bin_test`, `ece_10bin_test`, `base_rate_brier_test` (constant `train_positive_rate` baseline), `raw_roc_auc_test`, `roc_auc_test`, and `test_routine_exit_rate` in `ml/artifacts/metrics.json`.
3. **Scale-invariant OOD volatility-shock guard:** In `RiskScorer`, compute `vol_ratio = rv_20 / (rv_100 + 1e-9)`. Over a full 100-return window of stationary i.i.d. GBM, $\text{vol\_ratio}^2 \sim \text{Beta}(10, 40)$, placing `vol_ratio >= 0.78` more than $7\sigma$ into the upper tail. When `len(state.returns) >= 100` (preventing cold-start warmup false alarms where `rv_20 == rv_100`), `ood_volatility_shock_prob()` smoothly ramps from `0.50` at `0.78` to `0.92` at `0.88` (capped at `0.99`), and outputs:
   ```python
   p_calibrated = max(p_ml_calibrated, ood_shock_prob)
   ```
   The guard's activation flag (`ood_guard_triggered`) and score (`ood_shock_prob`) are exposed on `MLScore` as backward-compatible defaulted fields.

### Consequences
- In-distribution calm ticks preserve high Layer 1 routine-exit efficiency (`p < 0.50`, zero LLM cost) and beat the constant base-rate Brier benchmark.
- Sudden volatility-regime shifts that never appeared in live GBM training data still cross `p >= 0.85` and trigger `POL-07` deterministic halts immediately.

---

## ADR-02 — Chronological 60/20/20 Split, 60-Tick Embargo & Calibration Minimum-Positive Guard

**Status:** Accepted  
**Files:** `ml/train_calibrate.py`

### Context
Financial tick series exhibit strong serial correlation in rolling features and overlapping forward labels. Random splits leak future state into training, while overly extreme tail barriers (e.g. `q98`) can leave the chronological calibration fold with zero positive events—causing `IsotonicRegression` to fit a degenerate constant `0.0` curve (`roc_auc_test == 0.5`).

### Decision
1. **Chronological 60/20/20 split with 60-tick embargo:** Train, calibration, and test folds are partitioned strictly in time order per symbol, with `EMBARGO_TICKS = 60` excluded between adjacent folds to match `HORIZON_TICKS = 60` so no label window crosses a split boundary.
2. **Pooled training-only barrier:** Compute a single `pooled_barrier` at `RISK_BARRIER_QUANTILE = 0.95` strictly from `fold == "train"` rows across symbols, keeping one consistent threshold aligned with the `drawdown_15m` feature scale with zero calibration/test leakage.
3. **Fail-fast calibration guard:** Enforce `MIN_CAL_POSITIVES = 20` before fitting `IsotonicRegression`; raise `RuntimeError` if the calibration fold has too few positives so a degenerate constant calibrator can never silently ship.

### Consequences
- Evaluation metrics reflect realistic out-of-time generalization with zero label-window overlap.
- Training fails loudly rather than writing an unusable `risk_model.joblib` bundle when a corpus slice has insufficient tail events.

---

## ADR-03 — Credential Isolation, Atomic SQLite Idempotency & Append-Only Ledger

**Status:** Accepted  
**Files:** `backend/app/agent/graph.py`, `backend/app/policy/gate.py`, `backend/app/db/ledger.py`, `backend/app/executor/demo_exec.py`

### Context
LLM agents processing untrusted `strategy_metadata` are inherently vulnerable to prompt injection, hallucinated actions, timeouts, and duplicate retries. Financial execution authority and credentials must never depend on model compliance.

### Decision
1. **Hard credential boundary:** `DERIV_DEMO_TOKEN` is read exclusively by `backend/app/executor/demo_exec.py`. `RiskAgent` erases `deriv_demo_token=""` on initialization so the secret never enters LangGraph state, system/user prompts, SQLite checkpoints, incident records, API responses, or LangFuse trace metadata.
2. **API key header hygiene:** LLM API keys (`GEMINI_API_KEY`, `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`) are sent via HTTP request headers (`x-goog-api-key`, `x-api-key`, `Authorization`) rather than URL query parameters so HTTP client logs never capture secrets.
3. **Atomic once-only execution:** Idempotency keys are `sha256(account_id:symbol:bucket_10s:action)`. `Ledger.execute_idempotently()` acquires a SQLite `BEGIN IMMEDIATE` write transaction, checks `trade_ledger`, invokes the demo operation, and inserts the receipt before committing—preventing duplicate execution under concurrent calls. Decision reservation uses `INSERT OR IGNORE`.
4. **Append-only evidence:** `BEFORE UPDATE` and `BEFORE DELETE` SQLite triggers execute `RAISE(ABORT, 'trade_ledger is append-only')`, guaranteeing tamper-evident execution receipts.
5. **Fail-closed default (`POL-10`):** Timeouts over 8 seconds, provider errors, or malformed JSON after one retry always resolve to `OVERRIDDEN + HALT_STRATEGY` in deterministic code.

### Consequences
- Even a fully compromised LLM proposal cannot bypass symbol allowlists, stake caps, drawdown kill-switches, human approval gates, or credential isolation.
- Concurrent retries yield a `0.0%` duplicate execution rate.

---

## ADR-04 — Production Scaling Map

**Status:** Planned evolution path  
**Scope:** Local single-node deployment → multi-replica cloud production

| Local component | Production target | Why / trigger |
|---|---|---|
| SQLite (`BEGIN IMMEDIATE` + `SqliteSaver`) | PostgreSQL (`pg_advisory_xact_lock` + Postgres LangGraph checkpointer + append-only triggers / WORM export) | Multi-replica horizontal writes, HA failover, point-in-time recovery |
| In-process `asyncio.Queue` WS fan-out | Redis Pub/Sub (or Redis Streams for replayable ticks) | Shared real-time telemetry across multiple API containers without sticky state |
| Local two-process FastAPI + Next.js | AWS ECS Fargate (backend) + Vercel (frontend) with explicit `ALLOWED_ORIGINS` CORS | Autoscaling, managed TLS, zero-downtime deploys, isolated network subnets |
| Local structured logs + optional hook | LangFuse (`LANGFUSE_PUBLIC_KEY` / `LANGFUSE_SECRET_KEY`) + OpenTelemetry / CloudWatch alerts | Token/latency observability, prompt-regression tracking, P95 & halt-rate alerting |
| Bundled `ml/artifacts/risk_model.joblib` | Versioned artifact registry (S3 / MLflow) with shadow scoring & ECE drift alerts | Controlled rollbacks, scheduled retraining on rolling live windows |

### Design principle
Keep the deterministic policy gate (`backend/app/policy/gate.py`), `ActionProposal` trust-boundary schema, and credential isolation identical across both local and cloud topologies so safety invariants do not fork between environments.
