"""Static domain rules and regulatory reference loader for Repilot."""

from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any


def read_data_from_data_json(file_path: str | Path, exit_on_error: bool = True) -> dict[str, Any] | None:
    """Read and parse the static domain rules JSON file."""
    resolved_path = Path(file_path)
    try:
        with resolved_path.open("r", encoding="utf-8") as file:
            return json.load(file)
    except FileNotFoundError:
        sys.stderr.write(f"ERROR: Domain rules file not found: {resolved_path}\n")
        if exit_on_error:
            sys.exit(1)
        return None
    except json.JSONDecodeError:
        sys.stderr.write(f"ERROR: Failed to parse domain rules JSON file: {resolved_path}\n")
        if exit_on_error:
            sys.exit(1)
        return None


DATA_FILE_PATH = Path(__file__).resolve().parent / "domain_rules.json"
data_loader: dict[str, Any] = read_data_from_data_json(DATA_FILE_PATH, exit_on_error=True) or {}
