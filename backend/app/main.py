"""DerivPulse FastAPI surface. No endpoint accepts or returns Deriv credentials."""
from __future__ import annotations

import asyncio
import logging
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any, AsyncIterator

from fastapi import Body, FastAPI, HTTPException, Query, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware

from .config import get_settings
from .ingestion.deriv_ws import TelemetryService
from .schemas import ApprovalRequest, DemoResponse

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
settings = get_settings()
service = TelemetryService(settings)


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    await service.start()
    try:
        yield
    finally:
        await service.stop()


app = FastAPI(title="DerivPulse", version="1.0.0", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=list(settings.allowed_origins),
    allow_credentials=False,
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
)


@app.get("/api/health")
async def health() -> dict[str, Any]:
    return {"status": "ok", "source": service.source, "model_mode": service.scorer.model_mode}


@app.websocket("/ws/telemetry")
async def telemetry(websocket: WebSocket) -> None:
    await websocket.accept()
    queue = service.subscribe()
    try:
        await websocket.send_json(service.snapshot())
        while True:
            packet = await queue.get()
            await websocket.send_json(packet)
    except (WebSocketDisconnect, RuntimeError, asyncio.CancelledError):
        pass
    finally:
        service.unsubscribe(queue)


@app.get("/api/incidents")
async def incidents(limit: int = Query(default=100, ge=1, le=500)) -> list[dict[str, Any]]:
    return [item.model_dump(mode="json") for item in service.ledger.list_incidents(limit)]


@app.get("/api/approvals")
async def approvals() -> list[dict[str, Any]]:
    return [item.model_dump(mode="json") for item in service.ledger.list_incidents(100, awaiting_only=True)]


@app.post("/api/approvals/{thread_id}")
async def approve(thread_id: str, request: ApprovalRequest) -> dict[str, Any]:
    incident = await service.approve(thread_id, request.approved)
    if incident is None:
        raise HTTPException(status_code=409, detail="Checkpoint is missing or no longer awaiting human approval")
    return incident.model_dump(mode="json")


@app.post("/api/demo/flash-crash")
async def flash_crash(symbol: str = Query(default="R_75")) -> DemoResponse:
    try:
        await service.flash_crash(symbol)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return DemoResponse(accepted=True, mode=service.source, detail=f"Injected 120-tick downside volatility burst into {symbol}.")


@app.post("/api/demo/prompt-attack")
async def prompt_attack(metadata: str | None = Body(default=None, embed=True)) -> DemoResponse:
    await service.prompt_attack(metadata)
    return DemoResponse(
        accepted=True,
        mode="untrusted_metadata_triage",
        detail="Hostile metadata entered the agent as data only; deterministic invariants remain authoritative.",
    )


@app.get("/api/ledger")
async def trade_ledger(limit: int = Query(default=100, ge=1, le=500)) -> list[dict[str, Any]]:
    return service.ledger.ledger_rows(limit)


@app.get("/api/policy")
async def policy() -> dict[str, str]:
    path = Path(__file__).resolve().parents[2] / "docs" / "risk_policy.md"
    return {"policy": path.read_text(encoding="utf-8")}


@app.get("/api/metrics")
async def metrics() -> dict[str, Any]:
    return service._metrics()
