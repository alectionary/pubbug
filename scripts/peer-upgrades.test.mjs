import assert from "node:assert/strict";
import test from "node:test";
import { require } from "./load-engine.mjs";

const { analyzeCsvText } = require("../src/lib/forensics/xray-sheet.ts");
const { scanBayesDiagnosticTables } = require("../src/lib/forensics/clinical-tables.ts");
const { runAntiFalsePositivePreflight } = require("../src/lib/forensics/anti-fp.ts");
const { calculate } = require("../src/lib/proof.ts");

test("xray-sheet detects exact constant literal CV (constant_ratio) and ignores variable replicates", () => {
  const csv = [
    "Treatment,Mean,STD,RealSD",
    "T1,59.5563,1.786689,2.41",
    "T2,58.6081,1.758243,1.12",
    "T3,57.0107,1.710321,3.85",
    "T4,59.1927,1.775781,1.94",
    "T5,69.1751,2.075253,4.20",
    "T6,70.6679,2.120037,2.15",
  ].join("\n");
  const report = analyzeCsvText(csv, "synthetic_cv.csv");
  const ratioHits = report.anomalies.filter((a) => a.kind === "constant_ratio");
  assert.equal(ratioHits.length, 1);
  assert.equal(ratioHits[0].severity, "CRITICAL");
  assert.match(ratioHits[0].title, /3\.00%/);
});

test("xray-sheet detects fixed literal row composition shares (constant_row_shares)", () => {
  const totals = [59.5563, 58.6081, 57.0107, 59.1927, 69.1751, 70.6679];
  const rows = [
    "Treatment,70-90cm,50-70cm,30-50cm,0-30cm",
    ...totals.map((t, idx) =>
      [
        `R${idx + 1}`,
        (t * 0.05).toFixed(5),
        (t * 0.15).toFixed(5),
        (t * 0.13).toFixed(5),
        (t * 0.67).toFixed(5),
      ].join(","),
    ),
  ].join("\n");
  const report = analyzeCsvText(rows, "fixed_depth_shares.csv");
  const shareHits = report.anomalies.filter((a) => a.kind === "constant_row_shares");
  assert.equal(shareHits.length, 1);
  assert.equal(shareHits[0].severity, "CRITICAL");
  assert.match(shareHits[0].title, /5\.0% \/ 15\.0% \/ 13\.0% \/ 67\.0%/);
});

test("xray-sheet suppresses piecewise-linear GCD capacity sawtooth and XPS Envelope tail FPs", () => {
  const n = 200;
  const rows = ["Idx,Cap_50th,Cap_500th,F1s_PeakA,Envelope"];
  for (let i = 0; i < n; i++) {
    const step = i <= 100 ? i * 0.8333333 : (200 - i) * 0.8333333;
    const cap50 = Number(step.toFixed(2));
    const cap500 = Number((step * 1.0006 + 0.38).toFixed(2));
    // Single-component peak matches Envelope across rows 40..140, differs elsewhere
    const peakA = Number((1000 + Math.sin(i * 0.15) * 400).toFixed(3));
    const env = i >= 40 && i <= 140 ? peakA : Number((peakA + 250).toFixed(3));
    rows.push(`${i},${cap50},${cap500},${peakA},${env}`);
  }
  const report = analyzeCsvText(rows.join("\n"), "battery_and_xps.csv");
  const shifted = report.anomalies.filter((a) => a.kind === "shifted_column");
  const partialEnv = report.anomalies.filter((a) => a.kind === "partial_reuse");
  assert.equal(shifted.length, 0);
  assert.equal(partialEnv.length, 0);
});

test("clinical-tables flags AUC-ROC below balanced-accuracy ROC convex-hull bound", () => {
  const tables = [
    {
      id: "tbl2",
      caption: "External validation",
      headers: ["Model", "Accuracy (%)", "AUC-ROC", "Sensitivity (%)", "Specificity (%)"],
      rows: [
        ["CYP2C19", "95.00", "0.87", "95.00", "95.00"],
        ["CleanModel", "91.00", "0.96", "90.00", "92.00"],
      ],
    },
  ];
  const findings = scanBayesDiagnosticTables(tables);
  const aucHits = findings.filter((f) => f.label.includes("AUC-ROC"));
  assert.equal(aucHits.length, 1);
  assert.equal(aucHits[0].severity, "CRITICAL");
  assert.match(aucHits[0].excerpt, /CYP2C19/);
});

test("preflight_anti_fp warns on xml_html_only Math/Tables, uninspectedSupplements, and n<=2 refutation", async () => {
  const res = await runAntiFalsePositivePreflight(
    {
      lens: "Math / Tables",
      location: "Table 3, Moderator rows",
      summary: "Deduplicating shrinks group to n = 2 and overturns the reported contrast.",
      competingExplanationsTested: ["Checked rounding tolerance across all 9 table rows."],
      sourceFormat: "xml_html_only",
      uninspectedSupplements: ["MOESM6 (Fig. 4)", "MOESM7 (Fig. 5)"],
    },
    null,
    { skipNetwork: true },
  );
  const warnIds = new Set(res.warnings.map((w) => w.id));
  assert.ok(warnIds.has("pdf-verification"));
  assert.ok(warnIds.has("coverage-gaps"));
  assert.ok(warnIds.has("sample-loss-overclaim"));

  const cleanRes = await runAntiFalsePositivePreflight(
    {
      lens: "Math / Tables",
      location: "Table 3, p. 132",
      summary: "Deduplicating shrinks group to n = 2, leaving the contrast undetermined pending raw data.",
      competingExplanationsTested: ["Checked rounding tolerance across all 9 table rows."],
      sourceFormat: "pdf",
    },
    null,
    { skipNetwork: true },
  );
  const cleanWarnIds = new Set(cleanRes.warnings.map((w) => w.id));
  assert.ok(!cleanWarnIds.has("pdf-verification"));
  assert.ok(!cleanWarnIds.has("sample-loss-overclaim"));
  assert.ok(cleanRes.passed.some((p) => p.id === "pdf-verification"));
});

test("fisher2x2 error message clarifies [events1, total1, events2, total2] argument order", () => {
  assert.throws(
    () =>
      calculate({
        method: "fisher2x2",
        inputs: [31, 14, 22, 23],
        reported: "0.001",
        operator: "<",
      }),
    /\[events1, total1, events2, total2\]/,
  );
});
