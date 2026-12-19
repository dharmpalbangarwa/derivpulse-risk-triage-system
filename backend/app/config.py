"""Server-only configuration. Agent state must never contain DERIV_DEMO_TOKEN."""
from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path
from typing import Annotated

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict


def _parse_csv_or_json(value: object, field_name: str) -> list[str]:
    if isinstance(value, str):
        raw = value.strip()
        if not raw:
            return []
        if raw.startswith("["):
            parsed = json.loads(raw)
            if not isinstance(parsed, list):
                raise ValueError(f"{field_name} JSON value must be a list of strings")
            return [str(part).strip() for part in parsed if str(part).strip()]
        return [part.strip() for part in raw.split(",") if part.strip()]
    if isinstance(value, (frozenset, set, list, tuple)):
        return [str(part).strip() for part in value if str(part).strip()]
    raise ValueError(f"{field_name} must be a JSON list or comma-separated string")


class Settings(BaseSettings):
    """Typed process configuration loaded from environment or backend/.env."""

    model_config = SettingsConfigDict(
        env_file=(str(Path(__file__).resolve().parents[1] / ".env"), ".env"),
        extra="ignore",
    )

    deriv_app_id: int = 1089
    deriv_demo_token: str = Field(default="", repr=False)
    deriv_ws_url: str = "wss://api.derivws.com/trading/v1/options/ws/public"
    gemini_api_key: str = Field(default="", repr=False)
    gemini_model: str = "gemini-3.5-flash-lite"
    anthropic_api_key: str = Field(default="", repr=False)
    anthropic_model: str = "claude-3-5-haiku-latest"
    openai_api_key: str = Field(default="", repr=False)
    langfuse_public_key: str = Field(default="", repr=False)
    langfuse_secret_key: str = Field(default="", repr=False)
    langfuse_host: str = "https://cloud.langfuse.com"
    max_stake_limit: float = 100.0
    # NoDecode prevents pydantic-settings from requiring JSON before parse_symbols handles CSV.
    allowed_symbols: Annotated[frozenset[str], NoDecode] = frozenset({"R_75", "R_100"})
    allowed_origins: Annotated[tuple[str, ...], NoDecode] = (
        "http://localhost:3000",
        "http://127.0.0.1:3000",
    )
    llm_timeout_sec: float = 8.0
    derivpulse_db_path: str = "./artifacts/derivpulse.db"
    synthetic_fallback: bool = True

    @field_validator("allowed_symbols", mode="before")
    @classmethod
    def parse_symbols(cls, value: object) -> frozenset[str]:
        return frozenset(_parse_csv_or_json(value, "ALLOWED_SYMBOLS"))

    @field_validator("allowed_origins", mode="before")
    @classmethod
    def parse_origins(cls, value: object) -> tuple[str, ...]:
        return tuple(_parse_csv_or_json(value, "ALLOWED_ORIGINS"))

    @field_validator("max_stake_limit")
    @classmethod
    def positive_stake_cap(cls, value: float) -> float:
        if value <= 0:
            raise ValueError("MAX_STAKE_LIMIT must be positive")
        return value


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return Settings()
