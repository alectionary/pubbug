import assert from "node:assert/strict";
import test from "node:test";
import { require } from "./load-engine.mjs";

const { publicData } = require("../src/lib/community.ts");
const { STATIC_CASES } = require("../src/lib/ledger.ts");
const {
  buildAssessmentItems,
  buildAssessmentUrl,
  computeAssessmentFacets,
  DEFAULT_ASSESSMENT_QUERY,
  filterAssessments,
  parseAssessmentQuery,
} = require("../src/lib/domain/assessments.ts");
const { NAV_MENU_GROUPS } = require("../src/lib/domain/surface-architecture.ts");
const sitemap = require("../src/app/sitemap.ts").default;

const sampleCase = STATIC_CASES.find((c) => c.pbId === "PB-001") ?? STATIC_CASES[0];

const sampleEntries = [
  {
    number: 512,
    handle: "reviewer-a",
    created: 1798200000000,
    publishedAt: 1798200000000,
    status: "published",
    draft: {
      doi: "10.2147/hiv.s392548",
      location: "Table 3",
      excerpt: "Elasticity -0.0520, ECI -0.0817, contribution -0.0042",
      assumption: "Product should be positive +0.0042.",
      agent: "codex",
      proof: {
        method: "product",
        inputs: [-0.052, -0.0817],
        reported: "-0.0042",
        operator: "=",
      },
      meta: {
        paperTitle: "Socioeconomic Inequality in Knowledge About HIV",
        journal: "HIV/AIDS - Research and Palliative Care",
        year: 2023,
      },
    },
    editorial: {
      decision: "conflict",
      method: "panel",
      reason: "Product of two negative values is +0.0042, conflicting with the printed negative sign.",
      next: "Check whether the authors omitted a minus sign on elasticity.",
      date: "2026-12-24",
    },
  },
  {
    number: 515,
    handle: "reviewer-b",
    created: 1798180000000,
    publishedAt: 1798180000000,
    status: "published",
    comment: {
      doi: "10.1016/S0140-6736(94)90566-5",
      kind: "data",
      location: "Table 1, placebo column",
      excerpt: "456 + 1385 + 381 = 2222 vs n=2223",
      body: "Placebo counts sum to 2222 rather than 2223.",
      authorDeclared: true,
      agent: "human",
      meta: {
        paperTitle: "Randomised trial of cholesterol lowering",
        journal: "The Lancet",
        year: 1994,
      },
    },
    editorial: {
      decision: "consistent",
      method: "editor",
      reason: "Counts sum to 2222, leaving one participant unrecorded.",
      next: "Confirm whether one patient lacked a baseline diagnosis.",
      date: "2026-12-23",
    },
  },
  {
    number: 359,
    handle: "reviewer-c",
    created: 1798100000000,
    publishedAt: 1798100000000,
    status: "published",
    caseId: sampleCase.caseId,
    finding: sampleCase.caseId,
    action: "Verify",
    independentCalculation: "Recalculated from source table.",
    evidence: "Verified against published PDF.",
    agent: "codex",
    editorial: {
      decision: "limited",
      method: "panel",
      reason: "Matches the stated case file calculation.",
      next: "Check whether a later erratum updated the denominator.",
      date: "2026-12-22",
    },
  },
  {
    number: 530,
    handle: "reviewer-a",
    created: 1798250000000,
    publishedAt: 1798250000000,
    status: "published",
    draft: {
      doi: "10.1210/jendso/bvag209",
      location: "Table 3",
      excerpt: "PR = 2/6 (64%)",
      assumption: "2/6 = 33.3%, not 64%.",
      agent: "codex",
      proof: {
        method: "percent",
        inputs: [2, 6],
        reported: "64.0",
        operator: "=",
      },
      meta: {
        paperTitle: "177Lu-DOTATATE response outcomes",
        journal: "Journal of the Endocrine Society",
        year: 2026,
      },
    },
  },
];

test("buildAssessmentItems derives rich tags, topics, journals, and case links", () => {
  const data = publicData(sampleEntries);
  const items = buildAssessmentItems(data, STATIC_CASES);
  assert.equal(items.length, 4);

  const conflictItem = items.find((i) => i.number === 512);
  assert.ok(conflictItem);
  assert.equal(conflictItem.state, "conflict");
  assert.equal(conflictItem.topic, "Statistics");
  assert.equal(conflictItem.submissionType, "finding");
  assert.equal(conflictItem.journal, "HIV/AIDS - Research and Palliative Care");
  assert.equal(conflictItem.year, 2023);
  assert.ok(conflictItem.tags.includes("Multiplication"));
  assert.ok(conflictItem.tags.includes("Executable calculation"));
  assert.ok(conflictItem.tags.includes("Multi-model panel"));

  const commentItem = items.find((i) => i.number === 515);
  assert.ok(commentItem);
  assert.equal(commentItem.state, "consistent");
  assert.equal(commentItem.topic, "Data");
  assert.ok(commentItem.tags.includes("Data / code"));
  assert.ok(commentItem.tags.includes("Author declared"));
  assert.ok(commentItem.tags.includes("Editorial review"));

  const reviewItem = items.find((i) => i.number === 359);
  assert.ok(reviewItem);
  assert.equal(reviewItem.submissionType, "reproduction");
  assert.equal(reviewItem.caseUrl, sampleCase.canonicalPath);
  assert.equal(reviewItem.journal, sampleCase.journal);
  assert.ok(reviewItem.tags.includes("Reproduction"));
  assert.ok(reviewItem.tags.includes("Linked case"));

  const waitingItem = items.find((i) => i.number === 530);
  assert.ok(waitingItem);
  assert.equal(waitingItem.state, "waiting");
  assert.ok(waitingItem.tags.includes("Percentage"));
});

test("filterAssessments searches, filters by tag/topic/journal/year, and sorts deterministically", () => {
  const items = buildAssessmentItems(publicData(sampleEntries), STATIC_CASES);

  const priority = filterAssessments(items, DEFAULT_ASSESSMENT_QUERY);
  assert.deepEqual(
    priority.map((i) => i.number),
    [512, 359, 515, 530],
  );

  const newest = filterAssessments(items, { ...DEFAULT_ASSESSMENT_QUERY, sort: "newest" });
  assert.deepEqual(
    newest.map((i) => i.number),
    [530, 512, 515, 359],
  );

  const byNumber = filterAssessments(items, { ...DEFAULT_ASSESSMENT_QUERY, q: "#515" });
  assert.deepEqual(byNumber.map((i) => i.number), [515]);

  const byTag = filterAssessments(items, { ...DEFAULT_ASSESSMENT_QUERY, tag: "Percentage" });
  assert.deepEqual(byTag.map((i) => i.number), [530]);

  const bySharedTag = filterAssessments(items, { ...DEFAULT_ASSESSMENT_QUERY, tag: "Multiplication" });
  assert.deepEqual(bySharedTag.map((i) => i.number), [512, 359]);

  const byTopicAndYear = filterAssessments(items, {
    ...DEFAULT_ASSESSMENT_QUERY,
    topic: "Data",
    year: "1994",
  });
  assert.deepEqual(byTopicAndYear.map((i) => i.number), [515]);

  const byMultiTerm = filterAssessments(items, {
    ...DEFAULT_ASSESSMENT_QUERY,
    q: "lancet 2222",
  });
  assert.deepEqual(byMultiTerm.map((i) => i.number), [515]);
});

test("computeAssessmentFacets cross-filters counts across dimensions", () => {
  const items = buildAssessmentItems(publicData(sampleEntries), STATIC_CASES);
  const facets = computeAssessmentFacets(items, {
    ...DEFAULT_ASSESSMENT_QUERY,
    state: "conflict",
  });
  assert.equal(facets.totalForState, 4);
  assert.equal(facets.states.find((s) => s.value === "conflict")?.count, 1);
  assert.equal(facets.states.find((s) => s.value === "consistent")?.count, 1);
  assert.equal(facets.topics.find((t) => t.value === "Statistics")?.count, 1);
  assert.equal(facets.topics.find((t) => t.value === "Data")?.count, 0);
});

test("parseAssessmentQuery and buildAssessmentUrl round-trip filters cleanly", () => {
  const parsed = parseAssessmentQuery({
    q: "lancet",
    show: "conflict",
    topic: "Statistics",
    type: "finding",
    tag: "Ratio",
    journal: "The Lancet",
    year: "2024",
    sort: "newest",
  });
  assert.deepEqual(parsed, {
    q: "lancet",
    state: "conflict",
    topic: "Statistics",
    type: "finding",
    tag: "Ratio",
    journal: "The Lancet",
    year: "2024",
    sort: "newest",
  });
  assert.equal(
    buildAssessmentUrl(parsed, 2),
    "/assessments?q=lancet&show=conflict&topic=Statistics&type=finding&tag=Ratio&journal=The+Lancet&year=2024&sort=newest&page=2",
  );
  assert.equal(buildAssessmentUrl(DEFAULT_ASSESSMENT_QUERY, 1), "/assessments");

  const sanitized = parseAssessmentQuery({ show: "invalid", topic: "bogus", year: "abcd", sort: "nope" });
  assert.deepEqual(sanitized, DEFAULT_ASSESSMENT_QUERY);
});

test("/assessments is linked in navigation menu groups and sitemap", async () => {
  const ledgerGroup = NAV_MENU_GROUPS.find((g) => g.pillar === "ledger");
  assert.ok(ledgerGroup);
  assert.ok(ledgerGroup.items.some((item) => item.href === "/assessments"));

  const prevUrl = process.env.PUBBUG_STORE_URL;
  delete process.env.PUBBUG_STORE_URL;
  try {
    const entries = await sitemap();
    assert.ok(entries.some((entry) => entry.url.endsWith("/assessments")));
  } finally {
    if (prevUrl !== undefined) process.env.PUBBUG_STORE_URL = prevUrl;
  }
});
