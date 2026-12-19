"""Fetch 20k+ Deriv historical ticks per symbol, or generate an offline corpus."""
from __future__ import annotations

import argparse
import asyncio
import json
import logging
import math
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd
import websockets

LOGGER = logging.getLogger("derivpulse.fetch")
ARTIFACTS = Path(__file__).resolve().parent / "artifacts"
WS_URL = "wss://api.derivws.com/trading/v1/options/ws/public"
PAGE_COUNT = 5_000
MAX_RETRIES = 4
BASE_BACKOFF_SEC = 0.5
MAX_BACKOFF_SEC = 8.0
REQUEST_TIMEOUT_SEC = 12.0
# Deriv synthetic indices: annualized volatility (75% / 100%) on 2-second ticks (43,200 ticks/day).
TICKS_PER_YEAR = 365 * 43_200
R_75_CALM_SIGMA = 0.75 / math.sqrt(TICKS_PER_YEAR)
R_100_CALM_SIGMA = 1.00 / math.sqrt(TICKS_PER_YEAR)


def synthetic_ticks(symbol: str, count: int, seed: int = 75) -> pd.DataFrame:
    """Realistic causal random walk with clustered volatility and shock regimes."""
    rng = np.random.default_rng(seed + (0 if symbol == "R_75" else 1000))
    base_price = 1_000.0 if symbol == "R_75" else 1_650.0
    base_vol = R_75_CALM_SIGMA if symbol == "R_75" else R_100_CALM_SIGMA
    returns = np.zeros(count, dtype=np.float64)
    volatility = base_vol
    shock_remaining = 0
    shock_direction = 1.0
    for index in range(1, count):
        if index % 1_700 == 0:
            shock_remaining = int(rng.integers(75, 130))
            shock_direction = -1.0 if rng.random() < 0.72 else 1.0
        if shock_remaining > 0:
            target_vol = base_vol * float(rng.uniform(6.0, 10.0))
            drift = shock_direction * base_vol * 0.8
            shock_remaining -= 1
        else:
            target_vol = base_vol * float(rng.uniform(0.65, 1.4))
            drift = 0.0
        volatility = 0.94 * volatility + 0.06 * target_vol
        returns[index] = drift + volatility * rng.standard_normal()
    quotes = base_price * np.exp(np.cumsum(returns))
    end_epoch = 1_735_689_600  # Fixed corpus end makes offline evals reproducible.
    epochs = np.arange(end_epoch - count + 1, end_epoch + 1, dtype=np.int64)
    return pd.DataFrame(
        {"symbol": symbol, "epoch": epochs, "quote": quotes, "source": "synthetic"}
    )


async def _request_history(
    symbol: str,
    count: int,
    *,
    ws_url: str = WS_URL,
    page_count: int = PAGE_COUNT,
    max_retries: int = MAX_RETRIES,
    base_backoff_sec: float = BASE_BACKOFF_SEC,
    max_backoff_sec: float = MAX_BACKOFF_SEC,
    timeout: float = REQUEST_TIMEOUT_SEC,
) -> pd.DataFrame:
    rows: dict[int, float] = {}
    end: str | int = "latest"
    retries = 0
    page_limit = max(1, min(page_count, 5_000))
    while len(rows) < count:
        try:
            async with websockets.connect(ws_url, ping_interval=20, close_timeout=3) as socket:
                while len(rows) < count:
                    request_count = min(page_limit, count - len(rows) + 100)
                    request = {
                        "ticks_history": symbol,
                        "adjust_start_time": 1,
                        "count": request_count,
                        "end": end,
                        "style": "ticks",
                    }
                    await socket.send(json.dumps(request))
                    raw = await asyncio.wait_for(socket.recv(), timeout=timeout)
                    payload: dict[str, Any] = json.loads(raw)
                    if "error" in payload:
                        raise RuntimeError(str(payload["error"]))
                    history = payload.get("history", {})
                    times = history.get("times", [])
                    prices = history.get("prices", [])
                    if not times or len(times) != len(prices):
                        raise RuntimeError("Deriv returned an empty or malformed tick history")
                    parsed_times = [int(t) for t in times]
                    oldest_epoch = min(parsed_times)
                    if isinstance(end, int) and oldest_epoch > end:
                        raise RuntimeError(
                            f"Deriv tick history pagination did not move backward (oldest={oldest_epoch}, end={end})"
                        )
                    before = len(rows)
                    rows.update({t: float(p) for t, p in zip(parsed_times, prices, strict=True)})
                    if len(rows) == before:
                        raise RuntimeError(
                            f"Deriv tick history returned no new ticks at end={end}"
                        )
                    end = oldest_epoch - 1
                    LOGGER.info("%s: %d/%d historical ticks (next end=%d)", symbol, len(rows), count, end)
        except (websockets.exceptions.WebSocketException, asyncio.TimeoutError, OSError) as exc:
            if retries >= max_retries:
                raise RuntimeError(
                    f"Deriv WS disconnected after {retries} retries for {symbol}: {exc}"
                ) from exc
            delay = min(max_backoff_sec, base_backoff_sec * (2 ** retries))
            retries += 1
            LOGGER.warning(
                "%s: transient Deriv WS disconnect (%s); retry %d/%d in %.2fs",
                symbol,
                exc,
                retries,
                max_retries,
                delay,
            )
            await asyncio.sleep(delay)
    ordered = sorted(rows.items())[-count:]
    return pd.DataFrame(
        {
            "symbol": symbol,
            "epoch": [item[0] for item in ordered],
            "quote": [item[1] for item in ordered],
            "source": "deriv",
        }
    )


async def fetch_symbol(symbol: str, count: int, seed: int) -> pd.DataFrame:
    try:
        frame = await _request_history(symbol, count)
        LOGGER.info("Fetched %d live Deriv ticks for %s", len(frame), symbol)
        return frame
    except Exception as exc:  # Network failures intentionally have a clean fallback.
        LOGGER.warning("Deriv history unavailable (%s); using synthetic fallback", exc)
        return synthetic_ticks(symbol, count, seed)


async def build_corpus(ticks: int, symbols: list[str], offline: bool) -> pd.DataFrame:
    if ticks < 20_000:
        raise ValueError("At least 20,000 ticks per symbol are required")
    frames: list[pd.DataFrame] = []
    for index, symbol in enumerate(symbols):
        if offline:
            frames.append(synthetic_ticks(symbol, ticks, 75 + index * 31))
        else:
            frames.append(await fetch_symbol(symbol, ticks, 75 + index * 31))
    return pd.concat(frames, ignore_index=True).sort_values(["symbol", "epoch"])


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--ticks", type=int, default=22_000)
    parser.add_argument("--symbols", nargs="+", default=["R_75", "R_100"])
    parser.add_argument("--offline", action="store_true", help="Skip Deriv and use reproducible synthetic ticks")
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    ARTIFACTS.mkdir(parents=True, exist_ok=True)
    frame = asyncio.run(build_corpus(args.ticks, args.symbols, args.offline))
    output = ARTIFACTS / "ticks.parquet"
    frame.to_parquet(output, index=False)
    sources = frame.groupby("symbol")["source"].agg(lambda values: values.iloc[0]).to_dict()
    (ARTIFACTS / "corpus_manifest.json").write_text(
        json.dumps({"rows": len(frame), "sources": sources, "ticks_per_symbol": args.ticks}, indent=2),
        encoding="utf-8",
    )
    LOGGER.info("Saved %d rows to %s", len(frame), output)


if __name__ == "__main__":
    main()
