import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("article checks run before deposits and require the current claim", t => {
  const root = mkdtempSync(join(tmpdir(), "pubbug-articles-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const id = "BSN-P-ABC12345";
  const revision = "a".repeat(64);
  const paper = { caseId: id, slug: "example", publicSlug: "example", type: "paper", claimRevisionHash: revision,
    tiers: { stamped: true }, doi: "10.0000/example", investigationPacket: {}, summary: "Source summary" };
  for (const dir of ["scripts", "data", "public/audits/example"]) mkdirSync(join(root, dir), { recursive: true });
  for (const script of ["publish-records.py", "check-articles.mjs"])
    copyFileSync(new URL(script, import.meta.url), join(root, "scripts", script));
  const save = (path, data) => writeFileSync(join(root, path), JSON.stringify(data));
  save("data/ledger.json", { schema: 1, cases: [] });
  save("public/audits/ledger.json", { schema: 1, cases: [paper] });
  save("public/audits/example/evidence.json", {});
  save("data/article-openings.json", { [id]: { revision, title: "Two totals disagree", lead: "The counts differ by one." } });
  const publish = () => spawnSync("python3", ["scripts/publish-records.py", root, id], { cwd: root, encoding: "utf8" });
  const paragraphs = ["The first table lists three patients.", "The second includes four.", "The enrolment log could resolve the difference."];
  for (const body of [undefined, { revision: "b".repeat(64), paragraphs }, { revision, paragraphs: [] },
    { revision, paragraphs: [...paragraphs, paragraphs[0]] }, { revision, paragraphs: [...paragraphs, paper.summary] }]) {
    save("data/article-bodies.json", { [id]: body });
    const result = publish();
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /BSN-P-ABC12345/);
    assert.equal(existsSync(join(root, "public/proof")), false);
    assert.deepEqual(JSON.parse(readFileSync(join(root, "data/ledger.json"), "utf8")).cases, []);
  }
  save("data/article-bodies.json", { [id]: { revision, paragraphs } });
  const result = publish();
  assert.equal(result.status, 0, result.stderr);
  assert.ok(existsSync(join(root, "public/proof", id, revision, "proof.zip")));
});
