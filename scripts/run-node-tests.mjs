import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const directory = mkdtempSync(join(tmpdir(), "pubbug-transforms-"));
try {
  const result = spawnSync(process.execPath, ["--test", ...process.argv.slice(2)], {
    env: { ...process.env, PUBBUG_TEST_TRANSFORMS: directory },
    stdio: "inherit",
  });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
} finally {
  rmSync(directory, { recursive: true, force: true });
}
