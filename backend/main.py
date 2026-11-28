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
from fastapi.responses import Response
from slowapi.errors import RateLimitExceeded

_BACKEND_DIR = Path(__file__).resolve().parent
_FAVICON_PATH = _BACKEND_DIR.parent / "frontend" / "public" / "favicon.ico"
# Minimal valid 1x1 teal (#0D9488) ICO fallback for backend-only deployments.
_FALLBACK_FAVICON_ICO = (
    b"\x00\x00\x01\x00\x01\x00\x01\x01\x00\x00\x01\x00\x20\x00\x30\x00\x00\x00\x16\x00\x00\x00"
    b"\x28\x00\x00\x00\x01\x00\x00\x00\x02\x00\x00\x00\x01\x00\x20\x00\x00\x00\x00\x00\x04\x00\x00\x00"
    b"\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00"
    b"\x88\x94\x0d\xff\x00\x00\x00\x00"
)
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
    """Parse the comma-separated ALLOWED_ORIGINS environment variable (stripping trailing slashes)."""
    raw_origins = os.getenv("ALLOWED_ORIGINS", DEFAULT_ALLOWED_ORIGINS)
    origins = [
        origin.strip().rstrip("/")
        for origin in raw_origins.split(",")
        if origin.strip().rstrip("/")
    ]
    return origins or ["http://localhost:5173", "http://127.0.0.1:5173"]


def get_allowed_origin_regex() -> str | None:
    """Return optional ALLOWED_ORIGIN_REGEX (e.g. for Vercel preview deployments)."""
    regex = os.getenv("ALLOWED_ORIGIN_REGEX", "").strip()
    return regex or None


def get_server_port() -> int:
    """Resolve bind port, honoring cloud PaaS PORT (Render/Railway) before SERVER_PORT."""
    raw_port = os.getenv("PORT") or os.getenv("SERVER_PORT") or str(config_loader["network"]["server_port"])
    return int(raw_port)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    """Manage Repilot API startup and shutdown lifecycle events."""
    port = get_server_port()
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
        allow_origin_regex=get_allowed_origin_regex(),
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

    @application.get("/favicon.ico", include_in_schema=False)
    async def get_favicon() -> Response:
        """Serve the Repilot favicon without returning 404 in browser dev tools."""
        icon_bytes = _FAVICON_PATH.read_bytes() if _FAVICON_PATH.is_file() else _FALLBACK_FAVICON_ICO
        return Response(
            content=icon_bytes,
            media_type="image/x-icon",
            headers={"Cache-Control": "public, max-age=86400"},
        )

    return application


app = create_app()


if __name__ == "__main__":
    is_cloud_runtime = bool(os.getenv("PORT"))
    uvicorn.run(
        config_loader["network"]["uvicorn_app_reference"],
        host=os.getenv("HOST", config_loader["network"]["host"]),
        port=get_server_port(),
        reload=False if is_cloud_runtime else config_loader["network"]["reload"],
        workers=config_loader["network"]["workers"],
        proxy_headers=True,
        forwarded_allow_ips="*",
    )
