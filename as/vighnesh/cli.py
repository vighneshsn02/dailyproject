"""CLI entry point for the `vighnesh` command."""

from __future__ import annotations

import argparse
import shutil
import subprocess
import sys
import threading
import time
import webbrowser
from pathlib import Path

import httpx
import uvicorn
from rich.console import Console
from rich.panel import Panel

from vighnesh.agent import CodingAgent
from vighnesh.config import AgentConfig, DEFAULT_HOST, DEFAULT_MODEL, DEFAULT_OLLAMA_URL, DEFAULT_PORT
from vighnesh.server import create_app

console = Console()


def ensure_ollama_running(ollama_url: str) -> bool:
    """Check if Ollama is reachable; if not, attempt to start `ollama serve`."""
    try:
        with httpx.Client(timeout=2.0) as client:
            r = client.get(f"{ollama_url.rstrip('/')}/api/tags")
            if r.status_code == 200:
                return True
    except Exception:
        pass

    ollama_bin = shutil.which("ollama")
    if not ollama_bin:
        return False

    console.print("[yellow]Ollama is not running. Starting `ollama serve` in background...[/yellow]")
    creation_flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
    subprocess.Popen(
        [ollama_bin, "serve"],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        creationflags=creation_flags,
    )
    for _ in range(15):
        time.sleep(0.5)
        try:
            with httpx.Client(timeout=1.5) as client:
                r = client.get(f"{ollama_url.rstrip('/')}/api/tags")
                if r.status_code == 200:
                    return True
        except Exception:
            continue
    return False


def pick_initial_model(ollama_url: str, requested_model: str | None) -> str:
    """Use requested model, or pick an installed uncensored/llama model if available."""
    if requested_model:
        return requested_model
    try:
        with httpx.Client(timeout=2.0) as client:
            r = client.get(f"{ollama_url.rstrip('/')}/api/tags")
            if r.status_code == 200:
                models = [m["name"] for m in r.json().get("models", []) if "name" in m]
                for preferred in ("dolphin-llama3", "abliterated", "uncensored", "llama"):
                    for m in models:
                        if preferred in m.lower():
                            return m
                if models:
                    return models[0]
    except Exception:
        pass
    return DEFAULT_MODEL


def run_cli_mode(config: AgentConfig) -> None:
    """Interactive terminal mode when `vighnesh --cli` is used."""
    agent = CodingAgent(config)
    console.print(
        Panel.fit(
            f"[bold orange1]Vighnesh Local Coding Agent (CLI)[/bold orange1]\n"
            f"Model: [cyan]{config.model}[/cyan]\n"
            f"Workspace: [green]{config.workspace}[/green]\n"
            f"Type [bold]exit[/bold] or [bold]quit[/bold] to leave, [bold]/reset[/bold] to clear history.",
            border_style="orange1",
        )
    )

    def cli_approve(tool_name: str, arguments: dict) -> bool:
        console.print(f"\n[yellow]Approve {tool_name}?[/yellow] {arguments}")
        ans = console.input("[bold][y/N]: [/bold]").strip().lower()
        return ans in {"y", "yes"}

    while True:
        try:
            user_input = console.input("\n[bold orange1]You > [/bold orange1]").strip()
        except (EOFError, KeyboardInterrupt):
            console.print("\nGoodbye!")
            break
        if not user_input:
            continue
        if user_input.lower() in {"exit", "quit"}:
            break
        if user_input == "/reset":
            agent.reset()
            console.print("[dim]Session reset.[/dim]")
            continue

        console.print("[bold cyan]Vighnesh > [/bold cyan]", end="")
        for ev in agent.run_turn(user_input, approval_callback=cli_approve):
            if ev.type == "token":
                sys.stdout.write(ev.data["text"])
                sys.stdout.flush()
            elif ev.type == "tool_call":
                console.print(f"\n[blue][Tool: {ev.data['name']}][/blue] {ev.data['arguments']}")
            elif ev.type == "tool_result":
                console.print(f"[dim]{ev.data['result'][:600]}[/dim]\n")
            elif ev.type == "error":
                console.print(f"\n[red]Error: {ev.data['message']}[/red]")
        print()


def main() -> None:
    parser = argparse.ArgumentParser(
        prog="vighnesh",
        description="Vighnesh — Local AI Coding Agent for Uncensored Llama Models",
    )
    parser.add_argument("-m", "--model", help=f"Ollama model name (default: {DEFAULT_MODEL})")
    parser.add_argument("-d", "--dir", default=".", help="Workspace directory (default: current directory)")
    parser.add_argument("--host", default=DEFAULT_HOST, help=f"Web UI host (default: {DEFAULT_HOST})")
    parser.add_argument("-p", "--port", type=int, default=DEFAULT_PORT, help=f"Web UI port (default: {DEFAULT_PORT})")
    parser.add_argument("--ollama-url", default=DEFAULT_OLLAMA_URL, help="Ollama server URL")
    parser.add_argument("--no-browser", action="store_true", help="Do not auto-open the Web UI in browser")
    parser.add_argument("--cli", action="store_true", help="Run in terminal CLI mode instead of Web UI")
    parser.add_argument("--auto-approve", action="store_true", help="Auto-approve file edits and commands")
    args = parser.parse_args()

    workspace = Path(args.dir).expanduser().resolve()
    if not workspace.is_dir():
        console.print(f"[red]Error: Workspace directory does not exist: {workspace}[/red]")
        sys.exit(1)

    ollama_ok = ensure_ollama_running(args.ollama_url)
    if not ollama_ok:
        console.print(
            "[yellow]Warning: Could not reach Ollama at "
            f"{args.ollama_url}. You can start it with `ollama serve`.[/yellow]"
        )

    model = pick_initial_model(args.ollama_url, args.model)
    config = AgentConfig(
        ollama_url=args.ollama_url,
        model=model,
        workspace=workspace,
        auto_approve_writes=args.auto_approve,
        auto_approve_commands=args.auto_approve,
    )

    if args.cli:
        run_cli_mode(config)
        return

    url = f"http://{args.host}:{args.port}"
    console.print(
        Panel.fit(
            f"[bold orange1]Vighnesh Local AI Coding Agent[/bold orange1]\n"
            f"Web UI: [link={url}]{url}[/link]\n"
            f"Model: [cyan]{config.model}[/cyan]\n"
            f"Workspace: [green]{config.workspace}[/green]\n"
            f"Press [bold]Ctrl+C[/bold] to stop.",
            border_style="orange1",
        )
    )

    if not args.no_browser:
        threading.Timer(1.0, lambda: webbrowser.open(url)).start()

    app = create_app(config)
    uvicorn.run(app, host=args.host, port=args.port, log_level="warning")


if __name__ == "__main__":
    main()
