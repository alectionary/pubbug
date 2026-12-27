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
    publishedAt: "2026-01-01", status: "open", tiers: { stamped: true, proofStandardComplete: false },
    triage: { priorityTier: "P1" }, drift: [],
    proofStandard: { openScript: {present: false}, coordinates: {present: false}, completeness: {complete: false} }, doi: "10.0000/example", investigationPacket: {}, summary: "Source summary" };
  for (const dir of ["scripts", "data", "public/audits/example"]) mkdirSync(join(root, dir), { recursive: true });
  for (const script of ["publish-records.py", "record_ledger.py", "check-articles.mjs", "evidence-language.mjs"])
    copyFileSync(new URL(script, import.meta.url), join(root, "scripts", script));
  const save = (path, data) => writeFileSync(join(root, path), JSON.stringify(data));
  save("data/editorial-answers.json", []);
  save("data/cases.json", []);
  for (const name of ["claim-context", "films", "checks", "finding-comparisons", "replays"]) save("data/" + name + ".json", {});
  writeFileSync(join(root, "public/audits/example/reproduce.txt"), "Initial instructions");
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
  const current = () => JSON.parse(readFileSync(join(root, "data/ledger.json"), "utf8")).cases[0];
  const first = current();
  assert.equal(publish().status,0);
  assert.deepEqual(current().journalEvents, first.journalEvents);
  const archive = join(root, "public/proof", id, revision, "proof.zip");
  const original = readFileSync(archive);
  const refresh = (...ids) => spawnSync("python3", ["scripts/publish-records.py", root, "--metadata-only", ...ids], {cwd: root, encoding:"utf8"});
  assert.match(refresh().stderr, /Name the papers/);
  assert.match(refresh(id, "BSN-P-00000000").stderr, /Missing selected/);
  assert.deepEqual(current(),first);
  save("public/audits/ledger.json", { schema: 1, cases: [{...paper, triage: {priorityTier:"P2"}}] });
  const resultRefresh = refresh(id);
  assert.equal(resultRefresh.status,0,resultRefresh.stderr);
  assert.deepEqual(current(), {...first, triage:{priorityTier:"P2"}});
  assert.equal(JSON.parse(readFileSync(join(root, "data/ledger.json"), "utf8")).summary.p2Cases, 1);
  assert.deepEqual(readFileSync(archive), original);
  save("public/audits/ledger.json", { schema: 1, cases: [paper] });
  assert.equal(refresh(id).status,0);
  writeFileSync(join(root, "public/audits/example/reproduce.txt"), "Updated scope");
  assert.match(publish().stderr, /Archive changed/);
  const editorialUpdate = { date: "2026-03-01", clarification: "The count could include a repeat visit." };
  const writeDetector = method => save("public/audits/ledger.json", {
    schema: 1, cases: [{...paper, editorialUpdate}], calibrations: [{detectorId: "workbook_collapse", method}],
  });
  writeDetector("Keyboard digit runs");
  assert.match(publish().stderr, /calibrations.workbook_collapse/);
  assert.deepEqual(current(), first);
  writeDetector("Consecutive digits and repeated rows.");
  assert.equal(publish().status, 0);
  assert.equal(JSON.parse(readFileSync(join(root, "data/ledger.json"), "utf8")).calibrations[0].method, "Consecutive digits and repeated rows.");
  assert.deepEqual(readFileSync(archive), original);
  assert.deepEqual(current().publication, first.publication);
  save("public/audits/example/evidence.json", {changed: true});
  assert.match(publish().stderr, /Revision collision/);
  save("public/audits/example/evidence.json", {});
  const clarified = current();
  const change = hash => {
    save("public/audits/ledger.json", { schema:1, cases:[{...paper,claimRevisionHash:hash,status:"corrected"}] });
    save("data/article-openings.json", { [id]: { revision:hash, title:"Two totals disagree", lead:"The counts differ by one." } });
    save("data/article-bodies.json", { [id]: { revision:hash, paragraphs } });
    return publish();
  };
  assert.equal(change("b".repeat(64)).status,0);
  assert.deepEqual(current().history,[revision]);
  assert.equal(current().journalEvents.at(-1).detail,"corrected");
  assert.notEqual(change(revision).status,0);
  assert.deepEqual(JSON.parse(readFileSync(join(root,"public/proof",id,revision,"record.json"),"utf8")),clarified);
});

test("Lu Figure 6e reader copy uses the measured quantity in workbook columns B and E", () => {
  const id = "BSN-P-B4A510EA";
  for (const name of ["article-openings", "article-bodies", "reading-prompts", "finding-comparisons"]) {
    const path = "data/" + name + ".json";
    const source = readFileSync(path, "utf8");
    const entry = JSON.parse(source)[id];
    if (!entry && name === "finding-comparisons") continue;
    const where = path + ":" + source.slice(0, source.indexOf(id)).split("\n").length;
    const copy = JSON.stringify(entry);
    assert.doesNotMatch(copy, /\b(?:voltage|volts?|millivolts?)\b/i, where + " Figure 6e measures current density");
    if (name === "article-bodies") assert.match(copy, /mA\/cm²/, where);
    if (name === "reading-prompts") assert.match(entry.question, /current density/i, where);
  }
});
