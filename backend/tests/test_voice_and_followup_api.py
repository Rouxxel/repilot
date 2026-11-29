"""FastAPI TestClient tests for standalone voice transcription endpoint."""

from __future__ import annotations

from typing import Optional

import pytest
from fastapi.testclient import TestClient

from main import create_app
from src.api_endpoints.routers.voice import voice_router


def _minimal_wav_bytes() -> bytes:
    """Return a minimal valid RIFF/WAVE header byte stream."""
    return (
        b"RIFF"
        + (36).to_bytes(4, "little")
        + b"WAVE"
        + b"fmt "
        + (16).to_bytes(4, "little")
        + (1).to_bytes(2, "little")
        + (1).to_bytes(2, "little")
        + (16000).to_bytes(4, "little")
        + (32000).to_bytes(4, "little")
        + (2).to_bytes(2, "little")
        + (16).to_bytes(2, "little")
        + b"data"
        + (0).to_bytes(4, "little")
    )


def test_transcribe_audio_valid_wav_returns_gradium_transcript(
    clean_partner_env: pytest.MonkeyPatch,
) -> None:
    """POST /api/v1/voice/transcribe accepts valid WAV audio and returns Gradium transcript."""
    captured: dict[str, object] = {}

    async def fake_transcribe_audio(
        audio_bytes: bytes,
        mime_type: str = "audio/wav",
        fallback_text: Optional[str] = None,
    ) -> tuple[str, str]:
        captured["size"] = len(audio_bytes)
        captured["mime_type"] = mime_type
        captured["fallback_text"] = fallback_text
        return "Customer reports 4800 kWh annual electricity demand and south-facing tile roof.", "gradium"

    clean_partner_env.setattr(
        voice_router.gradium_service,
        "transcribe_audio",
        fake_transcribe_audio,
    )

    client = TestClient(create_app())
    wav_payload = _minimal_wav_bytes()
    resp = client.post(
        "/api/v1/voice/transcribe",
        files={"audio": ("consultation.wav", wav_payload, "audio/wav")},
    )

    assert resp.status_code == 200
    body = resp.json()
    assert body == {
        "transcriptText": "Customer reports 4800 kWh annual electricity demand and south-facing tile roof.",
        "provider": "gradium",
    }
    assert captured["size"] == len(wav_payload)
    assert captured["mime_type"] == "audio/wav"


def test_transcribe_audio_rejects_spoofed_or_invalid_mime_with_400(
    clean_partner_env: pytest.MonkeyPatch,
) -> None:
    """POST /api/v1/voice/transcribe rejects spoofed non-audio payloads with HTTP 400."""
    del clean_partner_env
    client = TestClient(create_app())

    resp = client.post(
        "/api/v1/voice/transcribe",
        files={"audio": ("spoofed.wav", b"not-a-real-wav-file-at-all", "audio/wav")},
    )

    assert resp.status_code == 400
    assert "magic-byte" in resp.json()["detail"].lower() or "unsupported" in resp.json()["detail"].lower()


def test_transcribe_audio_returns_400_when_transcription_is_empty(
    clean_partner_env: pytest.MonkeyPatch,
) -> None:
    """POST /api/v1/voice/transcribe returns HTTP 400 if Gradium returns empty text."""

    async def fake_empty_transcribe(
        audio_bytes: bytes,
        mime_type: str = "audio/wav",
        fallback_text: Optional[str] = None,
    ) -> tuple[str, str]:
        del audio_bytes, mime_type, fallback_text
        return "   ", "fallback"

    clean_partner_env.setattr(
        voice_router.gradium_service,
        "transcribe_audio",
        fake_empty_transcribe,
    )

    client = TestClient(create_app())
    resp = client.post(
        "/api/v1/voice/transcribe",
        files={"audio": ("empty.wav", _minimal_wav_bytes(), "audio/wav")},
    )

    assert resp.status_code == 400
    assert "transcribe" in resp.json()["detail"].lower()
