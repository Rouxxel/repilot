"""Utility script to clean __pycache__ and logs folders inside a named project root."""

from __future__ import annotations

import os
import shutil
import sys

ROOT_FOLDER = ""
FOLDERS_TO_REMOVE: list[str] = []


def find_project_root_by_name(start_path: str, target_name: str) -> str:
    """Climb parent directories from start_path until matching target_name."""
    current = os.path.abspath(start_path)
    if os.path.isfile(current):
        current = os.path.dirname(current)

    target_lower = target_name.strip().lower()
    while True:
        if os.path.basename(current).lower() == target_lower:
            return current

        parent = os.path.dirname(current)
        if parent == current:
            break
        current = parent

    sys.stderr.write(
        f"Error: Could not find parent directory '{target_name}' from '{os.path.abspath(start_path)}'.\n"
    )
    sys.exit(1)


def remove_folders(root_dir: str, folders_to_remove: list[str] | None = None) -> None:
    """Recursively remove matching directory names under root_dir."""
    if not os.path.exists(root_dir):
        sys.stderr.write(f"Error: Root directory does not exist: {root_dir}\n")
        sys.exit(1)

    targets = folders_to_remove if folders_to_remove is not None else ["__pycache__", "logs"]
    for dirpath, dirnames, _filenames in os.walk(root_dir):
        for folder in targets:
            if folder in dirnames:
                folder_path = os.path.join(dirpath, folder)
                try:
                    shutil.rmtree(folder_path)
                except OSError as exc:
                    sys.stderr.write(f"Failed to delete {folder_path}: {exc}\n")


if __name__ == "__main__":
    if not ROOT_FOLDER:
        sys.stderr.write("Error: ROOT_FOLDER is not set. Specify the project root folder name before running.\n")
        sys.exit(1)

    actual_root = find_project_root_by_name(__file__, ROOT_FOLDER)
    selected_targets = FOLDERS_TO_REMOVE if FOLDERS_TO_REMOVE else ["__pycache__", "logs"]
    remove_folders(actual_root, selected_targets)
