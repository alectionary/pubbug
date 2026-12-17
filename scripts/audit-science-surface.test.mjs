import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { checkLayout } from "./card-layout.mjs";
import { require } from "./load-engine.mjs";

const { buildPaperRecord } = require("../src/lib/domain/paper-record.ts");
const {
  TRIAGE_PRESETS,
  compareCasesByImpact,
  matchesTriagePreset,
  partitionPaperFindings,
} = require("../src/lib/domain/finding-brief.ts");
const { NAV_MENU_GROUPS } = require("../src/lib/domain/surface-architecture.ts");
const { fetchPubPeerSummary, pubpeerSearchUrl } = require("../src/lib/forensics/paper-fetch.ts");
const { DETECTOR_CALIBRATIONS, unifiedCases } = require("../src/lib/ledger.ts");
const sitemap = require("../src/app/sitemap.ts").default;

function makeLiveDossier(doi, updates) {
  return {
    doi,
    title: "Test Study Title",
    authors: ["A. Researcher"],
    journal: "Journal of Testing",
    year: 2024,
    abstract: "",
    citedByCount: 42,
    isRetracted: false,
    updates,
    sourceUrl: `https://doi.org/${doi}`,
    referencedDois: [],
    pubpeerUrl: pubpeerSearchUrl(doi),
  };
}

test("buildPaperRecord does not mark a paper corrected when the only Crossref notice is a separate-issue erratum", () => {
  const all = unifiedCases(null);
  const openCase = all.find((c) => c.status === "open" && !c.corrected && c.doi.startsWith("10."));
  assert.ok(openCase);

  const separateDossier = makeLiveDossier(openCase.doi, [
    {
      type: "erratum",
      label: "Author Correction: funding and authorship acknowledgement",
      doi: "10.9999/erratum-funding",
      date: "2025-02-01",
    },
  ]);

  const openRec = buildPaperRecord({
    queryId: openCase.doi,
    cases: [openCase],
    liveDossier: separateDossier,
  });
  assert.ok(openRec);
  assert.equal(openRec.notices.length, 1);
  assert.equal(openRec.notices[0].scope, "separate-issue");
  assert.equal(openRec.epistemic_standing, "open_unverified");

  const reproducedCase = { ...openCase, status: "reproduced", reproductions: 2 };
  const reproRec = buildPaperRecord({
    queryId: openCase.doi,
    cases: [reproducedCase],
    liveDossier: separateDossier,
  });
  assert.ok(reproRec);
  assert.equal(reproRec.epistemic_standing, "reproduced");

  const addressingDossier = makeLiveDossier(openCase.doi, [
    {
      type: "correction",
      label: "Publisher Correction to Table 2 calculations",
      doi: "10.9999/correction-table2",
      date: "2025-03-01",
    },
  ]);
  const correctedRec = buildPaperRecord({
    queryId: openCase.doi,
    cases: [openCase],
    liveDossier: addressingDossier,
  });
  assert.ok(correctedRec);
  assert.equal(correctedRec.notices[0].scope, "unverified-update");
  assert.equal(correctedRec.epistemic_standing, "corrected");

  const explicitCase = { ...openCase, corrected: true, status: "corrected" };
  const explicitRec = buildPaperRecord({
    queryId: openCase.doi,
    cases: [explicitCase],
    liveDossier: separateDossier,
  });
  assert.ok(explicitRec);
  assert.equal(explicitRec.notices[0].scope, "addresses-finding");
  assert.equal(explicitRec.epistemic_standing, "corrected");
});

test("partitionPaperFindings, TRIAGE_PRESETS, and impact sorting operate over real ledger cases", () => {
  const cases = unifiedCases(null);
  assert.ok(cases.length > 0);
  assert.ok(DETECTOR_CALIBRATIONS.length > 0);

  const { headline, diagnostic } = partitionPaperFindings(cases);
  assert.ok(headline.length > 0, "expected non-zero headline findings in ledger");
  assert.ok(diagnostic.length > 0, "expected non-zero diagnostic findings in ledger");
  assert.equal(headline.length + diagnostic.length, cases.length);

  const presetIds = TRIAGE_PRESETS.map((p) => p.id);
  assert.deepEqual(presetIds, [
    "all",
    "headline",
    "p0",
    "cited",
    "figures",
    "needs-check",
  ]);

  const p0Cases = cases.filter((c) => matchesTriagePreset(c, "p0"));
  const headlineCases = cases.filter((c) => matchesTriagePreset(c, "headline"));
  assert.ok(p0Cases.length > 0, "expected non-zero P0 cases");
  assert.ok(headlineCases.length > 0, "expected non-zero headline-reversing cases");

  const sorted = cases.toSorted(compareCasesByImpact);
  assert.equal(sorted[0].triage?.priorityTier, "P0");
});

test("card-layout.mjs validates both OG routes and rejects unflexed multi-child JSX", () => {
  for (const relPath of [
    "src/app/api/og/[id]/route.tsx",
    "src/app/api/og/paper/route.tsx",
  ]) {
    const src = readFileSync(relPath, "utf8");
    assert.doesNotThrow(() => checkLayout(src, relPath));
  }
  assert.throws(
    () => checkLayout("<div><span>One</span><span>Two</span></div>", "inline.tsx"),
    /Multiple card children need display flex/,
  );
});

test("fetchPubPeerSummary returns a bounded fallback without throwing on errors", async () => {
  const nonDoi = await fetchPubPeerSummary("PMID:123456");
  assert.equal(nonDoi.checked, false);
  assert.equal(nonDoi.totalComments, null);
  assert.match(nonDoi.url, /^https:\/\/pubpeer\.com\/search\?q=/);

  const origFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => new Response("forbidden", { status: 403 });
    const denied = await fetchPubPeerSummary("10.1038/s41586-020-2095-1");
    assert.equal(denied.checked, false);
    assert.equal(denied.totalComments, null);

    globalThis.fetch = async () =>
      Response.json({
        feedbacks: [
          {
            total_comments: 7,
            url: "https://pubpeer.com/publications/EXAMPLE",
          },
        ],
      });
    const ok = await fetchPubPeerSummary("10.1038/s41586-020-2095-1");
    assert.equal(ok.checked, true);
    assert.equal(ok.totalComments, 7);
    assert.equal(ok.url, "https://pubpeer.com/publications/EXAMPLE");
  } finally {
    globalThis.fetch = origFetch;
  }
});

test("/methodology is wired into navigation menu groups and sitemap", async () => {
  const ledgerGroup = NAV_MENU_GROUPS.find((g) => g.title === "Verification ledger");
  assert.ok(ledgerGroup);
  assert.ok(
    ledgerGroup.items.some((item) => item.href === "/methodology"),
    "expected /methodology in Verification ledger nav menu group",
  );

  const prevUrl = process.env.PUBBUG_STORE_URL;
  delete process.env.PUBBUG_STORE_URL;
  try {
    const entries = await sitemap();
    assert.ok(
      entries.some((e) => e.url.endsWith("/methodology")),
      "expected /methodology in sitemap",
    );
  } finally {
    if (prevUrl !== undefined) process.env.PUBBUG_STORE_URL = prevUrl;
  }
});
