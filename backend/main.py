"""FastAPI application entry point for Repilot — Reonic Site Visit Copilot."""

from __future__ import annotations

import os
import sys
from contextlib import asynccontextmanager
from pathlib import Path

import uvicorn
from dotenv import load_dotenv
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from slowapi.errors import RateLimitExceeded

_BACKEND_DIR = Path(__file__).resolve().parent
load_dotenv(_BACKEND_DIR / ".env")
load_dotenv()

try:
    from src.api_endpoints.root_endpoint import router as root_router
    from src.api_endpoints.routers.evals.eval_router import router as eval_router
    from src.api_endpoints.routers.followup.followup_router import router as followup_router
    from src.api_endpoints.routers.visits.visit_router import router as visit_router
    from src.api_endpoints.routers.voice.voice_router import router as voice_router
    from src.core_specs.configuration.config_loader import config_loader
    from src.utils.custom_logger import log_handler
    from src.utils.limiter import limiter
    from src.utils.request_limiter import rate_limit_handler
except ModuleNotFoundError:
    if str(_BACKEND_DIR) not in sys.path:
        sys.path.insert(0, str(_BACKEND_DIR))
    from src.api_endpoints.root_endpoint import router as root_router
    from src.api_endpoints.routers.evals.eval_router import router as eval_router
    from src.api_endpoints.routers.followup.followup_router import router as followup_router
    from src.api_endpoints.routers.visits.visit_router import router as visit_router
    from src.api_endpoints.routers.voice.voice_router import router as voice_router
    from src.core_specs.configuration.config_loader import config_loader
    from src.utils.custom_logger import log_handler
    from src.utils.limiter import limiter
    from src.utils.request_limiter import rate_limit_handler

DEFAULT_ALLOWED_ORIGINS = "http://localhost:5173,http://127.0.0.1:5173"


def get_allowed_origins() -> list[str]:
    """Parse the comma-separated ALLOWED_ORIGINS environment variable."""
    raw_origins = os.getenv("ALLOWED_ORIGINS", DEFAULT_ALLOWED_ORIGINS)
    origins = [origin.strip() for origin in raw_origins.split(",") if origin.strip()]
    return origins or ["http://localhost:5173", "http://127.0.0.1:5173"]


@asynccontextmanager
async def lifespan(_app: FastAPI):
    """Manage Repilot API startup and shutdown lifecycle events."""
    port = int(os.getenv("SERVER_PORT", str(config_loader["network"]["server_port"])))
    log_handler.info(f"Repilot API server starting on port {port}")
    yield
    log_handler.info("Repilot API server shutting down")


def create_app() -> FastAPI:
    """Create and configure the Repilot FastAPI application."""
    application = FastAPI(
        lifespan=lifespan,
        title=os.getenv("API_TITLE", "Repilot API — Reonic Site Visit Copilot"),
        version=os.getenv("API_VERSION", "1.0.0"),
        description=os.getenv(
            "API_DESCRIPTION",
            "Multimodal AI backend for Reonic residential solar, storage, and heat pump site visits.",
        ),
    )

    application.add_middleware(
        CORSMiddleware,
        allow_origins=get_allowed_origins(),
        allow_credentials=True,
        allow_methods=["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"],
        allow_headers=["*"],
    )

    application.state.limiter = limiter
    application.add_exception_handler(RateLimitExceeded, rate_limit_handler)
    application.include_router(root_router)
    application.include_router(visit_router)
    application.include_router(voice_router)
    application.include_router(followup_router)
    application.include_router(eval_router)
    return application


app = create_app()


if __name__ == "__main__":
    uvicorn.run(
        config_loader["network"]["uvicorn_app_reference"],
        host=os.getenv("HOST", config_loader["network"]["host"]),
        port=int(os.getenv("SERVER_PORT", str(config_loader["network"]["server_port"]))),
        reload=config_loader["network"]["reload"],
        workers=config_loader["network"]["workers"],
        proxy_headers=config_loader["network"]["proxy_headers"],
    )
