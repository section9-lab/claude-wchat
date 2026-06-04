# Agent Adapter Notes

The bridge treats every WeChat peer as a route:

```json
{
  "agent": "codex",
  "sessionId": "current",
  "cwd": "/workspace"
}
```

## Built-in Adapters

Claude:

- Current/last session: `claude -p --output-format text --continue <prompt>`
- Explicit session: `claude -p --output-format text --resume <session> <prompt>`

Codex:

- Current/last session: `codex exec resume --last <prompt>`
- Explicit session: `codex exec resume <session> <prompt>`

OpenCode:

- Current/last session: `opencode run --continue <prompt>`
- Explicit session: `opencode run --session <session> <prompt>`
- Optional TUI slash commands: load `scripts/opencode-tui-plugin.mjs` in OpenCode plugin config.

## Custom Adapter

Set `WCHAT_AGENT_COMMAND` to bypass built-ins. Supported template tokens are:

- `{{prompt}}`
- `{{session}}`
- `{{cwd}}`
- `{{agent}}`

The command is executed through the user's shell, so quote carefully.
