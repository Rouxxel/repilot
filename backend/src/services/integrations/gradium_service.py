"""Gradium realtime STT and streaming TTS voice copilot adapter with deterministic fallbacks."""

from __future__ import annotations

import base64
import os
from typing import Any, Optional

from src.utils.custom_logger import log_handler

_DOMAIN_STT_HINTS: tuple[str, ...] = (
    "Zählerschrank",
    "Welleternit",
    "TRGS 519",
    "VDE-AR-N 4100",
    "§ 14a EnWG",
    "TA Lärm",
    "Wärmepumpe",
    "Photovoltaik",
    "Hausanschlusskasten",
    "R290",
    "Vorlauftemperatur",
    "Wallbox",
    "Warmwasserspeicher",
    "Durchlauferhitzer",
)

_MIME_TO_INPUT_FORMAT: dict[str, str] = {
    "audio/wav": "wav",
    "audio/x-wav": "wav",
    "audio/wave": "wav",
    "audio/webm": "opus",
    "audio/ogg": "opus",
    "audio/opus": "opus",
    "audio/pcm": "pcm",
}


def _is_valid_api_key(raw: Optional[str]) -> bool:
    """Return True when an API key is non-empty and not a .env.example placeholder."""
    if not raw:
        return False
    stripped = raw.strip()
    if not stripped:
        return False
    lowered = stripped.lower()
    return not (lowered.startswith("your_") and lowered.endswith("_here"))


def _format_item_list(items: list[str], limit: int = 3) -> str:
    """Format a compact comma-separated list of item names with overflow count."""
    cleaned = [item.strip() for item in items if item and item.strip()]
    if not cleaned:
        return ""
    shown = cleaned[:limit]
    remainder = len(cleaned) - len(shown)
    joined = ", ".join(shown)
    if remainder > 0:
        return f"{joined}, and {remainder} more"
    return joined


class GradiumService:
    """Wraps Gradium STT and streaming TTS with graceful offline/deterministic fallbacks."""

    def __init__(self, api_key: Optional[str] = None, voice_id: Optional[str] = None) -> None:
        self._explicit_api_key = api_key
        self._explicit_voice_id = voice_id

    def _resolve_api_key(self) -> Optional[str]:
        candidate = self._explicit_api_key if self._explicit_api_key is not None else os.getenv("GRADIUM_API_KEY")
        if _is_valid_api_key(candidate):
            return candidate.strip()  # type: ignore[union-attr]
        return None

    def _resolve_voice_id(self) -> str:
        if self._explicit_voice_id is not None and self._explicit_voice_id.strip():
            return self._explicit_voice_id.strip()
        return os.getenv("GRADIUM_VOICE_ID", "default").strip() or "default"

    def _resolve_stt_language(self) -> str:
        return os.getenv("GRADIUM_STT_LANGUAGE", "en,de").strip() or "en,de"

    def is_configured(self) -> bool:
        """Return True when a non-placeholder Gradium API key is configured."""
        return self._resolve_api_key() is not None

    async def transcribe_audio(
        self,
        audio_bytes: bytes,
        mime_type: str = "audio/wav",
        fallback_text: Optional[str] = None,
    ) -> tuple[str, str]:
        """Transcribe voice-note audio via Gradium STT or return fallback_text when offline."""
        api_key = self._resolve_api_key()
        if api_key is not None and audio_bytes:
            input_format = _MIME_TO_INPUT_FORMAT.get(mime_type.split(";")[0].strip().lower(), "wav")
            try:
                from gradium.client import GradiumClient

                client = GradiumClient(api_key=api_key)
                setup: dict[str, Any] = {
                    "model_name": "default",
                    "input_format": input_format,
                    "json_config": {
                        "language": self._resolve_stt_language(),
                        "hints": list(_DOMAIN_STT_HINTS),
                    },
                }
                result = await client.stt(setup=setup, audio=audio_bytes)
                raw_text = result.text if hasattr(result, "text") else (
                    result.get("text", "") if isinstance(result, dict) else ""
                )
                transcript = str(raw_text).strip()
                if transcript:
                    return transcript, "gradium"
            except Exception as exc:
                log_handler.warning("Gradium STT failed; falling back to text input: %s", exc)

        if fallback_text is not None and fallback_text.strip():
            return fallback_text.strip(), "fallback"
        return "", "fallback"

    async def synthesize_briefing(self, text: str) -> tuple[Optional[str], Optional[str], str]:
        """Synthesize a spoken gap briefing via Gradium tts_stream, returning base64 audio or text-only fallback."""
        cleaned_text = text.strip()
        api_key = self._resolve_api_key()
        if not cleaned_text or api_key is None:
            return None, None, "deterministic"

        try:
            from gradium.client import GradiumClient

            client = GradiumClient(api_key=api_key)
            setup: dict[str, Any] = {
                "model_name": "default",
                "voice_id": self._resolve_voice_id(),
                "output_format": "wav",
            }
            stream = await client.tts_stream(setup=setup, text=cleaned_text)

            chunks: list[bytes] = []
            byte_iterator = stream.iter_bytes() if hasattr(stream, "iter_bytes") else stream
            async for chunk in byte_iterator:
                if chunk:
                    chunks.append(bytes(chunk))

            audio_payload = b"".join(chunks)
            if audio_payload:
                encoded = base64.b64encode(audio_payload).decode("ascii")
                return encoded, "audio/wav", "gradium"
        except Exception as exc:
            log_handler.warning("Gradium TTS synthesis failed; returning text-only briefing: %s", exc)

        return None, None, "deterministic"

    def build_gap_briefing_text(
        self,
        applied_updates: list[str],
        missing_items: list[str],
        high_flags: list[str],
    ) -> str:
        """Craft a crisp 1-3 sentence hands-free spoken summary for the field consultant."""
        sentences: list[str] = []

        updates = [item.strip() for item in applied_updates if item and item.strip()]
        if updates:
            noun = "item" if len(updates) == 1 else "items"
            sentences.append(f"Updated {len(updates)} checklist {noun}: {_format_item_list(updates, limit=3)}.")

        flags = [flag.strip() for flag in high_flags if flag and flag.strip()]
        if flags:
            prefix = "High-priority alert" if len(flags) == 1 else f"{len(flags)} high-priority alerts"
            sentences.append(f"{prefix}: {_format_item_list(flags, limit=2)}.")

        missing = [item.strip() for item in missing_items if item and item.strip()]
        if missing:
            noun = "item" if len(missing) == 1 else "items"
            sentences.append(
                f"Before leaving, still capture {len(missing)} missing {noun}: {_format_item_list(missing, limit=3)}."
            )

        if not sentences:
            return "All checked site-visit items are up to date with no open high-priority alerts."

        return " ".join(sentences)


gradium_service = GradiumService()
