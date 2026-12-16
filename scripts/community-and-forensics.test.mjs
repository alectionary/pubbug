import assert from "node:assert/strict";
import test from "node:test";
import { require } from "./load-engine.mjs";
import { decision, identify } from "../store/rules.mjs";
import replays from "../data/replays.json" with { type: "json" };

const { contributors, publicData, link, paperLink, source } = require("../src/lib/community.ts");
const { dataset, comparison, replay } = require("../src/lib/dataset.ts");
const { items, findCase, byDoi, reviewQueue } = require("../src/lib/registry.ts");
const { records, progress } = require("../src/lib/challenge.ts");
const { pFromT, pFromF, pFromR, pFromChi2, pFromZ, runStatCheck } = require("../src/lib/forensics/statcheck.ts");
const { checkGrimSingle, runGrimScan } = require("../src/lib/forensics/grim.ts");
const { runPhraseScan } = require("../src/lib/forensics/phrases.ts");
const { extractNotebookCode, auditMlCodeFiles } = require("../src/lib/forensics/code-audit.ts");
const { parseGithubRepo } = require("../src/lib/forensics/github-audit.ts");
const { classifyDriveName, parseDriveUrl, extractDriveFolderEntries } = require("../src/lib/forensics/google-drive.ts");

test("community contributors exclude self-verifications and invalid records", () => {
  const rows = [
    { id: "C-1", handle: "Alice", role: "report", issue: 1 },
    { id: "C-1", handle: "alice", role: "verify", issue: 2 },
    { id: "C-1", handle: "bob", role: "verify", issue: 3 },
    { id: "C-1", handle: "bob", role: "verify", issue: 3 },
    { id: "C-1", handle: "INVALID_HANDLE!", role: "comment", issue: 4 },
    { id: "C-1", handle: "carol", role: "comment", issue: 0 },
  ];
  const people = contributors(rows);
  assert.deepEqual(
    people.map((p) => [p.handle, p.work.map((w) => w.issue)]),
    [
      ["alice", [1]],
      ["bob", [3]],
    ],
  );
  assert.equal(link("PB-001"), "/pcve/PB-001");
  assert.equal(paperLink("10.1055/a-2870-7457"), "/paper/10.1055%2Fa-2870-7457");
  assert.equal(source("PMID:42344379"), "https://pubmed.ncbi.nlm.nih.gov/42344379");
  assert.equal(source("10.1055/a-2870-7457"), "https://doi.org/10.1055/a-2870-7457");
});

test("publicData partitions entries and excludes AI-reviewed entries from human credits", () => {
  const sampleDraft = items[0];
  const data = publicData([
    {
      number: 10,
      handle: "alice",
      created: Date.now(),
      status: "published",
      draft: {
        doi: sampleDraft.doi,
        location: sampleDraft.location,
        excerpt: sampleDraft.excerpt,
        assumption: sampleDraft.assumption,
        agent: "",
        proof: sampleDraft.proof,
      },
    },
    {
      number: 11,
      handle: "botcheck",
      created: Date.now(),
      status: "published",
      reviewLabel: "AI reviewed",
      comment: {
        doi: sampleDraft.doi,
        kind: "data",
        outcome: "Verify",
        location: "Table 1",
        excerpt: "Values",
        body: "Automated verification text over forty characters long.",
        agent: "",
      },
    },
  ]);
  assert.equal(data.queue.length, 1);
  assert.equal(data.comments.length, 1);
  assert.deepEqual(
    data.people.map((p) => p.handle),
    ["alice"],
  );
  const recs = records(data);
  const aiRec = recs.find((r) => r.entry.number === 11);
  assert.equal(aiRec.key, undefined);
  assert.equal(aiRec.label, "AI reviewed numerical check");
  assert.equal(progress(data).completed, 0);
});

test("dataset export, comparison, and replay validate format, IDs, and scenarios", () => {
  const exported = dataset(items.slice(0, 3));
  assert.equal(exported.format, "pubbug/v1");
  assert.equal(replay(exported).length, 3);
  assert.throws(() => replay({ format: "pubbug/v2", items: exported.items }));
  assert.throws(() => replay({ format: "pubbug/v1", items: [] }));
  assert.throws(() =>
    replay({
      format: "pubbug/v1",
      items: [{ ...exported.items[0], id: "BAD-1" }],
    }),
  );
  const cmp = comparison(items[0], { ...items[0].proof, inputs: [286] });
  const cmpRes = replay(cmp);
  assert.deepEqual(
    cmpRes.map((r) => r.scenario),
    ["registry", "hypothetical"],
  );
  assert.throws(() =>
    replay({
      ...cmp,
      items: [{ ...cmp.items[0], scenario: "invalid" }],
    }),
  );
});

test("registry lookups resolve by ID, legacy ID, DOI, PMID, PMCID and sort reviewQueue", () => {
  const pb3 = findCase("PB-003");
  assert.ok(pb3);
  assert.equal(byDoi("https://doi.org/" + pb3.doi)[0].id, "PB-003");
  assert.equal(byDoi("PMID:42344379")[0].id, "PB-003");
  assert.equal(byDoi("PMC13289828")[0].id, "PB-003");
  const queue = reviewQueue([{ finding: "PB-003" }, { finding: "PB-003" }]);
  const pb3Row = queue.find((r) => r.id === "PB-003");
  assert.equal(pb3Row.publishedReviews, 2);
  assert.ok(queue[0].publishedReviews <= pb3Row.publishedReviews);
});

test("statcheck math functions guard invalid parameters and catch decision errors", () => {
  assert.ok(Number.isNaN(pFromT(2, 0)));
  assert.ok(Number.isNaN(pFromF(-1, 1, 10)));
  assert.ok(Number.isNaN(pFromR(1.2, 10)));
  assert.ok(Number.isNaN(pFromChi2(-0.5, 1)));
  assert.ok(Math.abs(pFromZ(1.96) - 0.05) < 0.001);
  assert.ok(Math.abs(pFromChi2(3.841459, 1) - 0.05) < 0.001);
  assert.ok(Math.abs(pFromT(2, 10) - 0.07339) < 0.001);
  assert.ok(Math.abs(pFromF(11.36, 1, 58) - 0.00134) < 0.001);
  assert.ok(Math.abs(pFromR(0.5, 10) - 0.09785) < 0.001);

  const findings = runStatCheck(
    "t(28) = 1.20, p = .004. chi2(1) = 0.50, p < .01. r(10) = 0.10, p = .02.",
  );
  assert.equal(findings.length, 3);
  assert.ok(findings.every((f) => f.isDecisionError));
});

test("GRIM and tortured phrase scanners handle both orderings and clean prose", () => {
  assert.equal(checkGrimSingle(3.42, 12, 2).possible, true);
  assert.equal(checkGrimSingle(3.43, 12, 2).possible, false);
  assert.equal(checkGrimSingle(3.43, 100, 2).possible, true);
  assert.equal(runGrimScan("M = 3.43, n = 12").length, 1);
  assert.equal(runGrimScan("N = 12, mean = 3.43").length, 1);
  assert.equal(runGrimScan("M = 3.42, n = 12").length, 0);

  const phrases = runPhraseScan(
    "We trained a profound neural organization on bosom peril scans. As an AI language model I cannot help.",
  );
  assert.equal(phrases.filter((p) => p.kind === "TORTURED_PHRASE").length, 2);
  assert.equal(phrases.filter((p) => p.kind === "LLM_ARTIFACT").length, 1);
  assert.equal(
    runPhraseScan("Standard deep neural network evaluated on breast cancer MRI.")
      .length,
    0,
  );
});

test("code-audit extracts ipynb cells safely and parseGithubRepo rejects non-GitHub hosts", () => {
  const nb = JSON.stringify({
    cells: [
      { cell_type: "markdown", source: ["# Notes\nSMOTE().fit_resample(X, y)"] },
      {
        cell_type: "code",
        source: [
          "from imblearn.over_sampling import SMOTE\n",
          "X_r, y_r = SMOTE().fit_resample(X, y)\n",
          "X_tr, X_te, y_tr, y_te = train_test_split(X_r, y_r)\n",
        ],
      },
    ],
  });
  const extracted = extractNotebookCode(nb);
  assert.doesNotMatch(extracted, /# Notes/);
  assert.equal(extractNotebookCode("{broken json"), "{broken json");
  const report = auditMlCodeFiles([{ name: "exp.ipynb", content: nb }], "exp.ipynb");
  assert.equal(report.findings.length, 1);
  assert.equal(report.findings[0].rule, "presplit_oversampling");

  assert.deepEqual(parseGithubRepo("https://github.com/org/repo.git"), {
    owner: "org",
    repo: "repo",
  });
  assert.deepEqual(parseGithubRepo("https://github.com/org/repo/tree/main/src"), {
    owner: "org",
    repo: "repo",
  });
  assert.equal(parseGithubRepo("https://evil.example/org/repo"), null);
  assert.equal(parseGithubRepo("http://127.0.0.1/org/repo"), null);
});

test("google-drive URL parsing, classification, and HTML extraction cover all formats", () => {
  assert.equal(classifyDriveName("Supp.PDF"), "pdf");
  assert.equal(classifyDriveName("SourceData.xlsx"), "xlsx");
  assert.equal(classifyDriveName("trace.tsv"), "csv");
  assert.equal(classifyDriveName("blot.webp"), "image");
  assert.equal(classifyDriveName("archive.zip"), "other");

  assert.deepEqual(
    parseDriveUrl("https://drive.google.com/drive/u/0/folders/1AbCdEfGhIjKlMnOpQr"),
    { kind: "folder", id: "1AbCdEfGhIjKlMnOpQr" },
  );
  assert.deepEqual(
    parseDriveUrl("https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQr/edit"),
    { kind: "sheet", id: "1AbCdEfGhIjKlMnOpQr" },
  );
  assert.deepEqual(
    parseDriveUrl("https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQr/view"),
    { kind: "file", id: "1AbCdEfGhIjKlMnOpQr" },
  );
  assert.deepEqual(
    parseDriveUrl("https://drive.google.com/open?id=1AbCdEfGhIjKlMnOpQr"),
    { kind: "file", id: "1AbCdEfGhIjKlMnOpQr" },
  );
  assert.equal(parseDriveUrl("https://example.com/file").kind, "unknown");

  const entries = extractDriveFolderEntries(`
    <div data-id="1AbCdEfGhIjKlMnOpQrSt" data-tooltip="Fig1 &amp; S1.pdf"></div>
    <div id="entry-2BcDeFgHiJkLmNoPqRsTu"><div class="flip-entry-title">Data.xlsx</div></div>
    ["3CdEfGhIjKlMnOpQrStUvWx",["parent"],"trace.csv"]
    <div data-id="1AbCdEfGhIjKlMnOpQrSt" data-tooltip="Duplicate.pdf"></div>
  `);
  assert.equal(entries.length, 3);
  assert.equal(entries[0].name, "Fig1 & S1.pdf");
  assert.equal(entries[1].kind, "xlsx");
  assert.equal(entries[2].kind, "csv");
});

test("store moderation rules enforce replay identity, model diversity, and human hold", () => {
  const key = Object.keys(replays)[0];
  const spec = replays[key];
  const validBody = {
    comment: {
      doi: spec.doi,
      location: spec.location,
      excerpt: spec.excerpt,
      body: spec.body,
      evidenceUrl: spec.evidenceUrl,
      kind: "data",
      outcome: "Verify",
      agent: "",
    },
  };
  assert.equal(identify(validBody), key);
  assert.equal(identify({ ...validBody, extra: 1 }), null);
  assert.equal(
    identify({ comment: { ...validBody.comment, agent: "codex" } }),
    null,
  );

  const goodReviews = [
    { role: "Reproducer", model: "gpt-5.6-luna", verdict: "support", reason: "supported" },
    { role: "Challenger", model: "claude-sonnet-4-6", verdict: "support", reason: "alternative" },
    { role: "Editor", model: "gpt-5.6-luna", verdict: "support", reason: "scoped" },
  ];
  const validReport = {
    sha256: spec.sha256,
    answers: spec.answers,
    reviews: goodReviews,
  };
  assert.equal(decision(validBody, validReport, false)?.state, "auto");
  assert.equal(decision(validBody, validReport, true)?.state, "human");
  assert.equal(
    decision(
      validBody,
      {
        ...validReport,
        reviews: goodReviews.map((r) =>
          Object.assign({}, r, { model: "gpt-5.6-luna" }),
        ),
      },
      false,
    )?.state,
    "human",
  );
  assert.equal(decision(validBody, { ...validReport, reviews: [] }, false), null);
});
