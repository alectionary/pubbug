import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { require } from "./load-engine.mjs";

const { buildPaperStanding } = require("../src/lib/domain/paper-standing.ts");
const {
  formatEmbeddedProof,
  parseEmbeddedProof,
  hasEmbeddedProof,
  parseCommentBlocks,
  tokenizeInline,
} = require("../src/lib/domain/comment-format.ts");
const { discussionTree } = require("../src/lib/domain/discussion.ts");

function baseStanding(overrides = {}) {
  return buildPaperStanding({
    doi: "10.1055/a-2870-7457",
    title: "Example Clinical Study",
    journal: "Clinical Journal",
    year: 2025,
    canonicalUrl: "https://pubbug.org/paper/10.1055%2Fa-2870-7457",
    asOfDate: "2027-01-01",
    isRetracted: false,
    noticesCount: 0,
    noticeLabels: [],
    casesCount: 0,
    reproducedCount: 0,
    disputedCount: 0,
    correctedCount: 0,
    recomputedMismatchesCount: 0,
    observationsCount: 0,
    passedScansCount: 0,
    totalScanSuites: 6,
    commentsCount: 0,
    authorResponsesCount: 0,
    hasExternalReports: false,
    liveMetaChecked: true,
    liveCommunityAvailable: true,
    ...overrides,
  });
}

test("paper standing distinguishes epistemic states and keeps neutral scientific scope", () => {
  const retracted = baseStanding({ isRetracted: true, noticesCount: 1, noticeLabels: ["Retraction"] });
  assert.equal(retracted.tone, "retracted");
  assert.equal(retracted.badge, "Retracted");
  assert.match(retracted.bibtexAnnote, /Retracted/);

  const corrected = baseStanding({ correctedCount: 1, casesCount: 1, noticeLabels: ["Corrigendum"] });
  assert.equal(corrected.tone, "corrected");
  assert.equal(corrected.badge, "Correction recorded");

  const disputed = baseStanding({ casesCount: 2, disputedCount: 1 });
  assert.equal(disputed.tone, "disputed");
  assert.match(disputed.scopeLine, /does not automatically overturn/);

  const reproduced = baseStanding({ casesCount: 1, reproducedCount: 1, recomputedMismatchesCount: 1 });
  assert.equal(reproduced.tone, "reproduced");
  assert.match(reproduced.headline, /machine-recomputed mismatch/);
  assert.match(reproduced.scopeLine, /cannot by itself establish intent/);

  const passed = baseStanding({ passedScansCount: 4 });
  assert.equal(passed.tone, "passed");
  assert.match(passed.scopeLine, /does not prove a study is error-free/);

  const unchecked = baseStanding();
  assert.equal(unchecked.tone, "unchecked");
  assert.match(unchecked.scopeLine, /does not establish that a paper is free of errors/);
  assert.equal(unchecked.slots.length, 4);
});

test("embedded proof blocks format, parse, recompute deterministically, and link to calculators", () => {
  const line = formatEmbeddedProof({
    method: "percent",
    inputs: [3, 8],
    operator: "=",
    reported: "75.0",
  });
  assert.equal(line, "[PubBug check: percent | 3, 8 | = | 75.0]");

  const verified = parseEmbeddedProof(line);
  assert.ok(verified);
  assert.equal(verified.result.mismatch, true);
  assert.equal(verified.result.result, "37.5");
  assert.match(verified.workbenchHref, /^\/tools\/[a-z0-9-]+#check=/);

  const matchLine = "[PubBug check: percent | 3, 8 | = | 37.5]";
  const matched = parseEmbeddedProof(matchLine);
  assert.ok(matched);
  assert.equal(matched.result.mismatch, false);

  const tCheck = parseEmbeddedProof("[PubBug check: t | 1.20, 28 | = | 0.004]");
  assert.ok(tCheck);
  assert.equal(tCheck.result.mismatch, true);
  assert.match(tCheck.workbenchHref, /^\/tools\/p-value-checker#check=/);

  assert.equal(parseEmbeddedProof("[PubBug check: unknown | 1, 2 | = | 3]"), null);
  assert.equal(parseEmbeddedProof("[PubBug check: percent | 3, 0 | = | 10]"), null);
  assert.equal(hasEmbeddedProof(`Note:\n${line}`), true);
  assert.equal(hasEmbeddedProof("Plain text comment"), false);
});

test("comment block parser and inline tokenizer preserve plain text and link scholarly IDs safely", () => {
  const plain = parseCommentBlocks("Table 5.390");
  assert.deepEqual(plain, [{ id: "p:0", kind: "paragraph", text: "Table 5.390" }]);

  const rich = parseCommentBlocks(
    "> Original text\n\n- Check 10.1055/a-2870-7457 and PMID:42344379\n- Compare with PB-003 and `n = 52`\n\n[PubBug check: percent | 3, 8 | = | 75.0]",
  );
  assert.equal(rich.length, 3);
  assert.equal(rich[0].kind, "quote");
  assert.equal(rich[1].kind, "list");
  assert.equal(rich[2].kind, "proof");

  const tokens = tokenizeInline("See 10.1055/a-2870-7457, PMID:42344379, PMC6059460, PB-003, and `p < .001`.");
  const links = tokens.filter((t) => t.kind === "link");
  assert.deepEqual(
    links.map((t) => t.href),
    [
      "/paper/10.1055%2Fa-2870-7457",
      "/paper/PMID%3A42344379",
      "/paper/PMC6059460",
      "/cases/PB-003",
    ],
  );
  const code = tokens.find((t) => t.kind === "code");
  assert.equal(code?.value, "p < .001");
});

test("discussionTree supports verified-math and category filters while retaining parent context", () => {
  const rows = [
    { number: 10, comment: { kind: "general", body: "Question about Table 2" } },
    {
      number: 11,
      comment: {
        replyTo: 10,
        kind: "statistical",
        body: "[PubBug check: percent | 3, 8 | = | 75.0]\nCount gives 37.5%.",
      },
    },
    { number: 12, comment: { kind: "figure", body: "Overlap in Figure 3B" } },
  ];

  const mathTree = discussionTree(rows, "math", "", "Newest");
  assert.deepEqual([...mathTree.hits], [11]);
  assert.deepEqual(mathTree.roots.map((r) => r.number), [10]);
  assert.equal(mathTree.children.get(10)[0].number, 11);

  const figTree = discussionTree(rows, "figure", "", "Newest");
  assert.deepEqual([...figTree.hits], [12]);
  assert.deepEqual(figTree.roots.map((r) => r.number), [12]);
});

test("extension index includes audited observations and preserves retraction statuses", () => {
  const rows = JSON.parse(readFileSync("extension/index.json", "utf8"));
  const observations = rows.filter((r) => r.kind === "observation");
  assert.ok(observations.length >= 60, "expected audited observation papers in extension index");
  for (const row of rows) {
    assert.match(row.id, /^(?:(?:PB|C|D)-\d+|CHK-[a-z0-9-]+)$/);
  }
  assert.ok(rows.some((r) => r.status === "retracted"), "expected retracted status in extension index");
});
