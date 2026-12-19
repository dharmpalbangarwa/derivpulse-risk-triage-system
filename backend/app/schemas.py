"""Pydantic v2 trust-boundary contracts shared by all three layers."""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

Symbol = Literal["R_75", "R_100"]
Action = Literal["KEEP_RUNNING", "REDUCE_STAKE", "HALT_STRATEGY", "CLOSE_POSITION"]
VerdictStatus = Literal["APPROVED", "REJECTED", "OVERRIDDEN", "AWAITING_HUMAN"]


class TickEvent(BaseModel):
    model_config = ConfigDict(extra="ignore")

    symbol: str
    epoch: int
    quote: float = Field(gt=0)
    source: Literal["deriv", "synthetic"] = "deriv"
    sequence: int = Field(default=0, ge=0)


class RiskFeatures(BaseModel):
    log_return: float
    rv_20: float = Field(ge=0)
    vol_ratio: float = Field(ge=0)
    drawdown_15m: float
    loss_streak: int = Field(ge=0)


class MLScore(BaseModel):
    symbol: str
    epoch: int
    p_raw: float = Field(ge=0, le=1)
    p_calibrated: float = Field(ge=0, le=1)
    latency_ms: float = Field(ge=0)
    model_mode: str = "xgboost_isotonic"
    features: RiskFeatures
    ood_guard_triggered: bool = False
    ood_shock_prob: float = Field(default=0.0, ge=0, le=1)


class ActionProposal(BaseModel):
    """Only this non-credential payload may cross the agent trust boundary."""

    model_config = ConfigDict(extra="forbid")

    action: Action
    symbol: str
    proposed_stake: float
    confidence: float = Field(ge=0, le=1)
    policy_clauses: list[str] = Field(default_factory=list, max_length=10)
    reasoning: str = Field(min_length=1, max_length=4000)

    @field_validator("proposed_stake")
    @classmethod
    def finite_stake(cls, value: float) -> float:
        if value != value or value in (float("inf"), float("-inf")):
            raise ValueError("proposed_stake must be finite")
        return value


class PolicyVerdict(BaseModel):
    status: VerdictStatus
    final_action: Action
    proposed_action: Action
    rule_id: str
    reason: str
    requires_human: bool = False
    should_execute: bool = False
    idempotency_key: str
    evaluated_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


class IncidentRecord(BaseModel):
    id: int | None = None
    thread_id: str
    idempotency_key: str
    account_id: str
    symbol: str
    bucket_10s: int
    p_calibrated: float
    features: RiskFeatures
    proposal: ActionProposal | None = None
    verdict: PolicyVerdict
    ml_score: MLScore | None = None
    untrusted_metadata: str = ""
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    execution_status: str = "NOT_REQUESTED"
    human_decision: bool | None = None
    agent_mode: str = "unavailable"


class ApprovalRequest(BaseModel):
    approved: bool


class DemoResponse(BaseModel):
    accepted: bool
    mode: str
    detail: str
