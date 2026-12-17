import assert from "node:assert/strict";
import test from "node:test";
import { require } from "./load-engine.mjs";

const {
  isSubstantiveCompetingExplanation,
  runAntiFalsePositivePreflight,
} = require("../src/lib/forensics/anti-fp.ts");
const { PreflightSchema } = require("../src/lib/forensics/preflight-schema.ts");
const { findSiblingDifferenceRebuild } = require(
  "../src/lib/forensics/sibling-rebuild.ts",
);

test("preflight warns when duplicated spreadsheet tab disagrees with plot or rebuilds from a sibling sheet", async () => {
  const res = await runAntiFalsePositivePreflight(
    {
      lens: "Spreadsheet / Source Data",
      location: "Source Data Fig. 2c, cols A:B vs D:E",
      summary:
        "Neoantigen delta columns D:E duplicate TMB delta columns A:B across all 55 rows.",
      spreadsheetEvidence: {
        hasFormulaCells: false,
        literalCellCount: 55,
        matchesPublishedPlot: false,
        rebuiltFromSiblingSheet: true,
        siblingSheetName: "Fig. 2b",
        captionUnitVerified: true,
        rowUnit: "55 recurrent tumours from 15 patients",
      },
      competingExplanationsTested: [
        "Rebuilt recurrent minus primary differences from Fig. 2b; recovered distinct neoantigen medians (+5.36 vs -1.28) matching published Fig. 2c plot.",
      ],
    },
    null,
    { skipNetwork: true },
  );

  assert.equal(res.status, "WARN_CHECK_CONTEXT");
  assert.ok(res.readinessScore < 100, "Source Data assembly erratum must not score PASS 100");
  assert.ok(res.warnings.some((w) => w.id === "spreadsheet-plot-match"));
  const rebuildWarn = res.warnings.find((w) => w.id === "spreadsheet-sibling-rebuild");
  assert.ok(rebuildWarn);
  assert.match(rebuildWarn.detail, /Fig\. 2b/);
  const unitPass = res.passed.find((p) => p.id === "spreadsheet-caption-unit");
  assert.ok(unitPass);
  assert.match(unitPass.detail, /55 recurrent tumours from 15 patients/);
});

test("preflight warns when spreadsheet row unit has not been verified against caption", async () => {
  const res = await runAntiFalsePositivePreflight(
    {
      lens: "Spreadsheet / Source Data",
      location: "Source Data Fig. 2c, cols A:E",
      summary: "Columns D and E repeat columns A and B across 55 rows.",
      spreadsheetEvidence: {
        hasFormulaCells: false,
        literalCellCount: 55,
        captionUnitVerified: false,
      },
      competingExplanationsTested: ["Checked sibling Fig. 2a and Fig. 2d tabs for formula links"],
    },
    null,
    { skipNetwork: true },
  );

  assert.equal(res.status, "WARN_CHECK_CONTEXT");
  assert.ok(res.warnings.some((w) => w.id === "spreadsheet-caption-unit"));
});

test("preflight passes 100 when plot matches, sibling sheets do not recover distinct values, and unit is verified", async () => {
  const res = await runAntiFalsePositivePreflight(
    {
      lens: "Spreadsheet / Source Data",
      location: "Source Data Fig. 4a, cols B:C",
      summary: "Columns B and C contain identical literal values across 30 independent samples.",
      spreadsheetEvidence: {
        hasFormulaCells: false,
        literalCellCount: 30,
        matchesPublishedPlot: true,
        rebuiltFromSiblingSheet: false,
        captionUnitVerified: true,
        rowUnit: "30 independent mice (15 per arm)",
      },
      competingExplanationsTested: [
        "Verified plotted points in Fig. 4a match the duplicated values and no sibling tab holds raw measurements.",
      ],
    },
    null,
    { skipNetwork: true },
  );

  assert.equal(res.status, "PASS");
  assert.equal(res.readinessScore, 100);
  assert.ok(res.passed.some((p) => p.id === "spreadsheet-plot-match"));
  assert.ok(res.passed.some((p) => p.id === "spreadsheet-sibling-rebuild"));
  assert.ok(res.passed.some((p) => p.id === "spreadsheet-caption-unit"));
});

test("preflight stays backward-compatible when new spreadsheetEvidence fields are omitted", async () => {
  const res = await runAntiFalsePositivePreflight(
    {
      lens: "Spreadsheet / Source Data",
      location: "Sheet1!B2:B25",
      summary: "Column B duplicates Column A across 24 literal cells.",
      spreadsheetEvidence: {
        hasFormulaCells: false,
        literalCellCount: 24,
      },
      competingExplanationsTested: ["Checked headers and sample labels"],
    },
    null,
    { skipNetwork: true },
  );

  assert.equal(res.status, "PASS");
  assert.equal(res.readinessScore, 100);
});

test("competingExplanationsTested rejects trivial placeholder strings instead of passing 100", async () => {
  const placeholders = [
    "none.",
    "n/a",
    "checked",
    "tested",
    "none found",
    "not tested",
    "no benign cause",
    "12345",
  ];
  for (const text of placeholders) {
    assert.equal(
      isSubstantiveCompetingExplanation(text),
      false,
      `placeholder "${text}" should be rejected`,
    );
  }

  assert.equal(isSubstantiveCompetingExplanation("Checked headers"), true);
  assert.equal(
    isSubstantiveCompetingExplanation("Checked Fig. 2b differences against Fig. 2c"),
    true,
  );

  const res = await runAntiFalsePositivePreflight(
    {
      lens: "Spreadsheet / Source Data",
      location: "Fig. 2c!D5:D37",
      summary: "Column D duplicates Column A across 33 rows.",
      spreadsheetEvidence: { hasFormulaCells: false, literalCellCount: 33 },
      competingExplanationsTested: ["none.", "checked"],
    },
    null,
    { skipNetwork: true },
  );

  assert.equal(res.status, "WARN_CHECK_CONTEXT");
  assert.ok(res.readinessScore < 100);
  const warn = res.warnings.find((w) => w.id === "competing-explanations");
  assert.ok(warn);
  assert.match(warn.label, /lack a concrete check/i);
});

test("PreflightSchema validates new spreadsheetEvidence fields cleanly", () => {
  const valid = PreflightSchema.safeParse({
    lens: "Spreadsheet / Source Data",
    location: "Fig. 2c",
    summary: "Column D repeats Column A verbatim across 33 rows.",
    spreadsheetEvidence: {
      hasFormulaCells: false,
      literalCellCount: 33,
      matchesPublishedPlot: false,
      rebuiltFromSiblingSheet: true,
      siblingSheetName: "Fig. 2b",
      captionUnitVerified: true,
      rowUnit: "55 recurrent tumours from 15 patients",
    },
  });
  assert.equal(valid.success, true);

  const invalid = PreflightSchema.safeParse({
    lens: "Spreadsheet / Source Data",
    location: "Fig. 2c",
    summary: "Column D repeats Column A verbatim across 33 rows.",
    spreadsheetEvidence: {
      matchesPublishedPlot: "no",
    },
  });
  assert.equal(invalid.success, false);
});

test("findSiblingDifferenceRebuild recovers matched-baseline differences and distinct alternative series", () => {
  // Modeled on Łuksza et al. (2022, Nature): 3 primary tumours -> 8 recurrent tumours,
  // where Fig. 2c duplicated TMB differences into Neoantigens, while Fig. 2b holds both raw pairs.
  const primaryTmb = [14.57486, 11.2041, 18.9123];
  const mapping = [0, 0, 0, 1, 1, 2, 2, 2];
  const recurrentTmb = [37.04843, 33.4105, 19.2211, 22.8041, 16.5041, 25.1123, 21.4123, 31.8123];
  const flaggedTmbDiff = recurrentTmb.map((v, i) => Number((v - primaryTmb[mapping[i]]).toFixed(6)));

  const primaryNeo = [12.18966, 9.4012, 15.3088];
  const recurrentNeo = [29.3932, 21.0511, 14.8822, 17.9012, 11.7512, 19.4088, 13.8088, 22.7088];
  const expectedNeoDiff = recurrentNeo.map((v, i) => Number((v - primaryNeo[mapping[i]]).toFixed(6)));

  const matches = findSiblingDifferenceRebuild("Fig. 2c", flaggedTmbDiff, [
    { sheet: "Fig. 2b", col: "A", header: "TMB Primary STS", values: primaryTmb },
    { sheet: "Fig. 2b", col: "C", header: "TMB Recurrent STS", values: recurrentTmb },
    { sheet: "Fig. 2b", col: "G", header: "Neoantigens Primary STS", values: primaryNeo },
    { sheet: "Fig. 2b", col: "I", header: "Neoantigens Recurrent STS", values: recurrentNeo },
  ]);

  assert.equal(matches.length, 1);
  const hit = matches[0];
  assert.equal(hit.siblingSheet, "Fig. 2b");
  assert.equal(hit.mode, "matched_baseline");
  assert.equal(hit.minuendCol, "C");
  assert.equal(hit.subtrahendCol, "A");
  assert.equal(hit.matchedCount, 8);
  assert.ok(hit.maxAbsError < 1e-5);
  assert.deepEqual(hit.mappingIndices, mapping);

  const neoAlt = hit.recoveredAlternatives.find(
    (a) => a.minuendCol === "I" && a.subtrahendCol === "G",
  );
  assert.ok(neoAlt);
  assert.equal(neoAlt.matchesTargetExactly, false);
  for (let i = 0; i < expectedNeoDiff.length; i++) {
    assert.ok(Math.abs(neoAlt.values[i] - expectedNeoDiff[i]) < 1e-5);
  }
});

test("findSiblingDifferenceRebuild detects row-aligned differences and ignores unrelated tabs", () => {
  const before = [10.1, 12.4, 9.8, 15.2, 11.7, 13.5, 14.0];
  const after = [14.6, 15.1, 11.2, 19.9, 13.3, 18.4, 16.8];
  const delta = after.map((v, i) => Number((v - before[i]).toFixed(4)));

  const hits = findSiblingDifferenceRebuild("Fig. 3b", delta, [
    { sheet: "Fig. 3a", col: "B", header: "Pre", values: before },
    { sheet: "Fig. 3a", col: "C", header: "Post", values: after },
    { sheet: "Fig. 3c", col: "B", header: "Unrelated 1", values: [1, 2, 3, 4, 5, 6, 7] },
    { sheet: "Fig. 3c", col: "C", header: "Unrelated 2", values: [9, 8, 7, 6, 5, 4, 3] },
  ]);

  assert.equal(hits.length, 1);
  assert.equal(hits[0].siblingSheet, "Fig. 3a");
  assert.equal(hits[0].mode, "row_aligned");
  assert.equal(hits[0].matchedCount, 7);
});
