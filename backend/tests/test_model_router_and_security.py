"""Offline unit tests for two-tier Gemini/Nebius model routing and upload magic-byte security."""

from __future__ import annotations

from types import SimpleNamespace
from typing import Any

import pytest
from pydantic import BaseModel

from src.services.integrations import (
    GeminiClient,
    ModelRouter,
    ModelUnavailableError,
    NebiusClient,
    model_router,
)
from src.utils.validators import (
    detect_magic_mime,
    sanitize_filename,
    validate_uploaded_file,
)


class _SampleVisionOutput(BaseModel):
    category: str
    confidence: float


class _SampleReasoningOutput(BaseModel):
    answer: str
    resolved: bool


class _MockGeminiAioSDK:
    """Fake google.genai.Client exposing async aio.models.generate_content."""

    def __init__(self, response: Any = None, error: Exception | None = None) -> None:
        self.calls: list[dict[str, Any]] = []
        self._response = response
        self._error = error
        self.aio = SimpleNamespace(models=SimpleNamespace(generate_content=self._generate_content))

    async def _generate_content(self, *, model: str, contents: Any, config: Any) -> Any:
        self.calls.append({"model": model, "contents": contents, "config": config})
        if self._error is not None:
            raise self._error
        return self._response


class _MockNebiusSDK:
    """Fake openai.AsyncOpenAI exposing async chat.completions.create."""

    def __init__(self, content: str = "", error: Exception | None = None) -> None:
        self.calls: list[dict[str, Any]] = []
        self._content = content
        self._error = error
        self.chat = SimpleNamespace(completions=SimpleNamespace(create=self._create))

    async def _create(self, **kwargs: Any) -> Any:
        self.calls.append(kwargs)
        if self._error is not None:
            raise self._error
        return SimpleNamespace(
            choices=[SimpleNamespace(message=SimpleNamespace(content=self._content))],
        )


def test_clients_reject_empty_and_placeholder_api_keys(clean_partner_env: pytest.MonkeyPatch) -> None:
    """Placeholder values like your_*_here must be treated as unconfigured."""
    del clean_partner_env
    assert GeminiClient(api_key="").is_configured() is False
    assert GeminiClient(api_key="   ").is_configured() is False
    assert GeminiClient(api_key="your_gemini_api_key_here").is_configured() is False
    assert GeminiClient(api_key="YOUR_KEY_HERE").is_configured() is False
    assert GeminiClient(api_key="real-test-key-123").is_configured() is True

    assert NebiusClient(api_key="").is_configured() is False
    assert NebiusClient(api_key="your_nebius_api_key_here").is_configured() is False
    assert NebiusClient(api_key="nebius-test-key-123").is_configured() is True
    assert isinstance(model_router, ModelRouter)


@pytest.mark.asyncio
async def test_gemini_client_vision_and_reasoning_structured_output() -> None:
    """GeminiClient parses both SDK .parsed objects and fenced JSON .text responses."""
    vision_sdk = _MockGeminiAioSDK(
        response=SimpleNamespace(parsed=_SampleVisionOutput(category="meter_cabinet", confidence=0.94))
    )
    gemini_v = GeminiClient(api_key="test-gemini-key", client=vision_sdk)
    vision_out = await gemini_v.generate_structured_vision(
        image_bytes=b"\xff\xd8\xff\xe0dummyjpeg",
        mime_type="image/jpeg",
        prompt="Inspect electrical cabinet",
        response_model=_SampleVisionOutput,
    )
    assert vision_out == _SampleVisionOutput(category="meter_cabinet", confidence=0.94)
    assert vision_sdk.calls[0]["model"] == gemini_v.fast_model

    reasoning_sdk = _MockGeminiAioSDK(
        response=SimpleNamespace(text='```json\n{"answer": "35 degrees", "resolved": true}\n```')
    )
    gemini_r = GeminiClient(api_key="test-gemini-key", client=reasoning_sdk)
    reasoning_out = await gemini_r.generate_structured_reasoning(
        prompt="Resolve roof pitch",
        response_model=_SampleReasoningOutput,
        system_instruction="Be concise.",
    )
    assert reasoning_out == _SampleReasoningOutput(answer="35 degrees", resolved=True)
    assert reasoning_sdk.calls[0]["model"] == gemini_r.reasoning_model


@pytest.mark.asyncio
async def test_nebius_client_vision_and_reasoning_structured_output() -> None:
    """NebiusClient sends base64 data URLs for vision and validates JSON schema outputs."""
    vlm_sdk = _MockNebiusSDK(content='{"category": "roof_overview", "confidence": 0.88}')
    nebius_v = NebiusClient(api_key="test-nebius-key", client=vlm_sdk)
    vision_out = await nebius_v.generate_structured_vision(
        image_bytes=b"\x89PNG\r\n\x1a\npngbytes",
        mime_type="image/png",
        prompt="Inspect roof tiles",
        response_model=_SampleVisionOutput,
    )
    assert vision_out == _SampleVisionOutput(category="roof_overview", confidence=0.88)
    sent_messages = vlm_sdk.calls[0]["messages"]
    assert vlm_sdk.calls[0]["model"] == nebius_v.vlm_model
    image_part = sent_messages[1]["content"][1]
    assert image_part["type"] == "image_url"
    assert image_part["image_url"]["url"].startswith("data:image/png;base64,")

    llm_sdk = _MockNebiusSDK(content='```json\n{"answer": "In 4-6 months", "resolved": true}\n```')
    nebius_r = NebiusClient(api_key="test-nebius-key", client=llm_sdk)
    reasoning_out = await nebius_r.generate_structured_reasoning(
        prompt="Extract timeline",
        response_model=_SampleReasoningOutput,
        system_instruction="Use latest statement.",
    )
    assert reasoning_out == _SampleReasoningOutput(answer="In 4-6 months", resolved=True)
    assert llm_sdk.calls[0]["model"] == nebius_r.llm_model


@pytest.mark.asyncio
async def test_model_router_primary_gemini_success() -> None:
    """Primary Gemini success returns fallbackUsed=False and provider='gemini'."""
    gemini_sdk = _MockGeminiAioSDK(
        response=SimpleNamespace(text='{"category": "boiler", "confidence": 0.91}')
    )
    nebius_sdk = _MockNebiusSDK(content='{"category": "unused", "confidence": 0.1}')
    router = ModelRouter(
        gemini_client=GeminiClient(api_key="gem-key", client=gemini_sdk),
        nebius_client=NebiusClient(api_key="neb-key", client=nebius_sdk),
    )

    result, trace = await router.generate_structured_vision(
        stage="vision_quality",
        image_bytes=b"\xff\xd8\xff\xe0jpeg",
        mime_type="image/jpeg",
        prompt="Analyze boiler",
        response_model=_SampleVisionOutput,
    )
    assert result.category == "boiler"
    assert trace.stage == "vision_quality"
    assert trace.provider == "gemini"
    assert trace.fallbackUsed is False
    assert trace.durationMs >= 0
    assert len(nebius_sdk.calls) == 0


@pytest.mark.asyncio
async def test_model_router_failover_to_nebius_on_rate_limit_and_unconfigured() -> None:
    """Gemini 429 error or unconfigured Gemini automatically fails over to Nebius with fallbackUsed=True."""
    failing_gemini_sdk = _MockGeminiAioSDK(error=RuntimeError("429 RESOURCE_EXHAUSTED quota limit"))
    nebius_vlm_sdk = _MockNebiusSDK(content='{"category": "outdoor_unit", "confidence": 0.85}')
    router = ModelRouter(
        gemini_client=GeminiClient(api_key="gem-key", client=failing_gemini_sdk),
        nebius_client=NebiusClient(api_key="neb-key", client=nebius_vlm_sdk),
    )

    result, trace = await router.generate_structured_vision(
        stage="vision_quality",
        image_bytes=b"\xff\xd8\xff\xe0jpeg",
        mime_type="image/jpeg",
        prompt="Inspect heat pump pad",
        response_model=_SampleVisionOutput,
    )
    assert result.category == "outdoor_unit"
    assert trace.provider == "nebius"
    assert trace.fallbackUsed is True
    assert trace.durationMs >= 0
    assert len(failing_gemini_sdk.calls) == 1
    assert len(nebius_vlm_sdk.calls) == 1

    # Also verify automatic Nebius routing when Gemini is unconfigured.
    nebius_llm_sdk = _MockNebiusSDK(content='{"answer": "3.60 m", "resolved": true}')
    unconfigured_router = ModelRouter(
        gemini_client=GeminiClient(api_key="your_gemini_api_key_here"),
        nebius_client=NebiusClient(api_key="neb-key", client=nebius_llm_sdk),
    )
    reasoning_result, reasoning_trace = await unconfigured_router.generate_structured_reasoning(
        stage="transcript_extraction",
        prompt="Extract neighbor distance",
        response_model=_SampleReasoningOutput,
    )
    assert reasoning_result.answer == "3.60 m"
    assert reasoning_trace.stage == "transcript_extraction"
    assert reasoning_trace.provider == "nebius"
    assert reasoning_trace.fallbackUsed is True


@pytest.mark.asyncio
async def test_model_router_raises_clean_non_secret_error_when_both_unavailable() -> None:
    """When both providers fail or are unconfigured, raise ModelUnavailableError without leaking secrets."""
    secret_gemini = "AIzaSySuperSecretGeminiKey123456"
    secret_nebius = "sk-SuperSecretNebiusKey987654"
    failing_gemini = _MockGeminiAioSDK(error=RuntimeError(f"503 backend failure for {secret_gemini}"))
    failing_nebius = _MockNebiusSDK(error=TimeoutError(f"Timeout with Bearer {secret_nebius}"))
    router = ModelRouter(
        gemini_client=GeminiClient(api_key=secret_gemini, client=failing_gemini),
        nebius_client=NebiusClient(api_key=secret_nebius, client=failing_nebius),
    )

    with pytest.raises(ModelUnavailableError) as exc_info:
        await router.generate_structured_reasoning(
            stage="cross_modal_synthesis",
            prompt="Synthesize visit",
            response_model=_SampleReasoningOutput,
        )

    message = str(exc_info.value)
    assert secret_gemini not in message
    assert secret_nebius not in message
    assert "[REDACTED]" in message

    empty_router = ModelRouter(
        gemini_client=GeminiClient(api_key=""),
        nebius_client=NebiusClient(api_key="your_nebius_api_key_here"),
    )
    with pytest.raises(ModelUnavailableError, match="unconfigured"):
        await empty_router.generate_structured_vision(
            stage="vision_quality",
            image_bytes=b"\xff\xd8\xff\xe0",
            mime_type="image/jpeg",
            prompt="Test",
            response_model=_SampleVisionOutput,
        )


def test_sanitize_filename_strips_paths_control_chars_and_unsafe_symbols() -> None:
    """Filename sanitization prevents directory traversal and control-character injection."""
    assert sanitize_filename("../../etc/passwd") == "passwd"
    assert sanitize_filename(r"C:\Users\field\..\roof photo (1).JPEG") == "roof_photo_1.jpeg"
    assert sanitize_filename("boiler\x00\r\nroom!@#.png") == "boilerroom.png"
    assert sanitize_filename("...hidden") == "hidden"
    assert sanitize_filename("   ") == "upload"


@pytest.mark.parametrize(
    ("payload", "expected_mime"),
    [
        (b"\xff\xd8\xff\xe0\x00\x10JFIF", "image/jpeg"),
        (b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR", "image/png"),
        (b"RIFF\x24\x00\x00\x00WEBPVP8 ", "image/webp"),
        (b"%PDF-1.7\n%binary", "application/pdf"),
        (b"RIFF\x24\x00\x00\x00WAVEfmt ", "audio/wav"),
        (b"\x1a\x45\xdf\xa3\x9f\x42\x86\x81", "audio/webm"),
        (b"OggS\x00\x02\x00\x00", "audio/ogg"),
        (b"ID3\x04\x00\x00\x00\x00\x00\x00", "audio/mpeg"),
        (b"\xff\xfb\x90\x64\x00\x00", "audio/mpeg"),
        (b"MZ\x90\x00\x03\x00\x00\x00", None),
        (b"\x7fELF\x02\x01\x01\x00", None),
        (b"#!/bin/bash\nrm -rf /", None),
        (b"<script>alert(1)</script>", None),
        (b"", None),
    ],
)
def test_detect_magic_mime_signatures(payload: bytes, expected_mime: str | None) -> None:
    """Magic-byte MIME detector identifies allowed media and rejects scripts/executables."""
    assert detect_magic_mime(payload) == expected_mime


def test_validate_uploaded_file_accepts_valid_and_rejects_spoofed_or_oversized() -> None:
    """validate_uploaded_file enforces magic bytes, allowed MIME set, extension safety, and size limits."""
    safe_name, mime = validate_uploaded_file(
        filename=r"..\site\meter cabinet #1.JPG",
        data=b"\xff\xd8\xff\xe0" + b"\x00" * 32,
        allowed_mimes={"image/jpeg", "image/png", "image/webp"},
    )
    assert safe_name == "meter_cabinet_1.jpg"
    assert mime == "image/jpeg"

    # Empty upload rejected
    with pytest.raises(ValueError, match="empty"):
        validate_uploaded_file("photo.jpg", b"", {"image/jpeg"})

    # Oversized upload rejected
    with pytest.raises(ValueError, match="maximum allowed size"):
        validate_uploaded_file(
            "huge.jpg",
            b"\xff\xd8\xff\xe0" + b"a" * 100,
            {"image/jpeg"},
            max_bytes=64,
        )

    # Spoofed executable/script renamed to .jpg or .wav rejected
    with pytest.raises(ValueError, match="spoofed"):
        validate_uploaded_file("malware.jpg", b"MZ\x90\x00\x03\x00fakepe", {"image/jpeg"})

    with pytest.raises(ValueError, match="spoofed"):
        validate_uploaded_file("payload.wav", b"#!/bin/sh\necho pwned", {"audio/wav"})

    # Dangerous extension rejected even with valid JPEG magic bytes
    with pytest.raises(ValueError, match="Disallowed executable or script"):
        validate_uploaded_file("polyglot.html", b"\xff\xd8\xff\xe0<html>", {"image/jpeg"})

    # Valid PDF rejected when only images are allowed
    with pytest.raises(ValueError, match="Disallowed file type"):
        validate_uploaded_file("doc.pdf", b"%PDF-1.7\nbody", {"image/jpeg", "image/png"})


@pytest.mark.asyncio
async def test_gemini_thinking_budget_and_graceful_fallback(monkeypatch: pytest.MonkeyPatch) -> None:
    """GEMINI_THINKING_BUDGET attaches ThinkingConfig and falls back cleanly if unsupported."""
    monkeypatch.setenv("GEMINI_THINKING_BUDGET", "1024")
    ok_sdk = _MockGeminiAioSDK(
        response=SimpleNamespace(text='{"answer": "ok", "resolved": true}')
    )
    gemini = GeminiClient(api_key="test-key", client=ok_sdk)
    assert gemini.thinking_budget == 1024

    out = await gemini.generate_structured_reasoning(
        prompt="Test thinking budget",
        response_model=_SampleReasoningOutput,
    )
    assert out == _SampleReasoningOutput(answer="ok", resolved=True)
    assert ok_sdk.calls[0]["config"].thinking_config is not None
    assert ok_sdk.calls[0]["config"].thinking_config.thinking_budget == 1024

    # Default thinking_budget is 1024 when env var is unset
    monkeypatch.delenv("GEMINI_THINKING_BUDGET", raising=False)
    assert GeminiClient(api_key="test-key", client=ok_sdk).thinking_budget == 1024

    # 'none' or invalid env var should safely resolve to None (no thinking_config attached)
    monkeypatch.setenv("GEMINI_THINKING_BUDGET", "none")
    assert GeminiClient(api_key="test-key", client=ok_sdk).thinking_budget is None
    monkeypatch.setenv("GEMINI_THINKING_BUDGET", "not-an-int")
    assert GeminiClient(api_key="test-key", client=ok_sdk).thinking_budget is None

    # Unsupported model error on thinking_config retries once without thinking_config
    class _FallbackThinkingSDK:
        def __init__(self) -> None:
            self.calls: list[dict[str, Any]] = []
            self.aio = SimpleNamespace(models=SimpleNamespace(generate_content=self._generate_content))

        async def _generate_content(self, *, model: str, contents: Any, config: Any) -> Any:
            self.calls.append({"model": model, "contents": contents, "config": config})
            if getattr(config, "thinking_config", None) is not None:
                raise RuntimeError("400 INVALID_ARGUMENT: thinking_budget is not supported for this model")
            return SimpleNamespace(text='{"answer": "fallback", "resolved": true}')

    fb_sdk = _FallbackThinkingSDK()
    fb_gemini = GeminiClient(api_key="test-key", thinking_budget=512, client=fb_sdk)
    fb_out = await fb_gemini.generate_structured_reasoning(
        prompt="Test fallback",
        response_model=_SampleReasoningOutput,
    )
    assert fb_out == _SampleReasoningOutput(answer="fallback", resolved=True)
    assert len(fb_sdk.calls) == 2
    assert fb_sdk.calls[0]["config"].thinking_config is not None
    assert fb_sdk.calls[1]["config"].thinking_config is None


@pytest.mark.asyncio
async def test_model_router_reasoning_use_fast_model_routes_to_gemini_fast_model() -> None:
    """use_fast_model=True routes reasoning requests to gemini.fast_model with fast_reasoning tier."""
    gemini_sdk = _MockGeminiAioSDK(
        response=SimpleNamespace(text='{"answer": "fast", "resolved": true}')
    )
    router = ModelRouter(
        gemini_client=GeminiClient(
            api_key="gem-key",
            fast_model="gemini-4-hydrogen",
            reasoning_model="gemini-4-carbon",
            client=gemini_sdk,
        ),
        nebius_client=NebiusClient(api_key=""),
    )

    result, trace = await router.generate_structured_reasoning(
        stage="transcript_extraction",
        prompt="Extract claims",
        response_model=_SampleReasoningOutput,
        use_fast_model=True,
    )
    assert result.answer == "fast"
    assert gemini_sdk.calls[0]["model"] == "gemini-4-hydrogen"
    assert trace.model == "gemini-4-hydrogen"
    assert trace.summary["tier"] == "fast_reasoning"
