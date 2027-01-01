import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { require } from "./load-engine.mjs";

test("only reviewed CC BY versions with matching rights and identity pass", () => {
  execFileSync("python3", ["-B", "scripts/mirror_test.py"]);
  execFileSync("python3", ["-B", "scripts/mirror_batch_test.py"]);
});

test("unapproved files and altered copies cannot enter the public catalogue", async () => {
  const { libraryRequest } = require("../src/lib/mirror.ts");
  const dir = await mkdtemp(join(tmpdir(), "pubbug-library-"));
  const old = process.env.PUBBUG_MIRROR_DIR;
  process.env.PUBBUG_MIRROR_DIR = dir;
  try {
    const reviews = require("../data/mirror.json");
    for (const r of reviews) {
      assert.match(r.sha256, /^[0-9a-f]{64}$/);
      await writeFile(join(dir, r.sha256 + ".json.gz"), gzipSync('{"title":"changed"}'));
      assert.equal((await libraryRequest({ id: r.doi })).status, 404);
    }
    assert.equal((await libraryRequest({})).body.count, 0);
    const missing = await libraryRequest({ id: "10.1056/NEJMoa2034577" });
    assert.equal(missing.status, 404);
    assert.equal("manyCopies" in missing.body, false);
    assert.equal((await libraryRequest({ id: "../data/ledger.json" })).status, 404);
    assert.equal((await libraryRequest({ part: "all" })).status, 400);
  } finally {
    if (old === undefined) delete process.env.PUBBUG_MIRROR_DIR;
    else process.env.PUBBUG_MIRROR_DIR = old;
    await rm(dir, { recursive: true, force: true });
  }
});

test("manyCopiesSearchUrl normalizes DOIs, PMCIDs and PMIDs and falls back to the articles view", () => {
  const { manyCopiesSearchUrl } = require("../src/lib/mirror.ts");
  assert.equal(manyCopiesSearchUrl(""), "https://manycopies.org/?view=articles");
  assert.equal(
    manyCopiesSearchUrl("https://doi.org/10.1038/nature12373"),
    "https://manycopies.org/?view=articles&q=10.1038%2Fnature12373",
  );
  assert.equal(
    manyCopiesSearchUrl("doi: 10.1126/science.abd4585"),
    "https://manycopies.org/?view=articles&q=10.1126%2Fscience.abd4585",
  );
  assert.equal(
    manyCopiesSearchUrl("PMID:33301246"),
    "https://manycopies.org/?view=articles&q=33301246",
  );
});
