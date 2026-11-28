"""Input validation helpers for Repilot API boundaries."""

from __future__ import annotations

import re

import phonenumbers
from fastapi import HTTPException

from src.core_specs.configuration.config_loader import config_loader
from src.utils.custom_logger import log_handler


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
