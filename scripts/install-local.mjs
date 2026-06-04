#!/usr/bin/env node
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const wchatScript = path.join(repoRoot, "skills", "wchat", "scripts", "wchat.mjs");
const claudeCommandsDir = path.join(os.homedir(), ".claude", "commands");

async function ensureDependencies() {
  const required = ["qrcode-terminal", "qrcode"];
  const missing = [];
  for (const name of required) {
    try {
      await fs.access(path.join(repoRoot, "node_modules", name));
    } catch {
      missing.push(name);
    }
  }
  if (missing.length === 0) return;

  console.log("Installing WChat dependencies...");
  const result = spawnSync("npm", ["install", "--omit=dev"], {
    cwd: repoRoot,
    stdio: "inherit",
  });
  if (result.status !== 0) {
    throw new Error("npm install --omit=dev failed");
  }
}

function commandFrontmatter(description, argumentHint) {
  return [
    "---",
    `description: ${description}`,
    `argument-hint: "${argumentHint}"`,
    "allowed-tools: [Bash, Read]",
    "---",
    "",
  ].join("\n");
}

function loginCommand() {
  return `${commandFrontmatter(
    "Login to WeChat ClawBot with a QR code and start a local agent bridge.",
    "[--agent claude|codex|opencode] [--session current|SESSION_ID] [--no-bridge]",
  )}
# WChat Login

The user invoked \`/wchat_login\` with: $ARGUMENTS

Run:

\`\`\`bash
mkdir -p ${JSON.stringify(path.join(os.homedir(), ".wchat"))} && node ${JSON.stringify(wchatScript)} login --agent claude --timeout-ms 600000 --background-wait --minimal-output --notify-scan $ARGUMENTS > ${JSON.stringify(path.join(os.homedir(), ".wchat", "last-login-output.txt"))}
\`\`\`

Read \`${path.join(os.homedir(), ".wchat", "last-login-output.txt")}\`, then reply with its exact contents and nothing else. Do not use a code block. Do not add any extra text.
`;
}

function logoutCommand() {
  return `${commandFrontmatter(
    "Logout from WeChat ClawBot and remove local WChat credentials.",
    "[--all] [--account ACCOUNT_ID]",
  )}
# WChat Logout

The user invoked \`/wchat_logout\` with: $ARGUMENTS

Run:

\`\`\`bash
node ${JSON.stringify(wchatScript)} logout $ARGUMENTS
\`\`\`

Report whether credentials were removed. Logout also attempts to stop the background bridge pid recorded under \`~/.wchat/bridge.pid\`.
`;
}

async function main() {
  await fs.access(wchatScript);
  await ensureDependencies();
  await fs.mkdir(claudeCommandsDir, { recursive: true });
  await fs.writeFile(path.join(claudeCommandsDir, "wchat_login.md"), loginCommand());
  await fs.writeFile(path.join(claudeCommandsDir, "wchat_logout.md"), logoutCommand());
  console.log(`Installed Claude slash commands:
/wchat_login  -> ${path.join(claudeCommandsDir, "wchat_login.md")}
/wchat_logout -> ${path.join(claudeCommandsDir, "wchat_logout.md")}

Restart Claude Code, then use /wchat_login or /wchat_logout directly.`);
}

main().catch((err) => {
  console.error(err.message || String(err));
  process.exitCode = 1;
});
