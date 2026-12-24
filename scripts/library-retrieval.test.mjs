import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { gzipSync } from "node:zlib";
import { require } from "./load-engine.mjs";

const { GET } = require("../src/app/api/library/route.ts");
const { libraryRequest } = require("../src/lib/mirror.ts");

test("library rejects ambiguous requests before looking up an article", async () => {
  for (const args of [
    { id: "" }, { find: "value" }, { id: "123", find: "value", part: "all" },
    { q: "sample", id: "123" }, { id: "123", cursor: "1" }, { cursor: "-1" },
    { id: ["123"] }, { cursor: "0" }, { term: "unit" }, { find: "A".repeat(257), id: "123" },
  ]) assert.equal((await libraryRequest(args)).status, 400);
  const duplicate = await GET(new Request("https://pubbug.org/api/library?id=a&id=b"));
  assert.equal(duplicate.status, 400);
});

test("library snippets resolve to exact, attributed paragraphs and merged rows", async () => {
  const review = require("../data/mirror.json")[0];
  const oldDigest = review.sha256;
  const oldDir = process.env.PUBBUG_MIRROR_DIR;
  const dir = await mkdtemp(join(tmpdir(), "pubbug-library-read-"));
  const cell = (value, rows = 1, heading = false) => ({ value, cols: 1, rows, heading });
  const paragraphs = Array.from({ length: 6 }, (_, index) => "A+B in sample " + index + ". " + "x".repeat(800));
  const table = { id: "table-1", originalId: "T1", label: "Table 1", caption: "Measurements", notes: "Unit ms",
    rows: [[cell("Group", 1, true), cell("Time", 1, true)], [cell("Study A", 2), cell("3.2")], [cell("4.1")]] };
  const id = review.version;
  const paper = { pmcid: id.split(".")[0], pmid: "123", version: id, title: "Test", doi: review.doi,
    authors: ["Example"], license: "https://creativecommons.org/licenses/by/4.0/", copyright: "Example", terms: "CC BY 4.0",
    source: "https://example.org/article.xml", sourceSha256: review.sourceSha256, citation: "Example study",
    sections: [{ id: "section-1", originalId: "s1", title: "Results", depth: 0, paragraphs }], tables: [table] };
  const bytes = Buffer.from(JSON.stringify(paper));
  try {
    process.env.PUBBUG_MIRROR_DIR = dir;
    review.sha256 = createHash("sha256").update(bytes).digest("hex");
    await writeFile(join(dir, review.sha256 + ".json.gz"), gzipSync(bytes));
    const { body: first } = await libraryRequest({ id, find: "a+b" });
    assert.equal(first.total, 6);
    assert.equal(first.count, 5);
    assert.equal(first.nextCursor, "5");
    assert.equal(first.matches[0].part, "section-1-p1");
    assert.ok(first.matches[0].snippet.length < paragraphs[0].length);
    const last = await (await GET(new Request(first.next))).json();
    assert.equal(last.count, 1);
    assert.equal(last.next, null);
    const passage = await (await GET(new Request(last.matches[0].api))).json();
    assert.equal(passage.paragraph.text, paragraphs[5]);
    assert.equal(passage.anchor, "https://pubbug.org/library/" + id + "#section-1-p6");
    assert.equal(passage.sourceSha256, review.sourceSha256);
    assert.equal(passage.license, paper.license);
    assert.deepEqual(passage.authors, paper.authors);
    const { body: hit } = await libraryRequest({ id, find: "4.1" });
    const row = await (await GET(new Request(hit.matches[0].api))).json();
    assert.equal(row.part, "table-1-r3");
    assert.equal(row.table.inherited[0].cell.value, "Study A");
    assert.equal(row.table.headers[0].cells[1].value, "Time");
    assert.equal(row.table.notes, "Unit ms");
    const { body: single } = await libraryRequest({ id, part: "table-1-r3-c1" });
    assert.equal(single.table.cell.value, "4.1");
    assert.equal(single.anchor, row.anchor + "-c1");
    for (const part of ["section-1-p7", "section-1-p0", "table-1-r3-c2", "table-1-r4", "table-2"]) {
      assert.equal((await libraryRequest({ id, part })).status, 404);
    }
    assert.deepEqual((await libraryRequest({ id, part: "table-1" })).body.table, table);
    assert.deepEqual((await libraryRequest({ id, part: "all" })).body.sections, paper.sections);
    assert.equal((await libraryRequest({ id })).body.sections[0].paragraphs, 6);
  } finally {
    review.sha256 = oldDigest;
    if (oldDir === undefined) delete process.env.PUBBUG_MIRROR_DIR;
    else process.env.PUBBUG_MIRROR_DIR = oldDir;
    await rm(dir, { recursive: true, force: true });
  }
});
