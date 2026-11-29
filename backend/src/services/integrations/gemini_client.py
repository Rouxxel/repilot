"""Google Gemini multimodal and structured reasoning client."""

from __future__ import annotations

import asyncio
import inspect
import os
import re
from typing import Any, Optional, TypeVar

from pydantic import BaseModel

from src.core_specs.configuration.config_loader import config_loader

T = TypeVar("T", bound=BaseModel)

_MODEL_CFG = config_loader.get("models", {})
_DEFAULT_FAST_MODEL = str(_MODEL_CFG.get("gemini_fast_model", "gemini-2.5-flash"))
_DEFAULT_REASONING_MODEL = str(_MODEL_CFG.get("gemini_reasoning_model", "gemini-2.5-pro"))
_DEFAULT_THINKING_BUDGET = 1024
_CODE_FENCE_RE = re.compile(r"^```(?:json)?\s*|\s*```$", re.IGNORECASE)


def _is_configured_secret(raw: str) -> bool:
    """Return True when an API key string is non-empty and not a placeholder."""
    cleaned = raw.strip()
    if not cleaned:
        return False
    lowered = cleaned.lower()
    return not (lowered.startswith("your_") and lowered.endswith("_here"))


def _parse_thinking_budget(raw: Optional[str]) -> Optional[int]:
    """Parse GEMINI_THINKING_BUDGET (-1 auto, 0 disabled, >0 cap; 'none'/'off' omits config)."""
    if raw is None:
        return _DEFAULT_THINKING_BUDGET
    cleaned = raw.strip().lower()
    if not cleaned:
        return _DEFAULT_THINKING_BUDGET
    if cleaned in ("none", "off", "unset"):
        return None
    try:
        parsed = int(cleaned)
    except ValueError:
        return None
    return parsed if parsed >= -1 else None


def _is_thinking_config_unsupported_error(exc: Exception) -> bool:
    """Return True when a Gemini SDK error indicates thinking_config is unsupported by the model."""
    msg = str(exc).lower()
    if "thinking" in msg:
        return True
    return any(
        token in msg
        for token in (
            "invalid_argument",
            "invalid argument",
            "unsupported",
            "not supported",
            "unknown field",
        )
    )


def _strip_json_fences(text: str) -> str:
    """Strip optional markdown code fences surrounding a JSON payload."""
    return _CODE_FENCE_RE.sub("", text.strip()).strip()


def _parse_structured_response(response: Any, response_model: type[T]) -> T:
    """Validate a Gemini SDK response against the target Pydantic model."""
    parsed = getattr(response, "parsed", None)
    if isinstance(parsed, response_model):
        return parsed
    if isinstance(parsed, dict):
        return response_model.model_validate(parsed)

    raw_text = getattr(response, "text", None)
    if isinstance(raw_text, str) and raw_text.strip():
        return response_model.model_validate_json(_strip_json_fences(raw_text))

    raise ValueError("Gemini returned an empty structured response.")


class GeminiClient:
    """Wrapper around google.genai.Client for structured vision and reasoning calls."""

    def __init__(
        self,
        api_key: Optional[str] = None,
        fast_model: Optional[str] = None,
        reasoning_model: Optional[str] = None,
        thinking_budget: Optional[int] = None,
        client: Any = None,
    ) -> None:
        self._api_key = api_key
        self._fast_model = fast_model
        self._reasoning_model = reasoning_model
        self._thinking_budget = thinking_budget
        self._client = client
        self._cached_client: Any = None
        self._cached_api_key: Optional[str] = None

    @property
    def api_key(self) -> str:
        """Return the configured Gemini API key (explicit or from environment)."""
        if self._api_key is not None:
            return self._api_key
        return os.getenv("GEMINI_API_KEY", "")

    @property
    def fast_model(self) -> str:
        """Return the configured fast vision model name."""
        if self._fast_model:
            return self._fast_model
        return os.getenv("GEMINI_FAST_MODEL", "").strip() or _DEFAULT_FAST_MODEL

    @property
    def reasoning_model(self) -> str:
        """Return the configured deep reasoning model name."""
        if self._reasoning_model:
            return self._reasoning_model
        return os.getenv("GEMINI_REASONING_MODEL", "").strip() or _DEFAULT_REASONING_MODEL

    @property
    def thinking_budget(self) -> Optional[int]:
        """Return optional thinking token budget (explicit or GEMINI_THINKING_BUDGET env var)."""
        if self._thinking_budget is not None:
            return self._thinking_budget if self._thinking_budget >= -1 else None
        return _parse_thinking_budget(os.getenv("GEMINI_THINKING_BUDGET"))

    def is_configured(self) -> bool:
        """Return True when a non-placeholder GEMINI_API_KEY or injected client is present."""
        if self._api_key is not None:
            return _is_configured_secret(self._api_key)
        if self._client is not None:
            return True
        return _is_configured_secret(os.getenv("GEMINI_API_KEY", ""))

    def _get_client(self) -> Any:
        """Return the injected or lazily initialized google.genai.Client."""
        if self._client is not None:
            return self._client

        key = self.api_key.strip()
        if not _is_configured_secret(key):
            raise RuntimeError("GEMINI_API_KEY is not configured.")

        if self._cached_client is not None and self._cached_api_key == key:
            return self._cached_client

        from google import genai

        self._cached_client = genai.Client(api_key=key)
        self._cached_api_key = key
        return self._cached_client

    async def _invoke_generate_content(self, client: Any, model: str, contents: Any, config: Any) -> Any:
        """Invoke google-genai generate_content asynchronously, supporting both aio and sync mocks."""
        aio_namespace = getattr(client, "aio", None)
        aio_models = getattr(aio_namespace, "models", None) if aio_namespace is not None else None
        aio_generate = getattr(aio_models, "generate_content", None) if aio_models is not None else None
        if callable(aio_generate):
            result = aio_generate(model=model, contents=contents, config=config)
            if inspect.isawaitable(result):
                return await result
            return result

        sync_generate = client.models.generate_content
        return await asyncio.to_thread(sync_generate, model=model, contents=contents, config=config)

    async def generate_structured_vision(
        self,
        image_bytes: bytes,
        mime_type: str,
        prompt: str,
        response_model: type[T],
        model: Optional[str] = None,
    ) -> T:
        """Run a multimodal vision request with raw image bytes and structured Pydantic output."""
        from google.genai import types

        client = self._get_client()
        target_model = model or self.fast_model
        image_part = types.Part.from_bytes(data=image_bytes, mime_type=mime_type)
        config = types.GenerateContentConfig(
            response_mime_type="application/json",
            response_schema=response_model,
            temperature=0.1,
        )
        response = await self._invoke_generate_content(
            client=client,
            model=target_model,
            contents=[image_part, prompt],
            config=config,
        )
        return _parse_structured_response(response, response_model)

    async def generate_structured_reasoning(
        self,
        prompt: str,
        response_model: type[T],
        system_instruction: Optional[str] = None,
        model: Optional[str] = None,
        thinking_budget: Optional[int] = None,
    ) -> T:
        """Run a structured text reasoning request with optional system instruction and thinking budget."""
        from google.genai import types

        client = self._get_client()
        target_model = model or self.reasoning_model
        config_kwargs: dict[str, Any] = {
            "response_mime_type": "application/json",
            "response_schema": response_model,
            "temperature": 0.1,
        }
        if system_instruction:
            config_kwargs["system_instruction"] = system_instruction

        effective_budget = thinking_budget if thinking_budget is not None else self.thinking_budget
        thinking_attached = False
        if effective_budget is not None and effective_budget >= -1 and hasattr(types, "ThinkingConfig"):
            config_kwargs["thinking_config"] = types.ThinkingConfig(thinking_budget=effective_budget)
            thinking_attached = True

        config = types.GenerateContentConfig(**config_kwargs)
        try:
            response = await self._invoke_generate_content(
                client=client,
                model=target_model,
                contents=prompt,
                config=config,
            )
        except Exception as exc:
            if not thinking_attached or not _is_thinking_config_unsupported_error(exc):
                raise
            fallback_kwargs = {k: v for k, v in config_kwargs.items() if k != "thinking_config"}
            fallback_config = types.GenerateContentConfig(**fallback_kwargs)
            response = await self._invoke_generate_content(
                client=client,
                model=target_model,
                contents=prompt,
                config=fallback_config,
            )
        return _parse_structured_response(response, response_model)
