"""RSA OAEP encryption and decryption helper utilities."""

from __future__ import annotations

import json
import os
from base64 import b64decode, b64encode
from typing import Any

from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding

from src.utils.custom_logger import log_handler

E_PRIVATE_KEY = os.getenv("E_PRIVATE_KEY")
E_PRIVATE_PASSWORD = os.getenv("E_PRIVATE_PASSWORD")
E_PUBLIC_KEY = os.getenv("E_PUBLIC_KEY")

if not E_PRIVATE_KEY:
    raise RuntimeError("E_PRIVATE_KEY environment variable is not set.")
if not E_PRIVATE_PASSWORD:
    raise RuntimeError("E_PRIVATE_PASSWORD environment variable is not set.")
if not E_PUBLIC_KEY:
    raise RuntimeError("E_PUBLIC_KEY environment variable is not set.")

try:
    _private_key = serialization.load_pem_private_key(
        E_PRIVATE_KEY.encode(),
        password=E_PRIVATE_PASSWORD.encode(),
    )
    log_handler.info("Private key loaded successfully.")
except Exception as exc:
    log_handler.error(f"Failed to load private key: {exc}")
    raise

try:
    _public_key = serialization.load_pem_public_key(E_PUBLIC_KEY.encode())
    log_handler.info("Public key loaded successfully.")
except Exception as exc:
    log_handler.error(f"Failed to load public key: {exc}")
    raise


def encrypt_in(message: Any) -> str:
    """Encrypt arbitrary JSON-serializable or scalar data with the RSA public key."""
    payload = json.dumps(message) if isinstance(message, (dict, list)) else str(message)
    encrypted = _public_key.encrypt(
        payload.encode(),
        padding.OAEP(
            mgf=padding.MGF1(algorithm=hashes.SHA256()),
            algorithm=hashes.SHA256(),
            label=None,
        ),
    )
    log_handler.debug("Encryption successful")
    return b64encode(encrypted).decode()


def decrypt_out(token: str, dtype: str = "str") -> Any:
    """Decrypt a Base64 RSA-OAEP payload and cast it to dtype."""
    decrypted_str = _private_key.decrypt(
        b64decode(token),
        padding.OAEP(
            mgf=padding.MGF1(algorithm=hashes.SHA256()),
            algorithm=hashes.SHA256(),
            label=None,
        ),
    ).decode()

    type_map = {
        "str": str,
        "int": int,
        "float": float,
        "bool": lambda x: x.lower() in ("true", "1"),
        "dict": json.loads,
        "list": json.loads,
    }

    if dtype not in type_map:
        log_handler.debug("Decryption unsuccessful")
        raise ValueError(f"Unsupported dtype '{dtype}'. Supported types: {list(type_map.keys())}")

    log_handler.debug("Decryption successful")
    return type_map[dtype](decrypted_str)
