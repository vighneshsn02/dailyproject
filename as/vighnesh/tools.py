"""Workspace coding tools for the Vighnesh agent."""

from __future__ import annotations

import os
import subprocess
from pathlib import Path
from typing import Any


def _resolve_safe_path(workspace: Path, rel_or_abs: str) -> Path:
    """Resolve a path inside the workspace, preventing directory traversal outside it."""
    ws = workspace.resolve()
    target = Path(rel_or_abs)
    if not target.is_absolute():
        target = ws / target
    resolved = target.resolve()
    if resolved != ws and ws not in resolved.parents:
        raise ValueError(f"Access denied: '{rel_or_abs}' is outside workspace '{ws}'.")
    return resolved


def tool_list_dir(workspace: Path, path: str = ".", max_depth: int = 2) -> str:
    """List files and directories in the workspace."""
    root = _resolve_safe_path(workspace, path)
    if not root.exists():
        return f"Error: Path '{path}' does not exist."
    if not root.is_dir():
        return f"Error: '{path}' is not a directory."

    ignore = {".git", "node_modules", "__pycache__", ".venv", "venv", ".pytest_cache", "dist", "build"}
    lines: list[str] = []

    def _walk(current: Path, depth: int) -> None:
        if depth > max_depth or len(lines) >= 250:
            return
        try:
            entries = sorted(current.iterdir(), key=lambda p: (not p.is_dir(), p.name.lower()))
        except PermissionError:
            return
        for entry in entries:
            if entry.name in ignore:
                continue
            rel = entry.relative_to(workspace.resolve())
            prefix = "  " * depth
            if entry.is_dir():
                lines.append(f"{prefix}{rel.as_posix()}/")
                _walk(entry, depth + 1)
            else:
                size = entry.stat().st_size
                lines.append(f"{prefix}{rel.as_posix()} ({size} B)")
            if len(lines) >= 250:
                lines.append("... (truncated at 250 entries)")
                return

    _walk(root, 0)
    return "\n".join(lines) if lines else "(empty directory)"


def tool_read_file(
    workspace: Path,
    path: str,
    start_line: int = 1,
    end_line: int | None = None,
) -> str:
    """Read a text file with line numbers."""
    target = _resolve_safe_path(workspace, path)
    if not target.exists():
        return f"Error: File '{path}' not found."
    if target.is_dir():
        return f"Error: '{path}' is a directory, not a file."

    try:
        text = target.read_text(encoding="utf-8", errors="replace")
    except Exception as exc:
        return f"Error reading '{path}': {exc}"

    lines = text.splitlines()
    total = len(lines)
    start = max(1, start_line)
    end = min(total, end_line) if end_line is not None else min(total, start + 299)
    if start > total and total > 0:
        return f"Error: start_line {start} exceeds total lines ({total})."

    numbered = [f"{i}: {lines[i - 1]}" for i in range(start, end + 1)]
    header = f"File: {path} (lines {start}-{end} of {total})"
    return header + "\n" + "\n".join(numbered)


def tool_write_file(workspace: Path, path: str, content: str) -> str:
    """Create or overwrite a file in the workspace."""
    target = _resolve_safe_path(workspace, path)
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(content, encoding="utf-8")
    return f"Successfully wrote {len(content)} characters to '{path}'."


def tool_edit_file(workspace: Path, path: str, target_text: str, replacement: str) -> str:
    """Replace an exact substring in a file."""
    target = _resolve_safe_path(workspace, path)
    if not target.exists():
        return f"Error: File '{path}' not found."
    content = target.read_text(encoding="utf-8", errors="replace")
    count = content.count(target_text)
    if count == 0:
        return f"Error: target_text not found in '{path}'. Read the file first to get exact text."
    updated = content.replace(target_text, replacement)
    target.write_text(updated, encoding="utf-8")
    return f"Successfully replaced {count} occurrence(s) in '{path}'."


def tool_search_files(workspace: Path, query: str, path: str = ".") -> str:
    """Search for a text pattern across workspace files."""
    root = _resolve_safe_path(workspace, path)
    if not root.exists():
        return f"Error: Path '{path}' does not exist."
    ignore_dirs = {".git", "node_modules", "__pycache__", ".venv", "venv", "dist", "build"}
    matches: list[str] = []
    q_lower = query.lower()

    for dirpath, dirnames, filenames in os.walk(root):
        dirnames[:] = [d for d in dirnames if d not in ignore_dirs]
        for fname in filenames:
            fpath = Path(dirpath) / fname
            if fpath.stat().st_size > 512_000:
                continue
            try:
                text = fpath.read_text(encoding="utf-8", errors="ignore")
            except Exception:
                continue
            for idx, line in enumerate(text.splitlines(), start=1):
                if q_lower in line.lower():
                    rel = fpath.relative_to(workspace.resolve()).as_posix()
                    matches.append(f"{rel}:{idx}: {line.strip()[:160]}")
                    if len(matches) >= 60:
                        matches.append("... (truncated at 60 matches)")
                        return "\n".join(matches)
    return "\n".join(matches) if matches else f"No matches found for '{query}'."


def tool_run_command(workspace: Path, command: str, timeout: int = 60) -> str:
    """Execute a shell command inside the workspace."""
    try:
        proc = subprocess.run(
            command,
            cwd=str(workspace.resolve()),
            shell=True,
            capture_output=True,
            text=True,
            timeout=timeout,
            encoding="utf-8",
            errors="replace",
        )
        out = []
        out.append(f"Exit code: {proc.returncode}")
        if proc.stdout.strip():
            out.append(f"STDOUT:\n{proc.stdout.strip()[:6000]}")
        if proc.stderr.strip():
            out.append(f"STDERR:\n{proc.stderr.strip()[:3000]}")
        return "\n".join(out)
    except subprocess.TimeoutExpired:
        return f"Error: Command timed out after {timeout}s."
    except Exception as exc:
        return f"Error executing command: {exc}"


TOOL_REGISTRY: dict[str, dict[str, Any]] = {
    "list_dir": {
        "fn": tool_list_dir,
        "mutating": False,
        "description": "List files and folders in the workspace. Args: path (str, default '.'), max_depth (int, default 2).",
    },
    "read_file": {
        "fn": tool_read_file,
        "mutating": False,
        "description": "Read a file with line numbers. Args: path (str), start_line (int, default 1), end_line (int, optional).",
    },
    "search_files": {
        "fn": tool_search_files,
        "mutating": False,
        "description": "Search for a text string across files. Args: query (str), path (str, default '.').",
    },
    "write_file": {
        "fn": tool_write_file,
        "mutating": True,
        "description": "Create or overwrite a file. Args: path (str), content (str).",
    },
    "edit_file": {
        "fn": tool_edit_file,
        "mutating": True,
        "description": "Replace exact text in a file. Args: path (str), target_text (str), replacement (str).",
    },
    "run_command": {
        "fn": tool_run_command,
        "mutating": True,
        "description": "Run a shell command in the workspace. Args: command (str), timeout (int, default 60).",
    },
}


def execute_tool(workspace: Path, name: str, arguments: dict[str, Any]) -> str:
    """Dispatch a tool call by name."""
    entry = TOOL_REGISTRY.get(name)
    if not entry:
        return f"Error: Unknown tool '{name}'. Available tools: {', '.join(TOOL_REGISTRY.keys())}"
    fn = entry["fn"]
    try:
        return str(fn(workspace=workspace, **arguments))
    except TypeError as exc:
        return f"Error: Invalid arguments for tool '{name}': {exc}"
    except Exception as exc:
        return f"Error running tool '{name}': {exc}"
