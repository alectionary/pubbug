import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { inflateSync } from "node:zlib";
import { require } from "./load-engine.mjs";

const { unifiedCases } = require("../src/lib/ledger.ts");
const { interpretation } = require("../src/lib/domain/finding-context.ts");

const { replyCheckFor } = require("../src/lib/domain/reply-check.ts");
const { initialInputs, isReplyCheckUrl, readSharedInputs, runReplyCheck } = require("../src/lib/domain/reply-inputs.ts");
const cases = unifiedCases(null);
const images = cases.find(c => c.caseId === "BSN-P-18D730A1");

test("the image question stays tied to the archived files and trained model limitation", () => {
  const reading = interpretation(images);
  assert.match(reading.alternative, /images|X-rays/i);
  assert.match(reading.stands, /resiz/i);
  assert.match(reading.check, /dimensions/i);
  assert.doesNotMatch(JSON.stringify(reading), /workbook|cells|formulas/i);
});

test("data_workbook alone cannot justify instructions about a spreadsheet", () => {
  const other = { ...images, caseId: "BSN-P-F008800D", claimRevisionHash: "a".repeat(64) };
  assert.doesNotMatch(JSON.stringify(interpretation(other)), /workbook|cells|formulas/i);
  const updated = { ...images, claimRevisionHash: other.claimRevisionHash };
  assert.doesNotMatch(JSON.stringify(interpretation(updated)), /1,024|workbook|formulas/i);
  const sheet = { ...other, evidenceBlocks: [{kind:"data_workbook", sheet:"Visit 1"}] };
  assert.match(interpretation(sheet).check, /formulas/i);
});

test("every image dimension and exclusion agrees with the pinned archive", () => {
  const spec = replyCheckFor(images);
  assert.equal(spec.kind, "images");
  const source = readFileSync("public/proof/" + images.caseId + "/" + images.claimRevisionHash + "/reproduce.py", "utf8");
  const packed = source.match(/packed = "([^"]+)"/)[1];
  const archived = inflateSync(Buffer.from(packed, "base64")).toString().trim().split("\n");
  assert.equal(new Set(spec.covid.map(pair => pair.join("x"))).size, spec.covid.length);
  assert.deepEqual([
    ...spec.covid.map(([width, height]) => "C " + width + " " + height),
    ...spec.others.flatMap(([width, height, count], i) => Array(count).fill((i ? "P " : "N ") + width + " " + height)),
  ], archived);
  const shape = runReplyCheck(spec, initialInputs(spec));
  assert.equal(shape.selectedText, "124 of 125");
  assert.deepEqual(spec.covid.filter((_, i) => !shape.dots[i]), [[1218, 1218]]);
  const size = runReplyCheck(spec, ["size"]);
  assert.equal(size.selectedText, "125 of 125");
  for (const result of [shape, size]) {
    assert.equal(result.otherText, "0 of 1,000 other files");
    assert.match(result.attachment.body, /cannot tell us what the model learned/);
    const replay = readSharedInputs(spec, result.attachment.evidenceUrl);
    assert.deepEqual(runReplyCheck(spec, replay), result);
  }
  assert.equal(readSharedInputs(spec, size.attachment.evidenceUrl.replace(":size", ":1")), null);
  assert.equal(replyCheckFor({ ...images, claimRevisionHash: "b".repeat(64) }), null);
});

test("numeric cases round-trip only their inputs, leaving the published proof unchanged", () => {
  const numeric = cases.filter(c => c.proof && replyCheckFor(c));
  assert.ok(numeric.some(c => c.pbId === "PB-003"));
  for (const c of numeric) {
    const spec = replyCheckFor(c);
    const before = structuredClone(spec);
    const run = runReplyCheck(spec, initialInputs(spec));
    assert.equal(run.changed, false);
    assert.equal(run.computed, run.original);
    assert.ok(run.attachment.body.length <= 2000);
    assert.ok(run.attachment.location.length <= 120);
    const { evidenceUrl } = run.attachment;
    assert.equal(isReplyCheckUrl(evidenceUrl), true);
    assert.equal(evidenceUrl.length <= 300, true);
    const parsed = new URL(evidenceUrl);
    assert.equal(parsed.pathname, c.canonicalPath);
    assert.equal(parsed.search, "");
    assert.equal(parsed.hash, "#reply-check=" + spec.token + ":" + spec.proof.inputs.join(","));
    const inputs = readSharedInputs(spec, evidenceUrl);
    assert.deepEqual(runReplyCheck(spec, inputs), run);
    assert.deepEqual(spec, before);
  }
  const sample = replyCheckFor(numeric.find(c => c.pbId === "PB-003"));
  const edited = runReplyCheck(sample, ["300"]);
  assert.equal(edited.changed, true);
  assert.match(edited.attachment.body, /alternative inputs.*Group size = 300/);
  assert.equal(edited.computed, "Possible");
  assert.deepEqual(readSharedInputs(sample, edited.attachment.evidenceUrl), ["300"]);
  assert.deepEqual(initialInputs(sample), ["52"]);
});

test("a link cannot supply a different case, stale revision, method, result or malformed values", () => {
  const c = cases.find(item => item.pbId === "PB-003");
  const spec = replyCheckFor(c);
  const { evidenceUrl } = runReplyCheck(spec, initialInputs(spec)).attachment;
  const prefix = evidenceUrl.slice(0, -2);
  for (const bad of ["", "0", "12,3", "-5", "1.1", "052", "NaN", "1e9999", "2e-9999", "0x034",
    "52:product", "52?value=10", "52\n", "52%3F", "1".repeat(350), "(()=>true)()"]) {
    assert.equal(readSharedInputs(spec, prefix + bad), null, bad);
  }
  for (const candidate of [
    evidenceUrl.replace("pubbug.org", "pubbug.org.example.com"),
    evidenceUrl.replace("pubbug.org", "reader@pubbug.org"),
    evidenceUrl.replace("https:", "http:"),
    evidenceUrl.replace(spec.path, "/cases/PB-004"),
    evidenceUrl.replace("#", "?text=draft#"),
    evidenceUrl.replace(spec.token, "1".repeat(32)),
  ]) assert.equal(readSharedInputs(spec, candidate), null, candidate);
  for (const changed of [
    { ...c, claimRevisionHash: "2".repeat(64) },
    { ...c, proof: { ...c.proof, inputs: [51] } },
    { ...c, proof: { ...c.proof, reported: "99.5" } },
  ]) assert.equal(readSharedInputs(replyCheckFor(changed), evidenceUrl), null);
  assert.equal(replyCheckFor({ ...c, impactWithdrawn: true }), null);
  assert.equal(replyCheckFor({ ...c, sourceStatus: "retracted" }), null);
  assert.equal(replyCheckFor({ ...c, status: "overturned" }), null);
  assert.equal(replyCheckFor({ ...c, canonicalPath: "//example.com" }), null);
});
