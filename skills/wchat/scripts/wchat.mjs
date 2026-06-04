#!/usr/bin/env node
import crypto from "node:crypto";
import fs from "node:fs/promises";
import fssync from "node:fs";
import os from "node:os";
import path from "node:path";
import readline from "node:readline/promises";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";

const VERSION = "0.1.0";
const LOGIN_BASE_URL = "https://ilinkai.weixin.qq.com";
const DEFAULT_BOT_TYPE = "3";
const ILINK_APP_ID = "bot";
const ILINK_CLIENT_VERSION = "132099";
const BASE_INFO = {
  channel_version: `wchat-skill/${VERSION}`,
  bot_agent: `WChatSkill/${VERSION}`,
};
const DEFAULT_LONG_POLL_TIMEOUT_MS = 35_000;
const API_TIMEOUT_MS = 15_000;

const homeDir = process.env.WCHAT_HOME || path.join(os.homedir(), ".wchat");
const accountsPath = path.join(homeDir, "accounts.json");
const runtimePath = path.join(homeDir, "runtime.json");
const pidPath = path.join(homeDir, "bridge.pid");
const logPath = path.join(homeDir, "bridge.log");
const loginLogPath = path.join(homeDir, "login.log");
const loginStatusPath = path.join(homeDir, "login-status.json");
const qrPngPath = path.join(homeDir, "last-login-qr.png");
const scriptPath = fileURLToPath(import.meta.url);

function usage() {
  return [
    "wchat <command> [options]",
    "",
    "Commands:",
    "  login       Show a WeChat QR code and save ClawBot credentials",
    "  login-wait  Wait for a QR login in the background",
    "  bridge      Long-poll WeChat and route text messages to an agent",
    "  logout      Remove saved credentials",
    "  doctor      Print local setup status",
    "  selftest    Run offline parser and state tests",
    "",
    "Common options:",
    "  --agent claude|codex|opencode|custom",
    "  --session current|SESSION_ID",
    "  --cwd PATH",
    "  --account ACCOUNT_ID",
  ].join("\n");
}

function parseArgs(argv) {
  const opts = { _: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (!arg.startsWith("--")) {
      opts._.push(arg);
      continue;
    }
    const eq = arg.indexOf("=");
    if (eq !== -1) {
      opts[arg.slice(2, eq)] = arg.slice(eq + 1);
      continue;
    }
    const key = arg.slice(2);
    const next = argv[i + 1];
    if (!next || next.startsWith("--")) {
      opts[key] = true;
    } else {
      opts[key] = next;
      i += 1;
    }
  }
  return opts;
}

async function ensureHome() {
  await fs.mkdir(homeDir, { recursive: true, mode: 0o700 });
}

async function readJson(file, fallback) {
  try {
    return JSON.parse(await fs.readFile(file, "utf8"));
  } catch (err) {
    if (err && err.code === "ENOENT") return structuredClone(fallback);
    throw err;
  }
}

async function writeJson(file, data) {
  await ensureHome();
  await fs.writeFile(file, `${JSON.stringify(data, null, 2)}\n`, { mode: 0o600 });
}

async function loadAccounts() {
  return readJson(accountsPath, { activeAccountId: undefined, accounts: {} });
}

async function saveAccounts(data) {
  await writeJson(accountsPath, data);
}

async function loadRuntime() {
  return readJson(runtimePath, { peers: {}, sessions: {} });
}

async function saveRuntime(data) {
  await writeJson(runtimePath, data);
}

async function writeLoginStatus(status, message, extra = {}) {
  await writeJson(loginStatusPath, {
    status,
    message,
    updatedAt: new Date().toISOString(),
    ...extra,
  });
}

function appleScriptString(value) {
  return JSON.stringify(String(value));
}

function notifyLogin(message, opts = {}) {
  if (!opts["notify-scan"] && !opts.notify) return;
  if (process.platform !== "darwin") return;
  const child = spawn("osascript", [
    "-e",
    `display notification ${appleScriptString(message)} with title ${appleScriptString("WChat")}`,
  ], {
    detached: true,
    stdio: "ignore",
  });
  child.unref();
}

function randomWechatUin() {
  const uint32 = crypto.randomBytes(4).readUInt32BE(0);
  return Buffer.from(String(uint32), "utf8").toString("base64");
}

function commonHeaders() {
  return {
    "iLink-App-Id": ILINK_APP_ID,
    "iLink-App-ClientVersion": ILINK_CLIENT_VERSION,
  };
}

function authHeaders(token) {
  const headers = {
    "Content-Type": "application/json",
    AuthorizationType: "ilink_bot_token",
    "X-WECHAT-UIN": randomWechatUin(),
    ...commonHeaders(),
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

async function fetchText(url, init = {}, timeoutMs = API_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...init, signal: controller.signal });
    const text = await res.text();
    if (!res.ok) throw new Error(`${init.method || "GET"} ${url} failed ${res.status}: ${text}`);
    return text;
  } finally {
    clearTimeout(timer);
  }
}

async function apiPost(baseUrl, endpoint, body, token, timeoutMs = API_TIMEOUT_MS) {
  const url = new URL(endpoint, ensureSlash(baseUrl)).toString();
  const text = await fetchText(
    url,
    {
      method: "POST",
      headers: authHeaders(token),
      body: JSON.stringify(body),
    },
    timeoutMs,
  );
  return JSON.parse(text);
}

async function apiGet(baseUrl, endpoint, timeoutMs = DEFAULT_LONG_POLL_TIMEOUT_MS) {
  const url = new URL(endpoint, ensureSlash(baseUrl)).toString();
  const text = await fetchText(url, { method: "GET", headers: commonHeaders() }, timeoutMs);
  return JSON.parse(text);
}

function ensureSlash(url) {
  return url.endsWith("/") ? url : `${url}/`;
}

async function displayQr(url, opts = {}) {
  await ensureHome();
  try {
    const qrcode = await import("qrcode");
    await qrcode.default.toFile(qrPngPath, url, {
      errorCorrectionLevel: "M",
      margin: 2,
      width: 240,
    });
    if (!opts["minimal-output"]) console.log(`QR image saved: ${qrPngPath}`);
  } catch (err) {
    if (!opts["minimal-output"]) console.log(`QR image not generated: ${err.message || String(err)}`);
  }

  if (!opts["no-terminal-qr"]) {
    try {
      const mod = await import("qrcode-terminal");
      mod.default.generate(url, { small: true });
    } catch {
      if (!opts["minimal-output"]) console.log("Terminal QR not available; use the PNG path or URL below.");
    }
  }
  console.log("Scan this QR code URL with mobile WeChat:");
  console.log(url);
}

async function startLogin(botType) {
  const accounts = await loadAccounts();
  const local_token_list = Object.values(accounts.accounts)
    .map((account) => account.token)
    .filter(Boolean)
    .slice(-10)
    .reverse();
  return apiPost(
    LOGIN_BASE_URL,
    `ilink/bot/get_bot_qrcode?bot_type=${encodeURIComponent(botType)}`,
    { local_token_list },
    undefined,
  );
}

async function waitForLogin(qrcode, opts) {
  const deadline = Date.now() + Number(opts["timeout-ms"] || 480_000);
  let pollingBase = LOGIN_BASE_URL;
  let verifyCode;
  let scannedNotified = false;
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    while (Date.now() < deadline) {
      let endpoint = `ilink/bot/get_qrcode_status?qrcode=${encodeURIComponent(qrcode)}`;
      if (verifyCode) endpoint += `&verify_code=${encodeURIComponent(verifyCode)}`;
      let status;
      try {
        status = await apiGet(pollingBase, endpoint, Number(opts["status-timeout-ms"] || DEFAULT_LONG_POLL_TIMEOUT_MS));
      } catch (err) {
        if (err.name === "AbortError") {
          status = { status: "wait" };
        } else {
          console.warn(`status poll failed, retrying: ${err.message}`);
          status = { status: "wait" };
        }
      }
      switch (status.status) {
        case "wait":
          process.stdout.write(".");
          break;
        case "scaned":
          verifyCode = undefined;
          if (!scannedNotified) {
            scannedNotified = true;
            await writeLoginStatus("scanned", "Scanned. Waiting for confirmation.");
            notifyLogin("已扫码，等待手机确认", opts);
            process.stdout.write("\nScanned. Waiting for confirmation...\n");
          }
          break;
        case "need_verifycode":
          await writeLoginStatus("need_verifycode", "Enter the digits shown in WeChat.");
          verifyCode = await rl.question("Enter the digits shown in WeChat: ");
          break;
        case "verify_code_blocked":
          await writeLoginStatus("verify_code_blocked", "Too many wrong verify codes. Run login again.");
          notifyLogin("验证码错误次数过多，请重新登录", opts);
          throw new Error("Too many wrong verify codes. Run login again.");
        case "expired":
          await writeLoginStatus("expired", "QR code expired. Run login again.");
          notifyLogin("二维码已过期，请重新登录", opts);
          throw new Error("QR code expired. Run login again.");
        case "scaned_but_redirect":
          if (status.redirect_host) pollingBase = `https://${status.redirect_host}`;
          break;
        case "binded_redirect":
          await writeLoginStatus("already_connected", "This ClawBot is already connected.");
          notifyLogin("ClawBot 已经连接", opts);
          return { alreadyConnected: true, message: "This ClawBot is already connected." };
        case "confirmed":
          if (!status.ilink_bot_id) throw new Error("Login confirmed but ilink_bot_id was missing.");
          await writeLoginStatus("confirmed", "Login confirmed. Saving credentials.");
          notifyLogin("登录已确认，正在连接", opts);
          return {
            accountId: status.ilink_bot_id,
            token: status.bot_token,
            baseUrl: status.baseurl || opts["api-base-url"] || LOGIN_BASE_URL,
            userId: status.ilink_user_id,
          };
        default:
          throw new Error(`Unknown login status: ${JSON.stringify(status)}`);
      }
      await sleep(1000);
    }
  } finally {
    rl.close();
  }
  await writeLoginStatus("timeout", "Login timed out.");
  notifyLogin("登录超时，请重新扫码", opts);
  throw new Error("Login timed out.");
}

function inferAgent(raw) {
  if (raw && raw !== "auto") return raw;
  if (process.env.CLAUDECODE || process.env.CLAUDE_SESSION_ID) return "claude";
  if (process.env.CODEX_SESSION_ID || process.env.CODEX_HOME) return "codex";
  if (process.env.OPENCODE_SESSION_ID) return "opencode";
  return "codex";
}

function inferSession(agent, raw) {
  if (raw && raw !== "auto") return raw;
  const envByAgent = {
    claude: process.env.CLAUDE_SESSION_ID,
    codex: process.env.CODEX_SESSION_ID,
    opencode: process.env.OPENCODE_SESSION_ID,
  };
  return envByAgent[agent] || "current";
}

async function cmdLogin(opts) {
  await ensureHome();
  const agent = inferAgent(opts.agent || "auto");
  const sessionId = inferSession(agent, opts.session || "current");
  const cwd = path.resolve(String(opts.cwd || process.cwd()));
  const botType = String(opts["bot-type"] || DEFAULT_BOT_TYPE);

  if (!opts["minimal-output"]) console.log(`Starting WChat login for agent=${agent} session=${sessionId}`);
  const qr = await startLogin(botType);
  if (!qr.qrcode || !qr.qrcode_img_content) {
    throw new Error(`QR response missing fields: ${JSON.stringify(qr)}`);
  }
  await writeLoginStatus("qr", "QR code generated. Waiting for scan.");
  await displayQr(qr.qrcode_img_content, opts);

  if (opts["background-wait"] || opts.background) {
    const pid = await startDetachedLoginWait({
      qrcode: qr.qrcode,
      agent,
      sessionId,
      cwd,
      timeoutMs: opts["timeout-ms"] || "600000",
      statusTimeoutMs: opts["status-timeout-ms"],
      noBridge: Boolean(opts["no-bridge"]),
      notifyScan: Boolean(opts["notify-scan"] || opts.notify),
    });
    if (!opts["minimal-output"]) {
      console.log(`WCHAT_QR_IMAGE=${qrPngPath}`);
      console.log(`WCHAT_QR_URL=${qr.qrcode_img_content}`);
      console.log(`WCHAT_QR_MARKDOWN=![微信登录二维码](${qrPngPath})`);
      console.log(`WCHAT_LOGIN_WAIT_PID=${pid}`);
      console.log(`WCHAT_LOGIN_LOG=${loginLogPath}`);
      console.log("WCHAT_MESSAGE=请用微信扫码登录，扫码确认后会自动连接当前会话。");
    }
    return;
  }

  const result = await waitForLogin(qr.qrcode, opts);
  await finishLogin(result, { agent, sessionId, cwd, noBridge: Boolean(opts["no-bridge"]) });
}

async function cmdLoginWait(opts) {
  const agent = inferAgent(opts.agent || "auto");
  const sessionId = inferSession(agent, opts.session || "current");
  const cwd = path.resolve(String(opts.cwd || process.cwd()));
  if (!opts.qrcode) throw new Error("login-wait requires --qrcode");
  const result = await waitForLogin(String(opts.qrcode), opts);
  await finishLogin(result, { agent, sessionId, cwd, noBridge: Boolean(opts["no-bridge"]) });
}

async function finishLogin(result, route) {
  if (result.alreadyConnected) {
    console.log(result.message);
    return;
  }

  const accounts = await loadAccounts();
  accounts.accounts[result.accountId] = {
    accountId: result.accountId,
    token: result.token,
    baseUrl: result.baseUrl,
    userId: result.userId,
    createdAt: new Date().toISOString(),
  };
  accounts.activeAccountId = result.accountId;
  await saveAccounts(accounts);

  const runtime = await loadRuntime();
  runtime.sessions[route.sessionId] = {
    agent: route.agent,
    sessionId: route.sessionId,
    cwd: route.cwd,
    updatedAt: new Date().toISOString(),
  };
  runtime.defaultRoute = { agent: route.agent, sessionId: route.sessionId, cwd: route.cwd };
  await saveRuntime(runtime);

  console.log("");
  console.log(`WChat login complete. Saved account ${result.accountId}.`);
  await writeLoginStatus("complete", "WChat login complete.", { accountId: result.accountId });
  if (!route.noBridge) {
    const pid = await startDetachedBridge({
      agent: route.agent,
      sessionId: route.sessionId,
      cwd: route.cwd,
      accountId: result.accountId,
    });
    console.log(`Bridge started in the background (pid ${pid}).`);
    console.log(`Logs: ${logPath}`);
    await writeLoginStatus("bridge_started", "WChat login complete. Bridge started.", {
      accountId: result.accountId,
      bridgePid: pid,
    });
  } else {
    console.log("Start the bridge with:");
    console.log(`node ${scriptPath} bridge --agent ${route.agent} --session ${route.sessionId}`);
  }
}

async function cmdLogout(opts) {
  const accounts = await loadAccounts();
  if (opts.all) {
    await stopBridge();
    await saveAccounts({ activeAccountId: undefined, accounts: {} });
    console.log("Removed all WChat accounts.");
    return;
  }
  const accountId = opts.account || accounts.activeAccountId;
  if (!accountId || !accounts.accounts[accountId]) {
    console.log("No matching WChat account is saved.");
    return;
  }
  delete accounts.accounts[accountId];
  if (accounts.activeAccountId === accountId) {
    accounts.activeAccountId = Object.keys(accounts.accounts)[0];
  }
  await stopBridge(accountId);
  await saveAccounts(accounts);
  console.log(`Removed WChat account ${accountId}.`);
}

async function startDetachedBridge(route) {
  await stopBridge();
  await ensureHome();
  const out = fssync.openSync(logPath, "a");
  const args = [
    scriptPath,
    "bridge",
    "--agent",
    route.agent,
    "--session",
    route.sessionId,
    "--cwd",
    route.cwd,
    "--account",
    route.accountId,
  ];
  const child = spawn(process.execPath, args, {
    detached: true,
    stdio: ["ignore", out, out],
    cwd: route.cwd,
    env: process.env,
  });
  child.unref();
  await writeJson(pidPath, {
    pid: child.pid,
    accountId: route.accountId,
    agent: route.agent,
    sessionId: route.sessionId,
    cwd: route.cwd,
    startedAt: new Date().toISOString(),
  });
  return child.pid;
}

async function startDetachedLoginWait(opts) {
  await ensureHome();
  const out = fssync.openSync(loginLogPath, "a");
  const args = [
    scriptPath,
    "login-wait",
    "--qrcode",
    opts.qrcode,
    "--agent",
    opts.agent,
    "--session",
    opts.sessionId,
    "--cwd",
    opts.cwd,
    "--timeout-ms",
    String(opts.timeoutMs || 600000),
  ];
  if (opts.statusTimeoutMs) args.push("--status-timeout-ms", String(opts.statusTimeoutMs));
  if (opts.noBridge) args.push("--no-bridge");
  if (opts.notifyScan) args.push("--notify-scan");
  const child = spawn(process.execPath, args, {
    detached: true,
    stdio: ["ignore", out, out],
    cwd: opts.cwd,
    env: process.env,
  });
  child.unref();
  return child.pid;
}

async function stopBridge(accountId) {
  let data;
  try {
    data = JSON.parse(await fs.readFile(pidPath, "utf8"));
  } catch {
    return false;
  }
  if (accountId && data.accountId && data.accountId !== accountId) return false;
  if (data.pid) {
    try {
      process.kill(data.pid, "SIGTERM");
    } catch {}
  }
  try {
    await fs.unlink(pidPath);
  } catch {}
  return true;
}

function getActiveAccount(accounts, opts) {
  const accountId = opts.account || accounts.activeAccountId;
  if (!accountId || !accounts.accounts[accountId]) {
    throw new Error("No WChat account saved. Run /wchat_login first.");
  }
  return accounts.accounts[accountId];
}

function textFromMessage(msg) {
  for (const item of msg.item_list || []) {
    if (item.type === 1 && item.text_item?.text) return String(item.text_item.text);
    if (item.type === 3 && item.voice_item?.text) return String(item.voice_item.text);
  }
  return "";
}

function clientId() {
  return `wchat-${Date.now()}-${crypto.randomBytes(4).toString("hex")}`;
}

async function sendText(account, to, text, contextToken) {
  const max = 3500;
  const chunks = chunkText(text || "(empty response)", max);
  for (const chunk of chunks) {
    await apiPost(
      account.baseUrl,
      "ilink/bot/sendmessage",
      {
        msg: {
          from_user_id: "",
          to_user_id: to,
          client_id: clientId(),
          message_type: 2,
          message_state: 2,
          item_list: [{ type: 1, text_item: { text: chunk } }],
          context_token: contextToken || undefined,
        },
        base_info: BASE_INFO,
      },
      account.token,
    );
  }
}

function chunkText(text, max) {
  const chunks = [];
  for (let i = 0; i < text.length; i += max) chunks.push(text.slice(i, i + max));
  return chunks.length ? chunks : [""];
}

async function cmdBridge(opts) {
  const accounts = await loadAccounts();
  const account = getActiveAccount(accounts, opts);
  const agent = inferAgent(opts.agent || "auto");
  const sessionId = inferSession(agent, opts.session || "current");
  const cwd = path.resolve(String(opts.cwd || process.cwd()));
  const runtime = await loadRuntime();
  runtime.defaultRoute = { agent, sessionId, cwd };
  runtime.sessions[sessionId] = { agent, sessionId, cwd, updatedAt: new Date().toISOString() };
  await saveRuntime(runtime);

  const syncPath = path.join(homeDir, `sync-${account.accountId}.txt`);
  let syncBuf = "";
  try {
    syncBuf = await fs.readFile(syncPath, "utf8");
  } catch {}

  console.log(`WChat bridge started for account=${account.accountId} agent=${agent} session=${sessionId}`);
  while (true) {
    let resp;
    try {
      resp = await apiPost(
        account.baseUrl,
        "ilink/bot/getupdates",
        { get_updates_buf: syncBuf, base_info: BASE_INFO },
        account.token,
        Number(opts["poll-timeout-ms"] || DEFAULT_LONG_POLL_TIMEOUT_MS) + 5000,
      );
    } catch (err) {
      console.error(`getupdates failed: ${err.message}`);
      await sleep(5000);
      continue;
    }
    if (resp.ret && resp.ret !== 0) {
      console.error(`getupdates ret=${resp.ret} errcode=${resp.errcode || ""} ${resp.errmsg || ""}`);
      await sleep(5000);
      continue;
    }
    if (resp.get_updates_buf) {
      syncBuf = resp.get_updates_buf;
      await fs.writeFile(syncPath, syncBuf, { mode: 0o600 });
    }
    for (const msg of resp.msgs || []) {
      await handleInbound(account, msg, { agent, sessionId, cwd });
    }
  }
}

async function handleInbound(account, msg, fallbackRoute) {
  const peer = msg.from_user_id || "unknown";
  const contextToken = msg.context_token;
  const body = textFromMessage(msg).trim();
  if (!body) return;
  const runtime = await loadRuntime();
  const route = runtime.peers[peer] || runtime.defaultRoute || fallbackRoute;

  console.log(`inbound peer=${peer} agent=${route.agent} session=${route.sessionId} text=${body.slice(0, 80)}`);

  if (body.startsWith("/")) {
    const handled = await handleBridgeCommand(body, runtime, peer, route, account, contextToken);
    if (handled) return;
  }

  await sendText(account, peer, `Working on: ${body.slice(0, 120)}`, contextToken);
  try {
    const output = await runAgent(body, route);
    await sendText(account, peer, output || "(agent returned no output)", contextToken);
  } catch (err) {
    await sendText(account, peer, `Agent error: ${err.message}`, contextToken);
  }
}

async function handleBridgeCommand(body, runtime, peer, route, account, contextToken) {
  const [command, ...rest] = body.split(/\s+/);
  const arg = rest.join(" ").trim();
  switch (command.toLowerCase()) {
    case "/help":
      await sendText(account, peer, [
        "WChat commands:",
        "/sessions",
        "/use SESSION_ID",
        "/agent claude|codex|opencode",
        "/whoami",
      ].join("\n"), contextToken);
      return true;
    case "/sessions": {
      const lines = Object.values(runtime.sessions || {}).map((s) => `${s.sessionId} (${s.agent}, ${s.cwd})`);
      await sendText(account, peer, lines.length ? lines.join("\n") : "No known sessions yet.", contextToken);
      return true;
    }
    case "/use":
      if (!arg) {
        await sendText(account, peer, "Usage: /use SESSION_ID", contextToken);
        return true;
      }
      runtime.peers[peer] = { ...route, sessionId: arg, updatedAt: new Date().toISOString() };
      runtime.sessions[arg] = { ...runtime.peers[peer] };
      await saveRuntime(runtime);
      await sendText(account, peer, `Routing this WeChat peer to session ${arg}.`, contextToken);
      return true;
    case "/agent":
      if (!["claude", "codex", "opencode", "custom"].includes(arg)) {
        await sendText(account, peer, "Usage: /agent claude|codex|opencode|custom", contextToken);
        return true;
      }
      runtime.peers[peer] = { ...route, agent: arg, updatedAt: new Date().toISOString() };
      await saveRuntime(runtime);
      await sendText(account, peer, `Routing this WeChat peer to ${arg}.`, contextToken);
      return true;
    case "/whoami":
      await sendText(account, peer, `peer=${peer}\nagent=${route.agent}\nsession=${route.sessionId}\ncwd=${route.cwd}`, contextToken);
      return true;
    default:
      return false;
  }
}

function buildAgentCommand(prompt, route) {
  if (process.env.WCHAT_AGENT_COMMAND) {
    const command = process.env.WCHAT_AGENT_COMMAND
      .replaceAll("{{prompt}}", shellQuote(prompt))
      .replaceAll("{{session}}", shellQuote(route.sessionId || "current"))
      .replaceAll("{{cwd}}", shellQuote(route.cwd || process.cwd()))
      .replaceAll("{{agent}}", shellQuote(route.agent || "custom"));
    return { shell: true, command, args: [] };
  }

  const session = route.sessionId || "current";
  if (route.agent === "claude") {
    const args = ["-p", "--output-format", "text"];
    if (session === "current") args.push("--continue");
    else args.push("--resume", session);
    args.push(prompt);
    return { command: "claude", args };
  }
  if (route.agent === "opencode") {
    const args = ["run"];
    if (session === "current") args.push("--continue");
    else args.push("--session", session);
    args.push(prompt);
    return { command: "opencode", args };
  }
  const args = ["exec", "resume"];
  if (session === "current") args.push("--last");
  else args.push(session);
  args.push(prompt);
  return { command: "codex", args };
}

async function runAgent(prompt, route) {
  const spec = buildAgentCommand(prompt, route);
  return new Promise((resolve, reject) => {
    const child = spec.shell
      ? spawn(spec.command, { shell: true, cwd: route.cwd || process.cwd(), env: process.env })
      : spawn(spec.command, spec.args, { cwd: route.cwd || process.cwd(), env: process.env });
    let stdout = "";
    let stderr = "";
    child.stdout?.on("data", (d) => { stdout += d.toString(); });
    child.stderr?.on("data", (d) => { stderr += d.toString(); });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolve(stdout.trim());
      else reject(new Error(`${spec.command} exited ${code}: ${stderr.trim() || stdout.trim()}`));
    });
  });
}

function shellQuote(value) {
  return `'${String(value).replaceAll("'", "'\\''")}'`;
}

async function cmdDoctor() {
  const accounts = await loadAccounts();
  const runtime = await loadRuntime();
  const bins = ["claude", "codex", "opencode"].map((bin) => `${bin}: ${which(bin) || "not found"}`);
  console.log([
    `WChat ${VERSION}`,
    `home: ${homeDir}`,
    `accounts: ${Object.keys(accounts.accounts || {}).length}`,
    `activeAccountId: ${accounts.activeAccountId || "none"}`,
    `sessions: ${Object.keys(runtime.sessions || {}).length}`,
    `bridgePid: ${readBridgePid() || "none"}`,
    ...bins,
  ].join("\n"));
}

async function cmdSelftest() {
  const sample = { item_list: [{ type: 1, text_item: { text: "hello" } }] };
  if (textFromMessage(sample) !== "hello") throw new Error("textFromMessage failed");
  const codex = buildAgentCommand("hi", { agent: "codex", sessionId: "current", cwd: process.cwd() });
  if (codex.command !== "codex" || !codex.args.includes("--last")) throw new Error("codex adapter failed");
  const claude = buildAgentCommand("hi", { agent: "claude", sessionId: "abc", cwd: process.cwd() });
  if (claude.command !== "claude" || !claude.args.includes("--resume")) throw new Error("claude adapter failed");
  const open = buildAgentCommand("hi", { agent: "opencode", sessionId: "abc", cwd: process.cwd() });
  if (open.command !== "opencode" || !open.args.includes("--session")) throw new Error("opencode adapter failed");
  if (!scriptPath.endsWith("wchat.mjs")) throw new Error("scriptPath failed");
  console.log("selftest passed");
}

function readBridgePid() {
  try {
    return JSON.parse(fssync.readFileSync(pidPath, "utf8")).pid;
  } catch {
    return "";
  }
}

function which(bin) {
  const paths = String(process.env.PATH || "").split(path.delimiter);
  const exts = process.platform === "win32" ? [".exe", ".cmd", ".bat", ""] : [""];
  for (const dir of paths) {
    for (const ext of exts) {
      const p = path.join(dir, `${bin}${ext}`);
      try {
        if (fssync.existsSync(p) && fssync.statSync(p).isFile()) return p;
      } catch {}
    }
  }
  return "";
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main() {
  const [command, ...rest] = process.argv.slice(2);
  const opts = parseArgs(rest);
  try {
    switch (command) {
      case "login":
        await cmdLogin(opts);
        break;
      case "login-wait":
        await cmdLoginWait(opts);
        break;
      case "logout":
        await cmdLogout(opts);
        break;
      case "bridge":
        await cmdBridge(opts);
        break;
      case "doctor":
        await cmdDoctor(opts);
        break;
      case "selftest":
        await cmdSelftest(opts);
        break;
      case undefined:
      case "help":
      case "--help":
      case "-h":
        console.log(usage());
        break;
      default:
        throw new Error(`Unknown command: ${command}\n\n${usage()}`);
    }
  } catch (err) {
    if (command === "login" || command === "login-wait") {
      const message = err.message || String(err);
      let status = "error";
      if (message.includes("timed out")) status = "timeout";
      else if (message.includes("expired")) status = "expired";
      else if (message.includes("verify codes")) status = "verify_code_blocked";
      try {
        await writeLoginStatus(status, message);
      } catch {}
    }
    console.error(err.message || String(err));
    process.exitCode = 1;
  }
}

await main();
