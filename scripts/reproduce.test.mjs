import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, rm, symlink, readdir, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { reproduce } from "../bin/reproduce.mjs";

const deny = async () => assert.fail("runtime must not run");
const image = "sha256:" + "a".repeat(64);
async function fixture(t, changes = {}) {
  const dir = await mkdtemp(join(tmpdir(), "repro-test-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const plan = {
    runtime: "docker",
    image: "python:3.12-alpine",
    command: ["/bin/sh", "/inputs/run.sh"],
    manuscript: "draft.txt",
    files: ["run.sh"],
    results: [{ key: "mean", quote: "Mean score was 0.30.", printed: "0.30", tolerance: "0.01" }],
    ...changes,
  };
  await writeFile(join(dir, "draft.txt"), "Private text. Mean score was 0.30.");
  await writeFile(join(dir, "run.sh"), 'set -eu\ntest "$(id -u)" = 65534\ntest ! -w /inputs/run.sh\ntest ! -w /etc\ntest -w /tmp\ntest ! -e /inputs/draft.txt\necho PUBBUG mean=0.31\n');
  await writeFile(join(dir, "plan.json"), JSON.stringify(plan));
  return join(dir, "plan.json");
}

function fake(onRun, cleanup = async () => {}) {
  return async (runtime, args, signal) => {
    assert.equal(runtime, "docker");
    if (args[0] === "image") return JSON.stringify([{ Id: image, Config: {} }]);
    if (args[0] === "rm") return cleanup(args, signal);
    return onRun(args);
  };
}

test("isolates only the chosen files and compares exact decimals without echoing private text", async t => {
  const file = await fixture(t);
  let name, inputs;
  const result = await reproduce(file, fake(async args => {
    name = args[2];
    for (const arg of ["--pull=never", "--network=none", "--read-only", "--cap-drop=ALL", "--security-opt=no-new-privileges", "--user=65534:65534", "--pids-limit=64", "--cpus=1", "--memory=1g", "--log-driver=none", image]) assert.ok(args.includes(arg), arg);
    const mount = args[args.indexOf("--mount") + 1];
    inputs = /^type=bind,src=(.+),dst=\/inputs,readonly$/.exec(mount)[1];
    assert.deepEqual(await readdir(inputs), ["run.sh"]);
    return "Private text\nPUBBUG mean=0.31\n";
  }, async args => assert.deepEqual(args, ["rm", "--force", name])));
  assert.ok(result.matches);
  assert.match(result.report, /printed 0.30 · analysis 0.31/);
  assert.doesNotMatch(result.report, /Private text|Mean score/);
  await assert.rejects(readdir(inputs), { code: "ENOENT" });
  const mismatch = await reproduce(file, fake(() => "PUBBUG mean=0.3100000000000000001"));
  assert.equal(mismatch.matches, false);
});

test("rejects incomplete or ambiguous output and cleans up even on timeout", async t => {
  const file = await fixture(t);
  for (const output of ["", "PUBBUG mean=1\nPUBBUG mean=2", "PUBBUG mean=NaN", "PUBBUG other=1", null]) {
    let cleaned = false;
    await assert.rejects(reproduce(file, fake(() => {
      if (output === null) throw Error("timeout");
      return output;
    }, async (args, signal) => {
      assert.equal(signal, undefined);
      cleaned = true;
    })));
    assert.ok(cleaned);
  }
  await assert.rejects(reproduce(file, fake(() => "PUBBUG mean=0.3", async () => { throw Error(); })), /cleanup/);
});

test("rejects path escapes, nonmatching printed numbers, remote runtimes and image volumes", async t => {
  await assert.rejects(reproduce(await fixture(t, { runtime: "sh" }), deny), /docker or podman/);
  const plan = await fixture(t, { files: ["../data"] });
  await assert.rejects(reproduce(plan, fake(deny)), /simple filenames/);
  const link = await fixture(t, { files: ["link"] });
  await symlink("draft.txt", join(link, "..", "link"));
  await assert.rejects(reproduce(link, fake(deny)), /regular file/);
  const file = await fixture(t);
  await assert.rejects(reproduce(file, async () => JSON.stringify([{ Id: image, Config: { Volumes: { "/data": {} } } }])), /volumes/);
  const raw = JSON.parse(await readFile(file, "utf8"));
  raw.results[0].printed = "0.3";
  await writeFile(file, JSON.stringify(raw));
  await assert.rejects(reproduce(file, deny), /printed number/);
  raw.results[0].quote = "Mean score was 0.3";
  await writeFile(file, JSON.stringify(raw));
  await assert.rejects(reproduce(file, deny), /printed number/);
});

test("run inside an explicitly supplied local container image", { skip: !process.env.PUBBUG_LOCAL_TEST_IMAGE }, async t => {
  const file = await fixture(t, { runtime: process.env.PUBBUG_LOCAL_RUNTIME || "docker", image: process.env.PUBBUG_LOCAL_TEST_IMAGE });
  assert.ok((await reproduce(file)).matches);
});
