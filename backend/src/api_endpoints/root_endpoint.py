"""Health and partner integration readiness endpoint for Repilot API."""

from __future__ import annotations

import os
from typing import Any

from fastapi import APIRouter, Request

from src.core_specs.configuration.config_loader import config_loader
from src.utils.custom_logger import log_handler
from src.utils.limiter import limiter as slow_limiter

_ROOT_CFG = config_loader["endpoints"]["root"]

router = APIRouter(
    prefix=_ROOT_CFG["endpoint_prefix"],
    tags=[_ROOT_CFG["endpoint_tag"]],
)


def _is_secret_configured(env_name: str) -> bool:
    """Return True when an API key env var is set to a non-placeholder value."""
    raw = os.getenv(env_name, "").strip()
    if not raw:
        return False
    lowered = raw.lower()
    return not (lowered.startswith("your_") and lowered.endswith("_here"))


def _is_clickhouse_enabled() -> bool:
    """Return True when ClickHouse telemetry export is explicitly enabled."""
    return os.getenv("CLICKHOUSE_ENABLED", "false").strip().lower() in {"1", "true", "yes", "on"}


@router.get(_ROOT_CFG["endpoint_route"])
@router.get("/health")
@slow_limiter.limit(f"{_ROOT_CFG['request_limit']}/{_ROOT_CFG['unit_of_time_for_limit']}")
async def root_endpoint(request: Request) -> dict[str, Any]:
    """Return service health and partner integration configuration flags."""
    del request
    log_handler.debug("Repilot health check requested")
    return {
        "status": "ok",
        "service": "repilot-api",
        "version": os.getenv("API_VERSION", "1.0.0"),
        "integrations": {
            "gemini": _is_secret_configured("GEMINI_API_KEY"),
            "nebius": _is_secret_configured("NEBIUS_API_KEY"),
            "gradium": _is_secret_configured("GRADIUM_API_KEY"),
            "tavily": _is_secret_configured("TAVILY_API_KEY"),
            "clickhouse": _is_clickhouse_enabled(),
        },
    }
