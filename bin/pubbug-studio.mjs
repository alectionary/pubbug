#!/usr/bin/env node
import { createServer } from "node:http";
import { spawn, execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { promisify } from "node:util";

const host = "127.0.0.1:3976";
const site = process.argv.includes("--dev")
  ? "http://127.0.0.1:3974"
  : "https://pubbug.org";
const token = randomBytes(32).toString("hex");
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
const flags = {
  codex: [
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
    "-",
  ],
  claude: [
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
  ],
};
async function ready(provider) {
  try {
    const { stdout, stderr } = await promisify(execFile)(
      provider,
      provider === "codex" ? ["login", "status"] : ["auth", "status", "--json"],
      { env, timeout: 12000, windowsHide: true },
    );
    if (provider === "codex")
      return /logged in using chatgpt/i.test(stdout + stderr);
    const auth = JSON.parse(stdout);
    return auth.loggedIn && auth.authMethod === "claude.ai";
  } catch {
    return false;
  }
}

const page = `<!doctype html><meta charset="utf-8"><title>Connect PubBug</title>
<style>body{font:16px/1.6 system-ui;color:#102b32;margin:36px;max-width:480px}button{font:inherit;background:#006553;color:white;padding:10px 16px;border:0;border-radius:8px;cursor:pointer}</style>
<h2>PubBug · Local agents</h2><p id="status">Allow this ${site} tab to run audits using your signed-in tools until you close this window. Runs use your provider allowance. Only use papers you can share.</p>
<button id="allow">Connect this tab</button>
<script>
const originName = "${site}", openerTab = window.opener;
const label = document.querySelector("#status"), button = document.querySelector("button");
let connected = false, current;
function tell(message){openerTab.postMessage(message, originName)}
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
    const providers=await (await call("/status",{})).json();
    connected=true;
    tell({kind:"connected",providers});
    label.textContent="Connected. Keep this window open while working in PubBug. Close it to disconnect.";
    button.textContent="Return to PubBug";
    button.disabled=false;
    button.onclick=()=>openerTab.focus();
    openerTab.focus();
  }catch{label.textContent="Could not connect. Close this window and reconnect."}
};
addEventListener("message",async event=>{
  if(!connected || event.origin!==originName || event.source!==openerTab) return;
  const {kind,id}=event.data;
  if(kind==="stop"){current?.abort();return}
  if(kind!=="run" || current)return;
  current=new AbortController();
  try{
    const response=await call("/run",event.data,current.signal);
    const reader=response.body.pipeThrough(new TextDecoderStream()).getReader();
    let buffer="";
    while(true){
      const {done,value}=await reader.read();
      if(done)break;
      buffer+=value;
      const lines=buffer.split("\\n");
      buffer=lines.pop();
      for(const line of lines)tell({...JSON.parse(line),id});
    }
  }catch{tell({kind:"error",id,message:current.signal.aborted?"Stopped":"Connection lost. Reconnect the local companion."})}
  finally{current=undefined}
});
setInterval(()=>{if(openerTab?.closed)window.close()},1500);
</script>`;

let running;
if (process.argv.includes("--desktop")) {
  process.stdin.resume();
  process.stdin.once("end", () => {
    running?.kill();
    process.exit(0);
  });
}
let busy = false;
async function run(provider, prompt, res) {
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
  const child = spawn(provider, flags[provider], {
    env,
    cwd,
    windowsHide: true,
    stdio: ["pipe", "pipe", "pipe"],
  });
  running = child;
  const stop = () => {
    if (child.exitCode === null) child.kill("SIGKILL");
  };
  res.once("close", stop);
  if (res.destroyed) stop();
  const timer = setTimeout(stop, 300000);
  let result = "",
    failed = false,
    last = 0;
  const completion = new Promise((resolve) => {
    child.once("error", () => resolve(1));
    child.once("close", resolve);
  });
  child.stdin.on("error", () => {});
  child.stderr.resume();
  child.stdin.end(prompt);
  try {
    for await (const line of createInterface({ input: child.stdout })) {
      let event;
      try {
        event = JSON.parse(line);
      } catch {
        continue;
      }
      if (event.type === "turn.started" || event.subtype === "init")
        progress("Agent started · examining supplied evidence");
      if (
        event.type === "stream_event" &&
        event.event?.delta?.type === "text_delta" &&
        Date.now() - last > 2500
      ) {
        progress("Writing the audit report");
        last = Date.now();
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
    if (failed || code !== 0 || !result)
      throw Error(
        "Agent run failed or timed out. Check CLI login, version and usage limits.",
      );
    send({ kind: "result", text: result });
  } finally {
    running = undefined;
    clearTimeout(timer);
    stop();
    await rm(cwd, { recursive: true, force: true });
  }
}

createServer(async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'",
  );
  res.setHeader("X-Content-Type-Options", "nosniff");
  const deny = () => {
    res.writeHead(403);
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
    const [codex, claude] = await Promise.all([
      ready("codex"),
      ready("claude"),
    ]);
    return res.end(JSON.stringify({ codex, claude }));
  }
  if (req.url !== "/run" || busy) return deny();
  let locked = false;
  try {
    let body = "";
    req.setEncoding("utf8");
    for await (const part of req) {
      body += part;
      if (body.length > 500000) return deny();
    }
    const { provider, prompt } = JSON.parse(body);
    if (
      busy ||
      !Object.hasOwn(flags, provider) ||
      typeof prompt !== "string" ||
      !prompt.trim() ||
      prompt.length > 240000
    )
      return deny();
    busy = locked = true;
    res.writeHead(200, { "Content-Type": "application/x-ndjson" });
    await run(provider, prompt, res);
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
    if (locked) busy = false;
    res.end();
  }
}).listen(3976, "127.0.0.1", () =>
  console.log(
    "Open " + site + "/studio and connect this machine. Ctrl+C disconnects.",
  ),
);
