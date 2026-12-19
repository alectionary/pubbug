import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { require } from "./load-engine.mjs";

test("revision summaries compare Git versions privately and distinguish missing coverage", () => {
  const cwd = mkdtempSync(join(tmpdir(), "revision-"));
  try {
    const git = (...args) => execFileSync("git", args, {cwd}).toString().trim();
    git("init", "-q");
    const file = "paper.md";
    const run = text => {
      writeFileSync(join(cwd, file), text);
      git("add", file);
      git("-c", "user.email=test@example.org", "-c", "user.name=Test", "commit", "-qm", "revision");
      const result = spawnSync(process.execPath, [resolve("bin/revision.mjs"), file, base], {cwd, encoding:"utf8", env:{...process.env, GITHUB_ACTIONS:"true", GITHUB_STEP_SUMMARY:""}});
      assert.doesNotMatch(result.stdout + result.stderr, /PRIVATE|75\.0%/);
      return result;
    };
    let base = "";
    assert.equal(run("PRIVATE 3 of 8 (75.0%) responded.").status, 1);
    base = git("rev-parse", "HEAD");
    assert.match(run("\nPRIVATE 3 of 8 (75.0%) responded.").stdout, /Repeated: 1/);
    const fixed = run("PRIVATE 3 of 8 (37.5%) responded.");
    assert.equal(fixed.status, 0);
    assert.match(fixed.stdout, /No longer detected: 1/);
    assert.equal(run("PRIVATE no numbers").status, 2);
    base = "invalid";
    assert.equal(run("PRIVATE draft").status, 3);
  } finally {
    rmSync(cwd, {recursive:true, force:true});
  }
});

test("revision comparison consumes each flag once", () => {
  const { compareFlags } = require("../src/lib/domain/revision-check.ts");
  assert.deepEqual(compareFlags(["a","b"], ["a","a"]), {added:[false,true], fresh:1, repeated:1, missing:1});
});
