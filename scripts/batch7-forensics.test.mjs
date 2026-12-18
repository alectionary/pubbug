import assert from "node:assert/strict";
import test from "node:test";
import { require } from "./load-engine.mjs";

const { truncatePreservingTables } = require("../src/lib/forensics/paper-fetch.ts");
const {
  scanClinicalAndMatrixTables,
  scanRegressionSignConflicts,
  scanMeanDiffCiPContradictions,
  parseTablesFromText,
} = require("../src/lib/forensics/clinical-tables.ts");
const {
  analyzeCsvText,
  analyzeXlsxBuffer,
} = require("../src/lib/forensics/xray-sheet.ts");

function biffRecord(type, payload) {
  const out = Buffer.alloc(4 + payload.length);
  out.writeUInt16LE(type, 0);
  out.writeUInt16LE(payload.length, 2);
  payload.copy(out, 4);
  return out;
}

function buildMinimalBiff8Xls(sheetsSpec) {
  const strings = [];
  const strMap = new Map();
  const intern = (s) => {
    if (strMap.has(s)) return strMap.get(s);
    const idx = strings.length;
    strings.push(s);
    strMap.set(s, idx);
    return idx;
  };

  for (const s of sheetsSpec) {
    for (const row of s.rows) {
      for (const val of row) {
        if (typeof val === "string" && val.length > 0) intern(val);
      }
    }
  }

  const sstParts = [Buffer.alloc(8)];
  sstParts[0].writeUInt32LE(strings.length, 0);
  sstParts[0].writeUInt32LE(strings.length, 4);
  for (const s of strings) {
    const raw = Buffer.from(s, "latin1");
    const hdr = Buffer.alloc(3 + raw.length);
    hdr.writeUInt16LE(raw.length, 0);
    hdr.writeUInt8(0, 2);
    raw.copy(hdr, 3);
    sstParts.push(hdr);
  }
  const sstRec = biffRecord(0x00fc, Buffer.concat(sstParts));

  const bofGlobals = Buffer.alloc(16);
  bofGlobals.writeUInt16LE(0x0600, 0);
  bofGlobals.writeUInt16LE(0x0005, 2);
  const bofRec = biffRecord(0x0809, bofGlobals);
  const eofRec = biffRecord(0x000a, Buffer.alloc(0));

  const bsPlaceholders = sheetsSpec.map((s) => {
    const nameBuf = Buffer.from(s.name, "latin1");
    const body = Buffer.alloc(8 + nameBuf.length);
    body.writeUInt32LE(0, 0);
    body.writeUInt8(s.visCode ?? 0, 4);
    body.writeUInt8(0, 5);
    body.writeUInt8(nameBuf.length, 6);
    body.writeUInt8(0, 7);
    nameBuf.copy(body, 8);
    return biffRecord(0x0085, body);
  });

  const sheetStreams = sheetsSpec.map((s) => {
    const recs = [];
    const bofWs = Buffer.alloc(16);
    bofWs.writeUInt16LE(0x0600, 0);
    bofWs.writeUInt16LE(0x0010, 2);
    recs.push(biffRecord(0x0809, bofWs));
    for (let r = 0; r < s.rows.length; r++) {
      const row = s.rows[r];
      for (let c = 0; c < row.length; c++) {
        const v = row[c];
        if (typeof v === "number") {
          const body = Buffer.alloc(14);
          body.writeUInt16LE(r, 0);
          body.writeUInt16LE(c, 2);
          body.writeUInt16LE(0, 4);
          body.writeDoubleLE(v, 6);
          recs.push(biffRecord(0x0203, body));
        } else if (typeof v === "string" && v.length > 0) {
          const body = Buffer.alloc(10);
          body.writeUInt16LE(r, 0);
          body.writeUInt16LE(c, 2);
          body.writeUInt16LE(0, 4);
          body.writeUInt32LE(intern(v), 6);
          recs.push(biffRecord(0x00fd, body));
        }
      }
    }
    recs.push(biffRecord(0x000a, Buffer.alloc(0)));
    return Buffer.concat(recs);
  });

  const globalsLen =
    bofRec.length +
    bsPlaceholders.reduce((sum, b) => sum + b.length, 0) +
    sstRec.length +
    eofRec.length;

  let curOffset = globalsLen;
  for (let i = 0; i < bsPlaceholders.length; i++) {
    bsPlaceholders[i].writeUInt32LE(curOffset, 4);
    curOffset += sheetStreams[i].length;
  }

  const wbStream = Buffer.concat([bofRec, ...bsPlaceholders, sstRec, eofRec, ...sheetStreams]);
  const wbSize = wbStream.length;
  const secSize = 512;
  const wbSectors = Math.max(8, Math.ceil(wbSize / secSize));
  const paddedWb = Buffer.alloc(wbSectors * secSize);
  wbStream.copy(paddedWb, 0);

  const dirSector = Buffer.alloc(secSize);
  const writeDirEntry = (slot, name, type, startSec, size) => {
    const off = slot * 128;
    const nameUtf16 = Buffer.from(name + "\0", "utf16le");
    nameUtf16.copy(dirSector, off);
    dirSector.writeUInt16LE(nameUtf16.length, off + 64);
    dirSector.writeUInt8(type, off + 66);
    dirSector.writeUInt8(1, off + 67);
    dirSector.writeInt32LE(-1, off + 68);
    dirSector.writeInt32LE(-1, off + 72);
    dirSector.writeInt32LE(slot === 0 ? 1 : -1, off + 76);
    dirSector.writeInt32LE(startSec, off + 116);
    dirSector.writeUInt32LE(size, off + 120);
  };
  writeDirEntry(0, "Root Entry", 5, -2, 0);
  writeDirEntry(1, "Workbook", 2, 2, wbSize);

  const fatSector = Buffer.alloc(secSize, 0xff);
  fatSector.writeInt32LE(-3, 0);
  fatSector.writeInt32LE(-2, 4);
  for (let i = 0; i < wbSectors; i++) {
    const secId = 2 + i;
    fatSector.writeInt32LE(i + 1 < wbSectors ? secId + 1 : -2, secId * 4);
  }

  const header = Buffer.alloc(512, 0xff);
  Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]).copy(header, 0);
  header.fill(0, 8, 24);
  header.writeUInt16LE(0x003e, 24);
  header.writeUInt16LE(0x0003, 26);
  header.writeUInt16LE(0xfffe, 28);
  header.writeUInt16LE(9, 30);
  header.writeUInt16LE(6, 32);
  header.fill(0, 34, 44);
  header.writeUInt32LE(1, 44);
  header.writeInt32LE(1, 48);
  header.writeUInt32LE(0, 52);
  header.writeUInt32LE(4096, 56);
  header.writeInt32LE(-2, 60);
  header.writeUInt32LE(0, 64);
  header.writeInt32LE(-2, 68);
  header.writeUInt32LE(0, 72);
  header.writeInt32LE(0, 76);

  const full = Buffer.concat([header, fatSector, dirSector, paddedWb]);
  return full.buffer.slice(full.byteOffset, full.byteOffset + full.byteLength);
}

test("truncatePreservingTables keeps trailing tables past MAX_SCAN_CHARS", () => {
  const filler = "Clinical guideline prose sentence. ".repeat(6000);
  const lateTable = [
    "Table 6. Risk Factors for Incident AF",
    "Risk Factor\tHazard Ratio (95% CI)\tP value",
    "Diabetes (yes)\t1.27 (1.64–2.48)\t<0.001",
    "Hypertension\t1.42 (1.28–1.57)\t<0.001",
  ].join("\n");
  const full = `${filler}\n\n${lateTable}\n`;
  assert.ok(full.length > 180000);

  const naiveRes = scanClinicalAndMatrixTables(full.slice(0, 180000));
  assert.equal(naiveRes.findings.length, 0);

  const preserved = truncatePreservingTables(full, 180000);
  assert.equal(preserved.truncated, true);
  assert.equal(preserved.originalLength, full.length);
  const res = scanClinicalAndMatrixTables(preserved.text);
  assert.ok(
    res.findings.some(
      (f) => f.detector === "clinical_ci_p" && f.excerpt.includes("Diabetes (yes)"),
    ),
    "Expected Table 6 ratio outside 95% CI finding to survive truncation",
  );
});

test("scanBayesDiagnosticTables checks exact Balanced accuracy == (Sens + Spec)/2 even on CV tables", () => {
  const txt = [
    "Table 1. Cross-validation results for toxicity models in terms of balanced accuracy",
    "Models\tBalanced accuracy (%)\tAUC-ROC\tSensitivity (%)\tSpecificity (%)",
    "DILI\t82.00\t0.86\t75.00\t89.00",
    "nr-aromatase\t92.00\t0.88\t78.00\t96.00",
    "Carcinogenicity\t83.30\t0.85\t79.00\t78.00",
  ].join("\n");

  const res = scanClinicalAndMatrixTables(txt);
  const balHits = res.findings.filter((f) => f.id.startsWith("clin-bal-acc-"));
  assert.equal(balHits.length, 2);
  assert.ok(balHits.some((f) => f.excerpt.includes("nr-aromatase")));
  assert.ok(balHits.some((f) => f.excerpt.includes("Carcinogenicity")));
  assert.ok(!balHits.some((f) => f.excerpt.includes("DILI")));
});

test("scanRegressionSignConflicts catches opposite-sign (B, t/z) pairs in multi-tier regression tables", () => {
  const txt = [
    "Table 4. Association of precautionary measures with mental health outcomes",
    "Precautionary measures\tFirst survey\t\tSecond survey\t",
    "\tStress\t\tDepression\t",
    "\tB\tt\tB\tT",
    "Wearing a face mask\t\t\t\t",
    "Always\t-0.12\t-1.45\t1.05*\t−3.25**",
    "Most of the time\t0.08\t0.92\t0.85*\t−2.58*",
    "Occasionally\t0.02\t-0.15\t-0.04\t-0.31",
  ].join("\n");

  const hits = scanRegressionSignConflicts(parseTablesFromText(txt));
  assert.equal(hits.length, 2);
  assert.ok(hits.every((h) => h.detector === "regression_table" && h.severity === "CRITICAL"));
  assert.ok(hits.some((h) => h.excerpt.includes("Always") && h.excerpt.includes("Depression")));
  assert.ok(hits.some((h) => h.excerpt.includes("Most of the time")));
});

test("scanMeanDiffCiPContradictions flags mean-difference 95% CI straddling 0 with p <= 0.045", () => {
  const txt = [
    "Table 3. Metabolic outcomes at 78 weeks",
    "Variables\tAnalysis\tIntervention\tPlacebo\tp value\tOverall Effect Size (95 %CI)",
    "FBG (mg/dl)\tITT\t101.8 ± 11.9\t106.9 ± 26.9\t0.04\t−5.0 (−12.6, 2.4)",
    "25(OH) D (nmol/l)\tITT\t56.6 ± 12.6\t49.1 ± 12.1\t0.002\t7.5 (−6.0, 20.9)",
    "Calcium (mg/dL)\tITT\t9.3 ± 0.7\t9.3 ± 0.7\t0.98\t−0.002 (−0.3, 0.3)",
    "Borderline\tITT\t10.0 ± 1.0\t12.0 ± 1.0\t0.04\t−2.0 (−4.1, 0.1)",
  ].join("\n");

  const hits = scanMeanDiffCiPContradictions(parseTablesFromText(txt));
  assert.equal(hits.length, 2);
  assert.ok(hits.some((h) => h.excerpt.includes("FBG")));
  assert.ok(hits.some((h) => h.excerpt.includes("25(OH) D")));
  assert.ok(!hits.some((h) => h.excerpt.includes("Calcium")));
  assert.ok(!hits.some((h) => h.excerpt.includes("Borderline")));

  const ratioTbl = [
    "Table 2. Adjusted odds ratios",
    "Exposure\tAdjusted OR (95% CI)\tp value",
    "Smoking\t1.05 (−0.10, 2.20)\t0.01",
  ].join("\n");
  assert.equal(scanMeanDiffCiPContradictions(parseTablesFromText(ratioTbl)).length, 0);
});

test("Excel Descriptive Statistics and ToolPak t-Test summary blocks do not trigger shifted_column FPs", () => {
  const csv = [
    "MetricA,WT,MetricB,KO",
    "Mean,37310000,Mean,41426666",
    "Standard Error,1827794,Standard Error,3336416",
    "Median,36060000,Median,41670000",
    "Standard Deviation,3165833,Standard Deviation,5778843",
    "Sample Variance,10022500000000,Sample Variance,33395033333333",
    "Skewness,1.4997,Skewness,-0.1891",
    "Range,5950000,Range,11550000",
    "Minimum,34960000,Minimum,35530000",
    "Maximum,40910000,Maximum,47080000",
    "Sum,111930000,Sum,124280000",
    "Count,3,Count,3",
    "Confidence Level(95.0%),7864365,Confidence Level(95.0%),14355443",
  ].join("\n");

  const rep = analyzeCsvText(csv, "toolpak_stats.csv");
  assert.equal(
    rep.anomalies.filter((a) => a.kind === "shifted_column" || a.kind === "cloned_column").length,
    0,
  );
});

test("Geometric/log-spaced histogram bin axes are excluded from cloned_column while duplicated counts still fire", () => {
  const rows = ["Bin_A,Counts_A,Bin_B,Counts_B"];
  const counts = [12, 28, 45, 73, 112, 94, 61, 43, 27, 15, 9, 4];
  for (let i = 0; i < counts.length; i++) {
    const bin = (1.0 * 1.149757 ** i).toFixed(6);
    rows.push(`${bin},${counts[i]},${bin},${counts[i]}`);
  }
  const rep = analyzeCsvText(rows.join("\n"), "log_hist.csv");
  const clones = rep.anomalies.filter((a) => a.kind === "cloned_column");
  assert.equal(clones.length, 1);
  assert.ok(clones[0].location.includes("B:B") && clones[0].location.includes("D:D"));
});

test("Bare strictly-monotonic time axes are excluded from cloned_column while non-monotonic data still fire", () => {
  const csv = [
    "time,WT_glucose,time,KO_glucose",
    "0,102.4,0,102.4",
    "15,214.8,15,214.8",
    "30,198.2,30,198.2",
    "60,165.1,60,165.1",
    "90,132.7,90,132.7",
    "120,108.9,120,108.9",
  ].join("\n");

  const rep = analyzeCsvText(csv, "gtt_time.csv");
  const clones = rep.anomalies.filter((a) => a.kind === "cloned_column");
  assert.equal(clones.length, 1);
  assert.ok(clones[0].location.includes("B:B") && clones[0].location.includes("D:D"));
});

test("analyzeXlsxBuffer parses legacy BIFF8 .xls workbooks without external dependencies", async () => {
  const baseSeries = [
    1.12, 1.48, 0.91, 1.77, 1.05, 1.94, 0.83, 1.62, 1.29, 2.04, 0.96, 1.55,
  ];
  const rows = [["Sample", "Band_A", "Band_B"]];
  for (let i = 0; i < baseSeries.length; i++) {
    rows.push([`S${i + 1}`, baseSeries[i], Number((baseSeries[i] * 1.37 + 0.15).toFixed(8))]);
  }
  const xlsAb = buildMinimalBiff8Xls([
    { name: "Figure 6", visCode: 0, rows },
    { name: "SecretRaw", visCode: 1, rows: [["X", "Y"], [1, 2]] },
  ]);

  const rep = await analyzeXlsxBuffer(xlsAb, "legacy_biff8.xls");
  assert.equal(rep.format, "xls");
  assert.equal(rep.summary.sheetCount, 2);
  assert.equal(rep.summary.hiddenSheetCount, 1);
  assert.ok(rep.anomalies.some((a) => a.kind === "hidden_sheet" && a.sheet === "SecretRaw"));
  assert.ok(
    rep.anomalies.some(
      (a) => a.kind === "shifted_column" && a.sheet === "Figure 6",
    ),
    "Expected affine-scaled noisy column pair to be detected inside BIFF8 .xls",
  );
});
