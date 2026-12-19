"""Train XGBoost, calibrate chronologically, and serialize the scoring bundle."""
from __future__ import annotations

import argparse
import json
import logging
import time
from pathlib import Path
from typing import Any

import joblib
import numpy as np
import pandas as pd
from sklearn.isotonic import IsotonicRegression
from sklearn.metrics import brier_score_loss, roc_auc_score
from xgboost import XGBClassifier

from features import FEATURE_NAMES, build_features

LOGGER = logging.getLogger("derivpulse.train")
ARTIFACTS = Path(__file__).resolve().parent / "artifacts"
EMBARGO_TICKS = 60
HORIZON_TICKS = 60
RISK_BARRIER_QUANTILE = 0.95
MIN_CAL_POSITIVES = 20


def expected_calibration_error(y_true: np.ndarray, probability: np.ndarray, bins: int = 10) -> float:
    edges = np.linspace(0.0, 1.0, bins + 1)
    total = len(y_true)
    if total == 0:
        return 0.0
    error = 0.0
    for index in range(bins):
        lower, upper = edges[index], edges[index + 1]
        mask = (probability >= lower) & (probability < upper if index < bins - 1 else probability <= upper)
        if not np.any(mask):
            continue
        error += float(np.sum(mask) / total) * abs(float(np.mean(y_true[mask])) - float(np.mean(probability[mask])))
    return float(error)


def future_realized_volatility(returns: pd.Series, horizon: int = HORIZON_TICKS) -> pd.Series:
    # Reverse rolling makes this a forward sum; shift excludes current return.
    forward = returns.pow(2).iloc[::-1].rolling(horizon, min_periods=horizon).sum().iloc[::-1]
    return np.sqrt(forward.shift(-1))


def make_targets(group: pd.DataFrame) -> pd.DataFrame:
    group = group.sort_values("epoch").copy()
    future_rv = future_realized_volatility(group["log_return"], horizon=HORIZON_TICKS)
    # Forward 60-tick maximum rolling drawdown (strictly t+1 .. t+60).
    future_drawdowns = pd.concat(
        [group["drawdown_15m"].shift(-offset) for offset in range(1, HORIZON_TICKS + 1)],
        axis=1,
    )
    group["future_rv_60"] = future_rv
    group["future_max_drawdown_60"] = future_drawdowns.max(axis=1)
    return group


def chronological_folds(group: pd.DataFrame) -> pd.DataFrame:
    group = group.sort_values("epoch").iloc[100:-EMBARGO_TICKS].copy()
    n = len(group)
    train_end = int(n * 0.60)
    calibration_end = int(n * 0.80)
    group["fold"] = "excluded"
    group.iloc[:train_end, group.columns.get_loc("fold")] = "train"
    group.iloc[train_end + EMBARGO_TICKS : calibration_end, group.columns.get_loc("fold")] = "calibration"
    group.iloc[calibration_end + EMBARGO_TICKS :, group.columns.get_loc("fold")] = "test"
    return group


def train(ticks_path: Path, output_path: Path) -> dict[str, Any]:
    raw = pd.read_parquet(ticks_path)
    featured = build_features(raw)
    per_symbol = [chronological_folds(make_targets(group)) for _, group in featured.groupby("symbol", sort=False)]
    frame = pd.concat(per_symbol, ignore_index=True)
    frame = frame[frame["fold"] != "excluded"].replace([np.inf, -np.inf], np.nan).dropna(subset=FEATURE_NAMES)
    # Single pooled empirical risk barrier strictly from the training fold across symbols (zero cal/test leakage).
    train_drawdown = frame.loc[frame["fold"] == "train", "drawdown_15m"].dropna()
    if train_drawdown.empty:
        raise RuntimeError("Training fold has no valid drawdown_15m observations")
    pooled_barrier = max(float(np.quantile(train_drawdown, RISK_BARRIER_QUANTILE)), 1e-6)
    frame["risk_barrier"] = pooled_barrier
    frame["target"] = (frame["future_max_drawdown_60"] >= pooled_barrier).astype(np.int8)
    train_frame = frame[frame["fold"] == "train"]
    calibration_frame = frame[frame["fold"] == "calibration"]
    test_frame = frame[frame["fold"] == "test"]
    if min(len(train_frame), len(calibration_frame), len(test_frame)) < 500:
        raise RuntimeError("Insufficient chronological observations; fetch at least 20k ticks per symbol")
    y_cal = calibration_frame["target"].to_numpy(dtype=np.int8)
    cal_positives = int(y_cal.sum())
    if cal_positives < MIN_CAL_POSITIVES:
        raise RuntimeError(
            f"Calibration fold has only {cal_positives} positive examples "
            f"(minimum {MIN_CAL_POSITIVES}); refusing to fit a degenerate calibrator"
        )

    x_train = train_frame[FEATURE_NAMES].to_numpy(dtype=np.float32)
    y_train = train_frame["target"].to_numpy(dtype=np.int8)
    positives = max(float(y_train.sum()), 1.0)
    scale_pos_weight = float((len(y_train) - positives) / positives)
    model = XGBClassifier(
        n_estimators=180,
        max_depth=4,
        learning_rate=0.055,
        subsample=0.85,
        colsample_bytree=0.9,
        min_child_weight=8,
        reg_lambda=2.0,
        objective="binary:logistic",
        eval_metric="logloss",
        scale_pos_weight=scale_pos_weight,
        random_state=42,
        n_jobs=2,
    )
    started = time.perf_counter()
    model.fit(x_train, y_train)
    train_seconds = time.perf_counter() - started
    calibrator = IsotonicRegression(out_of_bounds="clip", y_min=0.0, y_max=1.0)
    raw_calibration = model.predict_proba(calibration_frame[FEATURE_NAMES].to_numpy(dtype=np.float32))[:, 1]
    calibrator.fit(raw_calibration, y_cal)

    raw_test = model.predict_proba(test_frame[FEATURE_NAMES].to_numpy(dtype=np.float32))[:, 1]
    calibrated_test = np.clip(calibrator.predict(raw_test), 0.0, 1.0)
    y_test = test_frame["target"].to_numpy(dtype=np.int8)
    uncalibrated_ece = expected_calibration_error(y_test, raw_test)
    ece = expected_calibration_error(y_test, calibrated_test)
    train_positive_rate = float(y_train.mean())
    cal_positive_rate = float(y_cal.mean())
    test_routine_exit_rate = float(np.mean(calibrated_test < 0.50))
    base_rate_brier = float(
        brier_score_loss(y_test, np.full(len(y_test), train_positive_rate, dtype=np.float64))
    )
    brier_test = float(brier_score_loss(y_test, calibrated_test))
    raw_roc_auc = float(roc_auc_score(y_test, raw_test)) if len(np.unique(y_test)) > 1 else None
    roc_auc = float(roc_auc_score(y_test, calibrated_test)) if len(np.unique(y_test)) > 1 else None
    risk_barriers = {
        str(symbol): pooled_barrier
        for symbol in sorted(train_frame["symbol"].unique())
    }
    metrics: dict[str, Any] = {
        "feature_names": FEATURE_NAMES,
        "rows": {fold: int(len(part)) for fold, part in (("train", train_frame), ("calibration", calibration_frame), ("test", test_frame))},
        "embargo_ticks": EMBARGO_TICKS,
        "target_horizon_ticks": HORIZON_TICKS,
        "target_definition": f"future_max_drawdown_{HORIZON_TICKS} >= pooled_train_q{round(RISK_BARRIER_QUANTILE * 100)}_drawdown_15m",
        "risk_barrier_quantile": RISK_BARRIER_QUANTILE,
        "risk_barrier_pooled": pooled_barrier,
        "risk_barriers": risk_barriers,
        "train_positive_rate": train_positive_rate,
        "cal_positive_rate": cal_positive_rate,
        "test_positive_rate": float(y_test.mean()),
        "test_routine_exit_rate": test_routine_exit_rate,
        "uncalibrated_ece_10bin_test": uncalibrated_ece,
        "ece_10bin_test": ece,
        "ece_target": 0.03,
        "ece_target_met": ece < 0.03,
        "brier_test": brier_test,
        "base_rate_brier_test": base_rate_brier,
        "brier_beats_base_rate": brier_test < base_rate_brier,
        "raw_roc_auc_test": raw_roc_auc,
        "roc_auc_test": roc_auc,
        "train_seconds": train_seconds,
        "sources": raw.groupby("symbol")["source"].agg(lambda values: str(values.iloc[0])).to_dict(),
    }
    bundle = {
        "model": model,
        "calibrator": calibrator,
        "feature_names": FEATURE_NAMES,
        "metrics": metrics,
        "format_version": 1,
    }
    output_path.parent.mkdir(parents=True, exist_ok=True)
    joblib.dump(bundle, output_path, compress=3)
    (output_path.parent / "metrics.json").write_text(json.dumps(metrics, indent=2), encoding="utf-8")
    LOGGER.info(
        "Saved %s | uncalibrated ECE=%.5f | ECE=%.5f | Brier=%.5f (base=%.5f)",
        output_path,
        uncalibrated_ece,
        ece,
        brier_test,
        base_rate_brier,
    )
    return metrics


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--ticks", type=Path, default=ARTIFACTS / "ticks.parquet")
    parser.add_argument("--output", type=Path, default=ARTIFACTS / "risk_model.joblib")
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    metrics = train(args.ticks, args.output)
    print(json.dumps(metrics, indent=2))


if __name__ == "__main__":
    main()
