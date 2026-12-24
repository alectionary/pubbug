import assert from "node:assert/strict";
import { test } from "node:test";
import { require } from "./load-engine.mjs";

const { unifiedCases } = require("../src/lib/ledger.ts");
const {
  CLUSTER_SCOPE_LABELS,
  DOMAIN_RISK_LABELS,
  IMPACT_OUTCOME_META,
  PRIORITY_META,
  SEVERITY_META,
  TRIAGE_PRESETS,
  buildFindingBrief,
  classifyCorrectionScope,
  compareCasesByImpact,
  isHeadlineFinding,
  matchesTriagePreset,
  partitionPaperFindings,
} = require("../src/lib/domain/finding-brief.ts");

test("buildFindingBrief projects headline-reversing, figure_image, and curated PB-* cases", () => {
  const all = unifiedCases(null);
  assert.ok(all.length > 0);

  const headlineCase = all.find(
    (c) =>
      c.triage?.structuralSeverity === "headline-reversing" &&
      c.proofStandard?.coordinates.items.length > 0,
  );
  assert.ok(headlineCase);
  const headlineBrief = buildFindingBrief(headlineCase);
  assert.equal(headlineBrief.study.paperTitle, headlineCase.paperTitle);
  assert.equal(headlineBrief.study.priorityTier, headlineCase.triage.priorityTier);
  assert.equal(
    headlineBrief.study.severityLabel,
    SEVERITY_META["headline-reversing"].label,
  );
  assert.equal(
    headlineBrief.study.domainRiskLabel,
    DOMAIN_RISK_LABELS[headlineCase.triage.downstreamImpact.domainRisk],
  );
  assert.equal(headlineBrief.study.isHeadline, true);
  assert.equal(headlineBrief.finding.figureCompare, null);
  assert.equal(
    headlineBrief.scope.outcomeLabel,
    IMPACT_OUTCOME_META[headlineCase.proofStandard.impactTest.outcome].label,
  );
  assert.ok(headlineBrief.scope.whatWouldSettle.length > 0);
  assert.ok(
    headlineBrief.scope.evidenceMap.some((entry) => entry.status === "affected"),
  );
  assert.equal(
    headlineBrief.technical.completenessTotal,
    headlineCase.proofStandard.completeness.total,
  );
  assert.equal(
    headlineBrief.technical.clusterScopeLabel,
    CLUSTER_SCOPE_LABELS[headlineCase.proofStandard.clusterCheck.scope],
  );

  const figureCase = all.find((c) =>
    c.evidenceBlocks.some(
      (b) => b.kind === "figure_image" && Array.isArray(b.labels) && b.labels.length >= 2,
    ),
  );
  assert.ok(figureCase);
  const figureBrief = buildFindingBrief(figureCase);
  assert.ok(figureBrief.finding.figureCompare);
  assert.ok(figureBrief.finding.figureCompare.panelALabel.length > 0);
  assert.ok(figureBrief.finding.figureCompare.panelBLabel.length > 0);
  assert.ok(figureBrief.finding.figureCompare.location.length > 0);
  assert.ok(figureBrief.finding.figureCompare.sourceUrl);

  const pbCase = all.find(
    (c) => c.slug.startsWith("PB-") && c.proof && !c.proofStandard,
  );
  assert.ok(pbCase);
  const pbBrief = buildFindingBrief(pbCase);
  assert.equal(pbBrief.study.paperTitle, pbCase.paperTitle);
  assert.equal(pbBrief.finding.headline, pbCase.title);
  assert.equal(pbBrief.finding.figureCompare, null);
  assert.equal(pbBrief.scope.alternativeExplanation, null);
  assert.equal(pbBrief.technical.completenessTotal, 5);
  assert.ok(
    pbBrief.scope.evidenceMap.some((entry) => entry.status === "affected"),
  );
});

test("buildFindingBrief deduplicates source artifacts, caps at 4, and falls back for missing question", () => {
  const base = unifiedCases(null).find((c) =>
    c.evidenceBlocks.some((b) => b.kind === "figure_image"),
  );
  assert.ok(base);

  const customized = {
    ...base,
    question: "   ",
    assumption: "Distinct measurement protocol could shift the baseline.",
    summary: "Reported group means fail the printed sum constraint.",
    evidenceBlocks: [
      {
        kind: "figure_image",
        url: "https://example.org/fig-1.pdf",
        labels: [],
        locations: ["Figure 1A", "Figure 1B"],
        panelAUrl: "https://example.org/a.png",
        panelBUrl: "https://example.org/b.png",
      },
    ],
    investigationPacket: {
      ...base.investigationPacket,
      sourceArtifacts: [
        { name: "raw-1.xlsx", url: "https://example.org/1.xlsx", sha256: "a".repeat(64) },
        { name: "raw-1-dup.xlsx", url: "https://example.org/1.xlsx", sha256: "a".repeat(64) },
        { name: "raw-2.xlsx", url: "https://example.org/2.xlsx", sha256: "b".repeat(64) },
        { name: "raw-3.xlsx", url: "https://example.org/3.xlsx", sha256: "c".repeat(64) },
        { name: "raw-4.xlsx", url: "https://example.org/4.xlsx", sha256: "d".repeat(64) },
        { name: "raw-5.xlsx", url: "https://example.org/5.xlsx", sha256: "e".repeat(64) },
      ],
    },
  };

  const brief = buildFindingBrief(customized);
  assert.equal(brief.finding.figureCompare.panelALabel, "Panel A");
  assert.equal(brief.finding.figureCompare.panelBLabel, "Panel B");
  assert.equal(brief.finding.figureCompare.panelAUrl, "https://example.org/a.png");
  assert.equal(brief.finding.figureCompare.panelBUrl, "https://example.org/b.png");
  assert.equal(brief.finding.figureCompare.location, "Figure 1A, Figure 1B");
  assert.equal(
    brief.scope.alternativeExplanation,
    "Distinct measurement protocol could shift the baseline.",
  );
  assert.ok(brief.scope.whatWouldSettle.includes(base.location));

  const artifacts = brief.scope.evidenceMap.filter((e) => e.status === "artifact");
  assert.equal(artifacts.length, 4);
  assert.equal(artifacts[0].sha256Prefix, "a".repeat(12));
});

test("matchesTriagePreset covers all 6 presets accurately", () => {
  assert.deepEqual(
    TRIAGE_PRESETS.map((p) => p.id),
    ["all", "headline", "p0", "cited", "figures", "needs-check"],
  );

  assert.doesNotMatch(JSON.stringify(TRIAGE_PRESETS), /expose a synthetic artifact/i);
  const p0HeadlineCited = {
    triage: {
      structuralSeverity: "headline-reversing",
      downstreamImpact: {
        domainRisk: "clinical-guideline",
        guidelineOrTrialRefs: 2,
        metaAnalysisCitations: 1,
        totalCitations: 250,
        citationsPerYear: 40,
      },
      priorityTier: "P0",
      xEligible: true,
      rationale: "P0 headline",
    },
    evidenceBlocks: [{ kind: "executable_math" }],
    status: "open",
    reproductions: 0,
    challenges: 0,
  };

  const figurePanelReproduced = {
    triage: {
      structuralSeverity: "panel-or-table-integrity",
      downstreamImpact: {
        domainRisk: "other",
        guidelineOrTrialRefs: 0,
        metaAnalysisCitations: 0,
        totalCitations: 12,
        citationsPerYear: 2,
      },
      priorityTier: "P2",
      xEligible: false,
      rationale: "Panel check",
    },
    evidenceBlocks: [{ kind: "figure_image" }],
    status: "reproduced",
    reproductions: 1,
    challenges: 0,
  };

  const syntheticDisputed = {
    triage: {
      structuralSeverity: "synthetic-artifact",
      downstreamImpact: {
        domainRisk: "preclinical-or-materials",
        guidelineOrTrialRefs: 0,
        metaAnalysisCitations: 0,
        totalCitations: 99,
        citationsPerYear: 10,
      },
      priorityTier: "P1",
      xEligible: true,
      rationale: "Synthetic",
    },
    evidenceBlocks: [{ kind: "data_workbook" }],
    status: "disputed",
    reproductions: 0,
    challenges: 1,
  };

  assert.equal(matchesTriagePreset(p0HeadlineCited, "all"), true);
  assert.equal(matchesTriagePreset(p0HeadlineCited, "headline"), true);
  assert.equal(matchesTriagePreset(p0HeadlineCited, "p0"), true);
  assert.equal(matchesTriagePreset(p0HeadlineCited, "cited"), true);
  assert.equal(matchesTriagePreset(p0HeadlineCited, "figures"), false);
  assert.equal(matchesTriagePreset(p0HeadlineCited, "needs-check"), true);

  assert.equal(matchesTriagePreset(figurePanelReproduced, "all"), true);
  assert.equal(matchesTriagePreset(figurePanelReproduced, "headline"), false);
  assert.equal(matchesTriagePreset(figurePanelReproduced, "p0"), false);
  assert.equal(matchesTriagePreset(figurePanelReproduced, "cited"), false);
  assert.equal(matchesTriagePreset(figurePanelReproduced, "figures"), true);
  assert.equal(matchesTriagePreset(figurePanelReproduced, "needs-check"), false);

  assert.equal(matchesTriagePreset(syntheticDisputed, "headline"), true);
  assert.equal(matchesTriagePreset(syntheticDisputed, "p0"), false);
  assert.equal(matchesTriagePreset(syntheticDisputed, "cited"), false);
  assert.equal(matchesTriagePreset(syntheticDisputed, "needs-check"), false);
});

test("compareCasesByImpact orders by priority, structural severity, citations, and year", () => {
  const sample = unifiedCases(null)[0];
  assert.ok(sample);

  const makeCase = (id, tier, severity, citations, year) => ({
    ...sample,
    caseId: id,
    year,
    works: [{ ...sample.works[0], citations: null }],
    triage: tier
      ? {
          structuralSeverity: severity,
          downstreamImpact: {
            domainRisk: "other",
            guidelineOrTrialRefs: 0,
            metaAnalysisCitations: 0,
            totalCitations: citations,
            citationsPerYear: null,
          },
          priorityTier: tier,
          xEligible: tier === "P0" || tier === "P1",
          rationale: id,
        }
      : undefined,
  });

  const cases = [
    makeCase("no-triage", null, null, null, 2026),
    makeCase("p1-panel", "P1", "panel-or-table-integrity", 900, 2025),
    makeCase("p1-headline-low-cite", "P1", "headline-reversing", 50, 2024),
    makeCase("p1-headline-high-cite-older", "P1", "headline-reversing", 500, 2020),
    makeCase("p1-headline-high-cite-newer", "P1", "headline-reversing", 500, 2023),
    makeCase("p0-panel", "P0", "panel-or-table-integrity", 10, 2019),
    makeCase("p0-headline", "P0", "headline-reversing", 5, 2018),
  ];

  const sorted = cases.toSorted(compareCasesByImpact).map((c) => c.caseId);
  assert.deepEqual(sorted, [
    "p0-headline",
    "p0-panel",
    "p1-headline-high-cite-newer",
    "p1-headline-high-cite-older",
    "p1-headline-low-cite",
    "p1-panel",
    "no-triage",
  ]);
  assert.ok(PRIORITY_META.P0.rank < PRIORITY_META.P1.rank);
});

test("partitionPaperFindings separates headline findings from diagnostic findings without mutating input", () => {
  const input = [
    {
      id: "a",
      triage: {
        structuralSeverity: "headline-reversing",
        priorityTier: "P1",
        downstreamImpact: {
          domainRisk: "other",
          guidelineOrTrialRefs: 0,
          metaAnalysisCitations: 0,
          totalCitations: 10,
          citationsPerYear: null,
        },
        xEligible: true,
        rationale: "headline",
      },
    },
    {
      id: "b",
      triage: {
        structuralSeverity: "panel-or-table-integrity",
        priorityTier: "P2",
        downstreamImpact: {
          domainRisk: "other",
          guidelineOrTrialRefs: 0,
          metaAnalysisCitations: 0,
          totalCitations: 10,
          citationsPerYear: null,
        },
        xEligible: false,
        rationale: "diagnostic",
      },
    },
    {
      id: "c",
      triage: {
        structuralSeverity: "panel-or-table-integrity",
        priorityTier: "P0",
        downstreamImpact: {
          domainRisk: "clinical-guideline",
          guidelineOrTrialRefs: 1,
          metaAnalysisCitations: 0,
          totalCitations: 500,
          citationsPerYear: 50,
        },
        xEligible: true,
        rationale: "p0 promotes to headline",
      },
    },
    {
      id: "d",
      triage: undefined,
    },
  ];

  const snapshot = input.map((item) => item.id);
  const { headline, diagnostic } = partitionPaperFindings(input);

  assert.deepEqual(
    input.map((item) => item.id),
    snapshot,
  );
  assert.deepEqual(
    headline.map((item) => item.id),
    ["a", "c"],
  );
  assert.deepEqual(
    diagnostic.map((item) => item.id),
    ["b", "d"],
  );
  assert.equal(isHeadlineFinding(input[0]), true);
  assert.equal(isHeadlineFinding(input[1]), false);
  assert.equal(isHeadlineFinding(input[2]), true);
  assert.equal(isHeadlineFinding(input[3]), false);
});

test("classifyCorrectionScope distinguishes addressed findings, separate-issue notices, and unverified updates", () => {
  const genericNotice = {
    type: "correction",
    label: "Publisher Correction",
    doi: "10.1038/s41586-024-00001-x",
  };

  assert.equal(
    classifyCorrectionScope(genericNotice, [
      { corrected: true, status: "open" },
    ]),
    "addresses-finding",
  );

  assert.equal(
    classifyCorrectionScope(genericNotice, [
      { corrected: false, status: "corrected" },
    ]),
    "addresses-finding",
  );

  assert.equal(
    classifyCorrectionScope(genericNotice, [
      {
        corrected: false,
        status: "open",
        postCorrections: ["https://doi.org/10.1038/s41586-024-00001-x"],
      },
    ]),
    "addresses-finding",
  );

  assert.equal(
    classifyCorrectionScope(genericNotice, [
      {
        corrected: false,
        status: "open",
        postCorrections: [{ doi: "10.9999/other", addressesFinding: true }],
      },
    ]),
    "addresses-finding",
  );

  assert.equal(
    classifyCorrectionScope(
      {
        type: "erratum",
        label: "Erratum: Correction to author list and funding acknowledgment",
        doi: "10.1000/separate-1",
      },
      [{ corrected: false, status: "reproduced" }],
    ),
    "separate-issue",
  );

  assert.equal(
    classifyCorrectionScope(
      {
        type: "corrigendum",
        label: "Corrigendum to competing interests statement",
        doi: "10.1000/separate-2",
      },
      [{ corrected: false, status: "open" }],
    ),
    "separate-issue",
  );

  assert.equal(
    classifyCorrectionScope(genericNotice, [
      {
        corrected: false,
        status: "open",
        postCorrections: ["https://x.com/dnncha/status/2132642638624866743"],
      },
    ]),
    "unverified-update",
  );
});

test("the cited preset and finding brief agree on primary work fallback and explicit zero", () => {
  const base = unifiedCases(null).find((c) => c.triage);
  for (const [citations, assessed, expected] of [[99, undefined, false], [100, undefined, true], [100, 0, false], [0, 100, true]]) {
    const finding = {
      ...base,
      works: [{ ...base.works[0], citations }],
      triage: assessed === undefined ? undefined : {
        ...base.triage,
        downstreamImpact: { ...base.triage.downstreamImpact, totalCitations: assessed },
      },
    };
    assert.equal(matchesTriagePreset(finding, "cited"), expected);
    assert.equal(buildFindingBrief(finding).study.citations, assessed ?? citations);
  }
});

test("paper aliases preserve distinct findings and exact DOI punctuation", () => {
  const { matchPaperCases } = require("../src/lib/domain/paper-id.ts");
  const { casesByDoi } = require("../src/lib/ledger.ts");
  const doi = "10.1016/s1473-3099(20)30831-8";
  const xia = casesByDoi("https://doi.org/" + doi.toUpperCase(), null);
  assert.deepEqual(xia.map((c) => c.slug).toSorted(), [
    "PB-007",
    "xia-2021-bbibp-schedule-safety",
  ]);
  const linked = { slug: "linked", works: [{ doi: "10.1234/a.b", pmid: "123456", pmcid: "PMC98765" }] };
  const rows = [linked, linked, ...xia];
  for (const id of ["123456", "PMID:123456", "pmc98765", "10.1234/a.b", "pmid-123456"]) {
    assert.deepEqual(matchPaperCases(rows, id), [linked]);
  }
  assert.deepEqual(matchPaperCases(rows, "10.1234/a-b"), []);
  assert.deepEqual(matchPaperCases(rows, doi, { pmid: "123456" }), [linked, ...xia]);
});
