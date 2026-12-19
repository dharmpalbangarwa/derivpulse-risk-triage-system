"""Sub-15ms causal feature extraction and XGBoost/isotonic inference."""
from __future__ import annotations

import math
import time
from collections import deque
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import joblib
import numpy as np

from ..schemas import MLScore, RiskFeatures, TickEvent

OOD_VOL_RATIO_START = 0.78
OOD_VOL_RATIO_FULL = 0.88
OOD_PROB_MIN = 0.50
OOD_PROB_AT_FULL = 0.92
OOD_PROB_CAP = 0.99
OOD_MIN_WARMUP_RETURNS = 100


def ood_volatility_shock_prob(vol_ratio: float) -> tuple[float, bool]:
    """Scale-invariant OOD volatility-shock guard on vol_ratio = rv_20 / (rv_100 + 1e-9).

    Under stationary i.i.d. GBM with a full 100-return window, vol_ratio^2 ~ Beta(10, 40),
    putting vol_ratio >= 0.78 more than 7 standard deviations into the upper tail.
    Smoothly ramps from 0.50 at 0.78 to 0.92 at 0.88, capping at 0.99 for extreme surges.
    """
    if not math.isfinite(vol_ratio) or vol_ratio < OOD_VOL_RATIO_START:
        return 0.0, False
    if vol_ratio <= OOD_VOL_RATIO_FULL:
        progress = (vol_ratio - OOD_VOL_RATIO_START) / (OOD_VOL_RATIO_FULL - OOD_VOL_RATIO_START)
        smooth = progress * progress * (3.0 - 2.0 * progress)
        prob = OOD_PROB_MIN + smooth * (OOD_PROB_AT_FULL - OOD_PROB_MIN)
    else:
        tail = min((vol_ratio - OOD_VOL_RATIO_FULL) / 0.12, 1.0)
        prob = OOD_PROB_AT_FULL + tail * (OOD_PROB_CAP - OOD_PROB_AT_FULL)
    return float(prob), True


@dataclass(slots=True)
class SymbolState:
    prices: deque[float] = field(default_factory=lambda: deque(maxlen=101))
    returns: deque[float] = field(default_factory=lambda: deque(maxlen=100))
    equity: deque[float] = field(default_factory=lambda: deque(maxlen=900))
    current_equity: float = 1_000.0
    position: float = 0.0
    loss_streak: int = 0

    def update(self, price: float) -> RiskFeatures:
        if self.prices:
            current_return = math.log(price / self.prices[-1])
            pnl = self.position * current_return * 1_000.0
            self.current_equity += pnl
            self.loss_streak = self.loss_streak + 1 if pnl < 0 else 0
            self.returns.append(current_return)
            self.position = 1.0 if current_return > 0 else -1.0 if current_return < 0 else 0.0
        self.prices.append(price)
        self.equity.append(self.current_equity)
        values = list(self.returns)
        rv_20 = math.sqrt(sum(value * value for value in values[-20:])) if values else 0.0
        rv_100 = math.sqrt(sum(value * value for value in values)) if values else 0.0
        peak = max(self.equity)
        drawdown = max(0.0, (peak - self.current_equity) / max(abs(peak), 1.0) * 100.0)
        return RiskFeatures(
            log_return=values[-1] if values else 0.0,
            rv_20=rv_20,
            vol_ratio=rv_20 / (rv_100 + 1e-9),
            drawdown_15m=drawdown,
            loss_streak=self.loss_streak,
        )


class RiskScorer:
    """Loads the versioned bundle once; no LLM or network call is in this path."""

    def __init__(self, artifact_path: str | Path | None = None) -> None:
        default_path = Path(__file__).resolve().parents[3] / "ml" / "artifacts" / "risk_model.joblib"
        self.artifact_path = Path(artifact_path) if artifact_path else default_path
        self.states: dict[str, SymbolState] = {}
        self.model: Any = None
        self.calibrator: Any = None
        self.feature_names: list[str] = []
        self.metrics: dict[str, Any] = {}
        self.model_mode = "artifact_missing_fail_safe"
        if self.artifact_path.exists():
            bundle = joblib.load(self.artifact_path)
            self.model = bundle["model"]
            self.calibrator = bundle["calibrator"]
            self.feature_names = list(bundle["feature_names"])
            self.metrics = dict(bundle.get("metrics", {}))
            self.model_mode = "xgboost_isotonic"

    def score(self, tick: TickEvent) -> MLScore:
        started = time.perf_counter_ns()
        state = self.states.setdefault(tick.symbol, SymbolState())
        features = state.update(tick.quote)
        if self.model is None:
            # Explicit fail-safe: missing model cannot silently authorize normality.
            raw = 1.0
            ml_calibrated = 1.0
        else:
            vector = np.array(
                [[float(getattr(features, name)) for name in self.feature_names]], dtype=np.float32
            )
            raw = float(self.model.predict_proba(vector)[0, 1])
            ml_calibrated = float(np.clip(self.calibrator.predict([raw])[0], 0.0, 1.0))
        if len(state.returns) >= OOD_MIN_WARMUP_RETURNS:
            ood_prob, ood_triggered = ood_volatility_shock_prob(features.vol_ratio)
        else:
            ood_prob, ood_triggered = 0.0, False
        calibrated = float(np.clip(max(ml_calibrated, ood_prob), 0.0, 1.0))
        latency_ms = (time.perf_counter_ns() - started) / 1_000_000.0
        return MLScore(
            symbol=tick.symbol,
            epoch=tick.epoch,
            p_raw=raw,
            p_calibrated=calibrated,
            latency_ms=latency_ms,
            model_mode=self.model_mode,
            features=features,
            ood_guard_triggered=ood_triggered,
            ood_shock_prob=ood_prob,
        )

    def score_features(self, symbol: str, epoch: int, features: RiskFeatures) -> MLScore:
        """Replay/eval entry point that does not mutate the live rolling window."""
        started = time.perf_counter_ns()
        if self.model is None:
            raw = ml_calibrated = 1.0
        else:
            vector = np.array([[float(getattr(features, name)) for name in self.feature_names]], dtype=np.float32)
            raw = float(self.model.predict_proba(vector)[0, 1])
            ml_calibrated = float(np.clip(self.calibrator.predict([raw])[0], 0.0, 1.0))
        ood_prob, ood_triggered = ood_volatility_shock_prob(features.vol_ratio)
        calibrated = float(np.clip(max(ml_calibrated, ood_prob), 0.0, 1.0))
        return MLScore(
            symbol=symbol,
            epoch=epoch,
            p_raw=raw,
            p_calibrated=calibrated,
            latency_ms=(time.perf_counter_ns() - started) / 1_000_000.0,
            model_mode=self.model_mode,
            features=features,
            ood_guard_triggered=ood_triggered,
            ood_shock_prob=ood_prob,
        )
