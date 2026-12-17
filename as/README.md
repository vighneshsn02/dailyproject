# Vighnesh — Local Uncensored Llama Coding Agent

A local AI coding agent powered by **Ollama** (supporting uncensored Llama models like `dolphin-llama3:8b`, `huihui_ai/llama3.1-abliterated:8b`, `llama2-uncensored:7b`, etc.) with a built-in **Web UI** and **CLI mode**.

## Launch

Open Command Prompt or PowerShell in any project folder and run:

```cmd
vighnesh
```

This will:
1. Automatically start `ollama serve` if Ollama isn't already running.
2. Launch the local Web UI at `http://127.0.0.1:8765` and open it in your browser.
3. Scope the coding agent to your current directory.

### Options

- `vighnesh --model dolphin-llama3:8b` — specify a model
- `vighnesh --dir D:\my-project` — open a specific workspace
- `vighnesh --cli` — run directly in the terminal instead of the Web UI
- `vighnesh --auto-approve` — auto-approve file writes and shell commands
- `vighnesh --port 9000` — use a custom port
