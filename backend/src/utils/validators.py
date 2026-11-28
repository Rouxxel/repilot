"""Input validation helpers for Repilot API boundaries."""

from __future__ import annotations

import re
from pathlib import PurePosixPath
from typing import Optional

import phonenumbers
from fastapi import HTTPException

from src.core_specs.configuration.config_loader import config_loader
from src.utils.custom_logger import log_handler

DEFAULT_MAX_UPLOAD_BYTES = int(config_loader.get("defaults", {}).get("max_upload_bytes", 20 * 1024 * 1024))

_DANGEROUS_EXTENSIONS = frozenset(
    {
        ".bat",
        ".cmd",
        ".com",
        ".dll",
        ".exe",
        ".htm",
        ".html",
        ".jar",
        ".js",
        ".mjs",
        ".msi",
        ".php",
        ".ps1",
        ".py",
        ".rb",
        ".scr",
        ".sh",
        ".svg",
        ".vbs",
    }
)

_SAFE_EXTENSION_RE = re.compile(r"^\.[A-Za-z0-9]{1,10}$")
_CONTROL_CHARS_RE = re.compile(r"[\x00-\x1f\x7f]")
_UNSAFE_STEM_CHARS_RE = re.compile(r"[^A-Za-z0-9._-]+")
_MULTI_UNDERSCORE_RE = re.compile(r"_+")


def validate_email_format(email: str) -> None:
    """Validate an email address against configured allowed providers and TLDs."""
    if email.count("@") != 1:
        message = f"Invalid email '{email}': must contain exactly one '@'"
        log_handler.warning(message)
        raise HTTPException(status_code=400, detail=message)
    local_part, domain_part = email.rsplit("@", 1)

    if not local_part or not re.match(r"^[\w\.-]+$", local_part):
        message = f"Invalid email '{email}': local part is invalid"
        log_handler.warning(message)
        raise HTTPException(status_code=400, detail=message)

    if domain_part.count(".") != 1:
        message = f"Invalid email '{email}': domain part must contain exactly one '.'"
        log_handler.warning(message)
        raise HTTPException(status_code=400, detail=message)
    provider, tld = domain_part.rsplit(".", 1)

    if provider not in config_loader["email_validation"]["allowed_providers"]:
        message = f"Invalid email '{email}': provider '{provider}' not allowed"
        log_handler.warning(message)
        raise HTTPException(status_code=400, detail=message)
    if tld not in config_loader["email_validation"]["allowed_tlds"]:
        message = f"Invalid email '{email}': TLD '{tld}' not allowed"
        log_handler.warning(message)
        raise HTTPException(status_code=400, detail=message)

    log_handler.debug(f"Email '{email}' is valid, proceeding")


def validate_password_format(password: str) -> None:
    """Validate password complexity constraints."""
    if len(password) < 8:
        message = "Password length is too short."
        log_handler.warning(message)
        raise HTTPException(status_code=400, detail=message)

    if not re.search(r"[a-z]", password):
        message = "Password validation failed: no lowercase letter found"
        log_handler.warning(message)
        raise HTTPException(status_code=400, detail=message)

    if not re.search(r"[A-Z]", password):
        message = "Password validation failed: no uppercase letter found"
        log_handler.warning(message)
        raise HTTPException(status_code=400, detail=message)

    if not re.search(r"\d", password):
        message = "Password validation failed: no digit found"
        log_handler.warning(message)
        raise HTTPException(status_code=400, detail=message)

    if not re.search(r"[^\w\s]", password):
        message = "Password validation failed: no special symbol found"
        log_handler.warning(message)
        raise HTTPException(status_code=400, detail=message)

    log_handler.info("Password is valid")


def validate_access_token_format(token: str) -> None:
    """Validate JWT three-segment token syntax."""
    jwt_regex = r"^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$"
    if not re.fullmatch(jwt_regex, token):
        raise HTTPException(status_code=400, detail="Access token format is invalid.")


def validate_refresh_token_format(token: str) -> None:
    """Validate alphanumeric refresh token syntax."""
    if not token.isalnum() or len(token) < 10:
        raise HTTPException(status_code=400, detail="Refresh token format is invalid.")


def validate_uuid_format(uuid_str: str) -> None:
    """Validate RFC 4122 UUID format."""
    uuid_regex = r"^[a-f0-9]{8}-[a-f0-9]{4}-[1-5][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$"
    if not re.fullmatch(uuid_regex, uuid_str.lower()):
        raise HTTPException(status_code=400, detail="User ID format is invalid.")


def is_url(value: str) -> bool:
    """Return True if value starts with http:// or https://."""
    return value.startswith(("http://", "https://"))


def validate_phone_format(phone: str) -> None:
    """Validate an international phone number in E.164 format (+countrycode...)."""
    if not phone or not phone.strip():
        message = "Invalid phone number: value is empty"
        log_handler.warning(message)
        raise HTTPException(status_code=400, detail=message)

    if not phone.strip().startswith("+"):
        message = (
            f"Invalid phone number '{phone}': must be in international E.164 "
            "format with a leading '+' and country code (e.g. +4915123456789)"
        )
        log_handler.warning(message)
        raise HTTPException(status_code=400, detail=message)

    try:
        parsed = phonenumbers.parse(phone.strip(), None)
    except phonenumbers.NumberParseException as exc:
        message = f"Invalid phone number '{phone}': could not be parsed"
        log_handler.warning(message)
        raise HTTPException(status_code=400, detail=message) from exc

    if not phonenumbers.is_valid_number(parsed):
        message = f"Invalid phone number '{phone}': not a valid number for its country"
        log_handler.warning(message)
        raise HTTPException(status_code=400, detail=message)

    log_handler.debug(f"Phone '{phone}' is valid, proceeding")


def sanitize_filename(filename: str) -> str:
    """Strip directory paths, control characters, and unsafe symbols while preserving a safe extension."""
    cleaned = _CONTROL_CHARS_RE.sub("", filename or "").strip()
    if not cleaned:
        return "upload"

    # Split on both POSIX and Windows path separators so traversal segments are always removed.
    segments = [segment for segment in re.split(r"[/\\]+", cleaned) if segment]
    basename = segments[-1] if segments else ""
    basename = basename.lstrip(".")
    if not basename:
        return "upload"

    parsed = PurePosixPath(basename)
    raw_suffix = parsed.suffix.lower()
    if _SAFE_EXTENSION_RE.fullmatch(raw_suffix):
        safe_ext = raw_suffix
        raw_stem = parsed.stem
    else:
        safe_ext = ""
        raw_stem = basename

    safe_stem = _UNSAFE_STEM_CHARS_RE.sub("_", raw_stem)
    safe_stem = _MULTI_UNDERSCORE_RE.sub("_", safe_stem).strip("._-")
    if not safe_stem:
        safe_stem = "upload"
    safe_stem = safe_stem[:100]

    return f"{safe_stem}{safe_ext}"


def detect_magic_mime(data: bytes) -> Optional[str]:
    """Detect authoritative MIME type from leading magic-byte file signatures."""
    if not data:
        return None

    if data.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    if data.startswith(b"%PDF-"):
        return "application/pdf"
    if len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WAVE":
        return "audio/wav"
    if data.startswith(b"\x1a\x45\xdf\xa3"):
        return "audio/webm"
    if data.startswith(b"OggS"):
        return "audio/ogg"
    if data.startswith(b"ID3"):
        return "audio/mpeg"
    # Raw MPEG ADTS/MP3 frame sync: 11 leading 1-bits, valid MPEG version (!= 01), valid layer (!= 00).
    if len(data) >= 2 and data[0] == 0xFF and (data[1] & 0xE0) == 0xE0:
        version_bits = (data[1] >> 3) & 0x03
        layer_bits = (data[1] >> 1) & 0x03
        if version_bits != 0x01 and layer_bits != 0x00:
            return "audio/mpeg"

    return None


def validate_uploaded_file(
    filename: str,
    data: bytes,
    allowed_mimes: set[str],
    max_bytes: int = DEFAULT_MAX_UPLOAD_BYTES,
) -> tuple[str, str]:
    """Validate upload size, filename safety, and magic-byte MIME signature.

    Returns ``(safe_filename, detected_mime)`` or raises ``ValueError`` on invalid uploads.
    """
    if max_bytes <= 0:
        raise ValueError("max_bytes must be positive.")
    if not data:
        raise ValueError("Uploaded file is empty.")
    if len(data) > max_bytes:
        raise ValueError(f"Uploaded file exceeds maximum allowed size of {max_bytes} bytes.")

    safe_filename = sanitize_filename(filename)
    ext = PurePosixPath(safe_filename).suffix.lower()
    if ext in _DANGEROUS_EXTENSIONS:
        raise ValueError(f"Disallowed executable or script file extension '{ext}'.")

    detected_mime = detect_magic_mime(data)
    if detected_mime is None:
        raise ValueError("Unsupported or spoofed file content: unrecognized magic-byte signature.")

    if detected_mime not in allowed_mimes:
        raise ValueError(f"Disallowed file type '{detected_mime}'.")

    return safe_filename, detected_mime
