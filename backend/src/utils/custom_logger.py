"""Structured file and console logger for Repilot — Reonic Site Visit Copilot."""

from __future__ import annotations

import datetime
import logging
import os
import sys
from pathlib import Path

from src.core_specs.configuration.config_loader import config_loader

BACKEND_ROOT = Path(__file__).resolve().parents[2]

LOG_LEVELS = {
    "critical": logging.CRITICAL,
    "error": logging.ERROR,
    "warning": logging.WARNING,
    "info": logging.INFO,
    "debug": logging.DEBUG,
    "notset": logging.NOTSET,
}

LOG_FILE_NAME = config_loader["logging"]["log_file_name"]
LOG_LEVEL_STR = os.getenv("LOG_LEVEL", config_loader["logging"]["logging_level"])
LOG_DIRECTORY = BACKEND_ROOT / config_loader["logging"]["dir_name"]

log_level = LOG_LEVELS.get(LOG_LEVEL_STR.lower(), logging.INFO)

log_handler = logging.getLogger(LOG_FILE_NAME)
log_handler.setLevel(log_level)

log_format = logging.Formatter(
    fmt="%(asctime)s %(msecs)03dZ | %(levelname)s | %(message)s",
    datefmt="%Y-%m-%d %H:%M:%S",
)

file_handler: logging.FileHandler | None = None
log_file: Path | None = None

try:
    LOG_DIRECTORY.mkdir(parents=True, exist_ok=True)
    timestamp = datetime.datetime.now(datetime.UTC).strftime("%Y-%m-%dT%H-%M-%S")
    log_file = LOG_DIRECTORY / f"{LOG_FILE_NAME}_{timestamp}.log"
    file_handler = logging.FileHandler(log_file, encoding="utf-8")
    file_handler.setFormatter(log_format)
except OSError as exc:
    sys.stderr.write(f"ERROR: Failed to create log file at '{log_file}': {exc}\n")
    sys.stderr.write("Continuing with console-only logging.\n")
    file_handler = None

console_handler = logging.StreamHandler(sys.stdout)
console_handler.setFormatter(log_format)

if not log_handler.hasHandlers():
    if file_handler is not None:
        log_handler.addHandler(file_handler)
    log_handler.addHandler(console_handler)


def shutdown_logger() -> None:
    """Flush and close all handlers attached to log_handler."""
    for handler in log_handler.handlers[:]:
        try:
            handler.flush()
            handler.close()
            log_handler.removeHandler(handler)
        except Exception as exc:
            sys.stderr.write(f"Error closing log handler: {exc}\n")
