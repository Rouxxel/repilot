"""External AI model clients and two-tier failover router for Repilot."""

from src.services.integrations.gemini_client import GeminiClient
from src.services.integrations.model_router import (
    ModelRouter,
    ModelUnavailableError,
    model_router,
)
from src.services.integrations.nebius_client import NebiusClient

__all__ = [
    "GeminiClient",
    "ModelRouter",
    "ModelUnavailableError",
    "NebiusClient",
    "model_router",
]
