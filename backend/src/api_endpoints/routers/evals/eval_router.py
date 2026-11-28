"""FastAPI router for synthetic site-visit benchmarks, evaluation runs, and ClickHouse telemetry."""

from __future__ import annotations

from fastapi import APIRouter, HTTPException, Request

from src.core_specs.configuration.config_loader import config_loader
from src.models.eval_models import (
    BenchmarkCase,
    BenchmarkScorecard,
    TelemetrySummaryResponse,
)
from src.resources.analytics.clickhouse_service import ClickHouseService, clickhouse_service
from src.services.eval_service import load_benchmark_cases, run_benchmark_suite
from src.services.integrations.model_router import ModelUnavailableError
from src.utils.limiter import limiter as slow_limiter

_EVALS_CFG = config_loader["endpoints"]["evals"]
_EVALS_LIMIT = f"{_EVALS_CFG['request_limit']}/{_EVALS_CFG['unit_of_time_for_limit']}"

router = APIRouter(
    prefix=_EVALS_CFG["endpoint_prefix"],
    tags=[_EVALS_CFG["endpoint_tag"]],
)


def get_clickhouse_service() -> ClickHouseService:
    """Return the active ClickHouseService instance (overridable in tests)."""
    return clickhouse_service


@router.get(
    "/benchmarks",
    response_model=list[BenchmarkCase],
)
@slow_limiter.limit(_EVALS_LIMIT)
async def list_benchmarks(request: Request) -> list[BenchmarkCase]:
    """List bundled synthetic ground-truth benchmark site visits."""
    del request
    try:
        return load_benchmark_cases()
    except (FileNotFoundError, ValueError) as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@router.post(
    "/run",
    response_model=BenchmarkScorecard,
)
@slow_limiter.limit(_EVALS_LIMIT)
async def run_benchmarks(request: Request) -> BenchmarkScorecard:
    """Execute the automated benchmark evaluation suite and persist the scorecard."""
    del request
    try:
        return await run_benchmark_suite(
            telemetry=get_clickhouse_service(),
            persist_scorecard=True,
        )
    except ModelUnavailableError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except (FileNotFoundError, ValueError) as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@router.get(
    "/telemetry",
    response_model=TelemetrySummaryResponse,
)
@slow_limiter.limit(_EVALS_LIMIT)
async def get_telemetry_summary(request: Request) -> TelemetrySummaryResponse:
    """Return aggregated ClickHouse / local JSONL telemetry metrics and latest benchmark scorecard."""
    del request
    return get_clickhouse_service().get_telemetry_summary()
