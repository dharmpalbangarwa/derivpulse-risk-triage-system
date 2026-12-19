"""Isolated demo execution. No credential is accepted as a function argument."""
from __future__ import annotations

import uuid
from dataclasses import asdict, dataclass
from datetime import datetime, timezone
from typing import Any

from ..config import get_settings
from ..db.ledger import Ledger
from ..schemas import IncidentRecord


@dataclass(frozen=True, slots=True)
class ExecutionReceipt:
    receipt_id: str
    action: str
    symbol: str
    stake: float
    mode: str
    status: str
    credential_configured: bool
    executed_at: str


def execute_demo(incident: IncidentRecord, ledger: Ledger) -> tuple[dict[str, Any], bool]:
    """Simulate the authorized action and append exactly one immutable event.

    DERIV_DEMO_TOKEN is read inside this trust boundary. It is never included in
    the receipt, logs, incident, graph state, or LLM prompt.
    """
    settings = get_settings()
    token = settings.deriv_demo_token  # Server-local by design; intentionally never leaves this scope.
    verdict = incident.verdict
    action = verdict.final_action
    proposed_stake = incident.proposal.proposed_stake if incident.proposal else 0.0
    stake = 0.0 if action in {"HALT_STRATEGY", "CLOSE_POSITION"} else proposed_stake

    def operation() -> dict[str, Any]:
        receipt = ExecutionReceipt(
            receipt_id=f"demo_{uuid.uuid4().hex[:16]}",
            action=action,
            symbol=incident.symbol,
            stake=stake,
            mode="deriv_demo_simulation",
            status="SIMULATED",
            credential_configured=bool(token),
            executed_at=datetime.now(timezone.utc).isoformat(),
        )
        return asdict(receipt)

    return ledger.execute_idempotently(
        idempotency_key=verdict.idempotency_key,
        thread_id=incident.thread_id,
        account_id=incident.account_id,
        symbol=incident.symbol,
        action=action,
        stake=stake,
        mode="deriv_demo_simulation",
        operation=operation,
    )
