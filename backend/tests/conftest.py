"""Shared pytest fixtures and sys.path setup for offline deterministic backend tests."""

from __future__ import annotations

import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

BACKEND_DIR = Path(__file__).resolve().parents[1]
REPO_ROOT = BACKEND_DIR.parent

for candidate in (str(BACKEND_DIR), str(REPO_ROOT)):
    if candidate not in sys.path:
        sys.path.insert(0, candidate)


def pytest_configure(config: pytest.Config) -> None:
    """Place pytest temp dirs inside backend/.pytest_tmp for sandbox compatibility."""
    if config.option.basetemp is None:
        config.option.basetemp = str(BACKEND_DIR / ".pytest_tmp")


@pytest.fixture
def clean_partner_env(monkeypatch: pytest.MonkeyPatch) -> pytest.MonkeyPatch:
    """Ensure partner API keys and ClickHouse flags start unset for deterministic tests."""
    for env_key in (
        "GEMINI_API_KEY",
        "NEBIUS_API_KEY",
        "GRADIUM_API_KEY",
        "TAVILY_API_KEY",
        "CLICKHOUSE_ENABLED",
        "ALLOWED_ORIGINS",
    ):
        monkeypatch.delenv(env_key, raising=False)
    return monkeypatch


@pytest.fixture
def client(clean_partner_env: pytest.MonkeyPatch) -> TestClient:
    """Return a FastAPI TestClient bound to a freshly configured Repilot app."""
    del clean_partner_env
    from main import create_app

    return TestClient(create_app())
