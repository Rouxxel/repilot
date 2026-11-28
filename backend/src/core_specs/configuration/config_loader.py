"""Configuration loader for Repilot — Reonic Site Visit Copilot."""

from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any


def read_data_from_config_json(file_path: str | Path, exit_on_error: bool = True) -> dict[str, Any] | None:
    """Read and parse the JSON configuration file."""
    resolved_path = Path(file_path)
    try:
        with resolved_path.open("r", encoding="utf-8") as file:
            return json.load(file)
    except FileNotFoundError:
        sys.stderr.write(f"ERROR: Config file not found: {resolved_path}\n")
        if exit_on_error:
            sys.exit(1)
        return None
    except json.JSONDecodeError:
        sys.stderr.write(f"ERROR: Failed to parse JSON config file: {resolved_path}\n")
        if exit_on_error:
            sys.exit(1)
        return None


CONFIG_FILE_PATH = Path(__file__).resolve().parent / "config_file.json"
config_loader: dict[str, Any] = read_data_from_config_json(CONFIG_FILE_PATH, exit_on_error=True) or {}
