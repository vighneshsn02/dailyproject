"""FastAPI web server and SSE streaming API for Vighnesh."""

from __future__ import annotations

import json
import queue
import threading
import uuid
from pathlib import Path
from typing import Any

import httpx
from fastapi import FastAPI, HTTPException, Query
from fastapi.responses import HTMLResponse, StreamingResponse
from pydantic import BaseModel

from vighnesh.agent import CodingAgent
from vighnesh.config import AgentConfig, UNCENSORED_LLAMA_PRESETS
from vighnesh.tools import _resolve_safe_path, tool_list_dir

UI_PATH = Path(__file__).parent / "ui" / "index.html"


class ChatRequest(BaseModel):
    message: str


class SettingsRequest(BaseModel):
    model: str | None = None
    workspace: str | None = None
    auto_approve_writes: bool | None = None
    auto_approve_commands: bool | None = None
    temperature: float | None = None


class ApprovalRequest(BaseModel):
    approval_id: str
    approved: bool


class PullRequest(BaseModel):
    model: str


def create_app(config: AgentConfig | None = None) -> FastAPI:
    app = FastAPI(title="Vighnesh Local AI Coding Agent")
    cfg = config or AgentConfig()
    agent = CodingAgent(cfg)

    pending_approvals: dict[str, tuple[threading.Event, dict[str, bool]]] = {}
    cancel_flag = threading.Event()
    turn_lock = threading.Lock()

    def _fetch_ollama_models() -> tuple[bool, list[str]]:
        try:
            with httpx.Client(timeout=3.0) as client:
                r = client.get(f"{agent.config.ollama_url.rstrip('/')}/api/tags")
                if r.status_code == 200:
                    data = r.json()
                    names = [m["name"] for m in data.get("models", []) if "name" in m]
                    return True, names
        except Exception:
            pass
        return False, []

    @app.get("/", response_class=HTMLResponse)
    def index() -> HTMLResponse:
        return HTMLResponse(UI_PATH.read_text(encoding="utf-8"))

    @app.get("/api/state")
    def get_state() -> dict[str, Any]:
        online, models = _fetch_ollama_models()
        return {
            "ollama_online": online,
            "ollama_url": agent.config.ollama_url,
            "installed_models": models,
            "presets": UNCENSORED_LLAMA_PRESETS,
            "model": agent.config.model,
            "workspace": str(agent.config.workspace.resolve()),
            "auto_approve_writes": agent.config.auto_approve_writes,
            "auto_approve_commands": agent.config.auto_approve_commands,
            "temperature": agent.config.temperature,
        }

    @app.post("/api/settings")
    def update_settings(req: SettingsRequest) -> dict[str, Any]:
        updates: dict[str, Any] = {}
        if req.model is not None:
            updates["model"] = req.model.strip()
        if req.workspace is not None:
            ws = Path(req.workspace).expanduser().resolve()
            if not ws.exists() or not ws.is_dir():
                raise HTTPException(status_code=400, detail=f"Invalid workspace directory: {ws}")
            updates["workspace"] = ws
        if req.auto_approve_writes is not None:
            updates["auto_approve_writes"] = req.auto_approve_writes
        if req.auto_approve_commands is not None:
            updates["auto_approve_commands"] = req.auto_approve_commands
        if req.temperature is not None:
            updates["temperature"] = float(req.temperature)
        agent.update_config(**updates)
        return {"ok": True, "model": agent.config.model, "workspace": str(agent.config.workspace)}

    @app.get("/api/files")
    def list_files(path: str = ".", depth: int = 3) -> dict[str, Any]:
        listing = tool_list_dir(agent.config.workspace, path=path, max_depth=depth)
        return {"workspace": str(agent.config.workspace.resolve()), "listing": listing}

    @app.get("/api/file")
    def read_file_preview(path: str = Query(...)) -> dict[str, Any]:
        try:
            target = _resolve_safe_path(agent.config.workspace, path)
            if not target.is_file():
                raise HTTPException(status_code=404, detail="File not found")
            content = target.read_text(encoding="utf-8", errors="replace")
            return {"path": path, "content": content[:100_000]}
        except ValueError as exc:
            raise HTTPException(status_code=403, detail=str(exc))

    @app.post("/api/reset")
    def reset_chat() -> dict[str, bool]:
        agent.reset()
        return {"ok": True}

    @app.post("/api/stop")
    def stop_turn() -> dict[str, bool]:
        cancel_flag.set()
        for ev, res in list(pending_approvals.values()):
            res["approved"] = False
            ev.set()
        return {"ok": True}

    @app.post("/api/approve")
    def approve_tool(req: ApprovalRequest) -> dict[str, bool]:
        entry = pending_approvals.get(req.approval_id)
        if not entry:
            raise HTTPException(status_code=404, detail="Approval request not found or expired")
        ev, res = entry
        res["approved"] = req.approved
        ev.set()
        return {"ok": True}

    @app.post("/api/pull")
    def pull_model(req: PullRequest) -> StreamingResponse:
        def stream() -> Any:
            try:
                with httpx.Client(timeout=httpx.Timeout(None, connect=10.0)) as client:
                    with client.stream(
                        "POST",
                        f"{agent.config.ollama_url.rstrip('/')}/api/pull",
                        json={"name": req.model, "stream": True},
                    ) as resp:
                        for line in resp.iter_lines():
                            if line:
                                yield f"data: {line}\n\n"
            except Exception as exc:
                yield f"data: {json.dumps({'error': str(exc)})}\n\n"

        return StreamingResponse(stream(), media_type="text/event-stream")

    @app.post("/api/chat")
    def chat(req: ChatRequest) -> StreamingResponse:
        if not turn_lock.acquire(blocking=False):
            raise HTTPException(status_code=409, detail="Agent is already running a turn.")

        cancel_flag.clear()
        ev_queue: queue.Queue[dict[str, Any] | None] = queue.Queue()

        def approval_cb(tool_name: str, arguments: dict[str, Any]) -> bool:
            aid = str(uuid.uuid4())
            wait_ev = threading.Event()
            res = {"approved": False}
            pending_approvals[aid] = (wait_ev, res)
            ev_queue.put(
                {
                    "type": "approval_request",
                    "data": {"approval_id": aid, "name": tool_name, "arguments": arguments},
                }
            )
            wait_ev.wait(timeout=300)
            pending_approvals.pop(aid, None)
            return res["approved"]

        def worker() -> None:
            try:
                for event in agent.run_turn(
                    req.message,
                    approval_callback=approval_cb,
                    cancel_check=cancel_flag.is_set,
                ):
                    if event.type == "approval_required":
                        continue
                    ev_queue.put({"type": event.type, "data": event.data})
            except Exception as exc:
                ev_queue.put({"type": "error", "data": {"message": str(exc)}})
            finally:
                turn_lock.release()
                ev_queue.put(None)

        threading.Thread(target=worker, daemon=True).start()

        def event_stream() -> Any:
            while True:
                item = ev_queue.get()
                if item is None:
                    break
                yield f"data: {json.dumps(item)}\n\n"

        return StreamingResponse(event_stream(), media_type="text/event-stream")

    return app
