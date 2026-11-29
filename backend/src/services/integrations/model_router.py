"""Two-tier AI model router with Gemini primary and Nebius Token Factory failover."""

from __future__ import annotations

import re
import time
from typing import Optional, TypeVar

from pydantic import BaseModel

from src.models.visit_models import StageName, StageTrace
from src.services.integrations.gemini_client import GeminiClient
from src.services.integrations.nebius_client import NebiusClient
from src.utils.custom_logger import log_handler

T = TypeVar("T", bound=BaseModel)

_SECRET_PATTERN = re.compile(
    r"(AIza[0-9A-Za-z_\-]{10,}|sk-[0-9A-Za-z_\-]{10,}|Bearer\s+[0-9A-Za-z._\-]{8,}|api[_-]?key\s*[:=]\s*\S+)",
    re.IGNORECASE,
)


class ModelUnavailableError(RuntimeError):
    """Raised when neither primary nor fallback AI providers can fulfill a request."""


def _sanitize_error(exc: Exception, secrets_to_mask: tuple[str, ...] = ()) -> str:
    """Return a concise, secret-free error description suitable for traces and exceptions."""
    raw_message = str(exc) or exc.__class__.__name__
    for secret in secrets_to_mask:
        cleaned = secret.strip()
        if cleaned and len(cleaned) >= 4:
            raw_message = raw_message.replace(cleaned, "[REDACTED]")
    raw_message = _SECRET_PATTERN.sub("[REDACTED]", raw_message)
    collapsed = " ".join(raw_message.split())
    if len(collapsed) > 200:
        collapsed = f"{collapsed[:197]}..."
    return f"{exc.__class__.__name__}: {collapsed}"


class ModelRouter:
    """Routes structured vision and reasoning requests across Gemini and Nebius."""

    def __init__(
        self,
        gemini_client: Optional[GeminiClient] = None,
        nebius_client: Optional[NebiusClient] = None,
    ) -> None:
        self.gemini = gemini_client or GeminiClient()
        self.nebius = nebius_client or NebiusClient()

    def _active_secrets(self) -> tuple[str, ...]:
        """Collect configured API keys for redaction in error strings."""
        return (self.gemini.api_key, self.nebius.api_key)

    async def generate_structured_vision(
        self,
        stage: StageName,
        image_bytes: bytes,
        mime_type: str,
        prompt: str,
        response_model: type[T],
    ) -> tuple[T, StageTrace]:
        """Run fast-tier vision inference, failing over from Gemini to Nebius automatically."""
        started = time.perf_counter()
        gemini_error: Optional[str] = None
        nebius_error: Optional[str] = None
        gemini_attempted = False

        if self.gemini.is_configured():
            gemini_attempted = True
            try:
                result = await self.gemini.generate_structured_vision(
                    image_bytes=image_bytes,
                    mime_type=mime_type,
                    prompt=prompt,
                    response_model=response_model,
                )
                duration_ms = max(0, int(round((time.perf_counter() - started) * 1000)))
                trace = StageTrace(
                    stage=stage,
                    provider="gemini",
                    model=self.gemini.fast_model,
                    durationMs=duration_ms,
                    fallbackUsed=False,
                    summary={"tier": "fast_vision"},
                )
                return result, trace
            except Exception as exc:
                gemini_error = _sanitize_error(exc, self._active_secrets())
                log_handler.warning(
                    f"Primary Gemini vision call failed for stage '{stage}', attempting Nebius failover: {gemini_error}"
                )

        if self.nebius.is_configured():
            try:
                result = await self.nebius.generate_structured_vision(
                    image_bytes=image_bytes,
                    mime_type=mime_type,
                    prompt=prompt,
                    response_model=response_model,
                )
                duration_ms = max(0, int(round((time.perf_counter() - started) * 1000)))
                trace = StageTrace(
                    stage=stage,
                    provider="nebius",
                    model=self.nebius.vlm_model,
                    durationMs=duration_ms,
                    fallbackUsed=True,
                    summary={
                        "tier": "fast_vision",
                        "primaryAttempted": gemini_attempted,
                        "primaryFailure": gemini_error or "unconfigured",
                    },
                )
                return result, trace
            except Exception as exc:
                nebius_error = _sanitize_error(exc, self._active_secrets())
                log_handler.warning(f"Fallback Nebius vision call failed for stage '{stage}': {nebius_error}")

        gemini_status = gemini_error or "unconfigured"
        nebius_status = nebius_error or "unconfigured"
        raise ModelUnavailableError(
            f"No vision model available for stage '{stage}'. "
            f"Gemini: {gemini_status}; Nebius: {nebius_status}."
        )

    async def generate_structured_reasoning(
        self,
        stage: StageName,
        prompt: str,
        response_model: type[T],
        system_instruction: Optional[str] = None,
        use_fast_model: bool = False,
    ) -> tuple[T, StageTrace]:
        """Run structured reasoning inference, failing over from Gemini to Nebius automatically."""
        started = time.perf_counter()
        gemini_error: Optional[str] = None
        nebius_error: Optional[str] = None
        gemini_attempted = False
        tier = "fast_reasoning" if use_fast_model else "deep_reasoning"

        if self.gemini.is_configured():
            gemini_attempted = True
            target_gemini_model = self.gemini.fast_model if use_fast_model else self.gemini.reasoning_model
            try:
                result = await self.gemini.generate_structured_reasoning(
                    prompt=prompt,
                    response_model=response_model,
                    system_instruction=system_instruction,
                    model=target_gemini_model,
                )
                duration_ms = max(0, int(round((time.perf_counter() - started) * 1000)))
                trace = StageTrace(
                    stage=stage,
                    provider="gemini",
                    model=target_gemini_model,
                    durationMs=duration_ms,
                    fallbackUsed=False,
                    summary={"tier": tier},
                )
                return result, trace
            except Exception as exc:
                gemini_error = _sanitize_error(exc, self._active_secrets())
                log_handler.warning(
                    f"Primary Gemini reasoning call failed for stage '{stage}', "
                    f"attempting Nebius failover: {gemini_error}"
                )

        if self.nebius.is_configured():
            try:
                result = await self.nebius.generate_structured_reasoning(
                    prompt=prompt,
                    response_model=response_model,
                    system_instruction=system_instruction,
                )
                duration_ms = max(0, int(round((time.perf_counter() - started) * 1000)))
                trace = StageTrace(
                    stage=stage,
                    provider="nebius",
                    model=self.nebius.llm_model,
                    durationMs=duration_ms,
                    fallbackUsed=True,
                    summary={
                        "tier": tier,
                        "primaryAttempted": gemini_attempted,
                        "primaryFailure": gemini_error or "unconfigured",
                    },
                )
                return result, trace
            except Exception as exc:
                nebius_error = _sanitize_error(exc, self._active_secrets())
                log_handler.warning(f"Fallback Nebius reasoning call failed for stage '{stage}': {nebius_error}")

        gemini_status = gemini_error or "unconfigured"
        nebius_status = nebius_error or "unconfigured"
        raise ModelUnavailableError(
            f"No reasoning model available for stage '{stage}'. "
            f"Gemini: {gemini_status}; Nebius: {nebius_status}."
        )


model_router = ModelRouter()
