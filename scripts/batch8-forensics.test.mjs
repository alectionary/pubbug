import assert from "node:assert/strict";
import test from "node:test";
import { require } from "./load-engine.mjs";

const { runLogicChecks } = require("../src/lib/forensics/logic-checks.ts");
const {
  scanClinicalAndMatrixTables,
  scanBayesDiagnosticTables,
  scanTablePointOutsideCi,
  parseTablesFromText,
} = require("../src/lib/forensics/clinical-tables.ts");
const { analyzeCsvText } = require("../src/lib/forensics/xray-sheet.ts");

test("rare-event <=3 integer contingency rows do not false-flag duplicate_numeric_row while real duplicates still flag", () => {
  const benignText = [
    "Table 2. Adverse events by treatment arm",
    "Event\tPlacebo (n=78)\tBCG (n=72)\tP value",
    "Cerebrovascular accident\t1 (1.3%)\t1 (1.4%)\t1.000",
    "Pulmonary embolism\t1 (1.3%)\t1 (1.4%)\t1.000",
  ].join("\n");
  const benignHits = runLogicChecks(benignText).filter(
    (f) => f.detector === "duplicate_numeric_row",
  );
  assert.equal(benignHits.length, 0);

  const dupText = [
    "Table 4. Model performance",
    "Model\tAcc\tSens\tSpec\tAUC",
    "Model A\t0.945\t0.887\t0.972\t0.947",
    "Model B\t0.945\t0.887\t0.972\t0.947",
  ].join("\n");
  const dupHits = runLogicChecks(dupText).filter(
    (f) => f.detector === "duplicate_numeric_row",
  );
  assert.equal(dupHits.length, 1);
});

test("thousands-formatted SD in parentheses does not false-flag inline CI outside bounds", () => {
  const txt = [
    "Table 1. Laboratory measurements (95% CI where noted)",
    "Biomarker\tCohort A\tCohort B",
    "D-dimer (ng/mL)\t540.1 (3,342.2)\t412.5 (1,205.8)",
  ].join("\n");
  const hits = scanTablePointOutsideCi(parseTablesFromText(txt));
  assert.equal(hits.length, 0);
});

test("equal Sensitivity and Specificity still catches impossible Accuracy outside [Sens, Spec]", () => {
  const txt = [
    "Table 3. Clinical prediction score performance",
    "Score\tSensitivity\tSpecificity\tAccuracy",
    "qCSI\t0.79\t0.79\t0.82",
    "Control\t0.79\t0.79\t0.79",
  ].join("\n");
  const hits = scanBayesDiagnosticTables(parseTablesFromText(txt)).filter((f) =>
    f.id.startsWith("clin-acc-"),
  );
  assert.equal(hits.length, 1);
  assert.equal(hits[0].severity, "CRITICAL");
  assert.match(hits[0].excerpt, /qCSI/);
});

test("multi-tier diagnostic headers and LHR+ catch Rofes-style Bayes NPV and LHR+ discrepancies without false-flagging pooled rows", () => {
  const txt = [
    "Table 2. Psychometric properties of EAT-10 and V-VST",
    "Sign\tDiagnostic accuracy\tDiagnostic accuracy\tDiagnostic accuracy\tDiagnostic accuracy\tDiagnostic accuracy",
    "Sign\tSensitivity\tSpecificity\tPPV\tNPV\tLHR+",
    "Impaired safety EAT-10\t0.87\t0.68\t0.73\t0.84\t3.13",
    "Impaired safety V-VST\t0.87\t0.81\t0.93\t0.46\t4.58",
    "Pooled meta n =8\t0.87\t0.872\t0.70\t0.94\t7.66",
  ].join("\n");
  const hits = scanBayesDiagnosticTables(parseTablesFromText(txt));
  const lrpHits = hits.filter((f) => f.id.startsWith("clin-lrp-"));
  const bayesHits = hits.filter((f) => f.id.startsWith("clin-bayes-"));
  assert.equal(lrpHits.length, 1);
  assert.match(lrpHits[0].excerpt, /Impaired safety EAT-10/);
  assert.equal(bayesHits.length, 1);
  assert.match(bayesHits[0].excerpt, /Impaired safety V-VST/);
});

test("reversed 95% CI detector flags CRITICAL when estimate sits outside [hi, lo] and skips non-statistical reagent tables", () => {
  const statTbl = [
    "Table 2. Logistic regression odds ratios and 95% CI",
    "Predictor\tB\tOR (95% CI)\tp",
    "Slightly concerned\t0.791\t2.21 (1.56–1.38)\t<0.001",
    "High-to-low display\t0.500\t1.50 (1.80–1.20)\t0.02",
    "Valid row\t0.400\t1.49 (1.10–2.01)\t0.01",
  ].join("\n");
  const statHits = scanTablePointOutsideCi(parseTablesFromText(statTbl)).filter((f) =>
    f.id.startsWith("clin-rev-"),
  );
  assert.equal(statHits.length, 2);
  assert.equal(statHits[0].severity, "CRITICAL");
  assert.match(statHits[0].excerpt, /Slightly concerned/);
  assert.equal(statHits[1].severity, "HIGH");
  assert.match(statHits[1].excerpt, /High-to-low display/);

  const reagentTbl = [
    "Key Resources Table",
    "Reagent\tSource\tIdentifier",
    "anti-CD16 FITC (clone 3G8)\tBioLegend\tCat# 302006",
    "anti-CD62L PE-Cy7 (clone DREG-56)\tBioLegend\tCat# 304822",
  ].join("\n");
  const reagentHits = scanClinicalAndMatrixTables(reagentTbl).findings;
  assert.equal(reagentHits.length, 0);
});

test("1-decimal constant-multiplier formulas (x0.9, x1.2) flag while benign quarter/unit scalings stay clean", () => {
  const rows = [
    "Sample,Control,Rep2,Rep3,HalfScale",
    "S1,1.24,=B2*0.9,=B2*1.2,=B2*0.5",
    "S2,1.81,=B3*0.9,=B3*1.2,=B3*0.5",
    "S3,2.15,=B4*0.9,=B4*1.2,=B4*0.5",
    "S4,1.63,=B5*0.9,=B5*1.2,=B5*0.5",
  ].join("\n");
  const rep = analyzeCsvText(rows, "growth.csv");
  const multHits = rep.anomalies.filter((a) => a.kind === "constant_multiplier_formula");
  assert.equal(multHits.length, 1);
  assert.match(multHits[0].title, /8 cells/);
  assert.match(multHits[0].title, /0\.9/);
  assert.match(multHits[0].title, /1\.2/);
});

test("MPPT signed-mirror (-J vs J) and (J, PCE) pairs do not false-flag affine or constant-ratio anomalies", () => {
  const header = "Time,J (mA cm-2),-J (mA cm-2),PCE (%),CloneJ";
  const lines = [header];
  for (let i = 0; i < 30; i++) {
    const j = 21.5 + Math.sin(i * 0.7) * 0.4 + ((i * 17) % 11) * 0.013;
    const negJ = -j;
    const pce = j * 0.96;
    const cloneJ = j * 1.15;
    lines.push(`${i * 10},${j.toFixed(5)},${negJ.toFixed(5)},${pce.toFixed(5)},${cloneJ.toFixed(5)}`);
  }
  const rep = analyzeCsvText(lines.join("\n"), "mppt.csv");
  const mirrorHits = rep.anomalies.filter(
    (a) =>
      (a.kind === "shifted_column" || a.kind === "constant_ratio") &&
      (a.location.includes("C:C") || a.location.includes("D:D")) &&
      !a.location.includes("E:E"),
  );
  assert.equal(mirrorHits.length, 0);
  const realHits = rep.anomalies.filter(
    (a) => a.location.includes("E:E") && (a.kind === "shifted_column" || a.kind === "constant_ratio"),
  );
  assert.ok(realHits.length >= 1);
});

test("bare monotonic Energy/S. No. axes and smooth decreasing unlabelled Raman-shift axes do not false-flag cloned columns", () => {
  const lines = ["Energy,SignalA,Energy,SignalB"];
  for (let i = 0; i < 20; i++) {
    const e = 280.0 + i * 0.1 + (i % 2) * 0.01;
    const sA = 100 + Math.sin(i * 0.6) * 20;
    const sB = 100 + Math.cos(i * 0.6) * 20;
    lines.push(`${e.toFixed(3)},${sA.toFixed(4)},${e.toFixed(3)},${sB.toFixed(4)}`);
  }
  const repEnergy = analyzeCsvText(lines.join("\n"), "xps.csv");
  assert.equal(
    repEnergy.anomalies.filter((a) => a.kind === "cloned_column").length,
    0,
  );

  const ramanLines = [];
  for (let i = 0; i < 65; i++) {
    const lam = 532 + i * 0.25;
    const shift = 1e7 / 532 - 1e7 / lam;
    const revShift = 3500 - shift;
    const sig1 = (Math.sin(i * 0.4) + 2).toFixed(5);
    const sig2 = (Math.cos(i * 0.5) + 2).toFixed(5);
    ramanLines.push(
      `${revShift.toFixed(5)},${sig1},${revShift.toFixed(5)},${sig2},${revShift.toFixed(5)},${sig1}`,
    );
  }
  const repRaman = analyzeCsvText(ramanLines.join("\n"), "raman.csv");
  const clones = repRaman.anomalies.filter((a) => a.kind === "cloned_column");
  assert.equal(clones.length, 1);
  assert.match(clones[0].location, /B:B & F:F/);
});
