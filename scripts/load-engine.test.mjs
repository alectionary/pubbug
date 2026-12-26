import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

test("isolated workers share compiled text and invalidate edits and renames", (t) => {
  const directory = mkdtempSync(join(tmpdir(), "pubbug-loader-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const probe = [
    'import { require } from "./scripts/load-engine.mjs";',
    'const { value } = require(process.argv[1]);',
    'console.log(value, Boolean(require.cache[require.resolve("typescript")]));',
  ].join("\n");
  function run(name, value) {
    const file = join(directory, name);
    writeFileSync(file, "export const value: number = " + value + ";");
    return execFileSync(process.execPath, ["--input-type=module", "-e", probe, file], {
      env: { ...process.env, PUBBUG_TEST_TRANSFORMS: directory },
      encoding: "utf8",
    }).trim();
  }
  assert.equal(run("input.ts", 1), "1 true");
  assert.equal(run("input.ts", 1), "1 false");
  assert.equal(run("input.ts", 2), "2 true");
  assert.equal(run("input.tsx", 2), "2 true");
});
