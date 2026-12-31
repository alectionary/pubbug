import assert from "node:assert/strict";
import test from "node:test";
import { require as tsReq } from "./load-engine.mjs";

const {
  scanClinicalAndMatrixTables,
  scanTabularOutOfRangePValues,
  scanSummaryOrderingTables,
  scanOverallMeanOutsideSubgroups,
  scanNegativeStandardErrors,
  scanGeneralAdjustedPValueOrder,
  scanMultiArmContingencyPValues,
  scanScaledRatioPowerLawAndFisherZ,
  parseTablesFromText,
} = tsReq("../src/lib/forensics/clinical-tables.ts");
const { scanClinicalPhysioMetabolic } = tsReq(
  "../src/lib/forensics/field-bayesian-trials.ts",
);
const { scanEconOlsFitDiagnostics } = tsReq(
  "../src/lib/forensics/field-econometrics.ts",
);
const { scanMetaHeterogeneity } = tsReq(
  "../src/lib/forensics/psychometrics-wave5.ts",
);
const {
  analyzeCsvText,
  analyzeXlsxBuffer,
  isPhysicalAxisHeader,
} = tsReq("../src/lib/forensics/xray-sheet.ts");
const { challengePanelMatch } = tsReq(
  "../src/lib/forensics/panel-challenge.ts",
);

function xlsxColLetter(c) {
  let n = c + 1;
  let out = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

function escapeXml(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function buildMinimalXlsx(sheetsSpec) {
  const { zipSync, strToU8 } = tsReq("fflate");
  const files = {};
  const rels = [];
  const wbSheets = [];
  const ctOverrides = [];

  sheetsSpec.forEach((sh, idx) => {
    const id = idx + 1;
    wbSheets.push(
      `<sheet name="${escapeXml(sh.name)}" sheetId="${id}" r:id="rId${id}"/>`,
    );
    rels.push(
      `<Relationship Id="rId${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${id}.xml"/>`,
    );
    ctOverrides.push(
      `<Override PartName="/xl/worksheets/sheet${id}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
    );
    const rowsXml = sh.rows
      .map((row, rIdx) => {
        const cellsXml = row
          .map((val, cIdx) => {
            if (val === null || val === undefined || val === "") return "";
            const ref = `${xlsxColLetter(cIdx)}${rIdx + 1}`;
            if (typeof val === "number") {
              return `<c r="${ref}"><v>${val}</v></c>`;
            }
            return `<c r="${ref}" t="inlineStr"><is><t>${escapeXml(val)}</t></is></c>`;
          })
          .join("");
        return `<row r="${rIdx + 1}">${cellsXml}</row>`;
      })
      .join("");
    files[`xl/worksheets/sheet${id}.xml`] = strToU8(
      `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rowsXml}</sheetData></worksheet>`,
    );
  });

  files["[Content_Types].xml"] = strToU8(
    `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${ctOverrides.join("")}</Types>`,
  );
  files["_rels/.rels"] = strToU8(
    `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
  );
  files["xl/workbook.xml"] = strToU8(
    `<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${wbSheets.join("")}</sheets></workbook>`,
  );
  files["xl/_rels/workbook.xml.rels"] = strToU8(
    `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels.join("")}</Relationships>`,
  );
  const zipped = zipSync(files);
  return zipped.buffer.slice(
    zipped.byteOffset,
    zipped.byteOffset + zipped.byteLength,
  );
}

test("1. ROC AUC bound clears non-concave empirical curves (Sens*Spec <= AUC < (Sens+Spec)/2) while catching Sens*Spec violations", () => {
  const nonConcaveText = [
    "Table 2. Anthropometric indices ROC performance",
    "Index\tSensitivity (%)\tSpecificity (%)\tAUC",
    "LAP\t43.10\t62.90\t0.501",
    "ABSI\t18.60\t89.00\t0.507",
    "BAI\t28.60\t83.40\t0.525",
    "BRI\t80.50\t28.60\t0.521",
  ].join("\n");
  const fpHits = scanClinicalAndMatrixTables(nonConcaveText).findings.filter(
    (f) => /AUC-ROC/i.test(f.label),
  );
  assert.equal(fpHits.length, 0);

  const swappedSpecText = [
    "Table 4. MASLD ROC diagnostic performance",
    "Marker\tSensitivity (%)\tSpecificity (%)\tAUC",
    "MASLD\t90.5\t82.4\t0.523",
  ].join("\n");
  const tpHits = scanClinicalAndMatrixTables(swappedSpecText).findings.filter(
    (f) => /Sens × Spec/i.test(f.label),
  );
  assert.equal(tpHits.length, 1);
  assert.equal(tpHits[0]?.severity, "CRITICAL");
});

test("2. Diagnostic accuracy range normalizes mixed % and decimal columns per cell", () => {
  const mixedScaleText = [
    "Table 2. Diagnostic accuracy of ML classifiers",
    "Model\tSensitivity\tSpecificity\tAccuracy",
    "Model A\t58%\t68%\t0.67",
    "Model B\t46%\t100%\t0.93",
    "Model C\t62%\t95%\t0.91",
  ].join("\n");
  const fpHits = scanClinicalAndMatrixTables(mixedScaleText).findings.filter(
    (f) => /accuracy outside/i.test(f.label),
  );
  assert.equal(fpHits.length, 0);

  const badAccText = [
    "Table 2. SVM classification performance",
    "Split\tSensitivity\tSpecificity\tAccuracy",
    "Train\t0.727\t0.708\t0.797",
    "Test\t0.708\t0.853\t0.685",
  ].join("\n");
  const tpHits = scanClinicalAndMatrixTables(badAccText).findings.filter((f) =>
    /accuracy outside/i.test(f.label),
  );
  assert.equal(tpHits.length, 2);
});

test("3. Lipid conservation skips univariable logistic/Cox OR regression tables", () => {
  const regLipidText = [
    "Table 2. Univariable logistic regression analysis for risk factors",
    "Variable\tOR (95% CI)\tP value",
    "TC (mmol/L)\t0.870 (0.710-1.066)\t0.178",
    "HDL-C (mmol/L)\t0.584 (0.312-1.092)\t0.092",
    "LDL-C (mmol/L)\t0.846 (0.661-1.083)\t0.184",
    "TG (mmol/L)\t1.042 (0.892-1.218)\t0.601",
  ].join("\n");
  assert.equal(scanClinicalPhysioMetabolic(regLipidText).length, 0);
});

test("4. Column-shift guards suppress shifted t/Z stats under p-value and shifted Beta/t/p under Tolerance/VIF", () => {
  const shiftedPvalText = [
    "Table 1. Baseline comparison",
    "Characteristic\tAll\tCAD\tNon-CAD\tp value",
    "CAD history\t11 (5.7)\t36 (30.0)\t13 (21.7)\t1.402",
    "DM\t45 (25.0)\t34 (28.3)\t11 (18.3)\t3.110",
    "SBP\t131.2\t133.4\t126.9\t2.082",
    "DBP\t78.4\t79.1\t77.0\t1.804",
    "Age\t62.1\t62.5\t61.3\t0.512",
  ].join("\n");
  const shiftedTables = parseTablesFromText(shiftedPvalText);
  assert.equal(scanTabularOutOfRangePValues(shiftedTables).length, 0);

  const singleTypoPvalText = [
    "Table 1. Baseline comparison",
    "Characteristic\tGroup A\tGroup B\tp value",
    "Age\t62.1\t61.3\t0.512",
    "BMI\t25.1\t24.8\t0.321",
    "SBP\t131.2\t126.9\t0.042",
    "DBP\t78.4\t77.0\t0.415",
    "CRP\t4.2\t2.1\t1.402",
  ].join("\n");
  assert.equal(
    scanTabularOutOfRangePValues(parseTablesFromText(singleTypoPvalText))
      .length,
    1,
  );

  const shiftedTolVifText = [
    "Table 5. Collinearity diagnostics",
    "Variable\tB\tSE\tTolerance\tVIF",
    "Constant\t1.20\t0.40\t3.049\t0.003",
    "EATi\t0.18\t0.06\t2.851\t0.005",
    "TyG index\t0.41\t0.08\t5.108\t0.001",
    "CMI\t0.11\t0.07\t1.435\t0.153",
  ].join("\n");
  assert.equal(scanEconOlsFitDiagnostics(shiftedTolVifText).length, 0);
});

test("5. xray-sheet anti-FP guards clear n=2 mean-1 norm, fullwidth dose axes, derived enrichment ratios, and cross-sheet same-header cohort replots", async () => {
  assert.equal(isPhysicalAxisHeader("Methionine dose (log10 \u03BCM\uFF09"), true);
  assert.equal(isPhysicalAxisHeader("AP (nM)"), true);

  const rowsMean1 = [["Gene", "vcap dmso 1", "vcap dmso 2"]];
  for (let i = 0; i < 40; i++) {
    const x = 0.6 + 0.35 * Math.sin(i * 1.7) + 0.1 * Math.cos(i * 3.1);
    rowsMean1.push([`g${i}`, Number(x.toFixed(6)), Number((2 - x).toFixed(6))]);
  }
  const wbMean1 = buildMinimalXlsx([{ name: "ED Fig 8I", rows: rowsMean1 }]);
  const repMean1 = await analyzeXlsxBuffer(wbMean1, "mean1.xlsx");
  assert.equal(
    repMean1.anomalies.filter((a) => a.kind === "shifted_column").length,
    0,
  );

  const rowsEnrich = [["Pathway", "RichFactor", "FoldEnrichment", "p.adjust", "qvalue"]];
  for (let i = 0; i < 20; i++) {
    const rf = 0.04 + i * 0.017;
    const padj = 0.001 + i * 0.0023;
    rowsEnrich.push([
      `PW_${i}`,
      Number(rf.toFixed(6)),
      Number((rf * 17.539024).toFixed(6)),
      Number(padj.toFixed(6)),
      Number((padj * 0.705982).toFixed(6)),
    ]);
  }
  const wbEnrich = buildMinimalXlsx([{ name: "Enrich", rows: rowsEnrich }]);
  const repEnrich = await analyzeXlsxBuffer(wbEnrich, "enrich.xlsx");
  assert.equal(
    repEnrich.anomalies.filter((a) => a.kind === "constant_ratio").length,
    0,
  );

  const cohortA = [["Patient", "CD8 T-cell score", "IFNg"]];
  const cohortB = [["Patient", "CD8 T-cell score", "IFNg"]];
  const vals1 = Array.from({ length: 40 }, (_, i) => Number((1.2345 + Math.sin(i * 1.3) * 0.9123).toFixed(6)));
  const vals2 = Array.from({ length: 40 }, (_, i) => Number((3.4567 + Math.cos(i * 2.1) * 1.1111).toFixed(6)));
  for (let i = 0; i < 40; i++) {
    cohortA.push([`P${i}`, vals1[i], vals2[i]]);
  }
  for (let i = 0; i < 40; i++) {
    const j = (i + 15) % 40;
    cohortB.push([`P${j}`, vals1[j], vals2[j]]);
  }
  const wbCross = buildMinimalXlsx([
    { name: "Figure 4c-d", rows: cohortA },
    { name: "Figure 4f-g", rows: cohortB },
  ]);
  const repCross = await analyzeXlsxBuffer(wbCross, "cross.xlsx");
  assert.equal(
    repCross.anomalies.filter((a) => a.kind === "partial_reuse").length,
    0,
  );
});

test("6. xray-sheet detects within-column contiguous duplicate block and reports periodic row-block repeats", async () => {
  const rows = [["ctrl"]];
  const block = Array.from({ length: 24 }, (_, i) =>
    Number((0.312456 + Math.sin(i * Math.E) * 0.194823 + i * 0.007319).toFixed(6)),
  );
  for (let i = 0; i < 12; i++) {
    rows.push([Number((0.712345 + Math.cos(i * 1.9) * 0.211).toFixed(6))]);
  }
  for (const v of block) rows.push([v]);
  for (let i = 0; i < 15; i++) {
    rows.push([Number((0.512345 + Math.sin(i * 3.3) * 0.184).toFixed(6))]);
  }
  for (const v of block) rows.push([v]);
  for (let i = 0; i < 10; i++) {
    rows.push([Number((0.892345 + Math.cos(i * 2.4) * 0.129).toFixed(6))]);
  }
  const wb = buildMinimalXlsx([{ name: "fig. 4g", rows }]);
  const rep = await analyzeXlsxBuffer(wb, "within_col.xlsx");
  const withinHits = rep.anomalies.filter(
    (a) => a.kind === "within_column_duplicate_block",
  );
  assert.equal(withinHits.length, 1);
  assert.match(withinHits[0]?.title ?? "", /24 verbatim floats/);

  const periodRows = [["Age", "BMI", "SBP", "Glucose", "Group"]];
  const base36 = Array.from({ length: 36 }, (_, i) => [
    40 + i,
    Number((21.15 + i * 0.23).toFixed(2)),
    Number((112.4 + Math.sin(i) * 14.3).toFixed(2)),
    Number((4.85 + Math.cos(i) * 1.21).toFixed(2)),
    0,
  ]);
  for (let repIdx = 0; repIdx < 5; repIdx++) {
    for (const r of base36) periodRows.push(r);
  }
  const csv = periodRows.map((r) => r.join(",")).join("\n");
  const csvRep = analyzeCsvText(csv, "periodic.csv");
  const dupHit = csvRep.anomalies.find((a) => a.kind === "duplicate_data_rows");
  assert.ok(dupHit);
  assert.match(dupHit.title, /36-row block repeated 5×/);
});

test("7. panel-challenge computes highPassR and rejects smooth low-frequency blot gradient false positives", () => {
  const w = 128;
  const h = 128;
  const imgA = { width: w, height: h, data: new Float32Array(w * h) };
  const imgB = { width: w, height: h, data: new Float32Array(w * h) };
  let seed1 = 12345;
  let seed2 = 98765;
  const rand1 = () => {
    seed1 = (seed1 * 1664525 + 1013904223) >>> 0;
    return seed1 / 0xffffffff - 0.5;
  };
  const rand2 = () => {
    seed2 = (seed2 * 1664525 + 1013904223) >>> 0;
    return seed2 / 0xffffffff - 0.5;
  };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const band =
        180 -
        90 * Math.exp(-((y - 50) ** 2) / 140) -
        40 * Math.exp(-((x - 64) ** 2) / 400);
      imgA.data[y * w + x] = band + rand1() * 34;
      imgB.data[y * w + x] = band + rand2() * 34;
    }
  }
  const box = { x: 16, y: 16, w: 96, h: 96 };
  const smoothRes = challengePanelMatch(imgA, imgB, box, box, {
    sameImage: false,
  });
  assert.equal(smoothRes.status, "inconclusive");
  assert.ok(smoothRes.highPassR !== null && smoothRes.highPassR < 0.2);

  const imgCopy = { width: w, height: h, data: new Float32Array(imgA.data) };
  const copyRes = challengePanelMatch(imgA, imgCopy, box, box, {
    sameImage: false,
  });
  assert.equal(copyRes.status, "beats_displaced_controls");
  assert.ok(copyRes.highPassR !== null && copyRes.highPassR > 0.99);
});

test("8. Overall mean outside k >= 2 subgroup means catches statewide and clinical table anomalies", () => {
  const dairyText = [
    "Table 2. Feed intake by herd size",
    "Feed item\tStatewide\tSmall\tMedium\tLarge",
    "Corn silage\t4120\t3800\t4200\t4500",
    "Haylage\t2150\t1900\t2200\t2400",
    "Purchased grain\t2431\t378\t1102\t1621",
  ].join("\n");
  const hits = scanOverallMeanOutsideSubgroups(parseTablesFromText(dairyText));
  assert.equal(hits.length, 1);
  assert.match(hits[0]?.excerpt ?? "", /Purchased grain/);

  const bmiText = [
    "Table 1. Cohort characteristics",
    "Variable\tOverall\tGroup A\tGroup B",
    "Age\t64.2 ± 10.1\t62.0 ± 9.5\t66.8 ± 10.4",
    "SBP\t132.5 ± 15.0\t130.0 ± 14.0\t135.5 ± 16.0",
    "BMI\t25.30 ± 4.10\t24.10 ± 3.80\t24.80 ± 4.00",
  ].join("\n");
  const bmiHits = scanOverallMeanOutsideSubgroups(parseTablesFromText(bmiText));
  assert.equal(bmiHits.length, 1);
  assert.match(bmiHits[0]?.excerpt ?? "", /BMI/);
});

test("9. Median outside IQR handles unit suffixes and mixed Mean/Median column headers", () => {
  const strokeText = [
    "Table 2. Imaging outcomes",
    "Outcome\tMean ± SD / Median (IQR)\tP value",
    "Baseline NIHSS\t14 (10, 18)\t0.21",
    "Follow-up infarct volume\t3.6 ml (13.65, 27.34 ml)\t0.04",
  ].join("\n");
  const hits = scanSummaryOrderingTables(parseTablesFromText(strokeText));
  assert.equal(hits.length, 1);
  assert.match(hits[0]?.excerpt ?? "", /3\.6 ml/);
});

test("10. Negative standard errors detector catches explicit SE columns and parenthesized SE rows", () => {
  const negSeText = [
    "Table 1. Regression results (standard errors in parentheses)",
    "Predictor\tModel 1\tModel 2",
    "Income\t0.142\t0.138",
    "\t(-0.010)\t(-0.012)",
    "Education\t0.085\t0.079",
    "\t(-0.002)\t(-0.042)",
    "Note: Standard errors in parentheses.",
  ].join("\n");
  const hits = scanNegativeStandardErrors(parseTablesFromText(negSeText));
  assert.equal(hits.length, 1);
  assert.match(hits[0]?.label ?? "", /negative.*standard error/i);
});

test("11. General p_adj < p_raw and DeLong Z vs p detectors catch Table 6 errors", () => {
  const delongText = [
    "Table 6. DeLong ROC comparison between indices",
    "Comparison\tZ\tp\tP*",
    "VAI vs METS-IR (Male)\t2.601\t<0.001\t<0.001",
    "VAI vs METS-IR (Female)\t2.835\t0.005\t0.001",
  ].join("\n");
  const hits = scanGeneralAdjustedPValueOrder(parseTablesFromText(delongText));
  assert.ok(hits.some((h) => /Adjusted p-value/i.test(h.label)));
  assert.ok(hits.some((h) => /Z-statistic contradicts/i.test(h.label)));
});

test("12. Multi-arm 2xk contingency p-value detector catches severe contradictions", () => {
  const ckdText = [
    "Table 2. Comorbidities across CKD stages",
    "Condition\tStage 1 (n = 110)\tStage 2 (n = 108)\tStage 3 (n = 96)\tStage 4 (n = 80)\tP value",
    "Diabetes\t22 (20.0%)\t35 (32.4%)\t46 (47.9%)\t52 (65.0%)\t<0.001",
    "Ischaemic heart disease\t53 (48.2%)\t51 (47.2%)\t44 (45.8%)\t40 (50.0%)\t<0.001",
  ].join("\n");
  const hits = scanMultiArmContingencyPValues(parseTablesFromText(ckdText));
  assert.equal(hits.length, 1);
  assert.match(hits[0]?.excerpt ?? "", /Ischaemic heart disease/);
});

test("13. Scaled OR power-law, Fisher-z CI asymmetry, and widened Meta PI-vs-CI headers catch verified bugs", () => {
  const scaledOrText = [
    "Table 2. Multivariable logistic regression odds ratios",
    "Predictor\tAdjusted OR (95% CI)\tP value",
    "Score per 1 point\t0.95 (0.92-0.98)\t0.002",
    "Score per 5 points\t0.77 (0.66-0.81)\t0.002",
  ].join("\n");
  const orHits = scanScaledRatioPowerLawAndFisherZ(
    parseTablesFromText(scaledOrText),
  );
  assert.equal(orHits.length, 1);
  assert.match(orHits[0]?.label ?? "", /5-unit upper 95% CI/);

  const horwitzText = [
    "Table 1. Random-effects meta-analysis of assortative mating correlations",
    "Trait\tr (Bonferroni 95% CI)\tPrediction interval",
    "Drinking\t0.42 (0.07, 0.68)\t(0.05, 0.72)",
    "Smk. quantity\t0.29 (0.07, 0.68)\t(0.13, 0.44)",
  ].join("\n");
  const zHits = scanScaledRatioPowerLawAndFisherZ(
    parseTablesFromText(horwitzText),
  );
  assert.equal(zHits.length, 1);
  assert.match(zHits[0]?.excerpt ?? "", /Smk\. quantity/);

  const piHits = scanMetaHeterogeneity(horwitzText);
  assert.ok(piHits.some((h) => /95% PI narrower than 95% CI/i.test(h.label)));
});
