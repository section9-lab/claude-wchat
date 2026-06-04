---
name: wchat
description: Use this skill when the user wants to connect WeChat or Weixin ClawBot to Claude, Codex, OpenCode, or another local coding agent; asks for /wchat_login or /wchat_logout; wants QR-code WeChat login; wants to vibe code from WeChat; or needs to route WeChat messages to the current or a selected agent session.
---

# WChat

Use the bundled bridge script to authenticate with the WeChat iLink/ClawBot gateway and route inbound WeChat text messages to a local agent CLI.

## Commands

- Login: `node skills/wchat/scripts/wchat.mjs login [--agent claude|codex|opencode] [--session current|SESSION_ID]`
- Bridge: `node skills/wchat/scripts/wchat.mjs bridge [--agent claude|codex|opencode] [--session current|SESSION_ID]`
- Logout: `node skills/wchat/scripts/wchat.mjs logout [--all|--account ACCOUNT_ID]`
- Doctor: `node skills/wchat/scripts/wchat.mjs doctor`
- OpenCode TUI plugin: `skills/wchat/scripts/opencode-tui-plugin.mjs`

For Claude Code, install bare slash commands with `npm run install:local`.

- `/wchat_login`
- `/wchat_logout`

## Workflow

1. Run `/wchat_login` or the login command.
2. Display the QR code or fallback URL and wait for mobile WeChat scan confirmation.
3. Confirm that credentials were saved under `~/.wchat/accounts.json`.
4. Start the bridge loop with `bridge` if it is not already running.
5. In WeChat, send normal messages to the ClawBot. The bridge sends each text message to the selected local agent and returns the agent output.

## Session Routing

Default to `--session current`. The script resolves this as:

1. A host-provided session env var such as `CLAUDE_SESSION_ID`, `CODEX_SESSION_ID`, or `OPENCODE_SESSION_ID`.
2. The agent's "continue last session" mode when the CLI supports it.
3. A local peer mapping stored in `~/.wchat/runtime.json`.

Users can switch from WeChat with:

- `/sessions` to list known peer mappings.
- `/use SESSION_ID` to route future messages from that WeChat peer to a session.
- `/agent claude`, `/agent codex`, or `/agent opencode` to switch adapter.

## Custom Agent Adapter

Set `WCHAT_AGENT_COMMAND` when the built-in adapter is not enough. The command is tokenized by the shell and supports:

- `{{prompt}}`
- `{{session}}`
- `{{cwd}}`
- `{{agent}}`

Example:

```bash
WCHAT_AGENT_COMMAND='my-agent --session {{session}} --cwd {{cwd}} {{prompt}}' \
node skills/wchat/scripts/wchat.mjs bridge --agent custom
```

## References

- Read `references/openclaw-weixin-protocol.md` when changing login, long-poll, or send-message protocol code.
- Read `references/agent-adapters.md` when changing Claude, Codex, OpenCode, or custom command routing.
