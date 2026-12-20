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

test("GitLab job pins the checker, quotes draft paths and uses the merge request base", () => {
  const { gitlabWorkflow } = require("../src/lib/manuscript-workflow.ts");
  const ref = "ab".repeat(20);
  const job = gitlabWorkflow(ref,"../drafts/My paper.qmd");
  assert.ok(job.includes("pubbug.git " + ref));
  assert.match(job,/DRAFT: "drafts\/My paper.qmd"/);
  assert.match(job,/CI_MERGE_REQUEST_DIFF_BASE_SHA:-\$\{CI_COMMIT_BEFORE_SHA:-/);
  assert.match(job,/GIT_DEPTH: "0"/);
  assert.doesNotMatch(gitlabWorkflow("bad\nref","evil;\n$(uname).md"),/bad|\$\(uname\)/);
  assert.equal(spawnSync("sh",["-n"],{input:job.split("    - |\n")[1]}).status,0);
});

test("notebook summaries ignore outputs and code, report the cell, and stay private on GitLab", () => {
  const cwd = mkdtempSync(join(tmpdir(),"revision-notebook-"));
  try {
    const file = "test.ipynb";
    const git = (...args) => execFileSync("git", args, {cwd}).toString().trim();
    git("init","-q");
    const run = (cells,base="") => {
      writeFileSync(join(cwd,file),JSON.stringify({cells}));
      git("add",file);
      git("-c","user.email=test@example.org","-c","user.name=Test","commit","-qm","notebook");
      const result = spawnSync(process.execPath,[resolve("bin/revision.mjs"),file,base,"--local"],{cwd,encoding:"utf8",env:{GITLAB_CI:"true"}});
      assert.doesNotMatch(result.stdout + result.stderr,/PRIVATE|75\.0%|source|quote/);
      return result;
    };
    const code = {cell_type:"code",source:"PRIVATE 3 of 8 (75.0%)",outputs:["4 of 8 (25%)"]};
    const first = run([code,{cell_type:"markdown",source:["PRIVATE\n","3 of 8 (75.0%)"]}]);
    assert.equal(first.status,1);
    assert.match(first.stdout,/Flags: 1.*[\s\S]*cell 2 near line 2/);
    const fixed = run([code,{cell_type:"markdown",source:"3 of 8 (37.5%)"}],git("rev-parse","HEAD"));
    assert.equal(fixed.status,0);
    assert.match(fixed.stdout,/No longer detected: 1/);
    assert.equal(run([code]).status,2);
    assert.equal(run([{cell_type:"markdown",source:[42]}]).status,3);
  } finally { rmSync(cwd,{recursive:true,force:true}); }
});

test("Quarto and R Markdown skip code chunks and preserve study review line numbers", () => {
  const cwd = mkdtempSync(join(tmpdir(),"revision-prose-"));
  try {
    for (const file of ["study.qmd","study.Rmd"]) {
      writeFileSync(join(cwd,file),[
        "```{r}","3 of 8 (75%)","```",
        "Of 20 patients, 10 left. The remaining 11 of 20 completed follow-up.",
        "Among 120 unique patients, 100 were in the training set and 30 in the test set.",
        "We performed 20 unadjusted tests at alpha = 0.05.",
      ].join("\n"));
      const result = spawnSync(process.execPath,[resolve("bin/revision.mjs"),file],{cwd,encoding:"utf8",env:{}});
      assert.equal(result.status,1);
      assert.match(result.stdout,/Flags: 2/);
      assert.match(result.stdout,/remaining count near line 4/);
      assert.match(result.stdout,/study design risk near line 5/);
      assert.match(result.stdout,/Additional sensitivity calculations: 1/);
    }
  } finally { rmSync(cwd,{recursive:true,force:true}); }
});
