import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const ephemeral = process.env.PUBBUG_EPHEMERAL_TRANSFORMS === "1";
const repoRoot = resolve(import.meta.dirname, "..");
const directory = ephemeral
  ? mkdtempSync(join(tmpdir(), "pubbug-transforms-"))
  : process.env.PUBBUG_TEST_TRANSFORMS || join(repoRoot, ".cache", "pubbug-transforms");

if (!ephemeral) {
  mkdirSync(directory, { recursive: true });
}
try {
  const result = spawnSync(process.execPath, ["--test", ...process.argv.slice(2)], {
    env: { ...process.env, PUBBUG_TEST_TRANSFORMS: directory },
    stdio: "inherit",
  });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
} finally {
  if (ephemeral) {
    rmSync(directory, { recursive: true, force: true });
  }
}
