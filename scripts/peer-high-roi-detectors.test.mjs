import assert from "node:assert/strict";
import test from "node:test";
import { deflateRawSync } from "node:zlib";
import { require } from "./load-engine.mjs";

const {
  scanCorrelationStars,
  scanMultipleTestingAdjustments,
  scanPairedWilcoxonDualFloor,
  scanCochranQAsISquared,
  scanF1SingleComponentCeiling,
  scanComplementaryBinarySd,
  scanProseCohortExclusionCascade,
  scanAbsoluteHematologyConservation,
  scanCramersVClosure,
  scanDescriptiveSeSdSwap,
  scanPeerClosures,
} = require("../src/lib/forensics/peer-closures.ts");
const { runRegisteredAdvancedScanners } = require(
  "../src/lib/forensics/scanner-registry.ts",
);
const { runStatCheck, pFromChi2, pFromT } = require(
  "../src/lib/forensics/statcheck.ts",
);
const { generatePrngSequence, scanPrngColumns } = require(
  "../src/lib/forensics/supplement.ts",
);
const { auditStataCodeFile, preprocessStataStatements } = require(
  "../src/lib/forensics/stata-code-audit.ts",
);
const { auditRGeneralCodeFile } = require(
  "../src/lib/forensics/r-general-code-audit.ts",
);
const { auditMlCodeFiles } = require("../src/lib/forensics/code-audit.ts");
const { scanGeoSexMismatch } = require("../src/lib/forensics/genomics-qc.ts");
const { analyzeCsvText, analyzeXlsxBuffer } = require(
  "../src/lib/forensics/xray-sheet.ts",
);

// Minimal pure-Node ZIP/XLSX builder for testing calcChain & multi-sheet XLSX detectors
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function buildZipBuffer(files) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const nameBuf = Buffer.from(name, "utf8");
    const rawBuf = Buffer.from(content, "utf8");
    const compBuf = deflateRawSync(rawBuf);
    const crc = crc32(rawBuf);

    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(8, 8);
    lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(compBuf.length, 18);
    lh.writeUInt32LE(rawBuf.length, 22);
    lh.writeUInt16LE(nameBuf.length, 26);
    locals.push(lh, nameBuf, compBuf);

    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(20, 4);
    ch.writeUInt16LE(20, 6);
    ch.writeUInt16LE(8, 10);
    ch.writeUInt32LE(crc, 16);
    ch.writeUInt32LE(compBuf.length, 20);
    ch.writeUInt32LE(rawBuf.length, 24);
    ch.writeUInt16LE(nameBuf.length, 28);
    ch.writeUInt32LE(offset, 42);
    centrals.push(ch, nameBuf);

    offset += lh.length + nameBuf.length + compBuf.length;
  }
  const centralSize = centrals.reduce((s, b) => s + b.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(Object.keys(files).length, 8);
  eocd.writeUInt16LE(Object.keys(files).length, 10);
  eocd.writeUInt32LE(centralSize, 12);
  eocd.writeUInt32LE(offset, 16);
  const full = Buffer.concat([...locals, ...centrals, eocd]);
  return full.buffer.slice(full.byteOffset, full.byteOffset + full.byteLength);
}

function colLet(c) {
  let n = c + 1;
  let out = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

function buildSimpleXlsx(sheetsSpec, extraEntries = {}) {
  const sheetEntries = {};
  const wbSheets = [];
  const rels = [];
  sheetsSpec.forEach((s, idx) => {
    const sid = idx + 1;
    wbSheets.push(`<sheet name="${s.name}" sheetId="${sid}" r:id="rId${sid}"/>`);
    rels.push(
      `<Relationship Id="rId${sid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${sid}.xml"/>`,
    );
    const rowXml = s.rows
      .map((row, rIdx) => {
        const rNum = rIdx + 1;
        const cells = row
          .map((cell, cIdx) => {
            if (cell === null || cell === undefined || cell === "") return "";
            const ref = `${colLet(cIdx)}${rNum}`;
            if (typeof cell === "object" && cell.formula) {
              return `<c r="${ref}"><f>${cell.formula}</f><v>${cell.value}</v></c>`;
            }
            if (typeof cell === "number") {
              return `<c r="${ref}"><v>${cell}</v></c>`;
            }
            const esc = String(cell)
              .replace(/&/g, "&amp;")
              .replace(/</g, "&lt;")
              .replace(/>/g, "&gt;");
            return `<c r="${ref}" t="inlineStr"><is><t>${esc}</t></is></c>`;
          })
          .join("");
        return `<row r="${rNum}">${cells}</row>`;
      })
      .join("");
    sheetEntries[`xl/worksheets/sheet${sid}.xml`] =
      `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rowXml}</sheetData></worksheet>`;
  });
  return buildZipBuffer({
    "xl/workbook.xml": `<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${wbSheets.join("")}</sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels.join("")}</Relationships>`,
    ...sheetEntries,
    ...extraEntries,
  });
}

// ============================================================================
// 1. peer-closures.ts tests
// ============================================================================

test("scanCorrelationStars: flags impossible star cell, suppresses >20% failure and Spearman tables", () => {
  const tpTable = [
    "Table 1. Pearson correlations among study variables (n = 100).",
    "Variable\t1\t2\t3\t4",
    "1. Anxiety\t1.00\t.42***\t.05***\t.21*",
    "2. Stress\t.42***\t1.00\t.25*\t.12",
    "3. Sleep\t.05***\t.25*\t1.00\t.31**",
    "4. Mood\t.21*\t.12\t.31**\t1.00",
    "Note. * p < .05, ** p < .01, *** p < .001.",
  ].join("\n");
  const hits = scanCorrelationStars(tpTable);
  assert.ok(hits.length >= 1, "Expected star inconsistency on r = .05*** at n = 100");
  assert.ok(hits.some((h) => h.reported.includes(".05***")));

  const cleanTable = tpTable.replaceAll(".05***", ".05");
  assert.equal(scanCorrelationStars(cleanTable).length, 0);

  const spearmanTable = tpTable.replace("Pearson correlations", "Spearman rank correlations");
  assert.equal(scanCorrelationStars(spearmanTable).length, 0);

  // >20% cells failing -> wrong key / wrong N suppression
  const wrongKeyTable = [
    "Table 1. Pearson correlations (n = 20).",
    "Variable\t1\t2\t3\t4",
    "1. A\t1.00\t.10***\t.11***\t.12***",
    "2. B\t.10***\t1.00\t.09***\t.14***",
    "3. C\t.11***\t.09***\t1.00\t.08***",
    "4. D\t.12***\t.14***\t.08***\t1.00",
    "Note. * p < .05, ** p < .01, *** p < .001.",
  ].join("\n");
  assert.equal(scanCorrelationStars(wrongKeyTable).length, 0);
});

test("scanMultipleTestingAdjustments: catches Bonferroni-as-BH, raw-as-FDR, and Holm/BH decision flips with subset guards", () => {
  // (a) Bonferroni mislabeled as BH/FDR (m = 10)
  const rawPs = [0.001, 0.004, 0.008, 0.012, 0.018, 0.025, 0.04, 0.06, 0.09, 0.2];
  const bonfAsBh = [
    "Table 2. Differential pathway enrichment (Benjamini-Hochberg FDR).",
    "Pathway\tp_value\tFDR",
    ...rawPs.map((p, i) => `P${i + 1}\t${p.toFixed(4)}\t${Math.min(1, p * 10).toFixed(4)}`),
  ].join("\n");
  const bonfHits = scanMultipleTestingAdjustments(bonfAsBh);
  assert.equal(bonfHits.length, 1);
  assert.match(bonfHits[0].label, /Bonferroni.*mislabeled/i);

  // Clean true BH table -> 0 hits
  const bhCorrect = [0.01, 0.02, 0.0267, 0.03, 0.036, 0.0417, 0.0571, 0.075, 0.1, 0.2];
  const cleanBh = [
    "Table 2. Differential pathway enrichment (Benjamini-Hochberg FDR).",
    "Pathway\tp_value\tFDR",
    ...rawPs.map((p, i) => `P${i + 1}\t${p.toFixed(4)}\t${bhCorrect[i].toFixed(4)}`),
  ].join("\n");
  assert.equal(scanMultipleTestingAdjustments(cleanBh).length, 0);

  // (b) Raw p copied as p_adj
  const rawCopied = [
    "Table 3. Biomarker associations.",
    "Marker\traw_p\tp_adj",
    "M1\t0.0021\t0.0021",
    "M2\t0.0145\t0.0145",
    "M3\t0.0382\t0.0382",
    "M4\t0.1120\t0.1120",
    "M5\t0.2450\t0.2450",
    "M6\t0.4120\t0.4120",
  ].join("\n");
  const rawHits = scanMultipleTestingAdjustments(rawCopied);
  assert.equal(rawHits.length, 1);
  assert.match(rawHits[0].label, /Unadjusted raw p-values/i);

  // Storey q-value header must NOT trigger raw-copied FP
  const storeyTable = rawCopied.replace("p_adj", "q_value").replace("Biomarker", "Storey pi0 biomarker");
  assert.equal(scanMultipleTestingAdjustments(storeyTable).length, 0);

  // (c) Bonferroni arithmetic mismatch + decision flip (family verified by sibling majority)
  const bonfFlip = [
    "Table 4. Bonferroni-adjusted comparisons.",
    "Endpoint\tp_value\tbonferroni_p",
    "E1\t0.0020\t0.0120",
    "E2\t0.0040\t0.0240",
    "E3\t0.0150\t0.0300", // wrong! 6*0.015 = 0.0900 (crosses 0.05!)
    "E4\t0.0200\t0.1200",
    "E5\t0.0500\t0.3000",
    "E6\t0.1000\t0.6000",
  ].join("\n");
  const flipHits = scanMultipleTestingAdjustments(bonfFlip);
  assert.equal(flipHits.length, 1);
  assert.match(flipHits[0].label, /decision flip/i);

  // Top-K DEG subset (adjusted across 20,000 genes, only 6 shown) -> 0 FP!
  const topKSubset = [
    "Table 5. Top 6 differentially expressed genes (BH adjusted).",
    "Gene\tp_value\tpadj",
    "G1\t0.00001\t0.015",
    "G2\t0.00002\t0.022",
    "G3\t0.00005\t0.035",
    "G4\t0.00010\t0.062",
    "G5\t0.00020\t0.095",
    "G6\t0.00050\t0.180",
  ].join("\n");
  assert.equal(scanMultipleTestingAdjustments(topKSubset).length, 0);
});

test("scanPairedWilcoxonDualFloor: flags impossible two-sided paired Wilcoxon p and respects exclusions", () => {
  const tp =
    "Figure 2a. Expression increased after treatment (two-sided paired Wilcoxon signed-rank test, n = 10 pairs, p = 0.0001).";
  const hits = scanPairedWilcoxonDualFloor(tp);
  assert.equal(hits.length, 1);

  // Attainable p for n = 10 (exact floor 2^-9 = 0.00195, normal floor 0.00157)
  const clean =
    "Figure 2a. Expression increased after treatment (two-sided paired Wilcoxon signed-rank test, n = 10 pairs, p = 0.002).";
  assert.equal(scanPairedWilcoxonDualFloor(clean).length, 0);

  // Excluded: one-sided, Mann-Whitney, bootstrap, adjusted
  assert.equal(
    scanPairedWilcoxonDualFloor(
      "One-sided paired Wilcoxon signed-rank test, n = 10 pairs, p = 0.0001.",
    ).length,
    0,
  );
  assert.equal(
    scanPairedWilcoxonDualFloor(
      "Two-sided Wilcoxon rank-sum Mann-Whitney test, n = 10 patients, p = 0.0001.",
    ).length,
    0,
  );
  assert.equal(
    scanPairedWilcoxonDualFloor(
      "Two-sided paired Wilcoxon signed-rank test with bootstrap adjusted p, n = 10 pairs, p = 0.0001.",
    ).length,
    0,
  );
});

test("scanCochranQAsISquared: catches Cochran Q printed in I² column and passes true I²", () => {
  const qs = [25.4, 42.8, 128.5, 19.2, 114.6, 33.1, 145.2, 22.9, 68.4, 51.0];
  const ks = [12, 15, 20, 10, 18, 14, 25, 11, 16, 13];
  const badTable = [
    "Table 3. Inverse-variance-weighted (IVW) Mendelian randomization heterogeneity.",
    "Exposure\tSNPs\tp_het\tI2 (%)",
    ...qs.map((q, i) => {
      const p = pFromChi2(q, ks[i] - 1);
      return `Exp${i + 1}\t${ks[i]}\t${p.toExponential(6)}\t${q.toFixed(1)}%`;
    }),
  ].join("\n");
  const hits = scanCochranQAsISquared(badTable);
  assert.equal(hits.length, 1);
  assert.match(hits[0].label, /Cochran's Q/);

  const goodTable = [
    "Table 3. Inverse-variance-weighted (IVW) Mendelian randomization heterogeneity.",
    "Exposure\tSNPs\tp_het\tI2 (%)",
    ...qs.map((q, i) => {
      const p = pFromChi2(q, ks[i] - 1);
      const i2 = 100 * Math.max(0, 1 - (ks[i] - 1) / q);
      return `Exp${i + 1}\t${ks[i]}\t${p.toExponential(6)}\t${i2.toFixed(1)}%`;
    }),
  ].join("\n");
  assert.equal(scanCochranQAsISquared(goodTable).length, 0);
});

test("scanF1SingleComponentCeiling: catches F1 exceeding 2u/(1+u) and skips 2-component or weighted tables", () => {
  const bad = [
    "Table 2. Classification metrics.",
    "Model\tRecall\tF1",
    "NetA\t0.50\t0.82",
    "NetB\t0.80\t0.84",
  ].join("\n");
  const hits = scanF1SingleComponentCeiling(bad);
  assert.equal(hits.length, 1);
  assert.match(hits[0].excerpt, /NetA/);

  // Both Precision and Recall present -> skipped (handled by scanMlMetrics)
  const bothPresent = [
    "Table 2. Classification metrics.",
    "Model\tPrecision\tRecall\tF1",
    "NetA\t0.90\t0.50\t0.82",
  ].join("\n");
  assert.equal(scanF1SingleComponentCeiling(bothPresent).length, 0);

  // Weighted F1 excluded
  const weighted = bad.replace("Classification metrics", "Weighted F1 classification metrics");
  assert.equal(scanF1SingleComponentCeiling(weighted).length, 0);
});

test("scanComplementaryBinarySd: catches unequal SDs on Male/Female rows and skips median/IQR or n (%)", () => {
  const bad = [
    "Table 1. Cohort demographics (Mean ± SD).",
    "Characteristic\tCohort A\tCohort B",
    "Male (%)\t54.0 ± 4.2\t51.2 ± 5.1",
    "Female (%)\t46.0 ± 12.8\t48.8 ± 5.1",
  ].join("\n");
  const hits = scanComplementaryBinarySd(bad);
  assert.equal(hits.length, 1);
  assert.match(hits[0].excerpt, /Cohort A/);

  const clean = bad.replace("46.0 ± 12.8", "46.0 ± 4.2");
  assert.equal(scanComplementaryBinarySd(clean).length, 0);

  const countPct = [
    "Table 1. Cohort demographics n (%).",
    "Characteristic\tCohort A",
    "Male\t54 (4.2)",
    "Female\t46 (12.8)",
  ].join("\n");
  assert.equal(scanComplementaryBinarySd(countPct).length, 0);
});

test("scanProseCohortExclusionCascade: catches exclusion & complete-case arithmetic errors with strict anti-FP guards", () => {
  const badFlow =
    "Of 9,254 participants initially enrolled, 3,685 were excluded for age, 394 for missing BMI, and 165 for prior stroke, leaving 5,000 participants in the final cohort.";
  const flowHits = scanProseCohortExclusionCascade(badFlow);
  assert.equal(flowHits.length, 1);
  assert.match(flowHits[0].computed, /5,010/);

  const badComplete =
    "Among 4,252 patients with baseline scans, 583 had missing follow-up labs, resulting in 3,667 patients in the analytic cohort.";
  const ccHits = scanProseCohortExclusionCascade(badComplete);
  assert.equal(ccHits.length, 1);
  assert.match(ccHits[0].computed, /3,669/);

  // Clean balanced flow
  assert.equal(
    scanProseCohortExclusionCascade(badFlow.replace("5,000", "5,010")).length,
    0,
  );
  // Overlap cue -> suppressed
  assert.equal(
    scanProseCohortExclusionCascade(
      "Of 9,254 participants, 3,685 were excluded for age and 394 for missing BMI (some met more than one criterion), leaving 5,300 participants.",
    ).length,
    0,
  );
  // Uncounted step -> suppressed
  assert.equal(
    scanProseCohortExclusionCascade(
      "Of 9,254 participants, 3,685 were excluded for age and others were removed via listwise deletion, leaving 5,000 participants.",
    ).length,
    0,
  );
  // Arm-split remainder -> suppressed
  assert.equal(
    scanProseCohortExclusionCascade(
      "Of 1,000 participants, 400 were excluded for age, leaving 320 women and 280 men.",
    ).length,
    0,
  );
  // Cross-dataset transition -> suppressed
  assert.equal(
    scanProseCohortExclusionCascade(
      "Of 1,000 participants, 400 were excluded for age. In the external validation cohort, 450 patients comprised the final cohort.",
    ).length,
    0,
  );
});

test("scanAbsoluteHematologyConservation: flags WBC and CD3 absolute subset violations and ignores % tables", () => {
  const badWbc = [
    "Table 1. Complete blood counts (/µL).",
    "Marker\tPatient 1\tPatient 2",
    "WBC (/µL)\t5200\t6000",
    "Neutrophils (/µL)\t3800\t3500",
    "Lymphocytes (/µL)\t2400\t1800",
    "Monocytes (/µL)\t600\t400",
  ].join("\n");
  const wbcHits = scanAbsoluteHematologyConservation(badWbc);
  assert.equal(wbcHits.length, 1);
  assert.match(wbcHits[0].excerpt, /Patient 1/);

  const badCd3 = [
    "Table 2. T-cell subsets (cells/mm³).",
    "Sample\tCD3 (/mm³)\tCD4 (/mm³)\tCD8 (/mm³)",
    "S1\t1000\t750\t450",
    "S2\t1200\t700\t400",
  ].join("\n");
  const cd3Hits = scanAbsoluteHematologyConservation(badCd3);
  assert.equal(cd3Hits.length, 1);
  assert.match(cd3Hits[0].excerpt, /S1/);

  // Percentages excluded
  const pctTable = badWbc.replaceAll("(/µL)", "(%)");
  assert.equal(scanAbsoluteHematologyConservation(pctTable).length, 0);
});

test("scanCramersVClosure: verifies plain & Bergsma V, flags mismatch, guards 2x2 Yates & likelihood-ratio", () => {
  const bad =
    "A 3×4 contingency table yielded χ²(6, N = 210) = 12.8, p = 0.046, Cramér's V = 0.42.";
  assert.equal(scanCramersVClosure(bad).length, 1);

  // Plain V = sqrt(12.8 / (210 * 2)) = 0.1746 -> 0.17 consistent
  const goodPlain = bad.replace("V = 0.42", "V = 0.17");
  assert.equal(scanCramersVClosure(goodPlain).length, 0);

  // Bergsma bias-corrected V for 3x4, chi2=12.8, N=210 -> ~0.130 -> consistent
  const goodBergsma = bad.replace("V = 0.42", "V = 0.13");
  assert.equal(scanCramersVClosure(goodBergsma).length, 0);

  // 2x2 Yates guard: chi2=9.42, N=150 -> plain V=0.2506; V=0.29 >= 0.2506 + 2/150 -> unjudged (0 hits)
  const yates2x2 =
    "A 2×2 table yielded χ²(1, N = 150) = 9.42, p = .002, phi = 0.29.";
  assert.equal(scanCramersVClosure(yates2x2).length, 0);

  // Likelihood-ratio / survey guard
  const survey =
    "Rao-Scott weighted survey 3×4 table yielded χ²(6, N = 210) = 12.8, Cramér's V = 0.42.";
  assert.equal(scanCramersVClosure(survey).length, 0);
});

test("scanDescriptiveSeSdSwap: detects SD<->SE swap and guards EMM/adjusted/measurement SEM", () => {
  const swapTable = [
    "Table 1. Group summary statistics.",
    "Group\tn\tMean\tSD\tSE",
    "Control\t40\t21.4\t0.96\t6.1",
    "Treated\t40\t24.8\t5.8\t0.92",
  ].join("\n");
  const hits = scanDescriptiveSeSdSwap(swapTable);
  assert.equal(hits.length, 1);
  assert.match(hits[0].label, /swapped/i);

  const emmTable = swapTable.replace(
    "Group summary statistics",
    "Covariate-adjusted estimated marginal means (EMM)",
  );
  assert.equal(scanDescriptiveSeSdSwap(emmTable).length, 0);

  const semMeas = swapTable.replace(
    "Group summary statistics",
    "Reliability and Standard Error of Measurement (SEM)",
  );
  assert.equal(scanDescriptiveSeSdSwap(semMeas).length, 0);

  // Unified scanner-registry integration check
  const regHits = runRegisteredAdvancedScanners(swapTable);
  assert.ok(regHits.some((h) => h.id.startsWith("peer-se-sd-")));
  assert.ok(scanPeerClosures(swapTable).length >= 1);
});

// ============================================================================
// 2. statcheck.ts r(df) anti-FP guards
// ============================================================================

test("statcheck r(df) branch: guards one-tailed, multi-test adjusted, and Spearman rho while preserving Pearson TP", () => {
  // True positive Pearson error
  const tp = runStatCheck("Pearson correlation was r(28) = 0.10, p = 0.001.");
  assert.equal(tp.length, 1);

  // One-tailed: r(28) = 0.31 -> two-tailed p = 0.0955, one-tailed p = 0.0477
  assert.equal(
    runStatCheck("One-tailed directional test yielded r(28) = 0.31, p = 0.048.").length,
    0,
  );

  // Multiple-testing adjusted (repP > compP): r(28) = 0.45 -> two-tailed p = 0.0126, Bonferroni p = 0.063
  assert.equal(
    runStatCheck("After Bonferroni correction, r(28) = 0.45, p = 0.063.").length,
    0,
  );

  // Spearman rho exact-p guard
  assert.equal(
    runStatCheck("Spearman's rho rank correlation gave r(10) = 0.58, p = 0.065.").length,
    0,
  );
});

// ============================================================================
// 3. supplement.ts R MT19937 & Stata launch seed 123456789
// ============================================================================

test("supplement.ts: exact R MT19937 runif/rnorm reference streams and Stata launch seed 123456789 detection", () => {
  const runif42 = generatePrngSequence("r_runif", 42, 5);
  const expectedRunif42 = [
    0.9148060434963554, 0.9370754132978618, 0.2861395347863436, 0.8304476260673255,
    0.6417455188930035,
  ];
  for (let i = 0; i < 5; i++) {
    assert.ok(
      Math.abs(runif42[i] - expectedRunif42[i]) < 1e-12,
      `r_runif(42)[${i}] mismatch: ${runif42[i]} vs ${expectedRunif42[i]}`,
    );
  }

  const rnorm42 = generatePrngSequence("r_rnorm", 42, 5);
  const expectedRnorm42 = [
    1.3709584471466685, -0.5646981713960888, 0.36312841133733914,
    0.6328626049610405, 0.4042683231409991,
  ];
  for (let i = 0; i < 5; i++) {
    assert.ok(
      Math.abs(rnorm42[i] - expectedRnorm42[i]) < 1e-12,
      `r_rnorm(42)[${i}] mismatch: ${rnorm42[i]} vs ${expectedRnorm42[i]}`,
    );
  }

  const rNormStream = generatePrngSequence("r_rnorm", 42, 20).map((v) => 10 * v + 50);
  const launchStream = generatePrngSequence("numpy_rand", 123456789, 20);
  const hits = scanPrngColumns([
    {
      sheet: "S1",
      name: "R_Norm_Fabricated",
      values: rNormStream,
      rowIndices: Array.from({ length: 20 }, (_, i) => i + 2),
    },
    {
      sheet: "S1",
      name: "Stata_Launch_Seed",
      values: launchStream,
      rowIndices: Array.from({ length: 20 }, (_, i) => i + 2),
    },
  ]);
  const rHit = hits.find((h) => h.column === "R_Norm_Fabricated");
  assert.ok(rHit);
  assert.equal(rHit.family, "r_rnorm");
  assert.equal(rHit.seed, 42);
  assert.match(rHit.reproCommand, /Rscript -e/);

  const launchHit = hits.find((h) => h.column === "Stata_Launch_Seed");
  assert.ok(launchHit);
  assert.equal(launchHit.seed, 123456789);
});

// ============================================================================
// 4. stata-code-audit.ts tests
// ============================================================================

test("stata-code-audit.ts: block comments, /// continuations, HonestDiD, merge m:m, hardcoded ID drops, Poisson log outcome", () => {
  const buggyDo = [
    "/* multi-line comment",
    "   merge m:m id using fake.dta",
    "*/",
    "csdid y x, ///",
    "    ivar(id) time(year) gvar(g)",
    "honestdid, pre(-3/-1) post(1/3)",
    "merge m:m id using other.dta",
    "drop if inlist(participant_id, 101, 204, 309, 412)",
    "gen ln_sales = ln(sales + 1)",
    "ppmlhdfe ln_sales treat, absorb(id year)",
  ].join("\n");

  const stmts = preprocessStataStatements(buggyDo);
  assert.equal(stmts[0].line, 4, "Line number must be preserved after multi-line /* */ comment");
  assert.match(stmts[0].code, /csdid y x,.*ivar\(id\)/);

  const findings = auditStataCodeFile({ name: "analysis.do", content: buggyDo });
  const rules = new Set(findings.map((f) => f.rule));
  assert.ok(rules.has("stata_honestdid_csdid_base_period"));
  assert.ok(rules.has("stata_honestdid_negative_index"));
  assert.ok(rules.has("stata_merge_mm"));
  assert.ok(rules.has("stata_hardcoded_id_drops"));
  assert.ok(rules.has("stata_poisson_log_outcome"));
  // Commented merge m:m on line 2 must NOT fire
  assert.equal(
    findings.filter((f) => f.rule === "stata_merge_mm" && f.line === 2).length,
    0,
  );

  // Clean Stata script -> 0 hits
  const cleanDo = [
    "csdid y x, ivar(id) time(year) gvar(g) base_period(universal)",
    "honestdid, pre(1/3) post(4/6)",
    "merge 1:m id using other.dta",
    "drop if inlist(participant_id, 101, 204)",
    "ppmlhdfe sales treat, absorb(id year)",
  ].join("\n");
  assert.equal(auditStataCodeFile({ name: "clean.do", content: cleanDo }).length, 0);
});

// ============================================================================
// 5. r-general-code-audit.ts tests
// ============================================================================

test("r-general-code-audit.ts: fixest vcov_fix, HonestDiD att_gt, Poisson log, variadic mean, origin R2, phyper off-by-one", () => {
  const buggyR = [
    "fit <- fixest::feols(y ~ treat | id + year, data = df, vcov_fix = FALSE)",
    "out <- did::att_gt(yname = 'y', tname = 't', idname = 'id', gname = 'g', data = df)",
    "hd <- HonestDiD::createSensitivityResults(betahat = b, sigma = S)",
    "m_pois <- fepois(log(y + 1) ~ treat | id, data = df)",
    "avg <- mean(x1, x2, x3, na.rm = TRUE)",
    "mod0 <- lm(y ~ 0 + x, data = df)",
    "r2_bad <- summary(mod0)$r.squared",
    "p_ov <- phyper(length(intersect(a, b)), m, n, k, lower.tail = FALSE)",
  ].join("\n");

  const findings = auditRGeneralCodeFile({ name: "script.R", content: buggyR });
  const rules = new Set(findings.map((f) => f.rule));
  assert.ok(rules.has("r_fixest_silent_vcov_fix"));
  assert.ok(rules.has("r_honestdid_did_base_period"));
  assert.ok(rules.has("r_poisson_log_outcome"));
  assert.ok(rules.has("r_variadic_mean"));
  assert.ok(rules.has("r_uncentered_r2_through_origin"));
  assert.ok(rules.has("r_overlap_pvalue_excludes_observation"));

  const cleanR = [
    "fit <- fixest::feols(y ~ treat | id + year, data = df)",
    "se_clean <- vcov(fit, vcov_fix = FALSE)",
    "out <- did::att_gt(yname = 'y', tname = 't', idname = 'id', gname = 'g', data = df, base_period = 'universal')",
    "hd <- HonestDiD::createSensitivityResults(betahat = b, sigma = S)",
    "m_pois <- fepois(counts ~ treat | id, data = df)",
    "avg <- mean(c(x1, x2, x3), na.rm = TRUE)",
    "mod1 <- lm(y ~ x, data = df)",
    "r2_ok <- summary(mod1)$r.squared",
    "p_ok1 <- phyper(length(intersect(a, b)) - 1, m, n, k, lower.tail = FALSE)",
    "ov <- length(intersect(a, b))",
    "p_ok2 <- phyper(ov, m, n, k, lower.tail = FALSE) + dhyper(ov, m, n, k)",
  ].join("\n");
  assert.equal(auditRGeneralCodeFile({ name: "clean.R", content: cleanR }).length, 0);
});

// ============================================================================
// 6. code-audit.ts Python & Notebook rules
// ============================================================================

test("code-audit.ts: hypergeom.sf, Scanpy expm1 stderr, uncentered/inverted R2, metric mismatch, test threshold, target_in_features", () => {
  const buggyPy = [
    "from scipy.stats import hypergeom",
    "from sklearn.metrics import accuracy_score, f1_score, roc_auc_score, roc_curve",
    "p_bad = hypergeom.sf(len(a & b), M, n, N)",
    "r2_unc = 1 - sse / np.sum(y_test**2)",
    "r2_inv = 1 + sse / sst",
    "acc = f1_score(y_test, y_pred)",
    "auc = -roc_auc_score(y_test, probs)",
    "fpr, tpr, thresholds = roc_curve(y_test, probs)",
    "best_thresh = thresholds[np.argmax(tpr - fpr)]",
    "X_all = np.column_stack([X, y_test])",
  ].join("\n");

  const rep = auditMlCodeFiles([{ name: "train.py", content: buggyPy }], "unit-test");
  const rules = new Set(rep.findings.map((f) => f.rule));
  assert.ok(rules.has("overlap_pvalue_excludes_observation"));
  assert.ok(rules.has("uncentered_or_inverted_r2"));
  assert.ok(rules.has("metric_assignment_mismatch"));
  assert.ok(rules.has("test_threshold_tuning"));
  assert.ok(rules.has("target_in_features"));

  // Clean Python with lambda-arg guard, bare `y` guard, and corrected hypergeom
  const cleanPy = [
    "from scipy.stats import hypergeom",
    "k = len(a & b)",
    "p_ok1 = hypergeom.sf(k - 1, M, n, N)",
    "p_ok2 = hypergeom.sf(k, M, n, N) + hypergeom.pmf(k, M, n, N)",
    "p_ok3 = hypergeom.sf(k, M, n, N)",
    "p_ok3 += hypergeom.pmf(k, M, n, N)",
    "r2_ok = 1 - sse / np.sum((y_test - y_test.mean())**2)",
    "acc = accuracy_score(y_test, y_pred)",
    "X_ok = df.assign(z=lambda target: target['a'] + 1)",
    "X_bare_y = np.column_stack([x, y])",
  ].join("\n");
  const cleanRep = auditMlCodeFiles([{ name: "clean.py", content: cleanPy }], "unit-test");
  assert.equal(cleanRep.findings.length, 0);

  // Notebook Scanpy stderr overflow check
  const nbJson = JSON.stringify({
    cells: [
      {
        cell_type: "code",
        execution_count: 1,
        source: ["sc.tl.rank_genes_groups(adata, 'cluster')\n"],
        outputs: [
          {
            output_type: "stream",
            name: "stderr",
            text: [
              "/opt/conda/lib/python3.11/site-packages/scanpy/tools/_rank_genes_groups.py:422: RuntimeWarning: overflow encountered in expm1\n",
            ],
          },
        ],
      },
    ],
  });
  const nbRep = auditMlCodeFiles([{ name: "dge.ipynb", content: nbJson }], "unit-test");
  assert.ok(
    nbRep.findings.some((f) => f.rule === "scanpy_raw_count_expm1_dge_overflow"),
  );
});

// ============================================================================
// 7. genomics-qc.ts GEO sex mismatch detector
// ============================================================================

test("scanGeoSexMismatch: catches bimodal XIST vs Y-marker sex-label mismatches and passes concordant matrices", () => {
  // 12 samples: first 6 biologically Female (high XIST, low Y), last 6 biologically Male (low XIST, high Y)
  const samples = Array.from({ length: 12 }, (_, i) => `GSM1000${i + 10}`);
  const xist = [11.2, 10.9, 11.4, 11.0, 10.8, 11.3, 2.1, 2.3, 1.9, 2.0, 2.2, 2.4];
  const rps4y1 = [1.8, 2.0, 1.9, 2.1, 1.7, 2.2, 10.5, 10.8, 10.3, 10.6, 10.9, 10.4];
  const ddx3y = [1.5, 1.6, 1.4, 1.7, 1.5, 1.8, 9.8, 10.1, 9.7, 9.9, 10.2, 10.0];

  const buildMatrix = (sexes) =>
    [
      `!Sample_geo_accession\t${samples.join("\t")}`,
      `!Sample_characteristics_ch1\t${sexes.map((s) => `sex: ${s}`).join("\t")}`,
      "!series_matrix_table_begin",
      `ID_REF\t${samples.join("\t")}`,
      `XIST\t${xist.join("\t")}`,
      `RPS4Y1\t${rps4y1.join("\t")}`,
      `DDX3Y\t${ddx3y.join("\t")}`,
      "!series_matrix_table_end",
    ].join("\n");

  // 4 swapped samples (33.3% >= 20%, >= 3)
  const badSexes = [
    "female", "female", "female", "female", "male", "male",
    "female", "female", "male", "male", "male", "male",
  ];
  const hit = scanGeoSexMismatch(buildMatrix(badSexes));
  assert.ok(hit);
  assert.equal(hit.rule, "geo_sex_label_mismatch");
  assert.equal(hit.evaluated, 12);
  assert.equal(hit.mismatchCount, 4);

  // Clean concordant matrix -> null
  const goodSexes = [
    "female", "female", "female", "female", "female", "female",
    "male", "male", "male", "male", "male", "male",
  ];
  assert.equal(scanGeoSexMismatch(buildMatrix(goodSexes)), null);

  // Generic expression TSV with sex metadata row
  const badTsv = [
    `Gene\t${samples.join("\t")}`,
    `sex\t${badSexes.join("\t")}`,
    `XIST\t${xist.join("\t")}`,
    `KDM5D\t${rps4y1.join("\t")}`,
    `UTY\t${ddx3y.join("\t")}`,
  ].join("\n");
  const tsvHit = scanGeoSexMismatch(badTsv);
  assert.ok(tsvHit);
  assert.equal(tsvHit.mismatchCount, 4);
});

// ============================================================================
// 8. xray-sheet.ts anti-FP guards & new workbook detectors
// ============================================================================

test("xray-sheet.ts anti-FP guards: normalized asymmetry, prefix/suffix, replication headers, unit conversions, rational & 3rd-col diff", () => {
  // 1a. Normalized vs unnormalized asymmetry + prefix/suffix
  const xs1 = [12.41, 18.93, 14.12, 25.67, 19.34, 31.28, 22.85, 16.51, 29.42, 21.76, 15.23, 27.89, 20.14, 33.52, 17.98, 24.31];
  const meanX = xs1.reduce((a, b) => a + b, 0) / xs1.length;
  const sdX = Math.sqrt(xs1.reduce((s, v) => s + (v - meanX) ** 2, 0) / (xs1.length - 1));
  const normCsv = [
    "Sample,score,score_std",
    ...xs1.map((v, i) => `S${i + 1},${v.toFixed(4)},${((v - meanX) / sdX).toFixed(6)}`),
  ].join("\n");
  assert.equal(
    analyzeCsvText(normCsv, "norm_guard.csv").anomalies.filter(
      (a) => a.kind === "shifted_column" || a.kind === "constant_ratio",
    ).length,
    0,
  );

  // 1b. Replication-comparison headers
  const replCsv = [
    "Sample,published_val,replicated_val",
    ...xs1.map((v, i) => `S${i + 1},${v.toFixed(4)},${(v * 1.17 + 2.5).toFixed(4)}`),
  ].join("\n");
  assert.equal(
    analyzeCsvText(replCsv, "repl_guard.csv").anomalies.filter(
      (a) => a.kind === "shifted_column" || a.kind === "constant_ratio",
    ).length,
    0,
  );

  // 1c. Physical/unit conversion ratios (180/pi, 2.54) on constant_ratio
  const unitCsv = [
    "Sample,rad,deg",
    ...xs1.map((v, i) => `S${i + 1},${v.toFixed(4)},${(v * (180 / Math.PI)).toFixed(6)}`),
  ].join("\n");
  assert.equal(
    analyzeCsvText(unitCsv, "unit_guard.csv").anomalies.filter(
      (a) => a.kind === "constant_ratio",
    ).length,
    0,
  );
  const inchCsv = [
    "Sample,inches,cm",
    ...xs1.map((v, i) => `S${i + 1},${v.toFixed(4)},${(v * 2.54).toFixed(6)}`),
  ].join("\n");
  assert.equal(
    analyzeCsvText(inchCsv, "inch_guard.csv").anomalies.filter(
      (a) => a.kind === "constant_ratio",
    ).length,
    0,
  );

  // 2. Rational-denominator (m/7) and third-column-difference (B - A = C) guards on shared_decimal_tails
  const ratRows = ["Id,A,B"];
  for (let i = 0; i < 10; i++) {
    const a = (10 + i * 2 + ((i % 6) + 1) / 7).toFixed(5);
    const b = (12 + i * 3 + ((i % 6) + 1) / 7).toFixed(5);
    ratRows.push(`R${i + 1},${a},${b}`);
  }
  const ratRep = analyzeCsvText(ratRows.join("\n"), "rational_tails.csv");
  assert.equal(
    ratRep.anomalies.filter((a) => a.kind === "shared_decimal_tails").length,
    0,
  );

  const diffRows = ["Id,Start,End,Delta"];
  const fracs = [0.13724, 0.48192, 0.72941, 0.29483, 0.85129, 0.61847, 0.37291, 0.94618];
  const deltas = [2, 5, 1, 7, 3, 6, 4, 8];
  for (let i = 0; i < fracs.length; i++) {
    const a = 10 + i + fracs[i];
    const b = a + deltas[i];
    diffRows.push(`R${i + 1},${a.toFixed(5)},${b.toFixed(5)},${deltas[i]}`);
  }
  const diffRep = analyzeCsvText(diffRows.join("\n"), "third_col_diff.csv");
  assert.equal(
    diffRep.anomalies.filter((a) => a.kind === "shared_decimal_tails").length,
    0,
  );
});

test("xray-sheet.ts: calcchain_block_inversion and hardcoded_override", async () => {
  // 35 formula rows in col C (=A{r}+B{r}), with rows 12..17 displaced to the end of calcChain.xml
  // plus 3 hardcoded override rows in col D (=A{r}*2)
  const rows = [["A", "B", "SumC", "DoubleD"]];
  for (let r = 2; r <= 36; r++) {
    const a = 10 + (r % 7) * 1.3;
    const b = 5 + (r % 5) * 0.7;
    const dCell =
      r === 10 || r === 20 || r === 30
        ? Number((a * 2 + 15.5).toFixed(4))
        : { formula: `A${r}*2`, value: Number((a * 2).toFixed(4)) };
    rows.push([
      Number(a.toFixed(4)),
      Number(b.toFixed(4)),
      { formula: `A${r}+B${r}`, value: Number((a + b).toFixed(4)) },
      dCell,
    ]);
  }
  const chainOrder = [
    ...Array.from({ length: 10 }, (_, i) => i + 2), // 2..11
    ...Array.from({ length: 19 }, (_, i) => i + 18), // 18..36
    12, 13, 14, 15, 16, 17, // 6-row displaced block
  ];
  const calcChainXml = `<?xml version="1.0" encoding="UTF-8"?><calcChain xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${chainOrder
    .map((r, idx) => `<c r="C${r}"${idx === 0 ? ' i="1"' : ""}/>`)
    .join("")}</calcChain>`;

  const buf = buildSimpleXlsx([{ name: "Data", rows }], {
    "xl/calcChain.xml": calcChainXml,
  });
  const rep = await analyzeXlsxBuffer(buf, "calcchain_override.xlsx");
  assert.ok(
    rep.anomalies.some((a) => a.kind === "calcchain_block_inversion"),
    "Expected calcchain_block_inversion",
  );
  assert.ok(
    rep.anomalies.some((a) => a.kind === "hardcoded_override"),
    "Expected hardcoded_override",
  );
});

test("xray-sheet.ts: heatmap_zscore_recovery", () => {
  // 24 unique rows x 8 cols: row-wise z-scored (sum=0, sumSq=7), then col 5 overwritten with midpoint of col 0 & 1
  const lines = ["Gene,S1,S2,S3,S4,S5,S6,S7,S8"];
  for (let r = 0; r < 24; r++) {
    const raw = Array.from({ length: 8 }, (_, c) => Math.sin((r + 1) * (c + 1.37)) * 10 + c * 0.7 + r * 0.3);
    const mean = raw.reduce((s, v) => s + v, 0) / 8;
    const sd = Math.sqrt(raw.reduce((s, v) => s + (v - mean) ** 2, 0) / 7);
    const z = raw.map((v) => (v - mean) / sd);
    // Corrupt sample S6 (index 5)
    z[5] = (z[0] + z[1]) / 2 + 0.45;
    lines.push(`G${r + 1},${z.map((v) => v.toFixed(6)).join(",")}`);
  }
  const rep = analyzeCsvText(lines.join("\n"), "heatmap.csv");
  assert.ok(
    rep.anomalies.some((a) => a.kind === "heatmap_zscore_recovery"),
    "Expected heatmap_zscore_recovery",
  );
});

test("xray-sheet.ts: noisy_rescaled_copy (Sedivy sweep)", () => {
  const base = Array.from(
    { length: 20 },
    (_, i) => 12.34567 + Math.sin(i * 1.13) * 4.21983 + i * 0.37129,
  );
  const k = 1.374219;
  const lines = ["Id,ArmA,ArmB"];
  for (let i = 0; i < base.length; i++) {
    const y = i === 3 || i === 11 || i === 17 ? base[i] * k + 1.85 : base[i] * k;
    lines.push(`R${i + 1},${base[i].toFixed(6)},${y.toFixed(6)}`);
  }
  const rep = analyzeCsvText(lines.join("\n"), "sedivy.csv");
  assert.ok(
    rep.anomalies.some((a) => a.kind === "noisy_rescaled_copy"),
    "Expected noisy_rescaled_copy",
  );
});

test("xray-sheet.ts: adjusted_column_raw_test", () => {
  // 25 genes with 3 Ctrl + 3 Treat replicates + FDR column actually holding raw Welch t-test p-values
  const lines = ["Gene,Ctrl_1,Ctrl_2,Ctrl_3,Treat_1,Treat_2,Treat_3,FDR"];
  for (let r = 0; r < 25; r++) {
    const a = [10 + r * 0.2, 10.4 + r * 0.15, 9.7 + r * 0.25];
    const shift = 0.8 + (r % 9) * 0.35;
    const b = [10 + shift + r * 0.2, 10.6 + shift + r * 0.12, 9.9 + shift + r * 0.21];
    const m1 = (a[0] + a[1] + a[2]) / 3;
    const m2 = (b[0] + b[1] + b[2]) / 3;
    const v1 = a.reduce((s, v) => s + (v - m1) ** 2, 0) / 2;
    const v2 = b.reduce((s, v) => s + (v - m2) ** 2, 0) / 2;
    const s1 = v1 / 3;
    const s2 = v2 / 3;
    const t = (m1 - m2) / Math.sqrt(s1 + s2);
    const df = (s1 + s2) ** 2 / ((s1 * s1) / 2 + (s2 * s2) / 2);
    const rawP = pFromT(t, df);
    lines.push(
      `Gene${r + 1},${a.map((v) => v.toFixed(4)).join(",")},${b.map((v) => v.toFixed(4)).join(",")},${rawP.toPrecision(14)}`,
    );
  }
  const rep = analyzeCsvText(lines.join("\n"), "raw_as_fdr.csv");
  assert.ok(
    rep.anomalies.some((a) => a.kind === "adjusted_column_raw_test"),
    "Expected adjusted_column_raw_test",
  );
});

test("xray-sheet.ts: multi_endpoint_fraction_reuse, interior_cohort_reuse, dose_mosaic_reuse, monotonic_axis_tail_splice, hematology_subset_conservation", async () => {
  // 1. multi_endpoint_fraction_reuse across 2 sheets
  const res1 = [0.137, 0.483, 0.729, 0.291, 0.857, 0.613];
  const res2 = [0.241, 0.579, 0.813, 0.367, 0.923, 0.449];
  const sh1 = [2, 5, 1, 7, 3, 4];
  const sh2 = [4, 2, 6, 3, 8, 1];
  const fracBuf = buildSimpleXlsx([
    {
      name: "Endpoint1",
      rows: [
        ["Mouse", "DrugA", "DrugB"],
        ...res1.map((f, i) => [`M${i + 1}`, 10 + i + f, 10 + i + sh1[i] + f]),
      ],
    },
    {
      name: "Endpoint2",
      rows: [
        ["Mouse", "DrugA", "DrugB"],
        ...res2.map((f, i) => [`M${i + 1}`, 20 + i + f, 20 + i + sh2[i] + f]),
      ],
    },
  ]);
  const fracRep = await analyzeXlsxBuffer(fracBuf, "frac_reuse.xlsx");
  assert.ok(
    fracRep.anomalies.some((a) => a.kind === "multi_endpoint_fraction_reuse"),
    "Expected multi_endpoint_fraction_reuse",
  );

  // 2. interior_cohort_reuse (row-permuted 3 interior columns across 2 sheets)
  const baseBlock = [
    [11.421, 22.834, 33.192, 44.517, 55.903],
    [12.719, 24.118, 31.645, 46.229, 53.412],
    [14.308, 21.953, 35.871, 42.104, 58.627],
    [15.884, 26.447, 32.219, 48.773, 51.289],
    [13.195, 25.302, 34.556, 45.918, 56.741],
  ];
  const perm = [2, 0, 4, 1, 3];
  const intRowsB = perm.map((idx, r) => [
    `P${r + 1}`,
    baseBlock[idx][0] + 7.123, // left flank differs
    baseBlock[idx][1], // identical interior 1
    baseBlock[idx][2], // identical interior 2
    baseBlock[idx][3], // identical interior 3
    baseBlock[idx][4] + 9.456, // right flank differs
  ]);
  const intBuf = buildSimpleXlsx([
    {
      name: "Cohort1",
      rows: [
        ["ID", "Alpha1", "Alpha2", "Alpha3", "Alpha4", "Alpha5"],
        ...baseBlock.map((row, r) => [`P${r + 1}`].concat(row)),
      ],
    },
    {
      name: "Cohort2",
      rows: [["ID", "Beta1", "Beta2", "Beta3", "Beta4", "Beta5"], ...intRowsB],
    },
  ]);
  const intRep = await analyzeXlsxBuffer(intBuf, "interior.xlsx");
  assert.ok(
    intRep.anomalies.some((a) => a.kind === "interior_cohort_reuse"),
    "Expected interior_cohort_reuse",
  );

  // 3. dose_mosaic_reuse (6x5 grid sharing >=15 exact non-integer cells + 4-cell constant-shifted run)
  const gridA = Array.from({ length: 6 }, (_row, r) =>
    Array.from({ length: 5 }, (_col, c) =>
      Number((10 + r * 3.173 + c * 2.419 + Math.sin(r + c) * 0.817).toFixed(4)),
    ),
  );
  const gridB = gridA.map((row) => row.slice());
  // Shift row 2 cols 1..4 by +1.2500, and tweak row 5 col 0 by +2.1000 so changed rows don't all have identical std=0
  for (let c = 1; c < 5; c++) gridB[2][c] = Number((gridA[2][c] + 1.25).toFixed(4));
  gridB[5][0] = Number((gridA[5][0] + 2.1).toFixed(4));
  gridB[5][1] = Number((gridA[5][1] + 0.73).toFixed(4));
  const mosaicBuf = buildSimpleXlsx([
    {
      name: "PlateA",
      rows: [
        ["Row", "D1", "D2", "D3", "D4", "D5"],
        ...gridA.map((r, i) => [`R${i + 1}`].concat(r)),
      ],
    },
    {
      name: "PlateB",
      rows: [
        ["Row", "D1", "D2", "D3", "D4", "D5"],
        ...gridB.map((r, i) => [`R${i + 1}`].concat(r)),
      ],
    },
  ]);
  const mosaicRep = await analyzeXlsxBuffer(mosaicBuf, "mosaic.xlsx");
  assert.ok(
    mosaicRep.anomalies.some((a) => a.kind === "dose_mosaic_reuse"),
    "Expected dose_mosaic_reuse",
  );

  // 4. monotonic_axis_tail_splice
  const srcX = Array.from({ length: 16 }, (_, i) => 10 + i * 2);
  const srcY = srcX.map((x) => Number((50 + 12 * Math.sin(x * 0.3) + x * 0.4).toFixed(5)));
  const tgtX = [...srcX.slice(0, 12), ...srcX.slice(4, 9)]; // single reversal 32 -> 18, tail len 5 (<0.4*17)
  const tgtY = [
    ...Array.from({ length: 12 }, (_, i) => Number((20 + i * 1.7 + Math.cos(i)).toFixed(5))),
    ...srcY.slice(4, 9),
  ];
  const spliceBuf = buildSimpleXlsx([
    {
      name: "Curves",
      rows: [
        ["X1", "Y1", "X2", "Y2"],
        ...Array.from({ length: 17 }, (_, i) => [
          srcX[i] ?? "",
          srcY[i] ?? "",
          tgtX[i] ?? "",
          tgtY[i] ?? "",
        ]),
      ],
    },
  ]);
  const spliceRep = await analyzeXlsxBuffer(spliceBuf, "splice.xlsx");
  assert.ok(
    spliceRep.anomalies.some((a) => a.kind === "monotonic_axis_tail_splice"),
    "Expected monotonic_axis_tail_splice",
  );

  // 5. hematology_subset_conservation
  const hemCsv = [
    "Sample,WBC (/uL),Neut (/uL),Lymph (/uL),Mono (/uL)",
    "P1,5000,3500,2200,500",
    "P2,6200,3400,2000,450",
  ].join("\n");
  const hemRep = analyzeCsvText(hemCsv, "cbc.csv");
  assert.ok(
    hemRep.anomalies.some((a) => a.kind === "hematology_subset_conservation"),
    "Expected hematology_subset_conservation",
  );
});
