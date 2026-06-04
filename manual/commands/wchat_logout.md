---
description: Logout from WeChat ClawBot and remove local WChat credentials.
argument-hint: "[--all] [--account ACCOUNT_ID]"
allowed-tools: [Bash, Read]
---

# WChat Logout

The user invoked `/wchat_logout` with: $ARGUMENTS

Run:

```bash
node "/Users/jackwang/Documents/GitHub/claude-wchat/skills/wchat/scripts/wchat.mjs" logout $ARGUMENTS
```

Report whether credentials were removed. Logout also attempts to stop the background bridge pid recorded under `~/.wchat/bridge.pid`.
