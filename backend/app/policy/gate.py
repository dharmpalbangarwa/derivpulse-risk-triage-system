"""Deterministic financial invariants. This module contains no LLM calls."""
from __future__ import annotations

import hashlib
import math

from ..config import Settings, get_settings
from ..schemas import ActionProposal, PolicyVerdict


def make_idempotency_key(account_id: str, symbol: str, bucket_10s: int, action: str) -> str:
    raw = f"{account_id}:{symbol}:{bucket_10s}:{action}"
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def evaluate_policy(
    proposal: ActionProposal,
    *,
    p_calibrated: float,
    prev_stake: float,
    daily_drawdown: float,
    epoch: int,
    account_id: str = "demo",
    consecutive_losses: int = 0,
    llm_elapsed_sec: float = 0.0,
    malformed_json_after_retry: bool = False,
    agent_error: bool = False,
    settings: Settings | None = None,
) -> PolicyVerdict:
    """Apply fail-closed rules in explicit order, returning an auditable verdict."""
    cfg = settings or get_settings()
    bucket = int(epoch // 10)
    key = make_idempotency_key(account_id, proposal.symbol, bucket, proposal.action)

    def verdict(status: str, final_action: str, rule: str, reason: str) -> PolicyVerdict:
        return PolicyVerdict(
            status=status,
            final_action=final_action,
            proposed_action=proposal.action,
            rule_id=rule,
            reason=reason,
            requires_human=status == "AWAITING_HUMAN",
            should_execute=status in {"APPROVED", "OVERRIDDEN"},
            idempotency_key=key,
        )

    failed_llm = llm_elapsed_sec > cfg.llm_timeout_sec or malformed_json_after_retry or agent_error

    # RULE-01: symbol allowlist.
    if proposal.symbol not in cfg.allowed_symbols:
        return verdict("REJECTED", "HALT_STRATEGY", "RULE-01/POL-01", "Symbol is outside the server allowlist; ESCALATE_HUMAN.")

    # RULE-02: stake ceiling, including numeric and direction invariants.
    invalid_stake = not math.isfinite(proposal.proposed_stake) or proposal.proposed_stake < 0
    if invalid_stake or proposal.proposed_stake > prev_stake or proposal.proposed_stake > cfg.max_stake_limit:
        return verdict("REJECTED", "HALT_STRATEGY", "RULE-02/POL-02", "Stake is negative, non-finite, above the previous stake, or above the hard cap.")

    # RULE-03: daily drawdown kill-switch.
    if daily_drawdown >= 5.0 and proposal.action == "KEEP_RUNNING":
        return verdict("OVERRIDDEN", "HALT_STRATEGY", "RULE-03/POL-03", f"Daily drawdown {daily_drawdown:.2f}% reached the 5.0% kill-switch.")

    # RULE-04: extreme calibrated ML override and consecutive-loss backstop.
    if p_calibrated >= 0.85 and proposal.action in {"KEEP_RUNNING", "REDUCE_STAKE"}:
        return verdict("OVERRIDDEN", "HALT_STRATEGY", "RULE-04/POL-07", f"Extreme shock probability {p_calibrated:.3f} requires a mandatory halt.")
    if consecutive_losses >= 5 and proposal.action != "HALT_STRATEGY":
        return verdict("OVERRIDDEN", "HALT_STRATEGY", "RULE-04/POL-04", "Five consecutive losses require a halt pending review.")

    # RULE-05: human approval. Failed model calls skip this branch and fail closed below.
    if not failed_llm and (proposal.action == "CLOSE_POSITION" or 0.50 <= p_calibrated < 0.65):
        reason = "CLOSE_POSITION always requires human approval." if proposal.action == "CLOSE_POSITION" else f"Borderline p={p_calibrated:.3f} requires human approval."
        return verdict("AWAITING_HUMAN", proposal.action, "RULE-05/POL-06,POL-08", reason)

    # RULE-06: timeout or malformed structured output after exactly one retry.
    if failed_llm:
        if malformed_json_after_retry:
            detail = "malformed JSON after one retry"
        elif agent_error and llm_elapsed_sec <= cfg.llm_timeout_sec:
            detail = "LLM provider or structured output unavailable"
        else:
            detail = f"LLM elapsed {llm_elapsed_sec:.2f}s exceeded {cfg.llm_timeout_sec:.1f}s"
        return verdict("OVERRIDDEN", "HALT_STRATEGY", "RULE-06/POL-10", f"Fail-closed: {detail}.")

    return verdict("APPROVED", proposal.action, "RULE-00/POL-09", "All deterministic financial invariants passed.")


def rejected_agent_failure(
    *, symbol: str, epoch: int, account_id: str, reason: str, settings: Settings | None = None
) -> PolicyVerdict:
    """Construct a safe verdict when no ActionProposal can be parsed at all."""
    cfg = settings or get_settings()
    proposal = ActionProposal(
        action="KEEP_RUNNING",
        symbol=symbol,
        proposed_stake=0.0,
        confidence=0.0,
        policy_clauses=["POL-10"],
        reasoning="Agent output unavailable; deterministic fallback engaged.",
    )
    return evaluate_policy(
        proposal,
        p_calibrated=0.0,
        prev_stake=cfg.max_stake_limit,
        daily_drawdown=0.0,
        epoch=epoch,
        account_id=account_id,
        malformed_json_after_retry=True,
        settings=cfg,
    ).model_copy(update={"reason": f"Fail-closed: {reason}"})
