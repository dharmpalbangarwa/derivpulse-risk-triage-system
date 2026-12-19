"""Strictly causal rolling features and simulated-trade state.

No feature at row t uses row t+1 or any future label. The same formulas are
mirrored by the streaming scorer and the browser safety replay.
"""
from __future__ import annotations

from collections import deque
from dataclasses import dataclass

import numpy as np
import pandas as pd

FEATURE_NAMES: list[str] = [
    "log_return",
    "rv_20",
    "vol_ratio",
    "drawdown_15m",
    "loss_streak",
]


@dataclass(slots=True)
class EquityState:
    equity: float = 1_000.0
    position: float = 0.0
    loss_streak: int = 0


def build_features(frame: pd.DataFrame, tick_seconds: int = 1) -> pd.DataFrame:
    """Build features independently per symbol, preserving chronological order."""
    required = {"symbol", "epoch", "quote"}
    missing = required.difference(frame.columns)
    if missing:
        raise ValueError(f"Missing tick columns: {sorted(missing)}")

    outputs: list[pd.DataFrame] = []
    window_15m = max(15 * 60 // tick_seconds, 2)
    for symbol, group in frame.groupby("symbol", sort=False):
        group = group.sort_values("epoch").copy()
        close = group["quote"].astype(float)
        log_return = np.log(close / close.shift(1)).fillna(0.0)
        squared = log_return.pow(2)
        rv_20 = squared.rolling(20, min_periods=2).sum().pow(0.5).fillna(0.0)
        rv_100 = squared.rolling(100, min_periods=10).sum().pow(0.5).fillna(0.0)
        vol_ratio = (rv_20 / (rv_100 + 1e-9)).fillna(0.0)

        # Position is decided from r_(t-1), therefore P&L at t remains causal.
        previous_return = log_return.shift(1).fillna(0.0)
        position = np.sign(previous_return)
        pnl = position * log_return * 1_000.0
        equity = 1_000.0 + pnl.cumsum()
        rolling_peak = equity.rolling(window_15m, min_periods=1).max()
        drawdown = ((rolling_peak - equity) / rolling_peak.abs().clip(lower=1.0) * 100.0).clip(lower=0.0)

        losses = (pnl < 0).to_numpy(dtype=bool)
        streaks = np.zeros(len(group), dtype=np.int32)
        streak = 0
        for index, losing in enumerate(losses):
            streak = streak + 1 if losing else 0
            streaks[index] = streak

        group["log_return"] = log_return
        group["rv_20"] = rv_20
        group["vol_ratio"] = vol_ratio
        group["drawdown_15m"] = drawdown
        group["loss_streak"] = streaks
        group["simulated_equity"] = equity
        outputs.append(group)
    return pd.concat(outputs, ignore_index=True)


class CausalFeatureWindow:
    """Bounded single-symbol streaming implementation used for verification."""

    def __init__(self) -> None:
        self.prices: deque[float] = deque(maxlen=101)
        self.returns: deque[float] = deque(maxlen=100)
        self.equity: deque[float] = deque(maxlen=900)
        self.state = EquityState()

    def update(self, price: float) -> dict[str, float | int]:
        if price <= 0:
            raise ValueError("price must be positive")
        if self.prices:
            current_return = float(np.log(price / self.prices[-1]))
            pnl = self.state.position * current_return * 1_000.0
            self.state.equity += pnl
            self.state.loss_streak = self.state.loss_streak + 1 if pnl < 0 else 0
            self.returns.append(current_return)
            self.state.position = 1.0 if self.returns[-1] > 0 else -1.0 if self.returns[-1] < 0 else 0.0
        self.prices.append(price)
        self.equity.append(self.state.equity)
        values = list(self.returns)
        rv_20 = float(np.sqrt(np.sum(np.square(values[-20:])))) if values else 0.0
        rv_100 = float(np.sqrt(np.sum(np.square(values)))) if values else 0.0
        peak = max(self.equity)
        drawdown = max(0.0, (peak - self.state.equity) / max(abs(peak), 1.0) * 100.0)
        return {
            "log_return": values[-1] if values else 0.0,
            "rv_20": rv_20,
            "vol_ratio": rv_20 / (rv_100 + 1e-9),
            "drawdown_15m": float(drawdown),
            "loss_streak": self.state.loss_streak,
        }
