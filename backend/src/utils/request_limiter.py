"""Global SlowAPI 429 rate-limit exception handler."""

from fastapi import Request
from fastapi.responses import JSONResponse
from slowapi.errors import RateLimitExceeded

from src.utils.custom_logger import log_handler


async def rate_limit_handler(request: Request, exc: RateLimitExceeded) -> JSONResponse:
    """Return a structured HTTP 429 JSON response when a client exceeds rate limits."""
    del exc
    client_host = request.client.host if request.client else "unknown"
    log_handler.warning(f"Rate limit exceeded for IP: {client_host}")
    return JSONResponse(
        status_code=429,
        content={"detail": "Request rate limit exceeded. Please try again later."},
    )
