import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { require } from "./load-engine.mjs";

test("article and publisher evidence, removal and changed bytes", () => {
  execFileSync("python3", ["-B", "scripts/mirror_rights_test.py"]);
});

test("indexed retrieval requires matching bytes, active rights and unblocked identity", async () => {
  const { lookup, libraryCount, libraryPage, sitemapVersions } = require("../src/lib/mirror.ts");
  const dir = await mkdtemp(join(tmpdir(), "pubbug-index-"));
  const old = process.env.PUBBUG_LIBRARY_DB;
  const path = join(dir, "index.sqlite");
  process.env.PUBBUG_LIBRARY_DB = path;
  try {
    execFileSync("python3", ["-B", "-c", `
import sys,time
sys.path.insert(0,"scripts")
from mirror_rights_test import ARTICLE, validate, confirm, CROSSREF, HASH, database, record
db=database(sys.argv[1])
now=int(time.time())
with db:
    for i in range(16):
        p=confirm(validate(ARTICLE)[0], CROSSREF, HASH, now)
        p.update(pmcid=f"PMC7777{i}",version=f"PMC7777{i}.1",doi=f"10.1371/demo{i}",pmid=str(77770+i))
        record(db,p["version"],("approved",p),now)
    db.execute("UPDATE papers SET expires=0 WHERE id=2")
    db.execute("INSERT INTO blocked VALUES('PMC77772')")
    db.execute("UPDATE papers SET sha='invalid' WHERE id=16")
`, path]);
    assert.equal((await lookup("77770")).version, "PMC77770.1");
    assert.equal((await lookup("doi:10.1371/demo0")).rightsCheck, "automatic");
    for (const id of ["PMC77771.1", "PMC77772", "PMC777715.1"]) assert.equal(await lookup(id), null);
    const page = await libraryPage("Title Journal", "");
    assert.equal(page.papers.length, 12);
    const last = await libraryPage("Title Journal", page.next);
    assert.equal(last.papers.length, 1);
    assert.equal(last.next, null);
    assert.equal(libraryCount(), 14);
    assert.equal(sitemapVersions(0).includes("PMC77772.1"), false);
  } finally {
    if (old === undefined) delete process.env.PUBBUG_LIBRARY_DB;
    else process.env.PUBBUG_LIBRARY_DB = old;
    await rm(dir, { recursive: true, force: true });
  }
});
