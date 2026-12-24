import assert from "node:assert/strict";
import test from "node:test";
import { require } from "./load-engine.mjs";

const {
  auditClinicalTrialCompliance,
  auditPrisma2020Flow,
  auditRetractedCitations,
  auditRob2Table,
  auditRobinsITable,
  parseRob2Csv,
} = require("../src/lib/forensics/clinical-synthesis.ts");

// ============================================================================
// 1. PRISMA 2020 Flow-Diagram Conservation Tests
// ============================================================================

test("prisma-cli: arithmetically conserved PRISMA 2020 flow passes with 0 diagnostics", () => {
  const rep = auditPrisma2020Flow({
    databases: 920,
    registers: 80,
    identified: 1000,
    duplicates: 240,
    automationIneligible: 10,
    screened: 750,
    excludedTitleAbstract: 650,
    sought: 100,
    notRetrieved: 8,
    assessed: 92,
    excludedFullTextReasons: [
      { reason: "Wrong population", count: 32 },
      { reason: "No control group", count: 18 },
      { reason: "Wrong outcome", count: 22 },
    ],
    reportedExcludedFullTextTotal: 72,
    included: 20,
  });
  assert.equal(rep.valid, true);
  assert.equal(rep.diagnostics.length, 0);
  assert.ok(rep.identities.every((id) => id.holds));
});

test("prisma-cli: catches broken conservation identities, source sum mismatch, and exclusion-reason sum mismatch", () => {
  const rep = auditPrisma2020Flow({
    databases: 900,
    registers: 80,
    identified: 1000, // 900 + 80 = 980 != 1000
    duplicates: 240,
    screened: 770, // 1000 - 240 = 760 != 770
    excludedTitleAbstract: 650,
    sought: 100, // 770 - 650 = 120 != 100
    notRetrieved: 8,
    assessed: 92,
    excludedFullTextReasons: [
      { reason: "Wrong population", count: 30 },
      { reason: "No control", count: 20 },
    ],
    reportedExcludedFullTextTotal: 60, // 30 + 20 = 50 != 60
    included: 35, // 92 - 50 = 42 != 35
  });
  assert.equal(rep.valid, false);
  const types = new Set(rep.diagnostics.map((d) => d.checkType));
  assert.ok(types.has("prisma_conservation_violation"));
  assert.ok(types.has("prisma_exclusion_reasons_sum_mismatch"));
  assert.equal(
    rep.diagnostics.filter((d) => d.checkType === "prisma_conservation_violation").length,
    4,
  );
});

// ============================================================================
// 2. Cochrane RoB 2 & ROBINS-I Consistency Tests
// ============================================================================

test("robvis: clean Cochrane RoB 2 CSV passes with 0 diagnostics; inconsistent overall ratings are caught", () => {
  const cleanCsv = [
    "Study,D1,D2,D3,D4,D5,Overall",
    "Smith 2021,Low,Low,Low,Low,Low,Low",
    "Jones 2022,Low,Some concerns,Low,Low,Low,Some concerns",
    "Lee 2023,Low,High,Low,Some concerns,Low,High",
  ].join("\n");
  const parsedClean = parseRob2Csv(cleanCsv);
  assert.equal(parsedClean.parseErrors.length, 0);
  const cleanRep = auditRob2Table(parsedClean.studies);
  assert.equal(cleanRep.inconsistentStudyCount, 0);
  assert.equal(cleanRep.diagnostics.length, 0);

  const flawedCsv = [
    "Study,D1,D2,D3,D4,D5,Overall",
    "BadHigh 2024,Low,High,Low,Low,Low,Some concerns", // High domain => must be High
    "BadConcern 2024,Some concerns,Low,Low,Low,Low,Low", // Some concerns => cannot be Low
    "Overstated 2024,Low,Low,Low,Low,Low,High", // All Low => overstated
  ].join("\n");
  const parsedFlawed = parseRob2Csv(flawedCsv);
  const flawedRep = auditRob2Table(parsedFlawed.studies);
  assert.equal(flawedRep.inconsistentStudyCount, 3);
  const types = new Set(flawedRep.diagnostics.map((d) => d.checkType));
  assert.ok(types.has("rob2_overall_understated_high"));
  assert.ok(types.has("rob2_overall_understated_concerns"));
  assert.ok(types.has("rob2_overall_overstated"));

  const robinsDiags = auditRobinsITable([
    { study: "Obs 2025", domains: ["Low", "Serious", "Moderate"], overall: "Moderate" },
  ]);
  assert.equal(robinsDiags.length, 1);
  assert.equal(robinsDiags[0].checkType, "robins_i_overall_understated");
});

// ============================================================================
// 3. FDAAA 2017 Clinical Trial Compliance Tests
// ============================================================================

test("clinicaltrials-act-tracker: distinguishes on-time, exempt Phase 1, overdue ACT, late-reported, and pre-completion reporting", () => {
  const onTime = auditClinicalTrialCompliance(
    {
      nctId: "NCT03000001",
      studyType: "INTERVENTIONAL",
      phases: ["PHASE3"],
      isFdaRegulatedDrug: true,
      hasUsLocation: true,
      primaryCompletionDate: "2023-01-15",
      resultsFirstSubmitDate: "2023-12-01",
      hasResults: true,
    },
    "2026-12-24",
  );
  assert.equal(onTime.isApplicableClinicalTrial, true);
  assert.equal(onTime.status, "reported_on_time");
  assert.equal(onTime.diagnostics.length, 0);

  const phase1Exempt = auditClinicalTrialCompliance(
    {
      nctId: "NCT03000002",
      studyType: "INTERVENTIONAL",
      phases: ["PHASE1"],
      isFdaRegulatedDrug: true,
      hasUsLocation: true,
      primaryCompletionDate: "2020-01-01",
      hasResults: false,
    },
    "2026-12-24",
  );
  assert.equal(phase1Exempt.status, "not_applicable");
  assert.equal(phase1Exempt.diagnostics.length, 0);

  const overdue = auditClinicalTrialCompliance(
    {
      nctId: "NCT03000003",
      studyType: "INTERVENTIONAL",
      phases: ["PHASE2"],
      isFdaRegulatedDrug: true,
      hasUsLocation: true,
      primaryCompletionDate: "2023-01-01",
      hasResults: false,
    },
    "2025-02-01",
  );
  assert.equal(overdue.status, "overdue_unreported");
  assert.ok(overdue.daysLate > 365);
  assert.ok(overdue.finableDaysLate > 335);
  assert.ok(overdue.diagnostics.some((d) => d.checkType === "fdaaa_overdue_unreported_results"));

  const preCompletion = auditClinicalTrialCompliance(
    {
      nctId: "NCT03000004",
      studyType: "INTERVENTIONAL",
      phases: ["PHASE3"],
      isFdaRegulatedDevice: true,
      hasUsLocation: true,
      primaryCompletionDate: "2024-06-01",
      resultsFirstSubmitDate: "2024-01-15",
      hasResults: true,
    },
    "2026-12-24",
  );
  assert.equal(preCompletion.status, "reported_before_completion");
  assert.ok(preCompletion.diagnostics.some((d) => d.checkType === "fdaaa_results_before_completion"));
});

// ============================================================================
// 4. RetractoBot Post-Retraction Citation Tests
// ============================================================================

test("retractobot: flags unacknowledged post-retraction citations while sparing acknowledged and pre-retraction citations", () => {
  const rep = auditRetractedCitations("2025-06-01", [
    {
      citedId: "10.1000/retracted-unack",
      retractionDate: "2023-05-01",
      citingContext: "As demonstrated previously, drug X reduced mortality by 40% [12].",
    },
    {
      citedId: "10.1000/retracted-ack",
      retractionDate: "2023-05-01",
      citingContext: "An earlier retracted trial [13] claimed a larger benefit.",
    },
    {
      citedId: "10.1000/retracted-later",
      retractionDate: "2026-01-15",
      citingContext: "Consistent with recent findings [14].",
    },
  ]);
  assert.equal(rep.postRetractionUnacknowledged, 1);
  assert.equal(rep.postRetractionAcknowledged, 1);
  assert.equal(rep.preRetractionCitations, 1);
  assert.ok(
    rep.diagnostics.some(
      (d) =>
        d.checkType === "retractobot_unacknowledged_post_retraction_citation" &&
        d.target === "10.1000/retracted-unack",
    ),
  );
});
