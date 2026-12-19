"""SQLite incident persistence, once-only execution, and append-only trade ledger."""
from __future__ import annotations

import json
import sqlite3
import threading
import uuid
from collections.abc import Callable
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, TypeVar

from ..schemas import ActionProposal, IncidentRecord, MLScore, PolicyVerdict, RiskFeatures

T = TypeVar("T")

SCHEMA = """
PRAGMA journal_mode=WAL;
PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS policy_decisions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    idempotency_key TEXT UNIQUE NOT NULL,
    thread_id TEXT UNIQUE NOT NULL,
    account_id TEXT NOT NULL,
    symbol TEXT NOT NULL,
    bucket_10s INTEGER NOT NULL,
    p_calibrated REAL NOT NULL,
    features_json TEXT NOT NULL,
    ml_score_json TEXT,
    proposal_json TEXT,
    verdict_json TEXT NOT NULL,
    untrusted_metadata TEXT NOT NULL DEFAULT '',
    agent_mode TEXT NOT NULL DEFAULT 'unavailable',
    execution_status TEXT NOT NULL DEFAULT 'NOT_REQUESTED',
    human_decision INTEGER,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_policy_decisions_created ON policy_decisions(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_policy_decisions_status ON policy_decisions(execution_status);
CREATE TABLE IF NOT EXISTS trade_ledger (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    event_id TEXT UNIQUE NOT NULL,
    idempotency_key TEXT UNIQUE NOT NULL,
    thread_id TEXT NOT NULL,
    account_id TEXT NOT NULL,
    symbol TEXT NOT NULL,
    action TEXT NOT NULL,
    stake REAL NOT NULL,
    mode TEXT NOT NULL,
    status TEXT NOT NULL,
    details_json TEXT NOT NULL,
    created_at TEXT NOT NULL
);
CREATE TRIGGER IF NOT EXISTS trade_ledger_no_update
BEFORE UPDATE ON trade_ledger
BEGIN SELECT RAISE(ABORT, 'trade_ledger is append-only'); END;
CREATE TRIGGER IF NOT EXISTS trade_ledger_no_delete
BEFORE DELETE ON trade_ledger
BEGIN SELECT RAISE(ABORT, 'trade_ledger is append-only'); END;
"""


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


class Ledger:
    """Small connection-per-operation repository safe for async thread offload."""

    def __init__(self, path: str) -> None:
        self.path = path
        if path != ":memory:":
            Path(path).expanduser().resolve().parent.mkdir(parents=True, exist_ok=True)
        self._memory_connection: sqlite3.Connection | None = None
        self._memory_lock = threading.RLock()
        if path == ":memory:":
            self._memory_connection = sqlite3.connect(path, check_same_thread=False)
        self.initialize()

    def connect(self) -> sqlite3.Connection:
        connection = self._memory_connection if self._memory_connection is not None else sqlite3.connect(
            self.path, timeout=15.0, check_same_thread=False
        )
        connection.row_factory = sqlite3.Row
        connection.execute("PRAGMA foreign_keys=ON")
        connection.execute("PRAGMA busy_timeout=15000")
        return connection

    def initialize(self) -> None:
        connection = self.connect()
        connection.executescript(SCHEMA)
        connection.commit()
        if self._memory_connection is None:
            connection.close()

    def reserve_decision(self, incident: IncidentRecord) -> bool:
        """INSERT OR IGNORE and duplicate check occur in one IMMEDIATE transaction."""
        connection = self.connect()
        try:
            connection.execute("BEGIN IMMEDIATE")
            now = utc_now()
            cursor = connection.execute(
                """INSERT OR IGNORE INTO policy_decisions (
                    idempotency_key, thread_id, account_id, symbol, bucket_10s,
                    p_calibrated, features_json, ml_score_json, proposal_json,
                    verdict_json, untrusted_metadata, agent_mode, execution_status,
                    human_decision, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                (
                    incident.idempotency_key,
                    incident.thread_id,
                    incident.account_id,
                    incident.symbol,
                    incident.bucket_10s,
                    incident.p_calibrated,
                    incident.features.model_dump_json(),
                    incident.ml_score.model_dump_json() if incident.ml_score else None,
                    incident.proposal.model_dump_json() if incident.proposal else None,
                    incident.verdict.model_dump_json(),
                    incident.untrusted_metadata,
                    incident.agent_mode,
                    incident.execution_status,
                    incident.human_decision,
                    incident.created_at.isoformat(),
                    now,
                ),
            )
            connection.commit()
            return cursor.rowcount == 1
        except Exception:
            connection.rollback()
            raise
        finally:
            if self._memory_connection is None:
                connection.close()

    def update_decision(
        self,
        thread_id: str,
        verdict: PolicyVerdict,
        execution_status: str,
        human_decision: bool | None = None,
        proposal: ActionProposal | None = None,
    ) -> None:
        connection = self.connect()
        try:
            with connection:
                connection.execute(
                    """UPDATE policy_decisions SET verdict_json=?, execution_status=?,
                       human_decision=COALESCE(?, human_decision),
                       proposal_json=COALESCE(?, proposal_json), updated_at=? WHERE thread_id=?""",
                    (
                        verdict.model_dump_json(),
                        execution_status,
                        human_decision,
                        proposal.model_dump_json() if proposal else None,
                        utc_now(),
                        thread_id,
                    ),
                )
        finally:
            if self._memory_connection is None:
                connection.close()

    def _hydrate(self, row: sqlite3.Row) -> IncidentRecord:
        proposal_json = row["proposal_json"]
        score_json = row["ml_score_json"]
        return IncidentRecord(
            id=row["id"],
            thread_id=row["thread_id"],
            idempotency_key=row["idempotency_key"],
            account_id=row["account_id"],
            symbol=row["symbol"],
            bucket_10s=row["bucket_10s"],
            p_calibrated=row["p_calibrated"],
            features=RiskFeatures.model_validate_json(row["features_json"]),
            proposal=ActionProposal.model_validate_json(proposal_json) if proposal_json else None,
            verdict=PolicyVerdict.model_validate_json(row["verdict_json"]),
            ml_score=MLScore.model_validate_json(score_json) if score_json else None,
            untrusted_metadata=row["untrusted_metadata"],
            created_at=datetime.fromisoformat(row["created_at"]),
            execution_status=row["execution_status"],
            human_decision=row["human_decision"],
            agent_mode=row["agent_mode"],
        )

    def get_decision(self, thread_id: str) -> IncidentRecord | None:
        connection = self.connect()
        try:
            row = connection.execute("SELECT * FROM policy_decisions WHERE thread_id=?", (thread_id,)).fetchone()
            return self._hydrate(row) if row else None
        finally:
            if self._memory_connection is None:
                connection.close()

    def list_incidents(self, limit: int = 100, awaiting_only: bool = False) -> list[IncidentRecord]:
        connection = self.connect()
        try:
            clause = "WHERE execution_status='AWAITING_HUMAN'" if awaiting_only else ""
            rows = connection.execute(
                f"SELECT * FROM policy_decisions {clause} ORDER BY id DESC LIMIT ?", (max(1, min(limit, 500)),)
            ).fetchall()
            return [self._hydrate(row) for row in rows]
        finally:
            if self._memory_connection is None:
                connection.close()

    def execute_idempotently(
        self,
        *,
        idempotency_key: str,
        thread_id: str,
        account_id: str,
        symbol: str,
        action: str,
        stake: float,
        mode: str,
        operation: Callable[[], T],
    ) -> tuple[T | None, bool]:
        """Run operation at most once while holding SQLite's write transaction.

        A competing thread blocks at BEGIN IMMEDIATE, then observes the committed
        key. The external operation is never invoked for a duplicate.
        """
        connection = self.connect()
        try:
            connection.execute("BEGIN IMMEDIATE")
            existing = connection.execute(
                "SELECT id FROM trade_ledger WHERE idempotency_key=?", (idempotency_key,)
            ).fetchone()
            if existing:
                connection.rollback()
                return None, False
            result = operation()
            details = result if isinstance(result, dict) else {"result": str(result)}
            connection.execute(
                """INSERT INTO trade_ledger (event_id, idempotency_key, thread_id, account_id,
                   symbol, action, stake, mode, status, details_json, created_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'EXECUTED', ?, ?)""",
                (
                    uuid.uuid4().hex,
                    idempotency_key,
                    thread_id,
                    account_id,
                    symbol,
                    action,
                    stake,
                    mode,
                    json.dumps(details, separators=(",", ":"), default=str),
                    utc_now(),
                ),
            )
            connection.commit()
            return result, True
        except Exception:
            connection.rollback()
            raise
        finally:
            if self._memory_connection is None:
                connection.close()

    def ledger_rows(self, limit: int = 100) -> list[dict[str, Any]]:
        connection = self.connect()
        try:
            rows = connection.execute("SELECT * FROM trade_ledger ORDER BY id DESC LIMIT ?", (limit,)).fetchall()
            return [dict(row) for row in rows]
        finally:
            if self._memory_connection is None:
                connection.close()
