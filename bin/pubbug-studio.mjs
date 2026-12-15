#!/usr/bin/env node
import { createServer } from "node:http";
import { spawn, execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { promisify } from "node:util";

const host = "127.0.0.1:3976";
const site = process.argv.includes("--dev")
  ? "http://127.0.0.1:3974"
  : "https://pubbug.org";
const token = randomBytes(32).toString("hex");
const MAX_CONCURRENT = 4;
const MODEL_RE = /^[a-zA-Z0-9._:-]{1,64}$/;
const env = Object.fromEntries(
  [
    "PATH",
    "HOME",
    "USER",
    "LANG",
    "TMPDIR",
    "TEMP",
    "TMP",
    "COMSPEC",
    "PATHEXT",
    "SystemRoot",
    "LOCALAPPDATA",
    "APPDATA",
    "USERPROFILE",
    "CODEX_HOME",
  ]
    .filter((k) => process.env[k])
    .map((k) => [k, process.env[k]]),
);
if (process.platform === "win32" && env.LOCALAPPDATA) {
  const agyBin = join(env.LOCALAPPDATA, "agy", "bin");
  const parts = (env.PATH || "").split(";").filter(Boolean);
  if (!parts.some((p) => p.toLowerCase() === agyBin.toLowerCase())) {
    env.PATH = [...parts, agyBin].join(";");
  }
} else if (process.platform !== "win32" && env.HOME) {
  const localBin = join(env.HOME, ".local", "bin");
  const parts = (env.PATH || "").split(":").filter(Boolean);
  if (!parts.includes(localBin)) {
    env.PATH = [...parts, localBin].join(":");
  }
}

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

const providersList = new Set(["codex", "claude", "agy"]);

async function ready(provider) {
  try {
    const checkArgs =
      provider === "codex"
        ? ["login", "status"]
        : provider === "agy"
          ? ["login", "--status"]
          : ["auth", "status", "--json"];
    const { stdout, stderr } = await promisify(execFile)(provider, checkArgs, {
      env,
      timeout: 12000,
      windowsHide: true,
    });
    if (provider === "codex")
      return /logged in using chatgpt/i.test(stdout + stderr);
    if (provider === "agy") return true;
    const auth = JSON.parse(stdout);
    return auth.loggedIn && auth.authMethod === "claude.ai";
  } catch {
    return false;
  }
}

const page = `<!doctype html><meta charset="utf-8"><title>Connect PubBug</title>
<style>body{font:15px/1.55 system-ui,-apple-system,sans-serif;color:#141413;background:#f6f5f1;margin:28px;max-width:460px}h2{margin:0 0 10px;letter-spacing:-0.02em}p{color:#57564f}button{font:inherit;font-weight:600;background:#2f5cf0;color:white;padding:10px 16px;border:0;border-radius:8px;cursor:pointer}button:disabled{opacity:.6;cursor:default}#hint{margin-top:10px;font-size:13px;color:#13684b}#jobs{margin-top:14px;font:12.5px/1.5 ui-monospace,Menlo,monospace;color:#57564f}</style>
<h2>PubBug · Local agents</h2><p id="status">Allow this ${site} tab to run parallel audits using your signed-in tools until you close this window. Runs use your provider allowance. Only use papers you can share.</p>
<button id="allow">Connect this tab</button>
<div id="hint"></div>
<div id="jobs"></div>
<script>
const originName = "${site}", openerTab = window.opener;
const label = document.querySelector("#status"), button = document.querySelector("button"), hintEl = document.querySelector("#hint"), jobsEl = document.querySelector("#jobs");
let connected = false;
const active = new Map();
function tell(message){openerTab.postMessage(message, originName)}
function renderJobs(){jobsEl.textContent = active.size ? active.size + " active agent run" + (active.size > 1 ? "s" : "") : "";}
async function call(path, body, signal) {
  const response = await fetch(path,{method:"POST",headers:{"X-PubBug":"${token}","Content-Type":"application/json"},body:JSON.stringify(body),signal});
  if(!response.ok) throw Error("Local agent unavailable. Reconnect and try again.");
  return response;
}
if(!openerTab){label.textContent="Open Agent Studio on PubBug and choose Connect.";button.hidden=true}
button.onclick=async()=>{
  button.disabled=true;
  label.textContent="Checking local sign-ins…";
  try{
    const status=await (await call("/status",{})).json();
    const providers={codex:Boolean(status.codex),claude:Boolean(status.claude),agy:Boolean(status.agy)};
    const activeNames=[providers.codex?"Codex":"",providers.claude?"Claude Code":"",providers.agy?"Antigravity":""].filter(Boolean).join(" + ") || "none signed in";
    connected=true;
    tell({kind:"connected",providers,version:status.version||2,capabilities:status.capabilities||{parallel:true,streaming:true,models:true}});
    label.textContent="Connected ("+activeNames+"). Keep this window open in the background while working in PubBug. Close it to disconnect.";
    hintEl.textContent="Switch back to your PubBug tab now (click the tab behind this window or press Cmd+~ / Alt+Tab).";
    button.textContent="Return to PubBug";
    button.disabled=false;
    button.onclick=()=>{openerTab.focus();hintEl.textContent="If your browser stayed on this window (common in Safari), click the PubBug window behind it or switch windows with Cmd+~.";};
    openerTab.focus();
  }catch{label.textContent="Could not connect. Close this window and reconnect."}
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
  renderJobs();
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
  finally{active.delete(id);renderJobs()}
});
setInterval(()=>{if(openerTab?.closed)window.close()},1500);
</script>`;

const runningJobs = new Set();
if (process.argv.includes("--desktop")) {
  process.stdin.resume();
  process.stdin.once("end", () => {
    for (const proc of runningJobs) proc.kill();
    process.exit(0);
  });
}

async function run(provider, prompt, model, res) {
  const send = (data) => {
    if (!res.destroyed) res.write(JSON.stringify(data) + "\n");
  };
  const progress = (message) => send({ kind: "progress", message });
  progress("Checking local sign-in");
  if (!(await ready(provider)))
    throw Error(
      "Sign in to " + provider + " in your terminal, then reconnect.",
    );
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
  runningJobs.add(child);
  const stop = () => {
    if (child.exitCode === null) child.kill("SIGKILL");
  };
  res.once("close", stop);
  if (res.destroyed) stop();
  const timer = setTimeout(stop, 300000);
  let result = "",
    streamedText = "",
    failed = false,
    lastProgress = 0;
  const completion = new Promise((resolve) => {
    child.once("error", () => resolve(1));
    child.once("close", resolve);
  });
  child.stdin.on("error", () => {});
  child.stderr.resume();
  child.stdin.end(
    provider === "agy"
      ? JSON.stringify({ event: "user", message: { content: prompt } }) + "\n"
      : prompt,
  );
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
        event.event === "init"
      )
        progress("Agent started · examining supplied evidence");
      if (
        event.event === "step_update" &&
        event.step_update?.step_type === "agent_response" &&
        typeof event.step_update.text_delta === "string"
      ) {
        const chunk = event.step_update.text_delta;
        streamedText += chunk;
        send({ kind: "delta", text: chunk });
        if (Date.now() - lastProgress > 2500) {
          progress("Writing the audit report");
          lastProgress = Date.now();
        }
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
        const chunk = event.event.delta.text;
        streamedText += chunk;
        send({ kind: "delta", text: chunk });
        if (Date.now() - lastProgress > 2500) {
          progress("Writing the audit report");
          lastProgress = Date.now();
        }
      }
      if (
        event.type === "item.updated" &&
        event.item?.type === "agent_message" &&
        typeof event.item.text === "string"
      ) {
        const full = event.item.text;
        if (full.length > streamedText.length && full.startsWith(streamedText)) {
          send({ kind: "delta", text: full.slice(streamedText.length) });
          streamedText = full;
        }
        if (Date.now() - lastProgress > 2500) {
          progress("Writing the audit report");
          lastProgress = Date.now();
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
        result = event.result;
        failed = event.is_error;
      }
      if (event.type === "turn.failed") failed = true;
    }
    const code = await completion;
    if (
      failed &&
      provider === "claude" &&
      /can.t use your Claude subscription/i.test(result)
    ) {
      send({
        kind: "error",
        message:
          "Claude Code cannot use this subscription. Check your Claude account or select Codex.",
      });
      return;
    }
    if (
      failed &&
      provider === "agy" &&
      /not recognized|not available|plan|quota|authentication required/i.test(
        result,
      )
    ) {
      send({
        kind: "error",
        message:
          "Antigravity rejected this model or session. Try CLI default or Gemini 4 Hydrogen, or check agy login --status.",
      });
      return;
    }
    if (failed || code !== 0 || !result)
      throw Error(
        "Agent run failed or timed out. Check CLI login, version and usage limits.",
      );
    send({ kind: "result", text: result });
  } finally {
    runningJobs.delete(child);
    clearTimeout(timer);
    stop();
    await rm(cwd, { recursive: true, force: true });
  }
}

let activeCount = 0;

createServer(async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'",
  );
  res.setHeader("X-Content-Type-Options", "nosniff");
  const deny = (status = 403) => {
    res.writeHead(status);
    res.end();
  };
  if (req.headers.host !== host) return deny();
  if (req.method === "GET" && req.url === "/") {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    return res.end(page);
  }
  if (
    req.method !== "POST" ||
    req.headers.origin !== "http://" + host ||
    req.headers["x-pubbug"] !== token
  )
    return deny();
  if (req.url === "/status") {
    const [codex, claude, agy] = await Promise.all([
      ready("codex"),
      ready("claude"),
      ready("agy"),
    ]);
    return res.end(
      JSON.stringify({
        codex,
        claude,
        agy,
        version: 2,
        capabilities: {
          parallel: true,
          streaming: true,
          models: true,
          maxConcurrent: MAX_CONCURRENT,
        },
      }),
    );
  }
  if (req.url !== "/run") return deny();
  if (activeCount >= MAX_CONCURRENT) return deny(429);
  let acquired = false;
  try {
    let body = "";
    req.setEncoding("utf8");
    for await (const part of req) {
      body += part;
      if (body.length > 500000) return deny();
    }
    const { provider, prompt, model } = JSON.parse(body);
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
    await run(provider, prompt, model, res);
  } catch (e) {
    res.write(
      JSON.stringify({
        kind: "error",
        message: e.message?.startsWith("Sign in")
          ? e.message
          : "Run failed. Check CLI sign-in, version and usage limits.",
      }) + "\n",
    );
  } finally {
    if (acquired) activeCount -= 1;
    res.end();
  }
}).listen(3976, "127.0.0.1", () =>
  console.log(
    "Open " + site + "/studio and connect this machine. Ctrl+C disconnects.",
  ),
);
