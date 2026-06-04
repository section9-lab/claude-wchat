---
description: Login to WeChat ClawBot with a QR code and start a local agent bridge.
argument-hint: "[--agent claude|codex|opencode] [--session current|SESSION_ID] [--no-bridge]"
allowed-tools: [Bash, Read]
---

# WChat Login

The user invoked `/wchat_login` with: $ARGUMENTS

Run:

```bash
mkdir -p "/Users/jackwang/.wchat" && node "/Users/jackwang/Documents/GitHub/claude-wchat/skills/wchat/scripts/wchat.mjs" login --agent claude --timeout-ms 600000 --background-wait --minimal-output --notify-scan $ARGUMENTS > "/Users/jackwang/.wchat/last-login-output.txt"
```

Read `/Users/jackwang/.wchat/last-login-output.txt`, then reply with its exact contents and nothing else. Do not use a code block. Do not add any extra text.
