# Claude WChat

Bridge WeChat ClawBot messages to local Claude, Codex, OpenCode, or another agent CLI.

This repository provides a skill/plugin package and two manually installable Claude slash commands:

- `/wchat_login`
- `/wchat_logout`

There is no `/claude-wchat` command. Avoid launching Claude with `--plugin-dir` if you want bare command names, because Claude namespaces plugin commands as `/plugin-name:command`.

## Install Dependencies

```bash
cd /Users/jackwang/Documents/GitHub/claude-wchat
npm install
```

## Manual Claude Install

Copy the two command templates yourself:

```bash
mkdir -p ~/.claude/commands
cp /Users/jackwang/Documents/GitHub/claude-wchat/manual/commands/wchat_login.md ~/.claude/commands/wchat_login.md
cp /Users/jackwang/Documents/GitHub/claude-wchat/manual/commands/wchat_logout.md ~/.claude/commands/wchat_logout.md
```

Restart Claude Code:

```bash
claude
```

Then use:

```text
/wchat_login
```

`/wchat_login` generates a WeChat login QR, starts a background login waiter, and returns quickly. The command template redirects Bash output to `~/.wchat/last-login-output.txt` so Claude Code does not fold the QR in the Bash transcript. Claude then replies with:

- the terminal QR code
- `Scan this QR code URL with mobile WeChat:`
- the WeChat QR URL

After you scan and confirm on mobile WeChat, the background waiter saves credentials under `~/.wchat/accounts.json` and starts the bridge.

Scan status is written to `~/.wchat/login-status.json`. On macOS, `/wchat_login` also sends a WChat notification when WeChat reports scanned, confirmed, expired, or blocked states.

Logout:

```text
/wchat_logout
```

## Runtime Files

- `~/.wchat/accounts.json`: saved WeChat ClawBot credentials
- `~/.wchat/runtime.json`: peer/session routing state
- `~/.wchat/last-login-qr.png`: latest generated QR image
- `~/.wchat/last-login-output.txt`: latest QR terminal output shown by `/wchat_login`
- `~/.wchat/login.log`: background login waiter log
- `~/.wchat/login-status.json`: latest login scan/confirmation status
- `~/.wchat/bridge.log`: background bridge log
- `~/.wchat/bridge.pid`: background bridge process record

## WeChat Commands

After login, send these inside WeChat to control routing:

- `/sessions`: list known local sessions
- `/use SESSION_ID`: route this WeChat peer to a session
- `/agent claude|codex|opencode|custom`: switch agent adapter
- `/whoami`: show current route

## Direct CLI

Login and wait in the foreground:

```bash
node skills/wchat/scripts/wchat.mjs login --agent claude
```

Login and return immediately while a background process waits for scan confirmation:

```bash
node skills/wchat/scripts/wchat.mjs login --agent claude --background-wait
```

Run the bridge manually:

```bash
node skills/wchat/scripts/wchat.mjs bridge --agent claude --session current
```

Run diagnostics:

```bash
npm run doctor
```

## Custom Agent

Set `WCHAT_AGENT_COMMAND` to route messages to any local command:

```bash
WCHAT_AGENT_COMMAND='my-agent --session {{session}} --cwd {{cwd}} {{prompt}}' \
node skills/wchat/scripts/wchat.mjs bridge --agent custom
```

Supported template tokens:

- `{{prompt}}`
- `{{session}}`
- `{{cwd}}`
- `{{agent}}`

## Validation

```bash
npm run selftest
python3 /Users/jackwang/.codex/skills/.system/plugin-creator/scripts/validate_plugin.py /Users/jackwang/Documents/GitHub/claude-wchat
```
