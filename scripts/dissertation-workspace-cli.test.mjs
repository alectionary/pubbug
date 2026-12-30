import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { createInterface } from "node:readline";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { runDissertationCli } from "../bin/dissertation.mjs";

const ROOT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const PUBBUG_CLI = join(ROOT_DIR, "bin", "pubbug.mjs");

async function withTempDir(prefix, fn) {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  try {
    return await fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

async function captureLogs(fn) {
  const origLog = console.log;
  const origErr = console.error;
  const out = [];
  const err = [];
  console.log = (...a) => out.push(a.join(" "));
  console.error = (...a) => err.push(a.join(" "));
  try {
    const code = await fn();
    return { code, stdout: out.join("\n"), stderr: err.join("\n") };
  } finally {
    console.log = origLog;
    console.error = origErr;
  }
}

test("pubbug version --json advertises dissertation-workspace capability", () => {
  const stdout = execFileSync(process.execPath, [PUBBUG_CLI, "version", "--json"], {
    encoding: "utf8",
  });
  const parsed = JSON.parse(stdout);
  assert.equal(parsed.name, "pubbug");
  assert.match(parsed.engineHash, /^[a-f0-9]{16}$/);
  assert.ok(parsed.capabilities.includes("dissertation-workspace"));
  assert.ok(parsed.capabilities.includes("dissertation"));
});

test("pubbug dissertation --help exits 0 and documents workspace + ad hoc commands", async () => {
  const res = await captureLogs(() => runDissertationCli(["--help"]));
  assert.equal(res.code, 0);
  assert.match(res.stdout, /pubbug dissertation init/i);
  assert.match(res.stdout, /screen-references/i);
  assert.match(res.stdout, /import-url/i);
});

test("pubbug dissertation supports ad hoc no-DOI check, init, status, screen-references, and export", async () => {
  await withTempDir("pubbug-dw-cli-", async (dir) => {
    const draft = join(dir, "thesis.md");
    writeFileSync(
      draft,
      [
        "# Chapter 1: Empirical Findings",
        "Table 1.1: Cohort Summary",
        "We tested t(38) = 4.20, p = 0.45 for N = 40 participants.",
        "See also DOI 10.1038/s41586-020-2649-2 and PMID: 32939066.",
      ].join("\n"),
      "utf8",
    );

    const adhoc = await captureLogs(() => runDissertationCli(["check", draft, "--json"]));
    assert.equal(adhoc.code, 2);
    const adhocParsed = JSON.parse(adhoc.stdout);
    assert.equal(adhocParsed.adhoc, true);
    assert.ok(adhocParsed.totalFlags >= 1);

    const init = await captureLogs(() =>
      runDissertationCli(["init", dir, "--mode", "author_draft", "--json"]),
    );
    assert.equal(init.code, 0);

    const status = await captureLogs(() => runDissertationCli(["status", dir, "--json"]));
    assert.equal(status.code, 0);
    const statusObj = JSON.parse(status.stdout);
    assert.equal(statusObj.manifest.mode, "author_draft");

    const screen = await captureLogs(() =>
      runDissertationCli(["screen-references", "--dir", dir, "--json"]),
    );
    assert.equal(screen.code, 0);
    const screenObj = JSON.parse(screen.stdout);
    assert.equal(screenObj.eligible, true);
    assert.ok(screenObj.url.startsWith("https://pubbug.org/screen?ids="));
    assert.equal(screenObj.count, 2);

    const exp = await captureLogs(() =>
      runDissertationCli(["export", "--dir", dir, "--format", "codecheck-yml", "--json"]),
    );
    assert.equal(exp.code, 0);
    assert.equal(JSON.parse(exp.stdout).format, "codecheck-yml");
  });
});

test("pubbug dissertation ui invokes startServer with DI without spawning a live listener", async () => {
  let received = null;
  const res = await captureLogs(() =>
    runDissertationCli(["app", "--port", "4455"], {
      startServer: async (dir, opts) => {
        received = { dir, opts };
        return { url: `http://127.0.0.1:${opts.port}` };
      },
    }),
  );
  assert.equal(res.code, null);
  assert.equal(received.dir, null);
  assert.equal(received.opts.startOnHub, true);
  assert.equal(received.opts.port, 4455);
  assert.match(res.stdout, /127\.0\.0\.1:4455/);
});

test("the public CLI keeps the dissertation server running", { timeout: 30000 }, async () => {
  await withTempDir("pubbug-ui-", async (dir) => {
    const child = spawn(process.execPath, [PUBBUG_CLI, "dissertation", "app", "--port", "0"], {
      cwd: dir,
      stdio: ["ignore", "pipe", "inherit"],
      timeout: 25000,
    });
    try {
      for await (const line of createInterface({ input: child.stdout })) {
        const url = line.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
        if (!url) continue;
        const response = await fetch(url);
        assert.equal(response.status, 200);
        assert.match(await response.text(), /<!doctype html/i);
        return;
      }
      assert.fail("Workspace exited before reporting its address");
    } finally {
      child.kill();
    }
  });
});
