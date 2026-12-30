import { mkdtemp, mkdir, writeFile, copyFile, readFile, rm, chmod } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import ts from "typescript";

const MODULES = [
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

const dir = await mkdtemp(join(tmpdir(), "pubbug-mcp-pack-"));
try {
  const pkg = join(dir, "package");
  const lib = join(pkg, "lib");
  await mkdir(lib, { recursive: true });
  await copyFile("LICENSE", join(pkg, "LICENSE"));
  await copyFile("bin/pubbug-mcp.mjs", join(pkg, "mcp.mjs"));
  await chmod(join(pkg, "mcp.mjs"), 0o755);

  for (const mod of MODULES) {
    const src = await readFile(join("src", "lib", "forensics", `${mod}.ts`), "utf8");
    const out = ts.transpileModule(src, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        esModuleInterop: true,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText
      .replace(/require\("\.\/([\w-]+)"\)/g, 'require("./$1.cjs")');
    await writeFile(join(lib, `${mod}.cjs`), out);
  }

  await writeFile(
    join(pkg, "package.json"),
    JSON.stringify({
      name: "pubbug-mcp",
      version: JSON.parse(await readFile("server.json", "utf8")).version,
      private: true,
      license: "MIT",
      type: "module",
      engines: { node: ">=22.13.0" },
      bin: { "pubbug-mcp": "mcp.mjs" },
    }),
  );
  execFileSync("tar", ["-czf", "public/mcp.tgz", "-C", dir, "package"], {
    env: { ...process.env, COPYFILE_DISABLE: "1" },
  });
} finally {
  await rm(dir, { recursive: true, force: true });
}
