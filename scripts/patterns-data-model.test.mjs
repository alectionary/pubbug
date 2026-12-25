import assert from "node:assert/strict";
import test from "node:test";
import { checkLanguage } from "./evidence-language.mjs";
import { require } from "./load-engine.mjs";

const { STATIC_CASES } = require("../src/lib/ledger.ts");
const { observedPapers } = require("../src/lib/paper-observations.ts");
const { buildFindingObservations } = require("../src/lib/domain/finding-observations.ts");
const { WORK_GRAPH, workContextForDoi } = require("../src/lib/domain/work-graph.ts");
const {
  FAILURE_MODES,
  classifyFailureModes,
  failureModeMeta,
  isFailureModeId,
} = require("../src/lib/domain/failure-modes.ts");
const {
  SAMPLING_CAVEAT,
  buildPatternsReport,
  lookupResearchers,
} = require("../src/lib/domain/patterns.ts");
const { NAV_MENU_GROUPS } = require("../src/lib/domain/surface-architecture.ts");

test("work-graph.json maintains referential integrity across normalized entities", () => {
  assert.equal(WORK_GRAPH.schema, "pubbug.work-graph.v1");
  const workEntries = Object.values(WORK_GRAPH.works);
  assert.ok(workEntries.length >= 200, "expected at least 200 enriched works");

  let orcidCount = 0;
  for (const r of Object.values(WORK_GRAPH.researchers)) {
    if (r.orcid) orcidCount++;
  }
  assert.ok(orcidCount >= 500, "expected canonical ORCID coverage");

  for (const w of workEntries) {
    if (w.venueId) assert.ok(WORK_GRAPH.venues[w.venueId], `missing venue ${w.venueId}`);
    if (w.fieldId) assert.ok(WORK_GRAPH.fields[w.fieldId], `missing field ${w.fieldId}`);
    if (w.subfieldId) assert.ok(WORK_GRAPH.subfields[w.subfieldId], `missing subfield ${w.subfieldId}`);
    if (w.topicId) assert.ok(WORK_GRAPH.topics[w.topicId], `missing topic ${w.topicId}`);
    for (const a of w.authorships) {
      assert.ok(WORK_GRAPH.researchers[a.researcherId], `missing researcher ${a.researcherId}`);
      for (const instId of a.institutionIds) {
        assert.ok(WORK_GRAPH.institutions[instId], `missing institution ${instId}`);
      }
    }
    for (const aw of w.awards) {
      assert.ok(WORK_GRAPH.funders[aw.funderId], `missing funder ${aw.funderId}`);
    }
  }
});

test("failure mode copy and sampling caveat pass neutral evidence-language checks", () => {
  checkLanguage(SAMPLING_CAVEAT, "patterns.samplingCaveat");
  for (const mode of FAILURE_MODES) {
    assert.ok(isFailureModeId(mode.id));
    assert.equal(failureModeMeta(mode.id).label, mode.label);
    checkLanguage(
      {
        label: mode.label,
        summary: mode.summary,
        howItHappens: mode.howItHappens,
        howToPrevent: mode.howToPrevent,
      },
      `failureMode.${mode.id}`,
    );
  }
});

test("classifyFailureModes separates orthogonal modes on curated examples", () => {
  const protox = STATIC_CASES.find((c) => c.pbId === "PB-010" || c.caseId === "BSN-P-B9643B96");
  assert.ok(protox);
  const protoxModes = classifyFailureModes({
    slug: protox.slug,
    title: protox.title,
    summary: protox.summary,
    location: protox.location,
    question: protox.question,
    epistemicClass: protox.epistemicClass,
    auditKind: protox.auditKind,
    detectorId: protox.proofStandard?.calibration?.detectorId,
    proofMethod: protox.proof?.method,
    findingTypes: protox.findingTypes,
    evidenceBlockKinds: protox.evidenceBlocks.map((b) => b.kind),
  });
  assert.ok(protoxModes.includes("impossible-metric-bound"));
  assert.ok(protoxModes.includes("ml-evaluation-or-leakage"));

  const tyg = STATIC_CASES.find((c) => c.pbId === "PB-017" || c.caseId === "BSN-P-FFA42054");
  assert.ok(tyg);
  const tygModes = classifyFailureModes({
    slug: tyg.slug,
    title: tyg.title,
    summary: tyg.summary,
    location: tyg.location,
    question: tyg.question,
    epistemicClass: tyg.epistemicClass,
    auditKind: tyg.auditKind,
    detectorId: tyg.proofStandard?.calibration?.detectorId,
    proofMethod: tyg.proof?.method,
    findingTypes: tyg.findingTypes,
    evidenceBlockKinds: tyg.evidenceBlocks.map((b) => b.kind),
  });
  assert.ok(tygModes.includes("base-rate-confusion"));

  const softwareCase = STATIC_CASES.find((c) => c.epistemicClass === "software-defect");
  assert.ok(softwareCase);
  const swModes = classifyFailureModes({
    slug: softwareCase.slug,
    title: softwareCase.title,
    summary: softwareCase.summary,
    location: softwareCase.location,
    question: softwareCase.question,
    epistemicClass: softwareCase.epistemicClass,
    auditKind: softwareCase.auditKind,
    detectorId: softwareCase.proofStandard?.calibration?.detectorId,
    proofMethod: softwareCase.proof?.method,
    findingTypes: softwareCase.findingTypes,
    evidenceBlockKinds: softwareCase.evidenceBlocks.map((b) => b.kind),
  });
  assert.ok(swModes.includes("research-software-defect"));
});

test("buildPatternsReport aggregates fields, venues, funders, and software without witch-hunt rankings", () => {
  const observations = buildFindingObservations(observedPapers);
  const report = buildPatternsReport(STATIC_CASES, observations);

  assert.equal(report.schema, "pubbug.patterns.v1");
  assert.ok(report.samplingCaveat.includes("not prevalence"));
  assert.equal(report.summary.totalRecords, STATIC_CASES.length + observations.length);

  const remSum =
    report.summary.remediation.open +
    report.summary.remediation.responded +
    report.summary.remediation.corrected +
    report.summary.remediation.retracted;
  assert.equal(remSum, report.summary.totalRecords);

  assert.ok(report.failureModes.every((m) => m.recordCount > 0), "all 10 failure modes should be represented");
  assert.ok(report.fields.length >= 15, "expected broad disciplinary coverage");
  assert.ok(report.publishers.length >= 10, "expected publisher rollups");
  assert.ok(report.venues.some((v) => typeof v.totalPublishedWorks === "number" && v.totalPublishedWorks > 0));
  assert.ok(report.funders.length >= 100, "expected canonical funders");
  assert.ok(report.funders.some((f) => typeof f.totalFundedWorks === "number" && f.totalFundedWorks > 0));
  assert.ok(report.software.length > 0, "expected software ecosystem records");
  assert.equal("researchers" in report, false, "report must not expose an unprompted researcher leaderboard");
});

test("opt-in lookupResearchers resolves canonical ORCID authors with institutions", () => {
  const observations = buildFindingObservations(observedPapers);
  const report = buildPatternsReport(STATIC_CASES, observations);

  const ctx = workContextForDoi("10.1038/s41586-020-03045-2");
  assert.ok(ctx);
  assert.ok(ctx.field?.name);
  assert.ok(ctx.funders.length > 0);
  const firstWithOrcid = ctx.authorships.find((a) => a.researcher.orcid);
  assert.ok(firstWithOrcid?.researcher.orcid);

  const matches = lookupResearchers(firstWithOrcid.researcher.orcid, report);
  assert.ok(matches.length >= 1);
  assert.equal(matches[0].orcid, firstWithOrcid.researcher.orcid);
  assert.ok(matches[0].records.length >= 1);
});

test("navigation menu exposes /patterns under Explore research", () => {
  const ledgerGroup = NAV_MENU_GROUPS.find((g) => g.pillar === "ledger");
  assert.ok(ledgerGroup);
  assert.ok(ledgerGroup.items.some((item) => item.href === "/patterns"));
});
