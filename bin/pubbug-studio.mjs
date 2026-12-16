#!/usr/bin/env node
import { createServer } from "node:http";
import { spawn, execFile } from "node:child_process";
import { randomBytes, randomInt } from "node:crypto";
import { existsSync, readdirSync } from "node:fs";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const host = "127.0.0.1:3976";
const site = process.argv.includes("--dev")
  ? "http://127.0.0.1:3974"
  : "https://pubbug.org";
const token = randomBytes(32).toString("hex");
let pairCode = String(randomInt(100000, 1000000));
let failedPairAttempts = 0;
const activeSessions = new Set();
const MAX_CONCURRENT = 4;
const MODEL_RE = /^[a-zA-Z0-9._:/-]{1,96}$/;
const ANSI_RE = new RegExp(String.fromCharCode(27) + "\\[[0-?]*[ -/]*[@-~]", "g");

const ENV_ALLOWLIST = [
  "PATH",
  "HOME",
  "USER",
  "LANG",
  "LC_ALL",
  "TMPDIR",
  "TEMP",
  "TMP",
  "COMSPEC",
  "PATHEXT",
  "SystemRoot",
  "LOCALAPPDATA",
  "APPDATA",
  "USERPROFILE",
  "XDG_CONFIG_HOME",
  "XDG_DATA_HOME",
  "XDG_CACHE_HOME",
  "CODEX_HOME",
  "CLAUDE_CONFIG_DIR",
  "GEMINI_CLI_HOME",
  "OPENCODE_CONFIG_DIR",
  "OPENAI_API_KEY",
  "OPENAI_BASE_URL",
  "ANTHROPIC_API_KEY",
  "ANTHROPIC_BASE_URL",
  "CLAUDE_CODE_USE_BEDROCK",
  "CLAUDE_CODE_USE_VERTEX",
  "AWS_PROFILE",
  "AWS_REGION",
  "GOOGLE_CLOUD_PROJECT",
  "GEMINI_API_KEY",
  "GOOGLE_API_KEY",
  "OPENROUTER_API_KEY",
  "HTTP_PROXY",
  "HTTPS_PROXY",
  "NO_PROXY",
  "http_proxy",
  "https_proxy",
  "no_proxy",
  "SSL_CERT_FILE",
  "NODE_EXTRA_CA_CERTS",
];

function buildEnv() {
  const out = Object.fromEntries(
    ENV_ALLOWLIST.filter((k) => process.env[k]).map((k) => [k, process.env[k]]),
  );
  const sep = process.platform === "win32" ? ";" : ":";
  const parts = (out.PATH || "").split(sep).filter(Boolean);
  const hasDir = (dir) =>
    process.platform === "win32"
      ? parts.some((p) => p.toLowerCase() === dir.toLowerCase())
      : parts.includes(dir);
  const addDir = (dir) => {
    if (dir && !hasDir(dir) && existsSync(dir)) parts.push(dir);
  };

  if (process.platform === "win32") {
    if (out.LOCALAPPDATA) {
      addDir(join(out.LOCALAPPDATA, "agy", "bin"));
      addDir(join(out.LOCALAPPDATA, "Programs", "claude-code"));
    }
    if (out.APPDATA) addDir(join(out.APPDATA, "npm"));
    if (out.USERPROFILE) {
      addDir(join(out.USERPROFILE, ".local", "bin"));
      addDir(join(out.USERPROFILE, ".opencode", "bin"));
      addDir(join(out.USERPROFILE, ".bun", "bin"));
      addDir(join(out.USERPROFILE, ".volta", "bin"));
    }
  } else {
    const home = out.HOME || homedir();
    const candidates = [
      join(home, ".local", "bin"),
      join(home, ".npm-global", "bin"),
      join(home, ".opencode", "bin"),
      join(home, ".claude", "local"),
      join(home, ".volta", "bin"),
      join(home, ".bun", "bin"),
      join(home, ".asdf", "shims"),
      join(home, ".mise", "shims"),
      join(home, ".local", "share", "mise", "shims"),
      join(home, ".fnm", "current", "bin"),
      join(home, "Library", "pnpm"),
      join(home, ".local", "share", "pnpm"),
      "/opt/homebrew/bin",
      "/usr/local/bin",
      "/usr/bin",
      "/bin",
    ];
    for (const dir of candidates) addDir(dir);
    const nvmDir = join(home, ".nvm", "versions", "node");
    if (existsSync(nvmDir)) {
      try {
        const versions = readdirSync(nvmDir).toSorted().toReversed();
        for (const v of versions.slice(0, 3)) addDir(join(nvmDir, v, "bin"));
      } catch {}
    }
  }
  out.PATH = parts.join(sep);
  return out;
}

const env = buildEnv();

const AGY_LOCKDOWN_SETTINGS = JSON.stringify({
  agentMode: "",
  toolPermission: "strict",
  permissions: {
    deny: [
      "command(*)",
      "write_file(*)",
      "read_file(*)",
      "read_url(*)",
      "execute_url(*)",
      "download_url(*)",
      "mcp(*)",
    ],
  },
});

const AGY_AUDITOR_AGENT = `---
name: pubbug-auditor
description: Isolated tool-free scientific auditor for PubBug Companion.
mainAgent: true
subagent: false
tools: []
inheritMcp: false
inheritCustomizations: false
---

You are a scientific reviewer. Work only from the enclosed data in the user message. Never call tools or access external resources.
`;

function buildFlags(provider, model) {
  const validModel =
    typeof model === "string" && MODEL_RE.test(model.trim())
      ? model.trim()
      : "";
  if (provider === "codex") {
    const args = [
      "exec",
      "--ignore-user-config",
      "--ephemeral",
      "--skip-git-repo-check",
      "--sandbox",
      "read-only",
      "--json",
      "--disable",
      "shell_tool",
      "--disable",
      "apps",
      "--disable",
      "plugins",
      "--disable",
      "hooks",
      "--disable",
      "multi_agent",
      "-c",
      'web_search="disabled"',
    ];
    if (validModel) args.push("-m", validModel);
    args.push("-");
    return args;
  }
  if (provider === "agy") {
    const args = [
      "--agent",
      "pubbug-auditor",
      "--input-format",
      "stream-json",
      "--output-format",
      "stream-json",
      "--disable-slash-commands",
      "--sandbox",
      "--print-timeout",
      "5m",
      "--settings",
      AGY_LOCKDOWN_SETTINGS,
    ];
    if (validModel) args.push("--model", validModel);
    return args;
  }
  if (provider === "gemini") {
    const args = ["-o", "stream-json", "--approval-mode", "default"];
    if (validModel) args.push("-m", validModel);
    return args;
  }
  if (provider === "opencode") {
    const args = ["run", "--format", "json"];
    if (validModel) args.push("--model", validModel);
    return args;
  }
  const args = [
    "-p",
    "--safe-mode",
    "--restricted",
    "--strict-mcp-config",
    "--tools",
    "",
    "--no-session-persistence",
    "--verbose",
    "--output-format",
    "stream-json",
    "--include-partial-messages",
  ];
  if (validModel) args.push("--model", validModel);
  return args;
}

const PROVIDERS = ["codex", "claude", "agy", "gemini", "opencode"];
const providersList = new Set(PROVIDERS);

function cleanDetail(raw) {
  return String(raw || "")
    .replace(ANSI_RE, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 220);
}

async function inspectProvider(provider) {
  const home = env.HOME || env.USERPROFILE || homedir();
  const opts = { env, timeout: 12000, windowsHide: true };

  if (provider === "codex") {
    try {
      const { stdout, stderr } = await execFileAsync("codex", ["login", "status"], opts);
      const text = cleanDetail(stdout + " " + stderr);
      if (/logged in/i.test(text)) {
        return {
          ready: true,
          installed: true,
          authMethod: /api key/i.test(text) ? "api-key" : "chatgpt",
          detail: text,
        };
      }
      if (env.OPENAI_API_KEY) {
        return { ready: true, installed: true, authMethod: "env-api-key", detail: "Using OPENAI_API_KEY" };
      }
      return {
        ready: false,
        installed: true,
        detail: text || "Not signed in. Run `codex login` or set OPENAI_API_KEY.",
      };
    } catch (e) {
      if (e?.code === "ENOENT") {
        return { ready: false, installed: false, detail: "codex CLI not found on PATH." };
      }
      if (env.OPENAI_API_KEY) {
        return { ready: true, installed: true, authMethod: "env-api-key", detail: "Using OPENAI_API_KEY" };
      }
      return {
        ready: false,
        installed: true,
        detail: cleanDetail(e?.stderr || e?.stdout || "Run `codex login` or set OPENAI_API_KEY."),
      };
    }
  }

  if (provider === "claude") {
    try {
      const { stdout } = await execFileAsync("claude", ["auth", "status", "--json"], opts);
      const auth = JSON.parse(stdout);
      if (auth.loggedIn) {
        return {
          ready: true,
          installed: true,
          authMethod: String(auth.authMethod || "authenticated"),
          detail: `Signed in (${auth.authMethod || "claude"})`,
        };
      }
      if (env.ANTHROPIC_API_KEY || env.CLAUDE_CODE_USE_BEDROCK || env.CLAUDE_CODE_USE_VERTEX) {
        return { ready: true, installed: true, authMethod: "env", detail: "Using environment credentials" };
      }
      return {
        ready: false,
        installed: true,
        detail: "Not signed in. Run `claude auth login` or set ANTHROPIC_API_KEY.",
      };
    } catch (e) {
      if (e?.code === "ENOENT") {
        return { ready: false, installed: false, detail: "claude CLI not found on PATH." };
      }
      if (env.ANTHROPIC_API_KEY || env.CLAUDE_CODE_USE_BEDROCK || env.CLAUDE_CODE_USE_VERTEX) {
        return { ready: true, installed: true, authMethod: "env", detail: "Using environment credentials" };
      }
      return {
        ready: false,
        installed: true,
        detail: cleanDetail(e?.stderr || e?.stdout || "Run `claude auth login` or set ANTHROPIC_API_KEY."),
      };
    }
  }

  if (provider === "agy") {
    try {
      const { stdout, stderr } = await execFileAsync("agy", ["login", "--status"], opts);
      const text = cleanDetail(stdout + " " + stderr);
      if (/not signed in|not logged in|logged out/i.test(text)) {
        return { ready: false, installed: true, detail: text || "Run `agy login`." };
      }
      return { ready: true, installed: true, authMethod: "oauth", detail: text || "Signed in" };
    } catch (e) {
      if (e?.code === "ENOENT") {
        return { ready: false, installed: false, detail: "agy CLI not found on PATH." };
      }
      return {
        ready: false,
        installed: true,
        detail: cleanDetail(e?.stderr || e?.stdout || "Run `agy login`."),
      };
    }
  }

  if (provider === "gemini") {
    try {
      const { stdout } = await execFileAsync("gemini", ["--version"], opts);
      const geminiDir = env.GEMINI_CLI_HOME || join(home, ".gemini");
      const hasOAuth =
        existsSync(join(geminiDir, "oauth_creds.json")) ||
        existsSync(join(geminiDir, "google_accounts.json"));
      if (env.GEMINI_API_KEY || env.GOOGLE_API_KEY || hasOAuth) {
        return {
          ready: true,
          installed: true,
          authMethod: env.GEMINI_API_KEY || env.GOOGLE_API_KEY ? "api-key" : "oauth",
          detail: `Gemini CLI ${cleanDetail(stdout)}`,
        };
      }
      return {
        ready: false,
        installed: true,
        detail: "Installed, but not signed in. Run `gemini` once to sign in or set GEMINI_API_KEY.",
      };
    } catch (e) {
      if (e?.code === "ENOENT") {
        return { ready: false, installed: false, detail: "gemini CLI not found on PATH." };
      }
      return { ready: false, installed: true, detail: cleanDetail(e?.stderr || "Gemini CLI check failed.") };
    }
  }

  if (provider === "opencode") {
    try {
      const { stdout } = await execFileAsync("opencode", ["--version"], opts);
      const xdgData = env.XDG_DATA_HOME || join(home, ".local", "share");
      const hasAuth =
        existsSync(join(xdgData, "opencode", "auth.json")) ||
        Boolean(env.OPENAI_API_KEY || env.ANTHROPIC_API_KEY || env.OPENROUTER_API_KEY || env.GEMINI_API_KEY);
      if (hasAuth) {
        return {
          ready: true,
          installed: true,
          authMethod: "configured",
          detail: cleanDetail(stdout) || "OpenCode ready",
        };
      }
      return {
        ready: false,
        installed: true,
        detail: "Installed, but no provider credentials found. Run `opencode auth login`.",
      };
    } catch (e) {
      if (e?.code === "ENOENT") {
        return { ready: false, installed: false, detail: "opencode CLI not found on PATH." };
      }
      return { ready: false, installed: true, detail: cleanDetail(e?.stderr || "OpenCode check failed.") };
    }
  }

  return { ready: false, installed: false, detail: "Unsupported provider." };
}

async function collectStatus() {
  const entries = await Promise.all(
    PROVIDERS.map(async (p) => [p, await inspectProvider(p)]),
  );
  const diagnostics = Object.fromEntries(entries);
  return {
    codex: diagnostics.codex.ready,
    claude: diagnostics.claude.ready,
    agy: diagnostics.agy.ready,
    gemini: diagnostics.gemini.ready,
    opencode: diagnostics.opencode.ready,
    diagnostics,
    version: 3,
    capabilities: {
      parallel: true,
      streaming: true,
      models: true,
      directHttp: true,
      maxConcurrent: MAX_CONCURRENT,
    },
  };
}

function buildPage() {
  return `<!doctype html><meta charset="utf-8"><title>Connect PubBug</title>
<style>body{font:15px/1.55 system-ui,-apple-system,sans-serif;color:#141413;background:#f6f5f1;margin:28px;max-width:460px}h2{margin:0 0 10px;letter-spacing:-0.02em}p{color:#57564f}button{font:inherit;font-weight:600;background:#2f5cf0;color:white;padding:10px 16px;border:0;border-radius:8px;cursor:pointer}button:disabled{opacity:.6;cursor:default}#hint{margin-top:10px;font-size:13px;color:#13684b}#code{margin-top:14px;padding:10px 12px;border-radius:8px;background:#eceae3;font:600 14px/1.4 ui-monospace,Menlo,monospace;color:#141413}</style>
<h2>PubBug · Local agents</h2>
<p id="status">Allow this ${site} tab to run audits using your local signed-in agent CLIs. Runs use your provider allowance. Only use papers you can share.</p>
<button id="allow">Connect this tab</button>
<div id="hint"></div>
<div id="code">Pairing code: ${pairCode}</div>
<script>
const originName = "${site}", openerTab = window.opener;
const label = document.querySelector("#status"), button = document.querySelector("button"), hintEl = document.querySelector("#hint");
let connected = false;
const active = new Map();
function tell(message){if(openerTab)openerTab.postMessage(message, originName)}
async function call(path, body, signal) {
  const response = await fetch(path,{method:"POST",headers:{"X-PubBug":"${token}","Content-Type":"application/json"},body:JSON.stringify(body),signal});
  if(!response.ok) throw Error("Local agent unavailable. Reconnect and try again.");
  return response;
}
if(!openerTab){label.textContent="Open Audit Studio on PubBug and enter the pairing code below, or click Connect agents.";button.hidden=true}
button.onclick=async()=>{
  button.disabled=true;
  label.textContent="Checking local agents…";
  try{
    const issued=await (await call("/issue-session",{})).json();
    const providers={codex:Boolean(issued.codex),claude:Boolean(issued.claude),agy:Boolean(issued.agy),gemini:Boolean(issued.gemini),opencode:Boolean(issued.opencode)};
    const activeNames=[providers.codex?"Codex":"",providers.claude?"Claude Code":"",providers.gemini?"Gemini CLI":"",providers.opencode?"OpenCode":"",providers.agy?"Antigravity":""].filter(Boolean).join(" + ") || "none signed in";
    connected=true;
    tell({kind:"connected",providers,diagnostics:issued.diagnostics,sessionToken:issued.sessionToken,transport:"http",version:issued.version||3,capabilities:issued.capabilities});
    label.textContent="Connected ("+activeNames+"). You can close this window — Studio connects directly now.";
    hintEl.textContent="Returning to PubBug…";
    openerTab.focus();
    setTimeout(()=>{try{window.close()}catch{}},500);
  }catch{label.textContent="Could not connect. Close this window and reconnect.";button.disabled=false;}
};
addEventListener("message",async event=>{
  if(!connected || event.origin!==originName || event.source!==openerTab) return;
  const {kind,id}=event.data;
  if(kind==="stop"){
    if(id && active.has(id)){active.get(id).abort();return}
    for(const ctrl of active.values())ctrl.abort();
    return;
  }
  if(kind!=="run" || !id || active.has(id))return;
  const ctrl=new AbortController();
  active.set(id,ctrl);
  try{
    const response=await call("/run",event.data,ctrl.signal);
    const reader=response.body.pipeThrough(new TextDecoderStream()).getReader();
    let buffer="";
    while(true){
      const {done,value}=await reader.read();
      if(done)break;
      buffer+=value;
      const lines=buffer.split("\\n");
      buffer=lines.pop();
      for(const line of lines){
        if(line.trim()) tell({...JSON.parse(line),id});
      }
    }
  }catch{tell({kind:"error",id,message:ctrl.signal.aborted?"Stopped":"Connection lost. Reconnect the local companion."})}
  finally{active.delete(id)}
});
</script>`;
}

const runningJobs = new Map();
if (process.argv.includes("--desktop")) {
  process.stdin.resume();
  process.stdin.once("end", () => {
    for (const proc of runningJobs.values()) proc.kill();
    process.exit(0);
  });
}

async function run(provider, prompt, model, runId, res) {
  const send = (data) => {
    if (!res.destroyed) res.write(JSON.stringify(data) + "\n");
  };
  const progress = (message) => send({ kind: "progress", message });
  progress("Checking local sign-in");
  const check = await inspectProvider(provider);
  if (!check.ready) {
    throw Error(`Sign in to ${provider}: ${check.detail}`);
  }
  const cwd = await mkdtemp(join(tmpdir(), "pubbug-"));
  if (provider === "agy") {
    await mkdir(join(cwd, ".agents", "agents"), { recursive: true });
    await writeFile(
      join(cwd, ".agents", "agents", "pubbug-auditor.md"),
      AGY_AUDITOR_AGENT,
    );
  }
  const child = spawn(provider, buildFlags(provider, model), {
    env,
    cwd,
    windowsHide: true,
    stdio: ["pipe", "pipe", "pipe"],
  });
  const jobKey = runId || randomBytes(8).toString("hex");
  runningJobs.set(jobKey, child);
  const stop = () => {
    if (child.exitCode === null) child.kill("SIGKILL");
  };
  res.once("close", stop);
  if (res.destroyed) stop();
  const timer = setTimeout(stop, 300000);
  let result = "",
    streamedText = "",
    stderrBuf = "",
    failed = false,
    lastProgress = 0;
  const completion = new Promise((resolve) => {
    child.once("error", () => resolve(1));
    child.once("close", resolve);
  });
  child.stdin.on("error", () => {});
  child.stderr.setEncoding("utf8");
  child.stderr.on("data", (chunk) => {
    stderrBuf = (stderrBuf + chunk).slice(-1600);
  });
  child.stdin.end(
    provider === "agy"
      ? JSON.stringify({ event: "user", message: { content: prompt } }) + "\n"
      : prompt,
  );
  const emitDelta = (chunk) => {
    if (!chunk) return;
    streamedText += chunk;
    send({ kind: "delta", text: chunk });
    if (Date.now() - lastProgress > 2500) {
      progress("Writing the audit report");
      lastProgress = Date.now();
    }
  };
  try {
    for await (const line of createInterface({ input: child.stdout })) {
      let event;
      try {
        event = JSON.parse(line);
      } catch {
        continue;
      }
      if (
        event.type === "turn.started" ||
        event.subtype === "init" ||
        event.event === "init" ||
        event.type === "init" ||
        event.type === "step_start"
      )
        progress("Agent started · examining supplied evidence");
      if (
        event.event === "step_update" &&
        event.step_update?.step_type === "agent_response" &&
        typeof event.step_update.text_delta === "string"
      ) {
        emitDelta(event.step_update.text_delta);
      }
      if (event.event === "result" && event.result) {
        result = event.result.response || event.result.error || "";
        failed = event.result.status !== "SUCCESS";
        if (!failed) progress("Received agent response");
      }
      if (
        event.type === "stream_event" &&
        event.event?.delta?.type === "text_delta" &&
        typeof event.event.delta.text === "string"
      ) {
        emitDelta(event.event.delta.text);
      }
      if (
        event.type === "message" &&
        event.role === "assistant" &&
        typeof event.content === "string"
      ) {
        if (event.delta) {
          emitDelta(event.content);
        } else {
          result = event.content;
        }
      }
      if (
        event.type === "text" &&
        event.part?.type === "text" &&
        typeof event.part.text === "string"
      ) {
        emitDelta(event.part.text);
        result = streamedText;
      }
      if (
        event.type === "item.updated" &&
        event.item?.type === "agent_message" &&
        typeof event.item.text === "string"
      ) {
        const full = event.item.text;
        if (full.length > streamedText.length && full.startsWith(streamedText)) {
          emitDelta(full.slice(streamedText.length));
        }
      }
      if (
        event.type === "item.completed" &&
        event.item?.type === "agent_message"
      ) {
        result = event.item.text;
        progress("Received agent response");
      }
      if (event.type === "result") {
        if (typeof event.result === "string") result = event.result;
        else if (!result && streamedText) result = streamedText;
        if (event.is_error || event.status === "error") failed = true;
        if (!failed) progress("Received agent response");
      }
      if (event.type === "step_finish" && streamedText && !result) {
        result = streamedText;
        progress("Received agent response");
      }
      if (event.type === "turn.failed") failed = true;
    }
    const code = await completion;
    const finalResult = result || streamedText;
    if (
      failed &&
      provider === "claude" &&
      /can.t use your Claude subscription/i.test(finalResult)
    ) {
      send({
        kind: "error",
        message:
          "Claude Code cannot use this subscription. Set ANTHROPIC_API_KEY, use Browser API Key mode in Studio, or select another agent.",
      });
      return;
    }
    if (
      failed &&
      provider === "agy" &&
      /not recognized|not available|plan|quota|authentication required/i.test(
        finalResult,
      )
    ) {
      send({
        kind: "error",
        message:
          "Antigravity rejected this model or session. Try CLI default or Gemini 4 Hydrogen, or check agy login --status.",
      });
      return;
    }
    if (failed || code !== 0 || !finalResult) {
      const hint = cleanDetail(stderrBuf || finalResult);
      throw Error(
        hint
          ? `${provider} failed: ${hint}`
          : `${provider} run failed or timed out. Check CLI login, version, and usage limits.`,
      );
    }
    send({ kind: "result", text: finalResult });
  } finally {
    runningJobs.delete(jobKey);
    clearTimeout(timer);
    stop();
    await rm(cwd, { recursive: true, force: true });
  }
}

let activeCount = 0;

function applyCors(req, res) {
  const origin = req.headers.origin;
  if (origin === site || origin === "http://" + host) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
  }
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader(
    "Access-Control-Allow-Headers",
    "Content-Type, X-PubBug, X-PubBug-Session",
  );
  res.setHeader("Access-Control-Allow-Private-Network", "true");
}

function isAuthorized(req) {
  const origin = req.headers.origin;
  if (origin === "http://" + host && req.headers["x-pubbug"] === token) {
    return true;
  }
  const sessionToken = req.headers["x-pubbug-session"];
  if (
    origin === site &&
    typeof sessionToken === "string" &&
    activeSessions.has(sessionToken)
  ) {
    return true;
  }
  return false;
}

async function readBody(req, limit = 500000) {
  let body = "";
  req.setEncoding("utf8");
  for await (const part of req) {
    body += part;
    if (body.length > limit) return null;
  }
  return body;
}

createServer(async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'",
  );
  res.setHeader("X-Content-Type-Options", "nosniff");
  applyCors(req, res);

  const deny = (status = 403, msg) => {
    res.writeHead(status, msg ? { "Content-Type": "application/json" } : undefined);
    res.end(msg ? JSON.stringify({ error: msg }) : undefined);
  };

  if (req.headers.host !== host) return deny();

  if (req.method === "OPTIONS") {
    res.writeHead(204);
    return res.end();
  }

  if (req.method === "GET" && req.url === "/health") {
    res.writeHead(200, { "Content-Type": "application/json" });
    return res.end(
      JSON.stringify({ ok: true, version: 3, site, pairingEnabled: true }),
    );
  }

  if (req.method === "GET" && req.url === "/") {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    return res.end(buildPage());
  }

  if (req.method === "POST" && req.url === "/pair") {
    if (req.headers.origin !== site) return deny();
    const raw = await readBody(req, 2000);
    if (!raw) return deny(400, "Invalid pairing request.");
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return deny(400, "Invalid JSON.");
    }
    const supplied = String(parsed?.code || "").replace(/\s+/g, "");
    if (!supplied || supplied !== pairCode) {
      failedPairAttempts += 1;
      if (failedPairAttempts >= 10) {
        pairCode = String(randomInt(100000, 1000000));
        failedPairAttempts = 0;
        console.log("Pairing code rotated: " + pairCode);
        return deny(429, "Too many wrong codes. Check your terminal for the new pairing code.");
      }
      return deny(403, "Invalid pairing code.");
    }
    failedPairAttempts = 0;
    const sessionToken = randomBytes(32).toString("hex");
    activeSessions.add(sessionToken);
    pairCode = String(randomInt(100000, 1000000));
    console.log("Pairing code rotated: " + pairCode);
    const status = await collectStatus();
    res.writeHead(200, { "Content-Type": "application/json" });
    return res.end(JSON.stringify({ ...status, sessionToken, transport: "http" }));
  }

  if (req.method !== "POST" || !isAuthorized(req)) return deny();

  if (req.url === "/issue-session") {
    if (req.headers.origin !== "http://" + host || req.headers["x-pubbug"] !== token) {
      return deny();
    }
    const sessionToken = randomBytes(32).toString("hex");
    activeSessions.add(sessionToken);
    const status = await collectStatus();
    res.writeHead(200, { "Content-Type": "application/json" });
    return res.end(JSON.stringify({ ...status, sessionToken, transport: "http" }));
  }

  if (req.url === "/status") {
    res.writeHead(200, { "Content-Type": "application/json" });
    return res.end(JSON.stringify(await collectStatus()));
  }

  if (req.url === "/stop") {
    const raw = await readBody(req, 4000);
    let stopId = "";
    try {
      stopId = String(JSON.parse(raw || "{}")?.id || "");
    } catch {}
    if (stopId && runningJobs.has(stopId)) {
      runningJobs.get(stopId).kill("SIGKILL");
    } else if (!stopId) {
      for (const proc of runningJobs.values()) proc.kill("SIGKILL");
    }
    res.writeHead(200, { "Content-Type": "application/json" });
    return res.end(JSON.stringify({ ok: true }));
  }

  if (req.url !== "/run") return deny();
  if (activeCount >= MAX_CONCURRENT) return deny(429);
  let acquired = false;
  try {
    const body = await readBody(req, 500000);
    if (body === null) return deny();
    const { provider, prompt, model, id } = JSON.parse(body);
    if (
      activeCount >= MAX_CONCURRENT ||
      !providersList.has(provider) ||
      typeof prompt !== "string" ||
      !prompt.trim() ||
      prompt.length > 240000 ||
      (model !== undefined &&
        model !== "" &&
        (typeof model !== "string" || !MODEL_RE.test(model.trim())))
    )
      return deny();
    activeCount += 1;
    acquired = true;
    res.writeHead(200, { "Content-Type": "application/x-ndjson" });
    await run(provider, prompt, model, typeof id === "string" ? id : "", res);
  } catch (e) {
    res.write(
      JSON.stringify({
        kind: "error",
        message:
          e?.message ||
          "Run failed. Check CLI sign-in, version and usage limits.",
      }) + "\n",
    );
  } finally {
    if (acquired) activeCount -= 1;
    res.end();
  }
}).listen(3976, "127.0.0.1", () => {
  const autoUrl = site + "/studio#pair=" + pairCode;
  console.log(
    "Open " + site + "/studio and connect this machine. Pairing code: " + pairCode + " (Ctrl+C disconnects).",
  );
  if (process.argv.includes("--open")) {
    const opener =
      process.platform === "darwin"
        ? ["open", [autoUrl]]
        : process.platform === "win32"
          ? ["cmd", ["/c", "start", "", autoUrl]]
          : ["xdg-open", [autoUrl]];
    try {
      const child = spawn(opener[0], opener[1], {
        detached: true,
        stdio: "ignore",
        windowsHide: true,
      });
      child.unref();
    } catch {}
  }
});
