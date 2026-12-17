"""Configuration and uncensored Llama model presets for Vighnesh."""

from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path

DEFAULT_OLLAMA_URL = os.environ.get("VIGHNESH_OLLAMA_URL", "http://127.0.0.1:11434")
DEFAULT_MODEL = os.environ.get("VIGHNESH_MODEL", "dolphin-llama3:8b")
DEFAULT_HOST = os.environ.get("VIGHNESH_HOST", "127.0.0.1")
DEFAULT_PORT = int(os.environ.get("VIGHNESH_PORT", "8765"))

UNCENSORED_LLAMA_PRESETS = [
    {
        "name": "dolphin-llama3:8b",
        "label": "Dolphin Llama 3 (8B Uncensored)",
        "description": "Fast uncensored Llama 3 8B model great for coding & general tasks (~4.7 GB).",
    },
    {
        "name": "huihui_ai/llama3.2-abliterated:3b",
        "label": "Llama 3.2 Abliterated (3B Uncensored)",
        "description": "Lightweight uncensored Llama 3.2 for lower-RAM machines (~2.0 GB).",
    },
    {
        "name": "huihui_ai/llama3.1-abliterated:8b",
        "label": "Llama 3.1 Abliterated (8B Uncensored)",
        "description": "Uncensored Llama 3.1 8B with strong reasoning & instruction following (~4.9 GB).",
    },
    {
        "name": "llama2-uncensored:7b",
        "label": "Llama 2 Uncensored (7B)",
        "description": "Classic uncensored Llama 2 7B model (~3.8 GB).",
    },
    {
        "name": "dolphin-llama3:70b",
        "label": "Dolphin Llama 3 (70B Uncensored)",
        "description": "High-capability uncensored Llama 3 70B for heavy-duty coding (~40 GB).",
    },
]


@dataclass
class AgentConfig:
    ollama_url: str = DEFAULT_OLLAMA_URL
    model: str = DEFAULT_MODEL
    workspace: Path = field(default_factory=Path.cwd)
    auto_approve_reads: bool = True
    auto_approve_writes: bool = False
    auto_approve_commands: bool = False
    max_steps: int = 15
    temperature: float = 0.2
    num_ctx: int = 8192
