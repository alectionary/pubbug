import assert from "node:assert/strict";
import test from "node:test";
import { require } from "./load-engine.mjs";

const { scanNumbers } = require("../src/lib/forensics/numbers.ts");
const { runLogicChecks } = require("../src/lib/forensics/logic-checks.ts");
const { jatsToText } = require("../src/lib/forensics/paper-fetch.ts");
const {
  scanClinicalAndMatrixTables,
} = require("../src/lib/forensics/clinical-tables.ts");
const { analyzeCsvText } = require("../src/lib/forensics/xray-sheet.ts");

test("scanNumbers skips continuous biomarker percentages (X% ± SD / HbA1c) while keeping discrete k/n errors", () => {
  const continuous =
    "Participants were randomised to Anakinra (n = 22) or TNFi (n = 17). " +
    "At baseline, HbA1c values were comparable (Anakinra group: 7.73% [61 mmol/mol] ± 0.67 versus TNFi group: 7.83% [62 mmol/mol] ± 0.76). " +
    "At 6 months, HbA1c dropped (Anakinra group: 6.70% ± 0.67 versus TNFi group: 7.64% ± 0.65).";
  const contHits = scanNumbers(continuous).filter((x) => x.proof.method === "frequency");
  assert.equal(contHits.length, 0);

  const discreteBad =
    "Participants were randomised to Drug (n = 20) or Placebo (n = 20). " +
    "Remission occurred in 33.3% of 20 patients in the Drug arm.";
  const discHits = scanNumbers(discreteBad).filter((x) => x.proof.method === "frequency");
  assert.equal(discHits.length, 1);
});

test("percentage_sum_overflow ignores cross-department sex ranges while still catching same-cohort >100% sums", () => {
  const crossDept =
    "This dataset included 50 adult patients across departments such as Obstetrics & Gynecology (80% female) and Cardiology/Orthopedics (57–60% male).";
  const fpHits = runLogicChecks(crossDept).filter((f) => f.detector === "percentage_sum_overflow");
  assert.equal(fpHits.length, 0);

  const sameCohortBad =
    "Among enrolled patients, 68.5% were male and 46.2% were female at baseline.";
  const tpHits = runLogicChecks(sameCohortBad).filter((f) => f.detector === "percentage_sum_overflow");
  assert.equal(tpHits.length, 1);
});

test("jatsToText extracts tables stored in <floats-group> alongside <body>", () => {
  const jats = `
    <article>
      <front><article-meta><article-id pub-id-type="pmc">PMC7603188</article-id></article-meta></front>
      <body><sec><p>Results prose without inline tables.</p></sec></body>
      <floats-group>
        <table-wrap>
          <label>Table 3</label>
          <caption><p>Baseline characteristics</p></caption>
          <table>
            <thead><tr><th>Variable</th><th>Arm A (n = 84)</th><th>Arm B (n = 85)</th></tr></thead>
            <tbody><tr><td>Age</td><td>54.1 (8.6)</td><td>53.2 (9.1)</td></tr></tbody>
          </table>
        </table-wrap>
      </floats-group>
    </article>
  `;
  const text = jatsToText(jats, "PMC7603188");
  assert.ok(text.includes("Results prose"));
  assert.ok(text.includes("Arm A (n = 84)\tArm B (n = 85)"));
  const scan = scanClinicalAndMatrixTables(text);
  assert.equal(scan.tablesParsed, 1);
});

test("scanPrePostTriangleInequality catches impossible r > 1 paired SDs and ignores legal SD triples", () => {
  const table = [
    "Table 3. Effects of supplementation on metabolic syndrome components",
    "Metabolic syndrome components\tCP group (n = 22)\tQP group (n = 22)\tCQ group (n = 22)",
    "Week 0\t224.7 ± 66.9\t244.6 ± 95.2\t236.8 ± 64.1",
    "Week 12\t166.7 ± 72.8\t234.8 ± 39.4\t220.8 ± 73.7",
    "Mean difference\t−58.0 ± 49.1\t−9.8 ± 30.4\t−16.0 ± 48.4",
  ].join("\n");
  const res = scanClinicalAndMatrixTables(table);
  const triHits = res.findings.filter((f) => /triangle inequality/i.test(f.label));
  assert.equal(triHits.length, 1);
  assert.match(triHits[0].computed, /\+1\.292/);
});

test("scanTablePointOutsideCi & zero-event finite HR catch separate-col beta, inline OR, 100x scale mix-up, and 0-event narrow HR without Haldane FP", () => {
  const sepReg = [
    "Table 4. Analysis of DAS28 as clinical response",
    "DAS28\tβ\tSE\tp\t95% CI",
    "Anakinra overall effect\t−0.61\t0.32\t0.0482\t−1.24 to −0.97",
    "TNFi (6 months)\t−2.05\t0.34\t<0.001\t−2.72 to −1.38",
  ].join("\n");
  const sepRes = scanClinicalAndMatrixTables(sepReg);
  const sepHits = sepRes.findings.filter((f) => /Regression estimate sits outside/i.test(f.label));
  assert.equal(sepHits.length, 1);
  assert.match(sepHits[0].explanation, /p = 0\.0566/);

  const inlineOr = [
    "Table 2. Orthostatic hypotension and cardiovascular disease",
    "Subgroup\tImmediate OH\tClassic OH",
    "Cardiovascular disease\t2.24 (0.88-1.53)\t1.24 (0.91-1.68)",
    "Scale mixup control\t84.7 (0.80–0.89)\t82.2 (74.3–88.9)",
    "Median age (IQR)\t71.5 (65.2-78.1)\t70.1 (64.0-76.8)",
  ].join("\n");
  const inlRes = scanClinicalAndMatrixTables(inlineOr);
  assert.equal(
    inlRes.findings.filter((f) => /point estimate sits outside/i.test(f.label)).length,
    1,
  );
  assert.equal(
    inlRes.findings.filter((f) => /100× scale mix-up/i.test(f.label)).length,
    1,
  );

  const zeroEventTable = [
    "Table 2. Major clinical end points",
    "Endpoint\tColchicine\tPlacebo\tHazard ratio (95% CI)\tP value",
    "STEMI\t0\t3 (2.3)\t1.95 (1.72–2.20)\t0.093",
    "Haldane wide control\t0\t3 (2.3)\t0.15 (0.01–2.90)\t0.220",
  ].join("\n");
  const zeroRes = scanClinicalAndMatrixTables(zeroEventTable);
  const zeroHits = zeroRes.findings.filter((f) => /Zero-event arm/i.test(f.label));
  assert.equal(zeroHits.length, 1);
  assert.match(zeroHits[0].reported, /1\.95/);
});

test("half_split_template flags distinct columns sharing one bottom-half multiplier template and skips constant-shifted copies", () => {
  const template = [0.96, 0.96, 0.97, 0.97, 0.98, 0.98, 0.99, 0.99, 1.01, 1.01];
  const tops = [
    [1.44, 1.75, 1.87, 0.94, 2.77, 1.12, 2.05, 1.33, 0.88, 2.41],
    [2.18, 0.91, 1.54, 2.66, 1.09, 1.98, 0.85, 2.34, 1.71, 1.26],
    [0.95, 2.42, 1.18, 1.63, 0.87, 2.29, 1.94, 1.07, 2.58, 1.49],
    [1.82, 1.15, 2.51, 1.39, 1.96, 0.92, 1.68, 2.21, 1.11, 2.04],
  ];
  const rows = ["Cell,Arm1,Arm2,Arm3,Arm4"];
  for (let i = 0; i < 10; i++) {
    rows.push(`T${i + 1},${tops.map((t) => t[i].toFixed(4)).join(",")}`);
  }
  for (let i = 0; i < 10; i++) {
    rows.push(`B${i + 1},${tops.map((t) => (t[i] * template[i]).toFixed(4)).join(",")}`);
  }
  const rep = analyzeCsvText(rows.join("\n"), "half_split.csv");
  const hits = rep.anomalies.filter((a) => a.kind === "half_split_template");
  assert.equal(hits.length, 1);
  assert.equal(hits[0].severity, "CRITICAL");

  // Guardrail counterexample: 4 constant-shifted copies of ONE column (like Ayoub MOESM5) must NOT double-fire half_split_template
  const base20 = [
    0.89, 0.84, 0.91, 0.78, 0.86, 0.93, 0.81, 0.88, 0.79, 0.92,
    0.85, 0.80, 0.88, 0.76, 0.83, 0.90, 0.77, 0.84, 0.75, 0.89,
  ];
  const shiftedRows = ["Specialty,Acc,Prec,Rec,F1"];
  for (let i = 0; i < 20; i++) {
    const v = base20[i];
    shiftedRows.push(`S${i + 1},${v.toFixed(3)},${(v - 0.02).toFixed(3)},${(v - 0.01).toFixed(3)},${(v - 0.015).toFixed(3)}`);
  }
  const repShift = analyzeCsvText(shiftedRows.join("\n"), "shifted_copies.csv");
  assert.equal(
    repShift.anomalies.filter((a) => a.kind === "half_split_template").length,
    0,
  );
});
