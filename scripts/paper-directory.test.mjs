import test from "node:test";
import assert from "node:assert/strict";
import { require } from "./load-engine.mjs";
const { paperIdentifier, paperDirectory } = require("../src/lib/domain/paper-directory.ts");
const { unifiedCases, paperMatcher } = require("../src/lib/ledger.ts");

test("paper search accepts public identifiers and excludes private text", () => {
  assert.equal(paperIdentifier("https://doi.org/10.1234/Example"), "10.1234/Example");
  assert.equal(paperIdentifier("12345678"), "PMID:12345678");
  assert.equal(paperIdentifier("https://pmc.ncbi.nlm.nih.gov/articles/PMC1234567/"), "PMC1234567");
  assert.equal(paperIdentifier("2401.12345v2"), "10.48550/arXiv.2401.12345");
  assert.equal(paperIdentifier("unpublished observations 12345678"), "");
});

test("paper links round trip when a router preserves encoded separators", () => {
  const { paperLink } = require("../src/lib/community.ts");
  for (const id of [...paperDirectory(unifiedCases(null), null).map(row => row.id), "10.1234/one/two:three", "PMID:12345678"]) {
    const encoded = paperLink(id).slice("/paper/".length);
    assert.ok(paperIdentifier(encoded), id);
    assert.equal(paperIdentifier(encoded), paperIdentifier(id), id);
  }
  assert.equal(paperIdentifier("10.1234%252Fdouble"), "");
  assert.equal(paperIdentifier("10.1234%2Fbad%"), "");
});

test("every paper lists its cases once, including companion works", () => {
  const cases = unifiedCases(null);
  const papers = paperDirectory(cases, null);
  const xia = papers.filter(row => row.id.toLowerCase() === "10.1016/s1473-3099(20)30831-8");
  assert.equal(xia.length, 1);
  assert.ok(xia[0].questions.length >= 2);
  assert.ok(xia[0].caseIds.includes("PB-007"));
  for (const paper of papers) {
    const expected = cases.filter(paperMatcher(paper.id));
    assert.deepEqual(paper.questions, expected.map(c => c.question || c.title), paper.id);
  }
});

test("comments join known identifiers and can start a paper without a case", () => {
  const cases = [{doi:"10.1234/a", pmid:"12345678", works:[], paperTitle:"Paper A", caseId:"a", question:"Why?",status:"open"}];
  const papers = paperDirectory(cases, {comments:[{comment:{doi:"PMID:12345678"}},{comment:{doi:"10.1234/b",meta:{paperTitle:"Paper B"}}}]});
  assert.equal(papers.length, 2);
  assert.deepEqual(papers.map(row => [row.title,row.comments,row.questions.length]), [["Paper A",1,1],["Paper B",1,0]]);
});

test("full articles follow the reviewed revision and leave community reports intact", () => {
  const { articleBody } = require("../src/lib/domain/article-body.ts");
  const { caseReading } = require("../src/lib/domain/case-reading.ts");
  const cases = unifiedCases(null);
  for (const c of cases) {
    const reading = caseReading(c);
    assert.ok(reading.lead && reading.title, c.slug);
    assert.equal(reading.articleId, c.caseId, c.slug);
    const body = articleBody(reading.articleId, c.claimRevisionHash);
    assert.ok(body.length >= 3, c.slug);
    assert.ok(body.every(p => p !== c.summary && p !== reading.lead && p !== c.steps), c.slug);
    assert.deepEqual(articleBody(reading.articleId, "changed"), []);
    assert.equal(caseReading({ ...c, origin: "community" }).articleId, undefined);
    assert.equal(caseReading({ ...c, claimRevisionHash: "changed" }).articleId, undefined);
    if (c.pbId === "PB-001" || c.slug === "huang-zhao-2020-survey-odds") assert.notEqual(reading.lead, c.summary, c.slug);
    assert.equal(caseReading({ ...c, claimRevisionHash: "changed", summary: "Revised" }).lead, "Revised");
    assert.equal(caseReading({ ...c, origin: "community", summary: "Reader report" }).lead, "Reader report");
  }
});
