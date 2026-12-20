#!/usr/bin/env node
import { execFile } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { chmod, lstat, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";

const execute = promisify(execFile);
const digest = data => createHash("sha256").update(data).digest("hex");
const id = /^[a-zA-Z][a-zA-Z0-9_.-]{0,63}$/;
const decimal = /^[+-]?\d{1,40}(?:\.\d{1,40})?$/;

function requireThat(condition, message) {
  if (!condition) throw Error(message);
}

function fixed(value) {
  requireThat(typeof value === "string" && decimal.test(value), "Use signed or unsigned decimal strings without exponents.");
  const [whole, fraction = ""] = value.split(".");
  return BigInt(whole + fraction.padEnd(40, "0"));
}

function validate(plan, manuscript) {
  requireThat(["docker", "podman"].includes(plan.runtime), "Choose docker or podman.");
  requireThat(typeof plan.image === "string" && /^[a-zA-Z0-9][a-zA-Z0-9._:/@-]{0,254}$/.test(plan.image), "Supply a local image.");
  requireThat(Array.isArray(plan.command) && plan.command.length > 0 && plan.command.every(s => typeof s === "string" && s.length <= 2048 && !s.includes("\0")) && /^\/[a-zA-Z0-9_./-]+$/.test(plan.command[0]), "Supply an absolute executable and argument array.");
  requireThat(Array.isArray(plan.files) && plan.files.length > 0 && plan.files.length <= 100 && new Set(plan.files).size === plan.files.length && !plan.files.includes(plan.manuscript), "List 1 to 100 distinct analysis files separately from the manuscript.");
  requireThat(Array.isArray(plan.results) && plan.results.length > 0 && plan.results.length <= 100, "Declare 1 to 100 results.");
  const keys = new Set();
  for (const { key, quote, printed, tolerance = "0" } of plan.results) {
    requireThat(typeof key === "string" && id.test(key) && !keys.has(key), "Use a different short identifier for each result.");
    keys.add(key);
    requireThat(typeof quote === "string" && quote.length >= 5 && quote.length <= 500 && manuscript.includes(quote) && manuscript.indexOf(quote) === manuscript.lastIndexOf(quote), "Each quote must occur exactly once in the manuscript.");
    fixed(printed);
    requireThat(fixed(tolerance) >= 0n, "Absolute tolerance cannot be negative.");
    const start = manuscript.indexOf(quote);
    const surrounding = manuscript.slice(Math.max(0, start - 8), start + quote.length + 8);
    const offset = Math.min(start, 8);
    const tokens = [...surrounding.matchAll(/[+−-]?(?:\d+(?:[.,]\d+)*|\.\d+)(?:[eE][+-]?\d+)?/g)].filter(m => m.index >= offset && m.index + m[0].length <= offset + quote.length);
    requireThat(tokens.filter(t => t[0] === printed).length === 1, "The printed number must occur exactly once in its quote.");
  }
}

function compare(results, output) {
  const values = new Map();
  for (const line of output.split(/\r?\n/)) {
    if (!line.startsWith("PUBBUG ")) continue;
    const [key, value, ...extra] = line.slice(7).split("=");
    requireThat(id.test(key) && !extra.length && !values.has(key) && results.some(r => r.key === key), "Unexpected or repeated result.");
    fixed(value);
    values.set(key, value);
  }
  return results.map(({ key, printed, tolerance = "0" }) => {
    requireThat(values.has(key), "Missing result " + key);
    const actual = values.get(key);
    const delta = fixed(actual) - fixed(printed);
    const matches = (delta < 0n ? -delta : delta) <= fixed(tolerance);
    return { key, printed, actual, tolerance, matches };
  });
}

async function localRuntime(runtime, args, signal) {
  const host = process.env.DOCKER_HOST || "unix:///var/run/docker.sock";
  const docker = runtime === "docker";
  requireThat(!docker || /^unix:\/\/\/[^\n]+$/.test(host), "Use a local Docker socket.");
  const start = docker ? ["--host", host] : ["--remote=false"];
  const { stdout } = await execute(runtime, [...start, ...args], {
    timeout: args[0] === "run" ? 120000 : 15000,
    killSignal: "SIGKILL",
    maxBuffer: 1024 * 1024,
    signal,
    env: { PATH: process.env.PATH, HOME: process.env.HOME, XDG_RUNTIME_DIR: process.env.XDG_RUNTIME_DIR },
  }).catch(() => {
    throw Error("The local runtime failed or exceeded its limits. Check the image, command and runtime configuration.");
  });
  return stdout;
}

export async function reproduce(file, runtime = localRuntime, signal) {
  const root = await realpath(dirname(resolve(file)));
  async function load(name, limit) {
    requireThat(typeof name === "string" && /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,150}$/.test(name), "Use simple filenames beside the plan.");
    const path = join(root, name);
    const stat = await lstat(path);
    requireThat(stat.isFile() && stat.nlink === 1 && stat.size <= limit, "Expected a regular file within the input size limit.");
    return readFile(path);
  }
  const raw = await load(basename(file), 128 * 1024);
  const plan = JSON.parse(raw.toString("utf8"));
  const manuscript = await load(plan.manuscript, 8 * 1024 * 1024);
  validate(plan, new TextDecoder("utf8", { fatal: true }).decode(manuscript));
  const inspection = await runtime(plan.runtime, ["image", "inspect", plan.image], signal);
  const [image] = JSON.parse(inspection);
  requireThat(/^(sha256:)?[a-f0-9]{64}$/.test(image?.Id) && image.Config && !Object.keys(image.Config.Volumes ?? {}).length, "Use a local image without declared volumes.");
  const dir = await mkdtemp(join(tmpdir(), "pubbug-"));
  const name = "pubbug-" + randomUUID();
  try {
    const inputs = join(dir, "inputs");
    await mkdir(inputs, { mode: 0o755 });
    await chmod(inputs, 0o755);
    requireThat(!/[,\r\n"]/.test(inputs), "Use a simple temporary directory path.");
    const lines = ["PubBug local reproduction", "Image " + image.Id, "Plan SHA256 " + digest(raw), "Manuscript SHA256 " + digest(manuscript)];
    let remaining = 128 * 1024 * 1024;
    for (const path of plan.files) {
      const data = await load(path, remaining);
      remaining -= data.length;
      await writeFile(join(inputs, path), data, { flag: "wx" });
      await chmod(join(inputs, path), 0o444);
      lines.push(path + " SHA256 " + digest(data));
    }
    const args = [
      "run", "--name", name, "--pull=never", "--network=none", "--read-only",
      "--user=65534:65534", "--cap-drop=ALL", "--security-opt=no-new-privileges",
      "--cpus=1", "--memory=1g", "--memory-swap=1g", "--pids-limit=64",
      "--log-driver=none", "--no-healthcheck", "--init", "--workdir=/tmp", "--env=HOME=/tmp",
      "--tmpfs=/tmp:rw,noexec,nosuid,nodev,size=128m,mode=1777",
      "--mount", "type=bind,src=" + inputs + ",dst=/inputs,readonly",
      "--entrypoint", plan.command[0], image.Id, ...plan.command.slice(1),
    ];
    async function clean() {
      try {
        await runtime(plan.runtime, ["rm", "--force", name]);
      } catch {
        throw Error("Could not confirm cleanup. Check " + plan.runtime + " ps -a for " + name + ".");
      }
    }
    const output = await runtime(plan.runtime, args, signal).finally(clean);
    const results = compare(plan.results, output);
    for (const r of results) {
      lines.push([r.matches ? "Within tolerance" : "Difference", r.key, "printed " + r.printed, "analysis " + r.actual, "absolute tolerance " + r.tolerance].join(" · "));
    }
    lines.push("Only declared outputs were compared. Agreement does not verify the code, data, chosen tolerance or scientific interpretation.");
    return { report: lines.join("\n") + "\n", matches: results.every(r => r.matches) };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const controller = new AbortController();
  for (const sig of ["SIGINT", "SIGTERM"]) process.once(sig, () => controller.abort());
  try {
    requireThat(process.argv.length === 3, "Use node bin/reproduce.mjs plan.json");
    const result = await reproduce(process.argv[2], localRuntime, controller.signal);
    process.stdout.write(result.report);
    process.exitCode = result.matches ? 0 : 1;
  } catch (error) {
    console.error(error.code || error instanceof SyntaxError ? "Reproduction failed. Check local runtime, inputs, execution limits and output format." : error.message);
    process.exitCode = 2;
  }
}
