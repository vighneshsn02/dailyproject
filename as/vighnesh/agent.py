"""Core coding agent loop for Vighnesh using local Ollama models."""

from __future__ import annotations

import json
import re
from dataclasses import dataclass, field
from typing import Any, Callable, Generator

import httpx

from vighnesh.config import AgentConfig
from vighnesh.tools import TOOL_REGISTRY, execute_tool

SYSTEM_PROMPT_TEMPLATE = """You are Vighnesh, an uncensored, direct, highly capable local AI coding agent running on the user's machine.
You have full access to the workspace at: {workspace}

You can inspect, create, edit, and run code using tools.
To call a tool, output a <tool_call> block containing valid JSON with "name" and "arguments":

<tool_call>
{{"name": "list_dir", "arguments": {{"path": ".", "max_depth": 2}}}}
</tool_call>

Available tools:
{tool_descriptions}

Rules:
1. Always read or list files before modifying existing code so you know exact contents.
2. You may emit one or more <tool_call> blocks in a response, then wait for <tool_result> before continuing.
3. Keep tool arguments strictly valid JSON. Escape newlines in file contents properly.
4. When you are done with the task or answering a question that needs no tools, respond directly in clear markdown without <tool_call> blocks.
"""

TOOL_CALL_RE = re.compile(r"<tool_call>\s*(\{.*?\})\s*</tool_call>", re.DOTALL)


def build_system_prompt(config: AgentConfig) -> str:
    descriptions = "\n".join(
        f"- {name}: {meta['description']}" for name, meta in TOOL_REGISTRY.items()
    )
    return SYSTEM_PROMPT_TEMPLATE.format(
        workspace=str(config.workspace.resolve()),
        tool_descriptions=descriptions,
    )


def parse_tool_calls(text: str) -> list[dict[str, Any]]:
    """Extract tool calls from <tool_call>...</tool_call> blocks."""
    calls: list[dict[str, Any]] = []
    for match in TOOL_CALL_RE.finditer(text):
        raw = match.group(1).strip()
        try:
            parsed = json.loads(raw)
            if isinstance(parsed, dict) and "name" in parsed:
                calls.append(
                    {
                        "name": str(parsed["name"]),
                        "arguments": parsed.get("arguments") or {},
                    }
                )
        except json.JSONDecodeError:
            continue
    return calls


@dataclass
class AgentEvent:
    type: str  # token | tool_call | approval_required | tool_result | status | done | error
    data: dict[str, Any] = field(default_factory=dict)


class CodingAgent:
    """Stateful coding agent session backed by Ollama /api/chat."""

    def __init__(self, config: AgentConfig) -> None:
        self.config = config
        self.messages: list[dict[str, Any]] = [
            {"role": "system", "content": build_system_prompt(config)}
        ]

    def reset(self) -> None:
        self.messages = [
            {"role": "system", "content": build_system_prompt(self.config)}
        ]

    def update_config(self, **kwargs: Any) -> None:
        for k, v in kwargs.items():
            if hasattr(self.config, k) and v is not None:
                setattr(self.config, k, v)
        self.messages[0] = {"role": "system", "content": build_system_prompt(self.config)}

    def run_turn(
        self,
        user_message: str,
        approval_callback: Callable[[str, dict[str, Any]], bool] | None = None,
        cancel_check: Callable[[], bool] | None = None,
    ) -> Generator[AgentEvent, None, None]:
        """Run a user prompt through the multi-step coding agent loop."""
        self.messages.append({"role": "user", "content": user_message})

        for step in range(1, self.config.max_steps + 1):
            if cancel_check and cancel_check():
                yield AgentEvent("status", {"message": "Stopped by user."})
                break

            yield AgentEvent("status", {"message": f"Thinking (step {step})...", "step": step})

            assistant_text = ""
            native_tool_calls: list[dict[str, Any]] = []

            try:
                with httpx.Client(timeout=httpx.Timeout(300.0, connect=10.0)) as client:
                    payload = {
                        "model": self.config.model,
                        "messages": self.messages,
                        "stream": True,
                        "options": {
                            "temperature": self.config.temperature,
                            "num_ctx": self.config.num_ctx,
                        },
                    }
                    with client.stream(
                        "POST",
                        f"{self.config.ollama_url.rstrip('/')}/api/chat",
                        json=payload,
                    ) as resp:
                        if resp.status_code != 200:
                            body = resp.read().decode("utf-8", errors="replace")
                            yield AgentEvent(
                                "error",
                                {"message": f"Ollama error ({resp.status_code}): {body}"},
                            )
                            return

                        for line in resp.iter_lines():
                            if cancel_check and cancel_check():
                                break
                            if not line:
                                continue
                            chunk = json.loads(line)
                            msg = chunk.get("message") or {}
                            token = msg.get("content", "")
                            if token:
                                assistant_text += token
                                yield AgentEvent("token", {"text": token, "step": step})
                            if msg.get("tool_calls"):
                                for tc in msg["tool_calls"]:
                                    fn = tc.get("function") or {}
                                    native_tool_calls.append(
                                        {
                                            "name": fn.get("name", ""),
                                            "arguments": fn.get("arguments") or {},
                                        }
                                    )
                            if chunk.get("done"):
                                break
            except httpx.ConnectError:
                yield AgentEvent(
                    "error",
                    {
                        "message": (
                            f"Cannot connect to Ollama at {self.config.ollama_url}. "
                            "Make sure Ollama is running (`ollama serve`)."
                        )
                    },
                )
                return
            except Exception as exc:
                yield AgentEvent("error", {"message": f"Agent error: {exc}"})
                return

            self.messages.append({"role": "assistant", "content": assistant_text})

            calls = parse_tool_calls(assistant_text)
            if not calls and native_tool_calls:
                calls = native_tool_calls

            if not calls:
                yield AgentEvent("done", {"step": step})
                return

            tool_results_text: list[str] = []
            for call in calls:
                t_name = call["name"]
                t_args = call["arguments"]
                yield AgentEvent("tool_call", {"name": t_name, "arguments": t_args, "step": step})

                meta = TOOL_REGISTRY.get(t_name, {})
                is_mutating = bool(meta.get("mutating", False))
                needs_approval = False
                if is_mutating:
                    if t_name == "run_command" and not self.config.auto_approve_commands:
                        needs_approval = True
                    elif t_name in {"write_file", "edit_file"} and not self.config.auto_approve_writes:
                        needs_approval = True

                approved = True
                if needs_approval and approval_callback is not None:
                    yield AgentEvent(
                        "approval_required",
                        {"name": t_name, "arguments": t_args, "step": step},
                    )
                    approved = approval_callback(t_name, t_args)

                if not approved:
                    result = f"Tool '{t_name}' was rejected by the user."
                else:
                    result = execute_tool(self.config.workspace, t_name, t_args)

                yield AgentEvent(
                    "tool_result",
                    {"name": t_name, "result": result, "approved": approved, "step": step},
                )
                tool_results_text.append(
                    f"<tool_result name=\"{t_name}\">\n{result}\n</tool_result>"
                )

            self.messages.append(
                {
                    "role": "user",
                    "content": "\n\n".join(tool_results_text),
                }
            )

        yield AgentEvent(
            "done",
            {"step": self.config.max_steps, "message": "Reached max agent steps."},
        )
