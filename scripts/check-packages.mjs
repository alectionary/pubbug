import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import ts from "typescript";

const MCP_MODULES = [
  "statcheck",
  "grim",
  "partial-series",
  "count-forensics",
  "xlsx-stream",
  "xray-sheet",
  "supplement",
  "windowed-noise",
  "spectra",
  "panel-challenge",
  "image-decode",
  "sem-code-audit",
  "cif-audit",
  "genomics-qc",
  "stata-code-audit",
  "r-general-code-audit",
  "matlab-code-audit",
  "julia-code-audit",
  "bids-audit",
  "chem-structure-audit",
  "code-audit",
  "bibtex",
];

const work = await mkdtemp(join(tmpdir(), "pubbug-pkg-check-"));
try {
  const license = await readFile("LICENSE", "utf8");

  const companionDir = join(work, "companion");
  execFileSync("mkdir", ["-p", companionDir]);
  execFileSync("tar", ["-xzf", "public/companion.tgz", "-C", companionDir]);
  assert.equal(
    await readFile(join(companionDir, "package", "studio.mjs"), "utf8"),
    await readFile("bin/pubbug-studio.mjs", "utf8"),
    "public/companion.tgz studio.mjs is stale; run node scripts/pack-companion.mjs",
  );
  assert.equal(
    await readFile(join(companionDir, "package", "LICENSE"), "utf8"),
    license,
    "public/companion.tgz LICENSE is stale; run node scripts/pack-companion.mjs",
  );

  const mcpDir = join(work, "mcp");
  execFileSync("mkdir", ["-p", mcpDir]);
  execFileSync("tar", ["-xzf", "public/mcp.tgz", "-C", mcpDir]);
  assert.equal(
    await readFile(join(mcpDir, "package", "mcp.mjs"), "utf8"),
    await readFile("bin/pubbug-mcp.mjs", "utf8"),
    "public/mcp.tgz mcp.mjs is stale; run node scripts/pack-mcp.mjs",
  );
  assert.equal(
    await readFile(join(mcpDir, "package", "LICENSE"), "utf8"),
    license,
    "public/mcp.tgz LICENSE is stale; run node scripts/pack-mcp.mjs",
  );

  for (const mod of MCP_MODULES) {
    const src = await readFile(join("src", "lib", "forensics", `${mod}.ts`), "utf8");
    const expected = ts
      .transpileModule(src, {
        compilerOptions: {
          module: ts.ModuleKind.CommonJS,
          esModuleInterop: true,
          target: ts.ScriptTarget.ES2022,
        },
      })
      .outputText.replace(/require\("\.\/([\w-]+)"\)/g, 'require("./$1.cjs")');
    await import(pathToFileURL(join(mcpDir, "package", "lib", `${mod}.cjs`)).href);
    const actual = await readFile(join(mcpDir, "package", "lib", `${mod}.cjs`), "utf8");
    assert.equal(
      actual,
      expected,
      `public/mcp.tgz lib/${mod}.cjs is stale; run node scripts/pack-mcp.mjs`,
    );
  }
} finally {
  await rm(work, { recursive: true, force: true });
}
