#!/usr/bin/env node
import { createServer } from "node:http";
import { spawn, execFile } from "node:child_process";
import { randomBytes, randomInt } from "node:crypto";
import {
  accessSync,
  closeSync,
  constants as fsConstants,
  existsSync,
  openSync,
  readSync,
  readdirSync,
  realpathSync,
  statSync,
} from "node:fs";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { basename, isAbsolute, join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const rawPort = Number(process.env.PUBBUG_COMPANION_PORT);
const port =
  Number.isInteger(rawPort) && rawPort > 0 && rawPort <= 65535 ? rawPort : 3976;
const host = "127.0.0.1:" + port;
const site = process.argv.includes("--dev")
  ? "http://127.0.0.1:3974"
  : "https://pubbug.org";
const token = randomBytes(32).toString("hex");
let pairCode = String(randomInt(100000, 1000000));
let failedPairAttempts = 0;
const activeSessions = new Set();
const MAX_CONCURRENT = 4;
const PROBE_SHORT_TTL_MS = 60000;
const MAX_RUN_HISTORY = 24;
const RUN_HISTORY_TTL_MS = 10 * 60 * 1000;
const MAX_RUN_DELTA_BYTES = 250 * 1024;
const MODEL_RE = /^[a-zA-Z0-9._:/-]{1,96}$/;
const ANSI_RE = new RegExp(String.fromCharCode(27) + "\\[[0-?]*[ -/]*[@-~]", "g");
const SEMVER_RE = /\bv?(\d+\.\d+\.\d+)\b/;
const SHIM_PATH_RE =
  /(?:volta-shim|aqua-proxy|[/\\](?:\.volta|\.mise|mise|\.asdf)[/\\](?:bin|shims)[/\\]|\.(?:cmd|bat|bunx|shim)$)/i;
const SHIM_NAME_RE = /^(?:volta-shim|mise|aqua-proxy)(?:\.exe)?$/i;
const CLAUDE_SUB_RE = /can.?t use your Claude subscription/i;
const AUTH_ERROR_RE =
  /\b(?:not logged in|not signed in|authentication required|unauthorized|401|invalid api key|missing api key|login required|sign in to)\b/i;
const USAGE_LIMIT_RE =
  /(?:rate\s*limit|usage\s*limit|quota\s*exceeded|too\s*many\s*requests|\b429\b|resets\s*at|try\s*again\s*in|hit your limit)/i;
const CLI_INCOMPAT_RE =
  /(?:unknown (?:option|flag|argument)|unrecognized (?:option|flag|argument)|unexpected argument|invalid option|unsupported (?:cli|version|flag)|flag provided but not defined|no such option|requires version)/i;
const AGY_REJECT_RE = /not recognized|not available|plan|quota|authentication required/i;
const RETRY_AFTER_PATTERNS = [
  /resets\s+at\s+([^.,;\n]{2,48})/i,
  /try\s+again\s+in\s+([^.,;\n]{2,40})/i,
  /retry[- ]after[:\s]+([^.,;\n]{1,32})/i,
];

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
  "GROK_HOME",
  "OPENCODE_CONFIG_DIR",
  "PUBBUG_ACP_CMD",
  "PUBBUG_ACP_ARGS",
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
  "XAI_API_KEY",
  "XAI_BASE_URL",
  "CURSOR_API_KEY",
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
      addDir(join(out.USERPROFILE, ".grok", "bin"));
      addDir(join(out.USERPROFILE, ".opencode", "bin"));
      addDir(join(out.USERPROFILE, ".bun", "bin"));
      addDir(join(out.USERPROFILE, ".volta", "bin"));
    }
  } else {
    const home = out.HOME || homedir();
    const candidates = [
      join(home, ".local", "bin"),
      join(home, ".grok", "bin"),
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

export function normalizeModel(model) {
  if (typeof model !== "string") return "";
  const trimmed = model.trim();
  if (!trimmed || trimmed.toLowerCase() === "default") return "";
  return MODEL_RE.test(trimmed) ? trimmed : "";
}

export function buildFlags(provider, model, options = {}) {
  const validModel = normalizeModel(model);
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
      "codex_hooks",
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
  if (provider === "grok") {
    if (options.binaryKind === "cursor-agent") {
      const args = ["-p", "--mode", "ask", "--output-format", "stream-json"];
      if (validModel) args.push("--model", validModel);
      return args;
    }
    const args = [
      "--sandbox",
      "read-only",
      "--tools",
      "",
      "--max-turns",
      "1",
      "--no-auto-update",
      "--output-format",
      "streaming-json",
    ];
    if (options.promptFile) args.push("--prompt-file", options.promptFile);
    if (validModel) args.push("--model", validModel);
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

const PROVIDERS = ["codex", "claude", "agy", "gemini", "grok", "opencode", "acp"];
const providersList = new Set(PROVIDERS);

function cleanDetail(raw) {
  return String(raw || "")
    .replace(ANSI_RE, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 220);
}

function parseSemver(text) {
  const match = String(text || "").match(SEMVER_RE);
  return match ? match[1] : undefined;
}

function isExecutableFile(filePath) {
  try {
    const st = statSync(filePath);
    if (!st.isFile()) return false;
    if (process.platform !== "win32") {
      accessSync(filePath, fsConstants.X_OK);
    }
    return true;
  } catch {
    return false;
  }
}

function resolveExecutable(command, searchPath = env.PATH) {
  if (typeof command !== "string") return null;
  const cmd = command.trim();
  if (!cmd) return null;
  const isWin = process.platform === "win32";
  const pathext = isWin
    ? (env.PATHEXT || ".COM;.EXE;.BAT;.CMD").split(";").filter(Boolean)
    : [""];
  const checkCandidate = (basePath) => {
    if (isExecutableFile(basePath)) return basePath;
    if (isWin) {
      const lower = basePath.toLowerCase();
      for (const ext of pathext) {
        if (!lower.endsWith(ext.toLowerCase())) {
          const withExt = basePath + ext;
          if (isExecutableFile(withExt)) return withExt;
        }
      }
    }
    return null;
  };
  if (isAbsolute(cmd) || cmd.includes("/") || cmd.includes("\\")) {
    return checkCandidate(cmd);
  }
  const sep = isWin ? ";" : ":";
  const dirs = String(searchPath || "").split(sep).filter(Boolean);
  for (const dir of dirs) {
    const hit = checkCandidate(join(dir, cmd));
    if (hit) return hit;
  }
  return null;
}

function detectLauncherShim(binPath, realPath) {
  if (
    SHIM_PATH_RE.test(binPath) ||
    SHIM_PATH_RE.test(realPath) ||
    SHIM_NAME_RE.test(basename(binPath)) ||
    SHIM_NAME_RE.test(basename(realPath))
  ) {
    return true;
  }
  let fd;
  try {
    fd = openSync(realPath, "r");
    const header = Buffer.alloc(2);
    const bytesRead = readSync(fd, header, 0, 2, 0);
    if (bytesRead === 2 && header[0] === 0x23 && header[1] === 0x21) {
      return true;
    }
    return false;
  } catch {
    return true;
  } finally {
    if (fd !== undefined) {
      try {
        closeSync(fd);
      } catch {}
    }
  }
}

function fingerprintBinary(binPath) {
  if (!binPath) return null;
  try {
    const realPath = realpathSync(binPath);
    const st = statSync(realPath);
    if (!st.isFile()) return null;
    return {
      binPath,
      realPath,
      fingerprint: `${realPath}:${st.size}:${st.mtimeMs}:${st.ino}`,
      isShim: detectLauncherShim(binPath, realPath),
    };
  } catch {
    return null;
  }
}

export class BinaryProbeCache {
  constructor(ttlMs = PROBE_SHORT_TTL_MS) {
    this.ttlMs = ttlMs;
    this.entries = new Map();
  }

  get(cacheKey, searchPath = env.PATH, executable = cacheKey) {
    const entry = this.entries.get(cacheKey);
    if (!entry) return undefined;
    const info = fingerprintBinary(resolveExecutable(executable, searchPath));
    const currentFingerprint = info ? info.fingerprint : "";
    if (entry.fingerprint !== currentFingerprint) {
      this.entries.delete(cacheKey);
      return undefined;
    }
    if (Date.now() >= entry.expiresAt) {
      this.entries.delete(cacheKey);
      return undefined;
    }
    return entry.value;
  }

  set(
    cacheKey,
    value,
    searchPath = env.PATH,
    ok = Boolean(value?.ready),
    executable = cacheKey,
  ) {
    const info = fingerprintBinary(resolveExecutable(executable, searchPath));
    const isShim = info ? info.isShim : true;
    const fingerprint = info ? info.fingerprint : "";
    const expiresAt =
      ok && info && !isShim ? Number.POSITIVE_INFINITY : Date.now() + this.ttlMs;
    this.entries.set(cacheKey, { value, fingerprint, isShim, expiresAt });
    return value;
  }

  delete(executable) {
    this.entries.delete(executable);
  }

  clear() {
    this.entries.clear();
  }
}

const probeCache = new BinaryProbeCache();

function gracefulKill(child, onBeforeTerm) {
  if (!child || child.exitCode !== null || child.killed) return;
  if (typeof onBeforeTerm === "function") {
    try {
      onBeforeTerm();
    } catch {}
  }
  try {
    child.kill("SIGTERM");
  } catch {
    return;
  }
  const killTimer = setTimeout(() => {
    if (child.exitCode === null) {
      try {
        child.kill("SIGKILL");
      } catch {}
    }
  }, 1500);
  killTimer.unref();
  child.once("close", () => clearTimeout(killTimer));
}

const noop = () => {};

function probeVersion(executable) {
  return new Promise((resolve) => {
    let child;
    try {
      child = spawn(executable, ["--version"], {
        env,
        stdio: ["ignore", "pipe", "pipe"],
        windowsHide: true,
      });
    } catch {
      resolve(undefined);
      return;
    }
    let stdout = "";
    let stderr = "";
    let settled = false;
    const versionTimer = setTimeout(() => {
      gracefulKill(child);
      if (!settled) {
        settled = true;
        resolve(parseSemver(stdout + " " + stderr));
      }
    }, 3000);
    versionTimer.unref();
    const finish = (value) => {
      if (settled) return;
      settled = true;
      clearTimeout(versionTimer);
      resolve(value);
    };
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      if (stdout.length < 512) stdout += chunk;
    });
    child.stderr.on("data", (chunk) => {
      if (stderr.length < 512) stderr += chunk;
    });
    child.once("error", () => finish(undefined));
    child.once("close", () => finish(parseSemver(stdout + " " + stderr)));
  });
}

function parseAcpConfig() {
  const cmd =
    typeof env.PUBBUG_ACP_CMD === "string" ? env.PUBBUG_ACP_CMD.trim() : "";
  if (!cmd) return { cmd: "", args: [], error: "" };
  if (!env.PUBBUG_ACP_ARGS) return { cmd, args: [], error: "" };
  try {
    const parsed = JSON.parse(env.PUBBUG_ACP_ARGS);
    if (!Array.isArray(parsed) || !parsed.every((a) => typeof a === "string")) {
      return {
        cmd,
        args: [],
        error: "PUBBUG_ACP_ARGS must be a JSON array of strings.",
      };
    }
    return { cmd, args: parsed, error: "" };
  } catch {
    return { cmd, args: [], error: "PUBBUG_ACP_ARGS must be valid JSON." };
  }
}

function resolveGrokBinary(searchPath = env.PATH) {
  const grokPath = resolveExecutable("grok", searchPath);
  if (grokPath) return { kind: "grok", cmd: "grok", path: grokPath };
  const cursorAgentPath = resolveExecutable("cursor-agent", searchPath);
  if (cursorAgentPath) {
    return { kind: "cursor-agent", cmd: "cursor-agent", path: cursorAgentPath };
  }
  return null;
}

function hasGrokBuildIde(home) {
  if (process.platform === "darwin") {
    return (
      existsSync("/Applications/Cursor.app/Contents/Resources/app/bin/grok-build") ||
      existsSync("/Applications/Grok Build.app/Contents/Resources/app/bin/grok-build")
    );
  }
  if (process.platform === "win32" && env.LOCALAPPDATA) {
    return (
      existsSync(
        join(env.LOCALAPPDATA, "Programs", "cursor", "resources", "app", "bin", "grok-build.cmd"),
      ) ||
      existsSync(
        join(env.LOCALAPPDATA, "Programs", "grok-build", "resources", "app", "bin", "grok-build.cmd"),
      )
    );
  }
  return existsSync(join(home, ".cursor"));
}

function withVersion(result, version) {
  return version ? { ...result, version } : result;
}

async function inspectProviderUncached(provider) {
  const home = env.HOME || env.USERPROFILE || homedir();
  const opts = { env, timeout: 12000, windowsHide: true };

  if (provider === "acp") {
    const cfg = parseAcpConfig();
    if (!cfg.cmd) {
      return {
        ready: false,
        installed: false,
        detail: "Set PUBBUG_ACP_CMD to use any local ACP agent.",
      };
    }
    if (cfg.error) {
      return { ready: false, installed: true, detail: cfg.error };
    }
    const resolved = resolveExecutable(cfg.cmd, env.PATH);
    if (!resolved) {
      return {
        ready: false,
        installed: false,
        detail: `ACP command not found: ${cfg.cmd}`,
      };
    }
    return {
      ready: true,
      installed: true,
      authMethod: "acp",
      detail: `ACP command: ${cfg.cmd}`,
    };
  }

  if (provider === "codex") {
    try {
      const { stdout, stderr } = await execFileAsync("codex", ["login", "status"], opts);
      const text = cleanDetail(stdout + " " + stderr);
      const version = parseSemver(text) || (await probeVersion("codex"));
      if (/logged in/i.test(text)) {
        return withVersion(
          {
            ready: true,
            installed: true,
            authMethod: /api key/i.test(text) ? "api-key" : "chatgpt",
            detail: text,
          },
          version,
        );
      }
      if (env.OPENAI_API_KEY) {
        return withVersion(
          {
            ready: true,
            installed: true,
            authMethod: "env-api-key",
            detail: "Using OPENAI_API_KEY",
          },
          version,
        );
      }
      return withVersion(
        {
          ready: false,
          installed: true,
          detail: text || "Not signed in. Run `codex login` or set OPENAI_API_KEY.",
        },
        version,
      );
    } catch (e) {
      if (e?.code === "ENOENT") {
        return { ready: false, installed: false, detail: "codex CLI not found on PATH." };
      }
      const errText = cleanDetail(e?.stderr || e?.stdout || "");
      const version = parseSemver(errText) || (await probeVersion("codex"));
      if (env.OPENAI_API_KEY) {
        return withVersion(
          {
            ready: true,
            installed: true,
            authMethod: "env-api-key",
            detail: "Using OPENAI_API_KEY",
          },
          version,
        );
      }
      return withVersion(
        {
          ready: false,
          installed: true,
          detail: errText || "Run `codex login` or set OPENAI_API_KEY.",
        },
        version,
      );
    }
  }

  if (provider === "claude") {
    try {
      const { stdout } = await execFileAsync("claude", ["auth", "status", "--json"], opts);
      const auth = JSON.parse(stdout);
      const version =
        parseSemver(auth.version || stdout) || (await probeVersion("claude"));
      if (auth.loggedIn) {
        return withVersion(
          {
            ready: true,
            installed: true,
            authMethod: String(auth.authMethod || "authenticated"),
            detail: `Signed in (${auth.authMethod || "claude"})`,
          },
          version,
        );
      }
      if (env.ANTHROPIC_API_KEY || env.CLAUDE_CODE_USE_BEDROCK || env.CLAUDE_CODE_USE_VERTEX) {
        return withVersion(
          {
            ready: true,
            installed: true,
            authMethod: "env",
            detail: "Using environment credentials",
          },
          version,
        );
      }
      return withVersion(
        {
          ready: false,
          installed: true,
          detail: "Not signed in. Run `claude auth login` or set ANTHROPIC_API_KEY.",
        },
        version,
      );
    } catch (e) {
      if (e?.code === "ENOENT") {
        return { ready: false, installed: false, detail: "claude CLI not found on PATH." };
      }
      const errText = cleanDetail(e?.stderr || e?.stdout || "");
      const version = parseSemver(errText) || (await probeVersion("claude"));
      if (env.ANTHROPIC_API_KEY || env.CLAUDE_CODE_USE_BEDROCK || env.CLAUDE_CODE_USE_VERTEX) {
        return withVersion(
          {
            ready: true,
            installed: true,
            authMethod: "env",
            detail: "Using environment credentials",
          },
          version,
        );
      }
      return withVersion(
        {
          ready: false,
          installed: true,
          detail: errText || "Run `claude auth login` or set ANTHROPIC_API_KEY.",
        },
        version,
      );
    }
  }

  if (provider === "agy") {
    try {
      const { stdout, stderr } = await execFileAsync("agy", ["login", "--status"], opts);
      const text = cleanDetail(stdout + " " + stderr);
      const version = parseSemver(text) || (await probeVersion("agy"));
      if (/not signed in|not logged in|logged out/i.test(text)) {
        return withVersion(
          { ready: false, installed: true, detail: text || "Run `agy login`." },
          version,
        );
      }
      return withVersion(
        { ready: true, installed: true, authMethod: "oauth", detail: text || "Signed in" },
        version,
      );
    } catch (e) {
      if (e?.code === "ENOENT") {
        return { ready: false, installed: false, detail: "agy CLI not found on PATH." };
      }
      const errText = cleanDetail(e?.stderr || e?.stdout || "");
      const version = parseSemver(errText) || (await probeVersion("agy"));
      return withVersion(
        {
          ready: false,
          installed: true,
          detail: errText || "Run `agy login`.",
        },
        version,
      );
    }
  }

  if (provider === "gemini") {
    try {
      const { stdout } = await execFileAsync("gemini", ["--version"], opts);
      const version = parseSemver(stdout);
      const geminiDir = env.GEMINI_CLI_HOME || join(home, ".gemini");
      const hasOAuth =
        existsSync(join(geminiDir, "oauth_creds.json")) ||
        existsSync(join(geminiDir, "google_accounts.json"));
      if (env.GEMINI_API_KEY || env.GOOGLE_API_KEY || hasOAuth) {
        return withVersion(
          {
            ready: true,
            installed: true,
            authMethod: env.GEMINI_API_KEY || env.GOOGLE_API_KEY ? "api-key" : "oauth",
            detail: `Gemini CLI ${cleanDetail(stdout)}`,
          },
          version,
        );
      }
      return withVersion(
        {
          ready: false,
          installed: true,
          detail:
            "Installed, but not signed in. Run `gemini` once to sign in or set GEMINI_API_KEY.",
        },
        version,
      );
    } catch (e) {
      if (e?.code === "ENOENT") {
        return { ready: false, installed: false, detail: "gemini CLI not found on PATH." };
      }
      return {
        ready: false,
        installed: true,
        detail: cleanDetail(e?.stderr || "Gemini CLI check failed."),
      };
    }
  }

  if (provider === "grok") {
    const bin = resolveGrokBinary(env.PATH);
    if (!bin) {
      return {
        ready: false,
        installed: false,
        detail: hasGrokBuildIde(home)
          ? "Grok Build IDE detected, but CLI is not installed. Run `curl -fsSL https://grok.com/product/build/install.sh | bash` (or `grok-build agent` for cursor-agent)."
          : "grok CLI not found on PATH. Install Grok Build CLI or cursor-agent.",
      };
    }
    if (bin.kind === "cursor-agent") {
      try {
        const { stdout, stderr } = await execFileAsync("cursor-agent", ["status"], opts);
        const text = cleanDetail(stdout + " " + stderr);
        const version = parseSemver(text) || (await probeVersion("cursor-agent"));
        if (/not logged in|not signed in|logged out|unauthenticated|run.*login/i.test(text)) {
          if (env.CURSOR_API_KEY) {
            return withVersion(
              {
                ready: true,
                installed: true,
                authMethod: "api-key",
                detail: "cursor-agent using CURSOR_API_KEY",
              },
              version,
            );
          }
          return withVersion(
            {
              ready: false,
              installed: true,
              detail: text || "Run `cursor-agent login` or set CURSOR_API_KEY.",
            },
            version,
          );
        }
        return withVersion(
          {
            ready: true,
            installed: true,
            authMethod: "oauth",
            detail: text || "Grok Build (cursor-agent) ready",
          },
          version,
        );
      } catch (e) {
        const errText = cleanDetail(e?.stderr || e?.stdout || "");
        const version = parseSemver(errText) || (await probeVersion("cursor-agent"));
        if (env.CURSOR_API_KEY) {
          return withVersion(
            {
              ready: true,
              installed: true,
              authMethod: "api-key",
              detail: "cursor-agent using CURSOR_API_KEY",
            },
            version,
          );
        }
        return withVersion(
          {
            ready: false,
            installed: true,
            detail: errText || "Run `cursor-agent login` or set CURSOR_API_KEY.",
          },
          version,
        );
      }
    }
    const grokDir = env.GROK_HOME || join(home, ".grok");
    const hasAuthFile = existsSync(join(grokDir, "auth.json"));
    try {
      const { stdout, stderr } = await execFileAsync("grok", ["whoami"], opts);
      const text = cleanDetail(stdout + " " + stderr);
      const version = parseSemver(text) || (await probeVersion("grok"));
      if (/not logged in|not signed in|logged out|unauthenticated|run.*login/i.test(text)) {
        if (env.XAI_API_KEY) {
          return withVersion(
            {
              ready: true,
              installed: true,
              authMethod: "api-key",
              detail: "Grok Build CLI using XAI_API_KEY",
            },
            version,
          );
        }
        return withVersion(
          {
            ready: false,
            installed: true,
            detail: text || "Not signed in. Run `grok login` or set XAI_API_KEY.",
          },
          version,
        );
      }
      return withVersion(
        {
          ready: true,
          installed: true,
          authMethod: env.XAI_API_KEY ? "api-key" : "oauth",
          detail: text || "Grok Build CLI signed in",
        },
        version,
      );
    } catch (e) {
      if (e?.code === "ENOENT") {
        return { ready: false, installed: false, detail: "grok CLI not found on PATH." };
      }
      const errText = cleanDetail(e?.stderr || e?.stdout || "");
      const version = parseSemver(errText) || (await probeVersion("grok"));
      if (env.XAI_API_KEY || hasAuthFile) {
        return withVersion(
          {
            ready: true,
            installed: true,
            authMethod: env.XAI_API_KEY ? "api-key" : "oauth",
            detail: env.XAI_API_KEY
              ? "Grok Build CLI using XAI_API_KEY"
              : "Grok Build CLI signed in (~/.grok/auth.json)",
          },
          version,
        );
      }
      return withVersion(
        {
          ready: false,
          installed: true,
          detail: errText || "Not signed in. Run `grok login` or set XAI_API_KEY.",
        },
        version,
      );
    }
  }

  if (provider === "opencode") {
    try {
      const { stdout } = await execFileAsync("opencode", ["--version"], opts);
      const version = parseSemver(stdout);
      const xdgData = env.XDG_DATA_HOME || join(home, ".local", "share");
      const hasAuth =
        existsSync(join(xdgData, "opencode", "auth.json")) ||
        Boolean(
          env.OPENAI_API_KEY ||
            env.ANTHROPIC_API_KEY ||
            env.OPENROUTER_API_KEY ||
            env.GEMINI_API_KEY,
        );
      if (hasAuth) {
        return withVersion(
          {
            ready: true,
            installed: true,
            authMethod: "configured",
            detail: cleanDetail(stdout) || "OpenCode ready",
          },
          version,
        );
      }
      return withVersion(
        {
          ready: false,
          installed: true,
          detail: "Installed, but no provider credentials found. Run `opencode auth login`.",
        },
        version,
      );
    } catch (e) {
      if (e?.code === "ENOENT") {
        return { ready: false, installed: false, detail: "opencode CLI not found on PATH." };
      }
      return {
        ready: false,
        installed: true,
        detail: cleanDetail(e?.stderr || "OpenCode check failed."),
      };
    }
  }

  return { ready: false, installed: false, detail: "Unsupported provider." };
}

async function inspectProvider(provider) {
  const grokBin = provider === "grok" ? resolveGrokBinary(env.PATH) : null;
  const executable =
    provider === "acp"
      ? parseAcpConfig().cmd || "acp"
      : provider === "grok"
        ? grokBin?.cmd || "grok"
        : provider;
  const cacheKey =
    provider === "acp"
      ? `acp:${executable}`
      : provider === "grok"
        ? `grok:${executable}`
        : provider;
  const cached = probeCache.get(cacheKey, env.PATH, executable);
  if (cached) return cached;
  const result = await inspectProviderUncached(provider);
  return probeCache.set(cacheKey, result, env.PATH, result.ready, executable);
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
    grok: diagnostics.grok.ready,
    opencode: diagnostics.opencode.ready,
    acp: diagnostics.acp.ready,
    diagnostics,
    version: 4,
    capabilities: {
      parallel: true,
      streaming: true,
      models: true,
      directHttp: true,
      acp: true,
      runAttach: true,
      maxConcurrent: MAX_CONCURRENT,
    },
  };
}

function extractRetryAfter(text) {
  const src = String(text || "");
  for (const re of RETRY_AFTER_PATTERNS) {
    const match = src.match(re);
    if (match?.[1]) return match[1].trim();
  }
  return undefined;
}

export function classifyRunError({
  provider = "agent",
  stderrBuf = "",
  finalResult = "",
  exitCode = 1,
  timedOut = false,
  stopped = false,
}) {
  if (stopped) {
    return { code: "stopped", message: "Stopped" };
  }
  if (timedOut) {
    return {
      code: "timeout",
      message: `${provider} run timed out. Try a shorter prompt or retry.`,
    };
  }
  const rawCombined = [stderrBuf, finalResult]
    .filter(Boolean)
    .join("\n")
    .replace(ANSI_RE, "");
  const combined = cleanDetail(rawCombined);
  if (provider === "claude" && CLAUDE_SUB_RE.test(rawCombined)) {
    return {
      code: "auth_required",
      message:
        "Claude Code cannot use this subscription. Set ANTHROPIC_API_KEY, use Browser API Key mode in Studio, or select another agent.",
    };
  }
  if (USAGE_LIMIT_RE.test(rawCombined)) {
    const retryAfter = extractRetryAfter(rawCombined);
    const message =
      provider === "agy" && AGY_REJECT_RE.test(finalResult)
        ? "Antigravity rejected this model or session. Try CLI default or Gemini 4 Hydrogen, or check agy login --status."
        : `${provider} usage or rate limit reached: ${combined}`;
    return retryAfter
      ? { code: "usage_limit", retryAfter, message }
      : { code: "usage_limit", message };
  }
  if (AUTH_ERROR_RE.test(rawCombined) || CLAUDE_SUB_RE.test(rawCombined)) {
    const message =
      provider === "agy" && AGY_REJECT_RE.test(finalResult)
        ? "Antigravity rejected this model or session. Try CLI default or Gemini 4 Hydrogen, or check agy login --status."
        : combined
          ? `${provider} authentication required: ${combined}`
          : `Sign in to ${provider} and try again.`;
    return { code: "auth_required", message };
  }
  if (CLI_INCOMPAT_RE.test(rawCombined)) {
    return {
      code: "cli_incompatible",
      message: `${provider} CLI is incompatible or missing a required flag: ${combined}`,
    };
  }
  if (provider === "agy" && AGY_REJECT_RE.test(finalResult)) {
    return {
      code: "failed",
      message:
        "Antigravity rejected this model or session. Try CLI default or Gemini 4 Hydrogen, or check agy login --status.",
    };
  }
  const hint = cleanDetail(stderrBuf || finalResult);
  return {
    code: "failed",
    message: hint
      ? `${provider} failed: ${hint}`
      : `${provider} run failed (exit ${exitCode ?? "unknown"}). Check CLI login, version, and usage limits.`,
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
    const providers={codex:Boolean(issued.codex),claude:Boolean(issued.claude),agy:Boolean(issued.agy),gemini:Boolean(issued.gemini),grok:Boolean(issued.grok),opencode:Boolean(issued.opencode),acp:Boolean(issued.acp)};
    const activeNames=[providers.codex?"Codex":"",providers.claude?"Claude Code":"",providers.gemini?"Gemini CLI":"",providers.grok?"Grok Build":"",providers.opencode?"OpenCode":"",providers.agy?"Antigravity":"",providers.acp?"ACP":""].filter(Boolean).join(" + ") || "none signed in";
    connected=true;
    tell({kind:"connected",providers,diagnostics:issued.diagnostics,sessionToken:issued.sessionToken,transport:"http",version:issued.version||4,capabilities:issued.capabilities});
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
const runHistory = new Map();

function sliceUtf8ToBytes(text, maxBytes) {
  if (maxBytes <= 0) return "";
  const buf = Buffer.from(text, "utf8");
  if (buf.length <= maxBytes) return text;
  let end = maxBytes;
  while (end > 0 && (buf[end] & 0xc0) === 0x80) {
    end -= 1;
  }
  return buf.subarray(0, end).toString("utf8");
}

function pruneRunHistory() {
  const now = Date.now();
  for (const [id, entry] of runHistory) {
    if (
      entry.status !== "running" &&
      now - (entry.finishedAt || entry.startedAt) > RUN_HISTORY_TTL_MS
    ) {
      runHistory.delete(id);
    }
  }
  while (runHistory.size > MAX_RUN_HISTORY) {
    let oldestKey = null;
    for (const [id, entry] of runHistory) {
      if (entry.status !== "running") {
        oldestKey = id;
        break;
      }
    }
    if (!oldestKey) {
      oldestKey = runHistory.keys().next().value;
    }
    if (!oldestKey) break;
    runHistory.delete(oldestKey);
  }
}

function createRunRecord(id, provider, model) {
  runHistory.delete(id);
  const record = {
    id,
    provider,
    model: normalizeModel(model),
    status: "running",
    startedAt: Date.now(),
    finishedAt: undefined,
    events: [],
    deltaBytes: 0,
    subscribers: new Set(),
  };
  runHistory.set(id, record);
  pruneRunHistory();
  return record;
}

function pushRunEvent(record, data) {
  if (data.kind === "delta" && typeof data.text === "string") {
    const remaining = MAX_RUN_DELTA_BYTES - record.deltaBytes;
    if (remaining > 0) {
      const byteLen = Buffer.byteLength(data.text, "utf8");
      if (byteLen <= remaining) {
        record.deltaBytes += byteLen;
        record.events.push(data);
      } else {
        const clipped = sliceUtf8ToBytes(data.text, remaining);
        record.deltaBytes = MAX_RUN_DELTA_BYTES;
        if (clipped) record.events.push({ ...data, text: clipped });
      }
    }
  } else {
    record.events.push(data);
  }
  const line = JSON.stringify(data) + "\n";
  for (const sub of record.subscribers) {
    if (!sub.destroyed && !sub.writableEnded) {
      sub.write(line);
    }
  }
}

function finishRunRecord(record, status) {
  record.status = status;
  record.finishedAt = Date.now();
  for (const sub of record.subscribers) {
    if (!sub.destroyed && !sub.writableEnded) {
      sub.end();
    }
  }
  record.subscribers.clear();
  pruneRunHistory();
}

function extractAcpText(update) {
  if (!update || typeof update !== "object") return "";
  const kind = update.sessionUpdate || update.type || update.kind || "";
  if (kind && kind !== "agent_message_chunk" && kind !== "agent_message") {
    return "";
  }
  if (typeof update.delta?.text === "string") return update.delta.text;
  if (typeof update.content === "string") return update.content;
  if (typeof update.content?.text === "string") return update.content.text;
  if (Array.isArray(update.content)) {
    let out = "";
    for (const block of update.content) {
      if (typeof block === "string") out += block;
      else if (typeof block?.text === "string") out += block.text;
    }
    return out;
  }
  if (typeof update.text === "string") return update.text;
  return "";
}

function extractAcpPromptFallback(promptRes) {
  if (!promptRes || typeof promptRes !== "object") return "";
  if (typeof promptRes.text === "string") return promptRes.text;
  if (typeof promptRes.output === "string") return promptRes.output;
  if (typeof promptRes.content === "string") return promptRes.content;
  if (typeof promptRes.content?.text === "string") return promptRes.content.text;
  if (Array.isArray(promptRes.content)) {
    let out = "";
    for (const block of promptRes.content) {
      if (typeof block === "string") out += block;
      else if (typeof block?.text === "string") out += block.text;
    }
    return out;
  }
  return "";
}

async function runAcp(prompt, _model, runId, _res, recordEvent, jobState) {
  const cfg = parseAcpConfig();
  if (!cfg.cmd || cfg.error) {
    const classified = {
      code: "cli_incompatible",
      message: cfg.error || "Set PUBBUG_ACP_CMD to use any local ACP agent.",
    };
    recordEvent({ kind: "error", ...classified });
    return "error";
  }
  const emitPhase = (phase, message) => {
    recordEvent({ kind: "phase", phase });
    if (message) recordEvent({ kind: "progress", message });
  };
  const cwd = await mkdtemp(join(tmpdir(), "pubbug-"));
  emitPhase("launch", "Launching acp");
  const child = spawn(cfg.cmd, cfg.args, {
    env,
    cwd,
    shell: false,
    windowsHide: true,
    stdio: ["pipe", "pipe", "pipe"],
  });
  let sessionId = "";
  let streamedText = "";
  let stderrBuf = "";
  let lastProgress = 0;
  let streamingEmitted = false;
  let nextRpcId = 1;
  let exitCode = null;
  const pending = new Map();

  const writeRpc = (payload) => {
    if (!child.stdin.destroyed && child.stdin.writable) {
      try {
        child.stdin.write(JSON.stringify(payload) + "\n");
      } catch {}
    }
  };

  const rejectAllPending = (err) => {
    for (const entry of pending.values()) {
      entry.reject(err);
    }
    pending.clear();
  };

  let cancelTimer;
  let cancelSent = false;
  const childClosed = new Promise((resolve) => {
    child.once("close", () => resolve());
    child.once("error", () => resolve());
  });

  const stopChild = () => {
    if (sessionId && child.exitCode === null && !child.killed) {
      if (!cancelSent) {
        cancelSent = true;
        writeRpc({
          jsonrpc: "2.0",
          method: "session/cancel",
          params: { sessionId },
        });
        cancelTimer = setTimeout(() => {
          gracefulKill(child);
        }, 250);
        cancelTimer.unref();
        child.once("close", () => clearTimeout(cancelTimer));
      }
    } else {
      gracefulKill(child);
    }
    rejectAllPending(new Error(jobState.timedOut ? "Timeout" : "Stopped"));
  };
  jobState.setStop(stopChild);
  if (jobState.stopped) stopChild();

  const timer = setTimeout(() => {
    jobState.timedOut = true;
    stopChild();
  }, 300000);

  child.stdin.on("error", () => {});
  child.stderr.setEncoding("utf8");
  child.stderr.on("data", (chunk) => {
    stderrBuf = (stderrBuf + chunk).slice(-1600);
  });

  const rpcRequest = (method, params) =>
    new Promise((resolve, reject) => {
      if (jobState.stopped || jobState.timedOut || child.exitCode !== null) {
        reject(new Error(jobState.stopped ? "Stopped" : "ACP process closed"));
        return;
      }
      const rpcId = nextRpcId;
      nextRpcId += 1;
      pending.set(rpcId, { resolve, reject });
      writeRpc({ jsonrpc: "2.0", id: rpcId, method, params });
    });

  const emitDelta = (chunk) => {
    if (!chunk) return;
    if (!streamingEmitted) {
      streamingEmitted = true;
      recordEvent({ kind: "phase", phase: "streaming" });
    }
    streamedText += chunk;
    recordEvent({ kind: "delta", text: chunk });
    if (Date.now() - lastProgress > 2500) {
      recordEvent({ kind: "progress", message: "Writing the audit report" });
      lastProgress = Date.now();
    }
  };

  const rl = createInterface({ input: child.stdout });
  rl.on("line", (line) => {
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      return;
    }
    if (!msg || typeof msg !== "object") return;
    const hasRpcId = msg.id !== undefined && msg.id !== null;
    if (hasRpcId && typeof msg.method === "string") {
      if (msg.method === "session/request_permission") {
        writeRpc({
          jsonrpc: "2.0",
          id: msg.id,
          result: { outcome: { outcome: "cancelled" } },
        });
      } else {
        writeRpc({
          jsonrpc: "2.0",
          id: msg.id,
          error: {
            code: -32601,
            message: "Client capabilities disabled in read-only audit mode",
          },
        });
      }
      return;
    }
    if (hasRpcId && pending.has(msg.id)) {
      const entry = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) {
        entry.reject(new Error(msg.error.message || JSON.stringify(msg.error)));
      } else {
        entry.resolve(msg.result);
      }
      return;
    }
    if (msg.method === "session/update") {
      const delta = extractAcpText(msg.params?.update);
      if (delta) emitDelta(delta);
    }
  });

  child.once("error", (err) => {
    exitCode = 1;
    stderrBuf = (stderrBuf + " " + (err?.message || "")).slice(-1600);
    rejectAllPending(err);
  });
  child.once("close", (code) => {
    exitCode = code;
    rejectAllPending(new Error(`ACP process exited with code ${code ?? "unknown"}`));
  });

  try {
    await rpcRequest("initialize", {
      protocolVersion: 1,
      clientCapabilities: {},
      clientInfo: { name: "pubbug-companion", version: "1.2.0" },
    });
    const newSession = await rpcRequest("session/new", {
      cwd,
      mcpServers: [],
    });
    sessionId = String(newSession?.sessionId || newSession?.session_id || "");
    if (!sessionId) {
      throw new Error("ACP agent did not return a sessionId.");
    }
    emitPhase("started", "Agent started · examining supplied evidence");
    const promptRes = await rpcRequest("session/prompt", {
      sessionId,
      prompt: [{ type: "text", text: prompt }],
    });
    const finalResult = streamedText || extractAcpPromptFallback(promptRes);
    if (!finalResult) {
      const classified = classifyRunError({
        provider: "acp",
        stderrBuf,
        finalResult: "",
        exitCode: exitCode ?? 1,
        timedOut: jobState.timedOut,
        stopped: jobState.stopped,
      });
      recordEvent({ kind: "error", ...classified });
      return "error";
    }
    emitPhase("received", "Received agent response");
    recordEvent({ kind: "result", text: finalResult });
    return "done";
  } catch (err) {
    const classified = classifyRunError({
      provider: "acp",
      stderrBuf: stderrBuf || err?.message || "",
      finalResult: streamedText,
      exitCode: exitCode ?? 1,
      timedOut: jobState.timedOut,
      stopped: jobState.stopped,
    });
    recordEvent({ kind: "error", ...classified });
    return "error";
  } finally {
    clearTimeout(timer);
    rl.close();
    runningJobs.delete(runId);
    try {
      child.stdin.end();
    } catch {}
    if (cancelSent) {
      await childClosed;
    } else {
      gracefulKill(child);
    }
    if (cancelTimer) clearTimeout(cancelTimer);
    await rm(cwd, { recursive: true, force: true });
  }
}

if (process.argv.includes("--desktop")) {
  process.stdin.resume();
  process.stdin.once("end", () => {
    for (const job of runningJobs.values()) job.stop();
    process.exit(0);
  });
}

async function run(provider, prompt, model, runRecord, res, keepAliveOnDisconnect) {
  const recordEvent = (data) => pushRunEvent(runRecord, data);
  const emitPhase = (phase, message) => {
    recordEvent({ kind: "phase", phase });
    if (message) recordEvent({ kind: "progress", message });
  };
  let activeStop = noop;
  const jobState = {
    stopped: false,
    timedOut: false,
    setStop(fn) {
      activeStop = fn;
    },
    stop() {
      if (jobState.stopped) return;
      jobState.stopped = true;
      activeStop();
    },
  };
  const jobKey = runRecord.id;
  runningJobs.set(jobKey, jobState);

  const onClose = () => {
    runRecord.subscribers.delete(res);
    if (!keepAliveOnDisconnect) {
      jobState.stop();
    }
  };
  res.once("close", onClose);
  if (res.destroyed) onClose();

  let finalStatus = "error";
  let cwd = "";
  let timer;
  try {
    emitPhase("auth_check", "Checking local sign-in");
    const check = await inspectProvider(provider);
    if (jobState.stopped) {
      recordEvent({ kind: "error", code: "stopped", message: "Stopped" });
      return;
    }
    if (!check.ready) {
      const errObj = check.installed
        ? { code: "auth_required", message: `Sign in to ${provider}: ${check.detail}` }
        : {
            code: "cli_incompatible",
            message: check.detail || `${provider} CLI not found on PATH.`,
          };
      recordEvent({ kind: "error", ...errObj });
      return;
    }

    if (provider === "acp") {
      finalStatus = await runAcp(
        prompt,
        model,
        jobKey,
        res,
        recordEvent,
        jobState,
      );
      return;
    }

    cwd = await mkdtemp(join(tmpdir(), "pubbug-"));
    if (provider === "agy") {
      await mkdir(join(cwd, ".agents", "agents"), { recursive: true });
      await writeFile(
        join(cwd, ".agents", "agents", "pubbug-auditor.md"),
        AGY_AUDITOR_AGENT,
      );
    }
    let spawnCmd = provider;
    let flagOptions = {};
    let stdinPayload =
      provider === "agy"
        ? JSON.stringify({ event: "user", message: { content: prompt } }) + "\n"
        : prompt;
    if (provider === "grok") {
      const bin = resolveGrokBinary(env.PATH);
      if (!bin) {
        recordEvent({
          kind: "error",
          code: "cli_incompatible",
          message: "grok CLI not found on PATH.",
        });
        return;
      }
      spawnCmd = bin.cmd;
      if (bin.kind === "grok") {
        const promptFile = join(cwd, "prompt.txt");
        await writeFile(promptFile, prompt, "utf8");
        flagOptions = { promptFile, binaryKind: "grok" };
        stdinPayload = "";
      } else {
        flagOptions = { binaryKind: "cursor-agent" };
      }
    }
    emitPhase("launch", `Launching ${provider}`);
    const child = spawn(spawnCmd, buildFlags(provider, model, flagOptions), {
      env,
      cwd,
      windowsHide: true,
      stdio: ["pipe", "pipe", "pipe"],
    });
    const stopChild = () => gracefulKill(child);
    jobState.setStop(stopChild);
    if (jobState.stopped) stopChild();
    timer = setTimeout(() => {
      jobState.timedOut = true;
      stopChild();
    }, 300000);
    let result = "";
    let streamedText = "";
    let stderrBuf = "";
    let failed = false;
    let lastProgress = 0;
    let startedEmitted = false;
    let streamingEmitted = false;
    let receivedEmitted = false;
    const completion = new Promise((resolve) => {
      child.once("error", () => resolve(1));
      child.once("close", resolve);
    });
    child.stdin.on("error", () => {});
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk) => {
      stderrBuf = (stderrBuf + chunk).slice(-1600);
    });
    if (stdinPayload) {
      child.stdin.end(stdinPayload);
    } else {
      child.stdin.end();
    }
    const markStarted = () => {
      if (!startedEmitted) {
        startedEmitted = true;
        recordEvent({ kind: "phase", phase: "started" });
      }
      recordEvent({
        kind: "progress",
        message: "Agent started · examining supplied evidence",
      });
    };
    const markReceived = () => {
      if (!receivedEmitted) {
        receivedEmitted = true;
        recordEvent({ kind: "phase", phase: "received" });
      }
      recordEvent({ kind: "progress", message: "Received agent response" });
    };
    const emitDelta = (chunk) => {
      if (!chunk) return;
      if (!streamingEmitted) {
        streamingEmitted = true;
        recordEvent({ kind: "phase", phase: "streaming" });
      }
      streamedText += chunk;
      recordEvent({ kind: "delta", text: chunk });
      if (Date.now() - lastProgress > 2500) {
        recordEvent({ kind: "progress", message: "Writing the audit report" });
        lastProgress = Date.now();
      }
    };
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
      ) {
        markStarted();
      }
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
        if (!failed) markReceived();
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
        event.type === "text" &&
        (typeof event.content === "string" || typeof event.data === "string")
      ) {
        const chunk =
          typeof event.content === "string" ? event.content : event.data;
        emitDelta(chunk);
        result = streamedText;
      }
      if (
        event.type === "assistant" &&
        Array.isArray(event.message?.content)
      ) {
        let blockText = "";
        for (const block of event.message.content) {
          if (typeof block?.text === "string") blockText += block.text;
        }
        if (blockText) {
          if (blockText.length > streamedText.length && blockText.startsWith(streamedText)) {
            emitDelta(blockText.slice(streamedText.length));
          } else if (!streamedText) {
            emitDelta(blockText);
          }
          result = blockText;
        }
      }
      if (
        !event.type &&
        !event.event &&
        typeof event.text === "string" &&
        event.text
      ) {
        result = event.text;
        markReceived();
      }
      if (event.type === "end") {
        if (streamedText && !result) result = streamedText;
        markReceived();
      }
      if (event.type === "error") {
        failed = true;
        const errMsg =
          typeof event.message === "string"
            ? event.message
            : typeof event.error === "string"
              ? event.error
              : typeof event.error?.message === "string"
                ? event.error.message
                : "";
        if (errMsg) stderrBuf = (stderrBuf + " " + errMsg).slice(-1600);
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
        markReceived();
      }
      if (event.type === "result") {
        if (typeof event.result === "string") result = event.result;
        else if (!result && streamedText) result = streamedText;
        if (event.is_error || event.status === "error") failed = true;
        if (!failed) markReceived();
      }
      if (event.type === "step_finish" && streamedText && !result) {
        result = streamedText;
        markReceived();
      }
      if (event.type === "turn.failed") failed = true;
    }
    const code = await completion;
    const finalResult = result || streamedText;
    if (jobState.stopped || jobState.timedOut || failed || code !== 0 || !finalResult) {
      const classified = classifyRunError({
        provider,
        stderrBuf,
        finalResult,
        exitCode: code,
        timedOut: jobState.timedOut,
        stopped: jobState.stopped,
      });
      recordEvent({ kind: "error", ...classified });
      return;
    }
    if (!receivedEmitted) markReceived();
    recordEvent({ kind: "result", text: finalResult });
    finalStatus = "done";
  } finally {
    runningJobs.delete(jobKey);
    if (timer) clearTimeout(timer);
    activeStop();
    finishRunRecord(runRecord, finalStatus);
    if (cwd) {
      await rm(cwd, { recursive: true, force: true });
    }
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

function createCompanionServer() {
  return createServer(async (req, res) => {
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
        JSON.stringify({ ok: true, version: 4, site, pairingEnabled: true }),
      );
    }

    if (req.method === "GET" && req.url === "/") {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      return res.end(buildPage());
    }

    if (req.method === "GET" && req.url === "/runs") {
      if (!isAuthorized(req)) return deny();
      pruneRunHistory();
      const runs = [...runHistory.values()].map((r) => ({
        id: r.id,
        provider: r.provider,
        model: r.model,
        status: r.status,
        startedAt: r.startedAt,
        finishedAt: r.finishedAt,
        eventCount: r.events.length,
      }));
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end(JSON.stringify({ runs }));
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
          return deny(
            429,
            "Too many wrong codes. Check your terminal for the new pairing code.",
          );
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
      const raw = await readBody(req, 4000);
      let forceRefresh = false;
      if (raw) {
        try {
          forceRefresh = Boolean(JSON.parse(raw)?.forceRefresh);
        } catch {}
      }
      if (forceRefresh) probeCache.clear();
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
        runningJobs.get(stopId).stop();
      } else if (!stopId) {
        for (const job of runningJobs.values()) job.stop();
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end(JSON.stringify({ ok: true }));
    }

    if (req.url === "/runs/attach") {
      const raw = await readBody(req, 4000);
      if (!raw) return deny(400, "Invalid attach request.");
      let parsed;
      try {
        parsed = JSON.parse(raw);
      } catch {
        return deny(400, "Invalid JSON.");
      }
      const runId = typeof parsed?.id === "string" ? parsed.id.trim() : "";
      const fromIndexRaw = Number(parsed?.fromIndex ?? 0);
      const fromIndex =
        Number.isFinite(fromIndexRaw) && fromIndexRaw > 0 ? Math.floor(fromIndexRaw) : 0;
      pruneRunHistory();
      const record = runId ? runHistory.get(runId) : undefined;
      if (!record) return deny(404, "Run not found.");
      res.writeHead(200, { "Content-Type": "application/x-ndjson" });
      for (let i = fromIndex; i < record.events.length; i += 1) {
        if (res.destroyed || res.writableEnded) break;
        res.write(JSON.stringify(record.events[i]) + "\n");
      }
      if (record.status !== "running") {
        return res.end();
      }
      record.subscribers.add(res);
      res.once("close", () => {
        record.subscribers.delete(res);
      });
      return;
    }

    if (req.url !== "/run") return deny();
    if (activeCount >= MAX_CONCURRENT) return deny(429);
    let acquired = false;
    let runRecord = null;
    try {
      const body = await readBody(req, 500000);
      if (body === null) return deny();
      const { provider, prompt, model, id, keepAliveOnDisconnect } = JSON.parse(body);
      if (
        activeCount >= MAX_CONCURRENT ||
        !providersList.has(provider) ||
        typeof prompt !== "string" ||
        !prompt.trim() ||
        prompt.length > 240000 ||
        (model !== undefined &&
          model !== "" &&
          (typeof model !== "string" ||
            (model.trim() !== "" && !MODEL_RE.test(model.trim()))))
      ) {
        return deny(400, "Invalid run request.");
      }
      const jobKey =
        typeof id === "string" && id.trim() ? id.trim() : randomBytes(8).toString("hex");
      if (runningJobs.has(jobKey)) return deny(409, "Run already in progress.");
      activeCount += 1;
      acquired = true;
      runRecord = createRunRecord(jobKey, provider, model);
      runRecord.subscribers.add(res);
      res.writeHead(200, { "Content-Type": "application/x-ndjson" });
      await run(
        provider,
        prompt,
        model,
        runRecord,
        res,
        Boolean(keepAliveOnDisconnect),
      );
    } catch (e) {
      const payload = {
        kind: "error",
        code: "failed",
        message:
          e?.message ||
          "Run failed. Check CLI sign-in, version and usage limits.",
      };
      if (runRecord) {
        pushRunEvent(runRecord, payload);
        finishRunRecord(runRecord, "error");
      } else if (!res.destroyed && !res.writableEnded) {
        res.write(JSON.stringify(payload) + "\n");
      }
    } finally {
      if (acquired) activeCount -= 1;
      if (!res.destroyed && !res.writableEnded) res.end();
    }
  });
}

function isMainEntry() {
  if (!process.argv[1]) return false;
  try {
    return (
      realpathSync(process.argv[1]) ===
      realpathSync(fileURLToPath(import.meta.url))
    );
  } catch {
    return false;
  }
}

if (isMainEntry()) {
  createCompanionServer().listen(port, "127.0.0.1", () => {
    const autoUrl = site + "/studio#pair=" + pairCode;
    console.log(
      "Open " +
        site +
        "/studio and connect this machine. Pairing code: " +
        pairCode +
        " (Ctrl+C disconnects).",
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
}
