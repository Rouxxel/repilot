"""Nebius Token Factory OpenAI-compatible VLM and LLM client."""

from __future__ import annotations

import base64
import json
import os
import re
from typing import Any, Optional, TypeVar

from pydantic import BaseModel

from src.core_specs.configuration.config_loader import config_loader

T = TypeVar("T", bound=BaseModel)

_MODEL_CFG = config_loader.get("models", {})
_DEFAULT_BASE_URL = str(_MODEL_CFG.get("nebius_base_url", "https://api.studio.nebius.com/v1"))
_DEFAULT_VLM_MODEL = str(_MODEL_CFG.get("nebius_vlm_model", "Qwen/Qwen2.5-VL-72B-Instruct"))
_DEFAULT_LLM_MODEL = str(_MODEL_CFG.get("nebius_llm_model", "meta-llama/Llama-3.3-70B-Instruct"))
_CODE_FENCE_RE = re.compile(r"^```(?:json)?\s*|\s*```$", re.IGNORECASE)


def _is_configured_secret(raw: str) -> bool:
    """Return True when an API key string is non-empty and not a placeholder."""
    cleaned = raw.strip()
    if not cleaned:
        return False
    lowered = cleaned.lower()
    return not (lowered.startswith("your_") and lowered.endswith("_here"))


def _strip_json_fences(text: str) -> str:
    """Strip optional markdown code fences surrounding a JSON payload."""
    return _CODE_FENCE_RE.sub("", text.strip()).strip()


def _schema_instruction(response_model: type[BaseModel]) -> str:
    """Build an explicit JSON schema adherence instruction for OpenAI-compatible endpoints."""
    schema_json = json.dumps(response_model.model_json_schema(), ensure_ascii=False)
    return (
        "Return ONLY a single valid JSON object matching this exact JSON Schema "
        f"(no markdown fences, no commentary): {schema_json}"
    )


def _extract_message_text(response: Any) -> str:
    """Extract assistant text content from an OpenAI ChatCompletion response."""
    choices = getattr(response, "choices", None)
    if not choices:
        raise ValueError("Nebius returned no completion choices.")

    message = getattr(choices[0], "message", None)
    content = getattr(message, "content", None)
    if isinstance(content, str) and content.strip():
        return content

    if isinstance(content, list):
        parts: list[str] = []
        for item in content:
            if isinstance(item, dict) and isinstance(item.get("text"), str):
                parts.append(item["text"])
            elif hasattr(item, "text") and isinstance(item.text, str):
                parts.append(item.text)
        joined = "".join(parts).strip()
        if joined:
            return joined

    raise ValueError("Nebius returned an empty structured response.")


class NebiusClient:
    """Wrapper around openai.AsyncOpenAI targeting Nebius Token Factory endpoints."""

    def __init__(
        self,
        api_key: Optional[str] = None,
        base_url: Optional[str] = None,
        vlm_model: Optional[str] = None,
        llm_model: Optional[str] = None,
        client: Any = None,
    ) -> None:
        self._api_key = api_key
        self._base_url = base_url
        self._vlm_model = vlm_model
        self._llm_model = llm_model
        self._client = client
        self._cached_client: Any = None
        self._cached_signature: Optional[tuple[str, str]] = None

    @property
    def api_key(self) -> str:
        """Return the configured Nebius API key (explicit or from environment)."""
        if self._api_key is not None:
            return self._api_key
        return os.getenv("NEBIUS_API_KEY", "")

    @property
    def base_url(self) -> str:
        """Return the configured Nebius API base URL."""
        if self._base_url:
            return self._base_url
        return os.getenv("NEBIUS_BASE_URL", "").strip() or _DEFAULT_BASE_URL

    @property
    def vlm_model(self) -> str:
        """Return the configured Nebius vision-language model name."""
        if self._vlm_model:
            return self._vlm_model
        return os.getenv("NEBIUS_VLM_MODEL", "").strip() or _DEFAULT_VLM_MODEL

    @property
    def llm_model(self) -> str:
        """Return the configured Nebius reasoning LLM model name."""
        if self._llm_model:
            return self._llm_model
        return os.getenv("NEBIUS_LLM_MODEL", "").strip() or _DEFAULT_LLM_MODEL

    def is_configured(self) -> bool:
        """Return True when a non-placeholder NEBIUS_API_KEY or injected client is present."""
        if self._api_key is not None:
            return _is_configured_secret(self._api_key)
        if self._client is not None:
            return True
        return _is_configured_secret(os.getenv("NEBIUS_API_KEY", ""))

    def _get_client(self) -> Any:
        """Return the injected or lazily initialized openai.AsyncOpenAI client."""
        if self._client is not None:
            return self._client

        key = self.api_key.strip()
        if not _is_configured_secret(key):
            raise RuntimeError("NEBIUS_API_KEY is not configured.")

        signature = (key, self.base_url)
        if self._cached_client is not None and self._cached_signature == signature:
            return self._cached_client

        from openai import AsyncOpenAI

        self._cached_client = AsyncOpenAI(api_key=key, base_url=self.base_url)
        self._cached_signature = signature
        return self._cached_client

    async def generate_structured_vision(
        self,
        image_bytes: bytes,
        mime_type: str,
        prompt: str,
        response_model: type[T],
        model: Optional[str] = None,
    ) -> T:
        """Run a multimodal vision call using a base64 data URL and strict JSON schema validation."""
        client = self._get_client()
        target_model = model or self.vlm_model
        encoded_image = base64.b64encode(image_bytes).decode("ascii")
        data_url = f"data:{mime_type};base64,{encoded_image}"

        messages: list[dict[str, Any]] = [
            {"role": "system", "content": _schema_instruction(response_model)},
            {
                "role": "user",
                "content": [
                    {"type": "text", "text": prompt},
                    {"type": "image_url", "image_url": {"url": data_url}},
                ],
            },
        ]

        response = await client.chat.completions.create(
            model=target_model,
            messages=messages,
            response_format={"type": "json_object"},
            temperature=0.1,
        )
        raw_text = _extract_message_text(response)
        return response_model.model_validate_json(_strip_json_fences(raw_text))

    async def generate_structured_reasoning(
        self,
        prompt: str,
        response_model: type[T],
        system_instruction: Optional[str] = None,
        model: Optional[str] = None,
    ) -> T:
        """Run a structured reasoning call against Nebius Token Factory."""
        client = self._get_client()
        target_model = model or self.llm_model
        schema_prompt = _schema_instruction(response_model)
        full_system = f"{system_instruction.strip()}\n\n{schema_prompt}" if system_instruction else schema_prompt

        messages: list[dict[str, Any]] = [
            {"role": "system", "content": full_system},
            {"role": "user", "content": prompt},
        ]

        response = await client.chat.completions.create(
            model=target_model,
            messages=messages,
            response_format={"type": "json_object"},
            temperature=0.1,
        )
        raw_text = _extract_message_text(response)
        return response_model.model_validate_json(_strip_json_fences(raw_text))
