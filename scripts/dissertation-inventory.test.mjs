import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { require as tsReq } from "./load-engine.mjs";

const { unpackPdfFile, unpackDissertationPdf, decodeTexMathaGlyphs } = tsReq(
  "../src/lib/forensics/pdf-extract.ts",
);
const {
  buildSourceInventory,
  indexDissertationStatements,
  scanReproducibilitySeeds,
  validateInventoryCoverage,
  findUncitedExhibitRefs,
  buildInventoryPlanStub,
  segmentDissertationChapters,
  auditDissertationByChapter,
} = tsReq("../src/lib/forensics/dissertation-inventory.ts");
const { runDeterministicAudit } = tsReq("../src/lib/forensics/audit.ts");

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CLI_PATH = path.join(ROOT_DIR, "bin", "dissertation.mjs");

function escapePdfString(text) {
  return text.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}

function buildSyntheticPdf(pageSpecs) {
  const objects = [];
  const totalPages = pageSpecs.length;
  const pageObjNums = [];
  const contentObjNums = [];

  const nextObjStart = 3;
  for (let i = 0; i < totalPages; i++) {
    pageObjNums.push(nextObjStart + i * 2);
    contentObjNums.push(nextObjStart + i * 2 + 1);
  }
  const fontRegularObj = nextObjStart + totalPages * 2;
  const fontBoldObj = fontRegularObj + 1;
  const fontSymbolObj = fontBoldObj + 1;
  const fontDingbatsObj = fontSymbolObj + 1;
  const imageObj = fontDingbatsObj + 1;

  objects.push("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");
  objects.push(
    `2 0 obj\n<< /Type /Pages /Kids [${pageObjNums.map((n) => `${n} 0 R`).join(" ")}] /Count ${totalPages} >>\nendobj\n`,
  );

  for (let i = 0; i < totalPages; i++) {
    const spec = pageSpecs[i];
    const parts = [];
    let y = 740;
    for (const ln of spec.lines ?? []) {
      const font = ln.dingbats ? "/F4" : ln.symbol ? "/F3" : ln.bold ? "/F2" : "/F1";
      const size = ln.fontSize ?? 11;
      const lineY = ln.y ?? y;
      if (Array.isArray(ln.cols) && ln.cols.length > 0) {
        let x = 72;
        for (const col of ln.cols) {
          parts.push(`BT ${font} ${size} Tf ${x} ${lineY} Td (${escapePdfString(col)}) Tj ET`);
          x += 130;
        }
      } else {
        const x = ln.x ?? 72;
        const encoded = ln.rawText ?? escapePdfString(ln.text);
        parts.push(`BT ${font} ${size} Tf ${x} ${lineY} Td (${encoded}) Tj ET`);
      }
      if (ln.y === undefined) y -= 18;
    }

    if (spec.dingbatsMarkers && spec.dingbatsMarkers > 0) {
      for (let k = 0; k < spec.dingbatsMarkers; k++) {
        const px = 90 + (k % 15) * 18;
        const py = 320 + Math.floor(k / 15) * 20;
        parts.push(`BT /F4 8 Tf ${px} ${py} Td (l) Tj ET`);
      }
    }

    if (spec.vectorSegments && spec.vectorSegments > 0) {
      parts.push("q 1 w 72 300 m");
      for (let k = 1; k <= spec.vectorSegments; k++) {
        const px = 72 + (k % 200) * 2;
        const py = 300 + ((k * 7) % 140);
        parts.push(`${px} ${py} l`);
      }
      parts.push("S Q");
    }

    const rasterDim = spec.rasterRect ?? (spec.largeRaster ? [320, 240] : null);
    if (rasterDim) {
      parts.push(`q ${rasterDim[0]} 0 0 ${rasterDim[1]} 120 260 cm /Im1 Do Q`);
    }

    const stream = `${parts.join("\n")}\n`;
    const xObjectRes = rasterDim ? ` /XObject << /Im1 ${imageObj} 0 R >>` : "";
    objects.push(
      `${pageObjNums[i]} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ${fontRegularObj} 0 R /F2 ${fontBoldObj} 0 R /F3 ${fontSymbolObj} 0 R /F4 ${fontDingbatsObj} 0 R >>${xObjectRes} >> /Contents ${contentObjNums[i]} 0 R >>\nendobj\n`,
    );
    objects.push(
      `${contentObjNums[i]} 0 obj\n<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}endstream\nendobj\n`,
    );
  }

  objects.push(
    `${fontRegularObj} 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n`,
  );
  objects.push(
    `${fontBoldObj} 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n`,
  );
  objects.push(
    `${fontSymbolObj} 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Symbol >>\nendobj\n`,
  );
  objects.push(
    `${fontDingbatsObj} 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /ZapfDingbats >>\nendobj\n`,
  );
  const rawPixelBytes = Buffer.from([200, 100, 50, 200, 100, 50, 200, 100, 50, 200, 100, 50]);
  const imgHeader = `${imageObj} 0 obj\n<< /Type /XObject /Subtype /Image /Width 2 /Height 2 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Length ${rawPixelBytes.length} >>\nstream\n`;
  const imgFooter = "\nendstream\nendobj\n";

  const chunks = [Buffer.from("%PDF-1.4\n", "utf8")];
  const offsets = [0];
  let bytePos = chunks[0].length;

  for (const obj of objects) {
    offsets.push(bytePos);
    const b = Buffer.from(obj, "utf8");
    chunks.push(b);
    bytePos += b.length;
  }

  offsets.push(bytePos);
  const imgBuf = Buffer.concat([
    Buffer.from(imgHeader, "utf8"),
    rawPixelBytes,
    Buffer.from(imgFooter, "utf8"),
  ]);
  chunks.push(imgBuf);
  bytePos += imgBuf.length;

  const totalObjects = objects.length + 1;
  const xrefOffset = bytePos;
  let xref = `xref\n0 ${totalObjects + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= totalObjects; i++) {
    xref += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  }
  xref += `trailer\n<< /Size ${totalObjects + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  chunks.push(Buffer.from(xref, "utf8"));

  return Buffer.concat(chunks);
}

test("TOC/List-of-Figures/List-of-Tables suppression and running-prose anti-FP filtering vs real dotted captions", () => {
  const pages = [
    {
      pageNumber: 3,
      text: [
        "TABLE OF CONTENTS",
        "Chapter 1: Introduction .................... 10",
        "Chapter 3: Method .......................... 65",
        "Chapter 4: Results ......................... 95",
      ].join("\n"),
    },
    {
      pageNumber: 5,
      text: [
        "LIST OF TABLES",
        "Table 3.1 Simulation Settings ............... 77",
        "Table 3.2 Descriptive Statistics ............ 82",
        "Table A.1 Supplementary Factor Loadings ..... 180",
      ].join("\n"),
    },
    {
      pageNumber: 6,
      text: [
        "LIST OF FIGURES",
        "Figure 2.1 Process Map ...................... 35",
        "Figure 4.12 PNIE Bias by Sample Size ........ 104",
      ].join("\n"),
    },
    {
      pageNumber: 10,
      text: [
        "Chapter 1: Introduction",
        "Figure 4.12 shows how PNIE bias varies across cutoff scores.",
        "Table 3.2 summarizes means and standard deviations of the cohort.",
        "Figure 4.",
        "12a), plotted later, demonstrates convergence.",
      ].join("\n"),
      lines: [
        { text: "Chapter 1: Introduction", bold: true },
        { text: "Figure 4.12 shows how PNIE bias varies across cutoff scores.", bold: false },
        { text: "Table 3.2 summarizes means and standard deviations of the cohort.", bold: false },
        { text: "Figure 4.", bold: false },
        { text: "12a), plotted later, demonstrates convergence.", bold: false },
      ],
    },
    {
      pageNumber: 35,
      text: "Figure 2.1. Process map demonstrating inferential framework selection.",
      lines: [
        { text: "Figure 2.1. Process map demonstrating inferential framework selection.", bold: true },
      ],
      drawingOpCount: 12,
      hasLargeRasterImage: false,
    },
    {
      pageNumber: 77,
      text: "Table 3.1. Simulation Settings\nCondition\tClusters\tReplications\nC1\t20\t1000",
      lines: [
        { text: "Table 3.1. Simulation Settings", bold: true },
        { text: "Condition\tClusters\tReplications", bold: false },
        { text: "C1\t20\t1000", bold: false },
      ],
    },
    {
      pageNumber: 82,
      text: [
        "Table 3.2. Descriptive Statistics and Correlation Matrix (N = 296)",
        "Variable\tMean\tSD\t1\t2",
        "X1\t4.12\t0.85\t1.00\t0.42",
        "X2\t3.78\t0.91\t0.42\t1.00",
      ].join("\n"),
      lines: [
        { text: "Table 3.2. Descriptive Statistics and Correlation Matrix (N = 296)", bold: true },
        { text: "Variable\tMean\tSD\t1\t2", bold: false },
      ],
    },
    {
      pageNumber: 104,
      text: "Figure 4.12: PNIE Bias by Sample Size and Effect Sizes of a and b",
      lines: [
        { text: "Figure 4.12: PNIE Bias by Sample Size and Effect Sizes of a and b", bold: true },
      ],
      drawingOpCount: 420,
      hasLargeRasterImage: false,
    },
    {
      pageNumber: 115,
      text: "Figure 4.17: PNIE Type I Error Rate by Sample Size",
      lines: [
        { text: "Figure 4.17: PNIE Type I Error Rate by Sample Size", bold: true },
      ],
      drawingOpCount: 4,
      rasterImageCount: 1,
      hasLargeRasterImage: true,
    },
    {
      pageNumber: 180,
      text: "Appendix A: Supplementary Tables\nTable A.1: Supplementary Factor Loadings and Standard Deviations\nItem\tLoading\tSD\nI1\t0.81\t0.64",
      lines: [
        { text: "Appendix A: Supplementary Tables", bold: true },
        { text: "Table A.1: Supplementary Factor Loadings and Standard Deviations", bold: true },
      ],
    },
  ];

  const inv = buildSourceInventory(pages, { filename: "chen-koziol-synthetic.pdf" });
  const byLabel = new Map(inv.items.map((i) => [i.label, i]));

  assert.equal(inv.items.length, 6);
  assert.equal(byLabel.get("Figure 2.1")?.page, 35);
  assert.equal(byLabel.get("Figure 2.1")?.mode, "none");
  assert.equal(byLabel.get("Table 3.1")?.page, 77);
  assert.equal(byLabel.get("Table 3.1")?.moments, false);
  assert.equal(byLabel.get("Table 3.2")?.page, 82);
  assert.equal(byLabel.get("Table 3.2")?.moments, true);
  assert.equal(byLabel.get("Figure 4.12")?.page, 104);
  assert.equal(byLabel.get("Figure 4.12")?.mode, "vector");
  assert.equal(byLabel.get("Figure 4.17")?.page, 115);
  assert.equal(byLabel.get("Figure 4.17")?.mode, "raster");
  assert.equal(byLabel.get("Table A.1")?.page, 180);
  assert.equal(byLabel.get("Table A.1")?.moments, true);
  assert.equal(inv.summary.momentTables, 2);
  assert.equal(inv.summary.vectorFigures, 1);
  assert.equal(inv.summary.rasterFigures, 1);
  assert.equal(inv.summary.noneFigures, 1);

  const phantomErrors = findUncitedExhibitRefs(
    "We checked Table 3.2, Figure 4.12, and Figure 9.9 in the appendix.",
    inv,
  );
  assert.equal(phantomErrors.length, 1);
  assert.match(phantomErrors[0], /Figure 9\.9/);
});

test("Formal statement, hypothesis, research question, and PRNG seed indexing", () => {
  const pages = [
    {
      pageNumber: 2,
      text: [
        "TABLE OF CONTENTS",
        "Theorem 3.1 Asymptotic Bias .................... 45",
      ].join("\n"),
    },
    {
      pageNumber: 12,
      text: [
        "Chapter 1: Foundations",
        "Research Question 1: Does weighting reduce bias under informative sampling?",
        "RQ2: How sensitive is coverage to cluster size?",
        "Hypothesis 1: Weighted estimators achieve nominal 95% coverage.",
        "H2: Unweighted multilevel estimates exhibit upward bias under informative selection.",
        "Definition 1.1. Informative cluster sampling occurs when selection depends on random effects.",
      ].join("\n"),
    },
    {
      pageNumber: 45,
      text: [
        "Chapter 3: Theory",
        "Theorem 3.1. Under regularity conditions, the pseudo-ML estimator is consistent.",
        "Lemma 4.2. The sandwich variance converges in probability to the asymptotic covariance.",
        "Conjecture 5.1. Bootstrap intervals outperform Taylor linearization when G < 20.",
        "Assumption 2.1. Sequential ignorability holds conditional on observed covariates X.",
        "Open Question 5.2: What is the minimal cluster count for finite-sample debiasing?",
      ].join("\n"),
    },
    {
      pageNumber: 88,
      text: [
        "Chapter 3: Theory",
        "Theorem 3.1. Proof continuation for weighted pseudo-likelihood.",
      ].join("\n"),
    },
    {
      pageNumber: 195,
      text: [
        "Appendix A: Simulation Code",
        "set.seed(1313)",
        "rng = np.random.default_rng(2024)",
        "MONTECARLO: SEED = 98765;",
        "call streaminit(54321);",
        "set seed 31415",
      ].join("\n"),
    },
  ];

  const statements = indexDissertationStatements(pages);
  const stmtMap = new Map(statements.map((s) => [s.label, s]));

  assert.ok(stmtMap.has("Research Question 1"));
  assert.ok(stmtMap.has("Research Question 2"));
  assert.ok(stmtMap.has("Hypothesis 1"));
  assert.ok(stmtMap.has("Hypothesis 2"));
  assert.ok(stmtMap.has("Definition 1.1"));
  assert.ok(stmtMap.has("Theorem 3.1"));
  assert.deepEqual(stmtMap.get("Theorem 3.1")?.pages, [45, 88]);
  assert.equal(stmtMap.get("Theorem 3.1")?.page, 45);
  assert.ok(stmtMap.has("Lemma 4.2"));
  assert.ok(stmtMap.has("Conjecture 5.1"));
  assert.ok(stmtMap.has("Assumption 2.1"));
  assert.ok(stmtMap.has("Open Question 5.2"));

  const seeds = scanReproducibilitySeeds(pages);
  assert.equal(seeds.length, 5);
  assert.deepEqual(
    seeds.map((s) => [s.language, s.seedValue, s.page]),
    [
      ["R", "1313", 195],
      ["Python", "2024", 195],
      ["Mplus", "98765", 195],
      ["SAS", "54321", 195],
      ["Stata", "31415", 195],
    ],
  );
});

test("Completeness gate validateInventoryCoverage enforces full exhibit, moments, identity, and exclusion accounting", () => {
  const pages = [
    {
      pageNumber: 20,
      text: "Table 1.1: Study Factors and Levels\nFactor\tLevels\nClusters\t20, 40",
      lines: [{ text: "Table 1.1: Study Factors and Levels", bold: true }],
    },
    {
      pageNumber: 82,
      text: "Table 3.2: Correlation Matrix and Descriptive Statistics\nVar\tMean\tSD\t1\t2\nA\t3.2\t0.8\t1.00\t0.45",
      lines: [{ text: "Table 3.2: Correlation Matrix and Descriptive Statistics", bold: true }],
    },
    {
      pageNumber: 104,
      text: "Figure 4.12: PNIE Bias by Sample Size",
      lines: [{ text: "Figure 4.12: PNIE Bias by Sample Size", bold: true }],
      drawingOpCount: 300,
    },
  ];
  const inv = buildSourceInventory(pages, { filename: "gate-test.pdf" });

  const validPlan = {
    sourceSha256: inv.sourceSha256,
    items: {
      "Table 1.1": {
        use: "read",
        identityChecks: "none",
        identityReason: "Experimental design factor-level matrix with no derived numeric identities.",
      },
      "Table 3.2": {
        use: "read",
        identityChecks: [
          { identity: "Correlation matrix is symmetric and positive semidefinite", holds: true },
          {
            identity: "Reported indirect effect equals product of paths a*b",
            holds: false,
            disagreementId: "DIS-01",
          },
        ],
        sufficientStatistics: {
          found: true,
          sufficient: true,
          why: "Printed 2x2 correlation matrix, means, SDs, and N=296 fully reconstruct OLS/SEM fit.",
        },
      },
      "Figure 4.12": {
        use: "excluded",
        reason: "Visual box-plot summary whose exact underlying values are tabulated in Table 4.8.",
        usesConsidered: {
          consistency: {
            useful: false,
            why: "All plotted medians match Table 4.8 directly without independent checkable ratios.",
          },
          reconstruction: {
            useful: false,
            why: "Aggregated simulation boxplots cannot reconstruct individual replication draws.",
          },
          evidence: {
            useful: false,
            why: "No disagreement in the report depends on visual whisker spacing in Figure 4.12.",
          },
        },
      },
    },
  };

  const passRes = validateInventoryCoverage(inv, validPlan);
  assert.equal(passRes.valid, true, passRes.errors.join("\n"));
  assert.equal(passRes.accountedExhibits, 3);
  assert.equal(passRes.readCount, 2);
  assert.equal(passRes.excludedCount, 1);

  const missingExhibitRes = validateInventoryCoverage(inv, {
    items: {
      "Table 1.1": validPlan.items["Table 1.1"],
      "Table 3.2": validPlan.items["Table 3.2"],
    },
  });
  assert.equal(missingExhibitRes.valid, false);
  assert.deepEqual(missingExhibitRes.missingLabels, ["Figure 4.12"]);

  const missingMomentsRes = validateInventoryCoverage(inv, {
    items: {
      ...validPlan.items,
      "Table 3.2": {
        use: "read",
        identityChecks: [{ identity: "Matrix PSD check", holds: true }],
      },
    },
  });
  assert.equal(missingMomentsRes.valid, false);
  assert.ok(missingMomentsRes.errors.some((e) => e.includes("sufficientStatistics")));

  const missingIdentityRes = validateInventoryCoverage(inv, {
    items: {
      ...validPlan.items,
      "Table 1.1": { use: "read" },
    },
  });
  assert.equal(missingIdentityRes.valid, false);
  assert.ok(missingIdentityRes.errors.some((e) => e.includes("identityChecks")));

  const badExclusionRes = validateInventoryCoverage(inv, {
    items: {
      ...validPlan.items,
      "Figure 4.12": {
        use: "excluded",
        reason: "Skipped figure because it is a chart.",
        usesConsidered: {
          consistency: { useful: true, why: "Could check axis calibration against Table 4.8 values." },
          reconstruction: { useful: false, why: "Cannot reconstruct raw draws from summary whiskers." },
          evidence: { useful: false, why: "Does not bear on any recorded disagreement." },
        },
      },
    },
  });
  assert.equal(badExclusionRes.valid, false);
  assert.ok(badExclusionRes.errors.some((e) => e.includes("declinedByPerson")));

  const yamlStub = buildInventoryPlanStub(inv, "yaml");
  assert.match(yamlStub, /"Table 3\.2"/);
  assert.match(yamlStub, /sufficientStatistics/);
  const jsonStub = JSON.parse(buildInventoryPlanStub(inv, "json"));
  assert.equal(jsonStub.sourceSha256, inv.sourceSha256);
  assert.deepEqual(Object.keys(jsonStub.items).toSorted(), ["Figure 4.12", "Table 1.1", "Table 3.2"]);
});

test("320-page 400,000+ char multi-chapter dissertation audit prevents cross-chapter N drift FPs and catches Page 285 error", async () => {
  const fillerSentence =
    "Methodological exposition discussing multilevel estimation properties, asymptotic efficiency, weighting adjustments, and finite-sample diagnostics across nested educational designs without numeric anomalies. ";
  const fillerBlock = fillerSentence.repeat(7);

  const pages = [];
  pages.push({
    pageNumber: 1,
    text: "DISSERTATION TITLE\nMultilevel and Mediated Designs Across Three Cohorts\n2026",
  });
  pages.push({
    pageNumber: 2,
    text: [
      "TABLE OF CONTENTS",
      "Chapter 1: Study 1 Undergraduate Cohort .......... 11",
      "Chapter 2: Theoretical Framework ................. 71",
      "Chapter 3: Simulation Method ..................... 141",
      "Chapter 4: Study 2 District Cohort ............... 201",
      "Chapter 5: Study 3 Clinical Replication .......... 261",
      "References ....................................... 301",
      "Appendix A: Simulation Code ...................... 313",
    ].join("\n"),
  });
  for (let p = 3; p <= 10; p++) {
    pages.push({ pageNumber: p, text: `Front matter acknowledgments page ${p}.` });
  }

  for (let p = 11; p <= 70; p++) {
    const header = p === 11 ? "Chapter 1: Study 1 Undergraduate Cohort\n" : "Chapter 1: Study 1 Undergraduate Cohort\n";
    const body =
      p === 15
        ? "In this single-wave study, a total of 296 participants (N = 296) completed the assessment. Comparison of groups yielded t(294) = 2.41, p = .017.\n"
        : `${fillerBlock}\n`;
    pages.push({
      pageNumber: p,
      text: `${header}${body}`,
      lines: [
        { text: "Chapter 1: Study 1 Undergraduate Cohort", bold: p === 11 },
        { text: body.trim(), bold: false },
      ],
    });
  }

  for (let p = 71; p <= 140; p++) {
    const body =
      p === 90
        ? "Theorem 2.1. Consistency of the weighted pseudo-maximum likelihood estimator.\n" + fillerBlock
        : fillerBlock;
    pages.push({
      pageNumber: p,
      text: `${p === 71 ? "Chapter 2: Theoretical Framework\n" : ""}${body}`,
    });
  }

  for (let p = 141; p <= 200; p++) {
    const body =
      p === 155
        ? "Table 3.2: Correlation Matrix and Descriptive Statistics\nMean\tSD\n4.10\t0.92\nset.seed(1313)\n" + fillerBlock
        : fillerBlock;
    pages.push({
      pageNumber: p,
      text: `${p === 141 ? "Chapter 3: Simulation Method\n" : ""}${body}`,
    });
  }

  for (let p = 201; p <= 260; p++) {
    const body =
      p === 220
        ? "In this independent district sample, a total of 512 students (N = 512) were evaluated. The primary contrast showed t(510) = 2.85, p = .005.\n" + fillerBlock
        : fillerBlock;
    pages.push({
      pageNumber: p,
      text: `${p === 201 ? "Chapter 4: Study 2 District Cohort\n" : ""}${body}`,
    });
  }

  for (let p = 261; p <= 300; p++) {
    const body =
      p === 285
        ? "In this third cohort, a total of 180 patients (N = 180) were evaluated. Primary outcome test reported t(178) = 4.12, p = .420 and secondary probability p = 1.45.\n" +
          fillerBlock
        : fillerBlock;
    pages.push({
      pageNumber: p,
      text: `${p === 261 ? "Chapter 5: Study 3 Clinical Replication\n" : ""}${body}`,
    });
  }

  for (let p = 301; p <= 312; p++) {
    pages.push({
      pageNumber: p,
      text: `${p === 301 ? "References\n" : ""}Author, A. (2020). Reference entry on page ${p}. Journal of Methods, 12, 100-120.`,
    });
  }

  for (let p = 313; p <= 320; p++) {
    const body =
      p === 315
        ? "Appendix A: Simulation Code\nTable A.1: Auxiliary Parameter Grid\nset.seed(202604)\n" + fillerBlock
        : fillerBlock;
    pages.push({
      pageNumber: p,
      text: body,
    });
  }

  const totalChars = pages.reduce((acc, p) => acc + p.text.length, 0);
  assert.ok(totalChars > 400000, `Expected > 400,000 chars, got ${totalChars}`);

  const fullText = pages.map((p) => p.text).join("\n\n");
  const page285Offset = fullText.indexOf("t(178) = 4.12");
  assert.ok(page285Offset > 350000, `Expected Page 285 offset > 350k, got ${page285Offset}`);

  const truncatedFlatReport = await runDeterministicAudit(
    "Truncated flat excerpt",
    fullText.slice(0, 180000),
  );
  assert.equal(
    truncatedFlatReport.statChecks.some((s) => s.rawMatch.includes("4.12")),
    false,
    "Old 180k-char flat truncation misses the Page 285 discrepancy",
  );

  const chapterReport = await auditDissertationByChapter(pages, {
    filename: "three-study-dissertation.pdf",
  });

  assert.equal(chapterReport.pageCount, 320);
  assert.ok(chapterReport.totals.scannedCharCount > 350000);
  assert.equal(chapterReport.inventory.summary.seeded, true);
  assert.equal(chapterReport.inventory.summary.seedCount, 2);

  const ch1 = chapterReport.chapters.find((c) => c.chapter.id === "chapter-1");
  const ch4 = chapterReport.chapters.find((c) => c.chapter.id === "chapter-4");
  const ch5 = chapterReport.chapters.find((c) => c.chapter.id === "chapter-5");
  const refs = chapterReport.chapters.find((c) => c.chapter.id === "references");

  assert.ok(ch1 && ch4 && ch5 && refs);
  assert.equal(refs.skipped, true);
  assert.equal(
    ch1.findings.logicChecks.filter((f) => f.detector === "sample_size_drift").length,
    0,
    "Chapter 1 (N=296) has zero sample_size_drift FPs",
  );
  assert.equal(
    ch4.findings.logicChecks.filter((f) => f.detector === "sample_size_drift").length,
    0,
    "Chapter 4 (N=512) has zero sample_size_drift FPs",
  );

  assert.ok(ch5.findings.statChecks.length >= 1, "Chapter 5 catches planted statcheck error");
  assert.ok(
    ch5.findings.logicChecks.some((f) => f.detector === "impossible_metric_bound"),
    "Chapter 5 catches planted impossible p = 1.45",
  );
  const page285Hits = ch5.findingLocators.filter(
    (loc) => loc.chapterId === "chapter-5" && loc.page === 285,
  );
  assert.ok(
    page285Hits.length >= 2,
    `Expected exact chapter-5 page 285 locators, got ${JSON.stringify(ch5.findingLocators)}`,
  );

  const segments = segmentDissertationChapters(pages);
  assert.equal(segments.filter((s) => s.kind === "chapter").length, 5);
  assert.equal(segments.filter((s) => s.kind === "appendix").length, 1);
});

test("unpackDissertationPdf extracts 35-page PDF past old 30-page cap, classifies vector/raster modes, and runs via CLI", async () => {
  const specs = [];
  for (let p = 1; p <= 35; p++) {
    if (p === 1) {
      specs.push({
        lines: [
          { text: "LIST OF FIGURES", bold: true },
          { text: "Figure 2.1 Vector Plot ........................ 12", bold: false },
          { text: "Figure 3.1 Raster Heatmap ..................... 22", bold: false },
        ],
      });
    } else if (p === 2) {
      specs.push({
        lines: [
          { text: "Chapter 1: Introduction", bold: true },
          { text: "Figure 2.1 shows preliminary convergence across replications.", bold: false },
          { text: "A total of 120 participants (N = 120) were tested with t(118) = 2.05, p = .043.", bold: false },
        ],
      });
    } else if (p === 12) {
      specs.push({
        lines: [{ text: "Figure 2.1: Vector Bias Curves Across Sample Sizes", bold: true }],
        vectorSegments: 180,
      });
    } else if (p === 22) {
      specs.push({
        lines: [{ text: "Figure 3.1: Raster Heatmap of Residual Correlations", bold: true }],
        largeRaster: true,
      });
    } else if (p === 33) {
      specs.push({
        lines: [
          { text: "Chapter 2: Late Replication Results", bold: true },
          { text: "Table 2.1: Correlation Matrix and Means (N = 200)", bold: true },
          { cols: ["Variable", "Mean", "SD", "r12"], bold: false },
          { cols: ["ScoreA", "3.45", "0.78", "0.52"], bold: false },
        ],
      });
    } else if (p === 34) {
      specs.push({
        lines: [
          { text: "Table 2.2: Late Chapter Regression Summary", bold: true },
          { text: "A total of 200 subjects (N = 200) showed t(198) = 4.50, p = .610.", bold: false },
        ],
      });
    } else {
      specs.push({
        lines: [{ text: `Body discussion page ${p} describing estimation diagnostics.`, bold: false }],
      });
    }
  }

  const pdfBuf = buildSyntheticPdf(specs);
  const ab = pdfBuf.buffer.slice(pdfBuf.byteOffset, pdfBuf.byteOffset + pdfBuf.byteLength);

  const legacyUnpacked = await unpackPdfFile(ab, "thesis-35p.pdf");
  assert.equal(legacyUnpacked.pageCount, 35);
  assert.equal(legacyUnpacked.text.includes("Table 2.2"), false, "Legacy unpackPdfFile keeps 30-page default");

  const fullUnpacked = await unpackDissertationPdf(ab, "thesis-35p.pdf");
  assert.equal(fullUnpacked.pageCount, 35);
  assert.equal(fullUnpacked.extractedPageCount, 35);
  assert.equal(fullUnpacked.truncated, false);
  assert.equal(fullUnpacked.pagesMeta?.length, 35);
  assert.ok(fullUnpacked.text.includes("Table 2.2"));

  const page33Text = fullUnpacked.pagesMeta?.[32]?.text ?? "";
  assert.ok(page33Text.includes("Variable\tMean\tSD\tr12"), `Expected tab-separated columns, got: ${page33Text}`);

  const inv = buildSourceInventory(fullUnpacked, {
    sourceSha256: createHash("sha256").update(pdfBuf).digest("hex"),
  });
  const byLabel = new Map(inv.items.map((item) => [item.label, item]));
  assert.equal(byLabel.get("Figure 2.1")?.page, 12);
  assert.equal(byLabel.get("Figure 2.1")?.mode, "vector");
  assert.equal(byLabel.get("Figure 3.1")?.page, 22);
  assert.equal(byLabel.get("Figure 3.1")?.mode, "raster");
  assert.equal(byLabel.get("Table 2.1")?.page, 33);
  assert.equal(byLabel.get("Table 2.1")?.moments, true);
  assert.equal(byLabel.get("Table 2.2")?.page, 34);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "pubbug-diss-"));
  try {
    const pdfPath = path.join(tmpDir, "thesis-35p.pdf");
    const planPath = path.join(tmpDir, "plan.json");
    fs.writeFileSync(pdfPath, pdfBuf);

    const cliInvOut = execFileSync(process.execPath, [CLI_PATH, "inventory", pdfPath], {
      encoding: "utf8",
    });
    const cliInv = JSON.parse(cliInvOut);
    assert.equal(cliInv.pageCount, 35);
    assert.equal(cliInv.sourceSha256, createHash("sha256").update(pdfBuf).digest("hex"));
    assert.equal(cliInv.summary.totalExhibits, 4);

    const cliStubOut = execFileSync(
      process.execPath,
      [CLI_PATH, "inventory", pdfPath, "--stub", "--stub-format", "json"],
      { encoding: "utf8" },
    );
    const stubPlan = JSON.parse(cliStubOut);
    stubPlan.items["Table 2.1"].sufficientStatistics.why =
      "Printed means, SDs, and correlation reconstruct the bivariate regression directly.";
    fs.writeFileSync(planPath, JSON.stringify(stubPlan, null, 2));

    const cliAuditOut = execFileSync(
      process.execPath,
      [CLI_PATH, "audit", pdfPath, "--plan", planPath],
      { encoding: "utf8" },
    );
    const cliAudit = JSON.parse(cliAuditOut);
    assert.equal(cliAudit.coverageValidation.valid, true);
    const ch2 = cliAudit.chapters.find((c) => c.chapter.id === "chapter-2");
    assert.ok(ch2, "Expected chapter-2 in CLI audit report");
    assert.ok(
      ch2.findingLocators.some((loc) => loc.chapterId === "chapter-2" && loc.page === 34),
      `Expected Page 34 statcheck locator in chapter-2, got ${JSON.stringify(ch2.findingLocators)}`,
    );

    const incompletePlanPath = path.join(tmpDir, "incomplete-plan.json");
    fs.writeFileSync(
      incompletePlanPath,
      JSON.stringify({ sourceSha256: stubPlan.sourceSha256, items: {} }, null, 2),
    );
    let incompleteExit = 0;
    try {
      execFileSync(process.execPath, [CLI_PATH, "audit", pdfPath, "--plan", incompletePlanPath], {
        encoding: "utf8",
      });
    } catch (err) {
      incompleteExit = err.status;
    }
    assert.equal(incompleteExit, 2, "Incomplete coverage plan returns exit code 2");
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("Pure-TS SHA-256 fallback matches node:crypto SHA-256 on plain-text manuscripts", () => {
  const sample = "Chapter 1: Intro\nTable 1.1: Means and SDs\nMean = 3.14, SD = 0.50\n";
  const inv = buildSourceInventory(sample, { filename: "sample.md" });
  const expectedSha = createHash("sha256").update(sample, "utf8").digest("hex");
  assert.equal(inv.sourceSha256, expectedSha);
});

test("Fix 1 (Denys 2024 Sorbonne pattern): per-chapter minitoc opens real chapters, outline clusters and running headers do not split", () => {
  const pages = [
    {
      pageNumber: 1,
      text: "Sorbonne Universite PhD Thesis\nQuantum Key Distribution",
      lines: [
        { text: "Sorbonne Universite PhD Thesis", bold: true, fontSize: 16 },
        { text: "Quantum Key Distribution", bold: true, fontSize: 18 },
      ],
    },
    {
      pageNumber: 4,
      text: "CONTENTS\t4\nChapter 0 Preliminaries . . . . . . . . 31\nChapter 1 Asymptotic SKR . . . . . . . . 87",
      lines: [
        { text: "CONTENTS\t4", bold: false, fontSize: 10 },
        { text: "Chapter 0 Preliminaries . . . . . . . . 31", bold: false, fontSize: 10 },
        { text: "Chapter 1 Asymptotic SKR . . . . . . . . 87", bold: false, fontSize: 10 },
      ],
    },
    {
      pageNumber: 8,
      text: "Introduction overview.\nChapter 0: Preliminaries\nIn Chapter 0 we summarize the Hilbert-space conventions used throughout this thesis.",
      lines: [
        { text: "Introduction overview.", bold: false, fontSize: 10 },
        { text: "Chapter 0: Preliminaries", bold: true, fontSize: 10 },
        {
          text: "In Chapter 0 we summarize the Hilbert-space conventions used throughout this thesis.",
          bold: false,
          fontSize: 10,
        },
      ],
    },
    {
      pageNumber: 9,
      text: [
        "Chapter 1: Asymptotic Secret Key Rates",
        "We derive tight bounds for discrete-modulated CV-QKD.",
        "Chapter 2: Finite-Size Analysis",
        "We extend the analysis using entropy accumulation.",
        "Chapter 3: Experimental Calibration",
        "We compare theoretical rates with laboratory traces.",
      ].join("\n"),
      lines: [
        { text: "Chapter 1: Asymptotic Secret Key Rates", bold: true, fontSize: 10 },
        { text: "We derive tight bounds for discrete-modulated CV-QKD.", bold: false, fontSize: 10 },
        { text: "Chapter 2: Finite-Size Analysis", bold: true, fontSize: 10 },
        { text: "We extend the analysis using entropy accumulation.", bold: false, fontSize: 10 },
        { text: "Chapter 3: Experimental Calibration", bold: true, fontSize: 10 },
        { text: "We compare theoretical rates with laboratory traces.", bold: false, fontSize: 10 },
      ],
    },
    {
      pageNumber: 31,
      text: [
        "Chapter 0",
        "Preliminaries",
        "Contents",
        "0.1 Notation . . . . . . . . . . . . . . 32",
        "0.2 Gaussian States . . . . . . . . . . . 40",
        "0.3 Relative Entropy . . . . . . . . . . 55",
      ].join("\n"),
      lines: [
        { text: "Chapter 0", bold: true, fontSize: 20.66 },
        { text: "Preliminaries", bold: true, fontSize: 22 },
        { text: "Contents", bold: true, fontSize: 12 },
        { text: "0.1 Notation . . . . . . . . . . . . . . 32", bold: false, fontSize: 10 },
        { text: "0.2 Gaussian States . . . . . . . . . . . 40", bold: false, fontSize: 10 },
        { text: "0.3 Relative Entropy . . . . . . . . . . 55", bold: false, fontSize: 10 },
      ],
    },
    {
      pageNumber: 32,
      text: "32\tCHAPTER 0. PRELIMINARIES\nTheorem 0.1. Every finite-dimensional density operator has trace one.",
      lines: [
        { text: "32\tCHAPTER 0. PRELIMINARIES", bold: false, fontSize: 9 },
        {
          text: "Theorem 0.1. Every finite-dimensional density operator has trace one.",
          bold: true,
          fontSize: 10,
        },
      ],
    },
    {
      pageNumber: 87,
      text: [
        "Chapter 1",
        "Asymptotic Secret Key Rates",
        "Contents",
        "1.1 Semidefinite Relaxation . . . . . . . 88",
        "1.2 Dual Certificates . . . . . . . . . . 95",
        "1.3 Numerical Benchmarks . . . . . . . . 104",
      ].join("\n"),
      lines: [
        { text: "Chapter 1", bold: true, fontSize: 20.66 },
        { text: "Asymptotic Secret Key Rates", bold: true, fontSize: 22 },
        { text: "Contents", bold: true, fontSize: 12 },
        { text: "1.1 Semidefinite Relaxation . . . . . . . 88", bold: false, fontSize: 10 },
        { text: "1.2 Dual Certificates . . . . . . . . . . 95", bold: false, fontSize: 10 },
        { text: "1.3 Numerical Benchmarks . . . . . . . . 104", bold: false, fontSize: 10 },
      ],
    },
    {
      pageNumber: 88,
      text: "88\tCHAPTER 1. ASYMPTOTIC SECRET KEY RATES\nFigure 1.1: Asymptotic key rate versus channel loss.",
      lines: [
        { text: "88\tCHAPTER 1. ASYMPTOTIC SECRET KEY RATES", bold: false, fontSize: 9 },
        { text: "Figure 1.1: Asymptotic key rate versus channel loss.", bold: true, fontSize: 10 },
      ],
      drawingOpCount: 72,
    },
    {
      pageNumber: 115,
      text: [
        "Chapter 2",
        "Finite-Size Analysis",
        "2.1 Min-Entropy Bounds . . . . . . . . . 116",
        "2.2 Smoothing Parameters . . . . . . . . 122",
        "2.3 Security Proofs . . . . . . . . . . . 130",
      ].join("\n"),
      lines: [
        { text: "Chapter 2", bold: true, fontSize: 20 },
        { text: "Finite-Size Analysis", bold: true, fontSize: 22 },
        { text: "2.1 Min-Entropy Bounds . . . . . . . . . 116", bold: false, fontSize: 10 },
        { text: "2.2 Smoothing Parameters . . . . . . . . 122", bold: false, fontSize: 10 },
        { text: "2.3 Security Proofs . . . . . . . . . . . 130", bold: false, fontSize: 10 },
      ],
    },
    {
      pageNumber: 139,
      text: [
        "Chapter 3",
        "Experimental Calibration",
        "3.1 Detector Noise . . . . . . . . . . . 140",
        "3.2 Excess Noise Bounds . . . . . . . . . 150",
        "3.3 Conclusion . . . . . . . . . . . . . 162",
      ].join("\n"),
      lines: [
        { text: "Chapter 3", bold: true, fontSize: 20 },
        { text: "Experimental Calibration", bold: true, fontSize: 22 },
        { text: "3.1 Detector Noise . . . . . . . . . . . 140", bold: false, fontSize: 10 },
        { text: "3.2 Excess Noise Bounds . . . . . . . . . 150", bold: false, fontSize: 10 },
        { text: "3.3 Conclusion . . . . . . . . . . . . . 162", bold: false, fontSize: 10 },
      ],
    },
  ];

  const segments = segmentDissertationChapters(pages);
  assert.deepEqual(
    segments.map((s) => [s.id, s.startPage, s.endPage]),
    [
      ["front-matter", 1, 9],
      ["chapter-0", 31, 32],
      ["chapter-1", 87, 88],
      ["chapter-2", 115, 115],
      ["chapter-3", 139, 139],
    ],
  );
  const inv = buildSourceInventory(pages, { filename: "denys-2024.pdf" });
  const fig1 = inv.items.find((i) => i.label === "Figure 1.1");
  assert.equal(fig1?.chapterId, "chapter-1");
  assert.equal(fig1?.mode, "vector");
  assert.ok(inv.statements.some((s) => s.label === "Theorem 0.1" && s.chapterId === "chapter-0"));
});

test("Fix 2: numbered dissertation sections (Sorenson), Appendix D.1 table-row anti-FP (Kupzyk), and main-text vs front-matter", async () => {
  const sorensonPages = [
    {
      pageNumber: 1,
      text: "Stanford University Dissertation\nNeural Signatures of Decision Dynamics",
      lines: [{ text: "Stanford University Dissertation", bold: true, fontSize: 14 }],
    },
    {
      pageNumber: 5,
      text: "1. INTRODUCTION\nThis dissertation investigates cortical decision circuits.",
      lines: [
        { text: "1. INTRODUCTION", bold: true, fontSize: 13 },
        { text: "This dissertation investigates cortical decision circuits.", bold: false, fontSize: 11 },
      ],
    },
    {
      pageNumber: 22,
      text: "2. METHODS\nAppendix D.1 baseline\tresults/full/kenward-roger-summary.csv\tR\nAppendix D.1 baseline summary row.\nChapter 2.1 Overview of estimation.",
      lines: [
        { text: "2. METHODS", bold: true, fontSize: 13 },
        { text: "Appendix D.1 baseline\tresults/full/kenward-roger-summary.csv\tR", bold: false, fontSize: 10 },
        { text: "Appendix D.1 baseline summary row.", bold: true, fontSize: 10 },
        { text: "Chapter 2.1 Overview of estimation.", bold: true, fontSize: 10 },
      ],
    },
    {
      pageNumber: 45,
      text: "3. RESULTS\n3.1 Primary Outcomes\nFigure 3.1: Reaction time distributions.",
      lines: [
        { text: "3. RESULTS", bold: true, fontSize: 13 },
        { text: "3.1 Primary Outcomes", bold: true, fontSize: 11 },
        { text: "Figure 3.1: Reaction time distributions.", bold: true, fontSize: 11 },
      ],
    },
    {
      pageNumber: 80,
      text: "REFERENCES\nSmith, J. (2014). Decision theory. Nature, 500, 1-10.",
      lines: [
        { text: "REFERENCES", bold: true, fontSize: 13 },
        { text: "Smith, J. (2014). Decision theory. Nature, 500, 1-10.", bold: false, fontSize: 10 },
      ],
    },
  ];

  const sorensonSegs = segmentDissertationChapters(sorensonPages);
  assert.deepEqual(
    sorensonSegs.map((s) => [s.id, s.kind, s.startPage]),
    [
      ["front-matter", "front_matter", 1],
      ["section-1", "chapter", 5],
      ["section-2", "chapter", 22],
      ["section-3", "chapter", 45],
      ["references", "references", 80],
    ],
  );
  assert.equal(
    sorensonSegs.some((s) => s.kind === "appendix"),
    false,
    "Appendix D.1 table row and dotted subsection must not open a false appendix",
  );

  const singlePartPages = [
    {
      pageNumber: 1,
      text: "Replication of Multilevel Kenward-Roger Degrees of Freedom\nTable 1: Summary of Models\nA total of 120 subjects (N = 120) yielded t(118) = 4.20, p = .510.",
      lines: [
        { text: "Replication of Multilevel Kenward-Roger Degrees of Freedom", bold: true, fontSize: 14 },
        { text: "Table 1: Summary of Models", bold: true, fontSize: 11 },
        {
          text: "A total of 120 subjects (N = 120) yielded t(118) = 4.20, p = .510.",
          bold: false,
          fontSize: 11,
        },
      ],
    },
    {
      pageNumber: 12,
      text: "References\nKenward, M. G., & Roger, J. H. (1997). Biometrics, 53, 983-997.",
      lines: [
        { text: "References", bold: true, fontSize: 12 },
        { text: "Kenward, M. G., & Roger, J. H. (1997). Biometrics, 53, 983-997.", bold: false, fontSize: 10 },
      ],
    },
    {
      pageNumber: 14,
      text: "Appendix A: Auxiliary Code\nset.seed(42)",
      lines: [
        { text: "Appendix A: Auxiliary Code", bold: true, fontSize: 12 },
        { text: "set.seed(42)", bold: false, fontSize: 10 },
      ],
    },
  ];

  const singleReport = await auditDissertationByChapter(singlePartPages, {
    filename: "kupzyk-replication.pdf",
    auditFrontMatter: false,
  });
  assert.equal(singleReport.chapters[0]?.chapter.id, "main-text");
  assert.equal(singleReport.chapters[0]?.chapter.kind, "document");
  assert.equal(singleReport.chapters[0]?.skipped, false);
  assert.ok(
    singleReport.chapters[0]?.findings.statChecks.length >= 1,
    "auditFrontMatter: false must still audit main-text when only References/Appendix follow",
  );
  assert.equal(
    singleReport.inventory.items.find((i) => i.label === "Table 1")?.chapterId,
    "main-text",
  );
});

test("Fix 3: 1.5% narrow raster threshold, 40-op TikZ vector threshold, fontSize metadata, and TeX CMEX10 radical Y-bucketing", async () => {
  const pdfBuf = buildSyntheticPdf([
    {
      lines: [{ text: "Figure 1.1: Narrow Cropped Brain Slice Raster (5% area)", bold: true, fontSize: 11 }],
      rasterRect: [220, 110],
    },
    {
      lines: [{ text: "Figure 1.2: Text Diagram With Tiny 12x12 Icon (0.03% area)", bold: true, fontSize: 11 }],
      rasterRect: [12, 12],
    },
    {
      lines: [{ text: "Figure 2.5: Clean TikZ Vector Circuit (68 ops)", bold: true, fontSize: 11 }],
      vectorSegments: 68,
    },
    {
      lines: [
        { text: "Chapter 1", bold: true, fontSize: 20, y: 740 },
        { rawText: "\\326", symbol: true, fontSize: 11, x: 72, y: 708.6 },
        { text: "(0.49 x 0.36) = 0.420", bold: false, fontSize: 11, x: 82, y: 700 },
      ],
    },
  ]);

  const ab = pdfBuf.buffer.slice(pdfBuf.byteOffset, pdfBuf.byteOffset + pdfBuf.byteLength);
  const unpacked = await unpackDissertationPdf(ab, "geometry-checks.pdf");
  const inv = buildSourceInventory(unpacked);
  const byLabel = new Map(inv.items.map((i) => [i.label, i]));

  assert.equal(byLabel.get("Figure 1.1")?.mode, "raster");
  assert.equal(byLabel.get("Figure 1.2")?.mode, "none");
  assert.equal(byLabel.get("Figure 2.5")?.mode, "vector");

  const page4Meta = unpacked.pagesMeta?.[3];
  assert.ok(page4Meta);
  const chapterLine = page4Meta.lines.find((l) => l.text === "Chapter 1");
  assert.equal(chapterLine?.fontSize, 20);
  const radicalLine = page4Meta.lines.find((l) => l.text.includes("0.420"));
  assert.ok(
    radicalLine && radicalLine.text.includes("√"),
    `Expected raised CMEX10 radical to stay on baseline line, got lines: ${JSON.stringify(page4Meta.lines)}`,
  );
});

test("Fix 4: CLI recursively expands local LaTeX \\input, \\include, and \\subfile with containment and cycle guards", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "pubbug-tex-"));
  const outsideFile = path.join(os.tmpdir(), `pubbug-outside-${Date.now()}.tex`);
  try {
    fs.writeFileSync(outsideFile, "Table 9.9: Outside Secret Table\n", "utf8");
    fs.mkdirSync(path.join(tmpDir, "introduction"), { recursive: true });
    fs.mkdirSync(path.join(tmpDir, "papers"), { recursive: true });
    fs.mkdirSync(path.join(tmpDir, "appendices"), { recursive: true });

    const relEscape = path.relative(tmpDir, outsideFile).replace(/\\/g, "/");
    fs.writeFileSync(
      path.join(tmpDir, "main.tex"),
      [
        "\\documentclass{report}",
        "\\begin{document}",
        "% \\include{introduction/commented-out}",
        "\\include{introduction/intro}",
        "\\include{papers/paper1}",
        "\\subfile{appendices/appendixA}",
        `\\input{${relEscape}}`,
        "\\input{missing/does-not-exist}",
        "\\end{document}",
      ].join("\n"),
      "utf8",
    );
    fs.writeFileSync(
      path.join(tmpDir, "introduction", "commented-out.tex"),
      "Table 8.8: Commented Out Table\n",
      "utf8",
    );
    fs.writeFileSync(
      path.join(tmpDir, "introduction", "intro.tex"),
      [
        "\\chapter{Introduction}",
        "Research Question 1: Does recursive LaTeX loading index multi-file theses?",
        "\\input{introduction/cycle_a}",
      ].join("\n"),
      "utf8",
    );
    fs.writeFileSync(
      path.join(tmpDir, "introduction", "cycle_a.tex"),
      "Theorem 1.1. Consistency of the estimator.\n\\input{introduction/intro}\n",
      "utf8",
    );
    fs.writeFileSync(
      path.join(tmpDir, "papers", "paper1.tex"),
      [
        "Chapter 2: Empirical Evaluation",
        "\\textbf{Table 2.1: Descriptive Statistics and Correlation Matrix}",
        "Mean = 3.50, SD = 0.80, r = 0.45.",
      ].join("\n"),
      "utf8",
    );
    fs.writeFileSync(
      path.join(tmpDir, "appendices", "appendixA.tex"),
      [
        "Appendix A: Simulation Script",
        "\\textbf{Table A.1: Parameter Grid}",
        "set.seed(2020)",
      ].join("\n"),
      "utf8",
    );

    const out = execFileSync(
      process.execPath,
      [CLI_PATH, "inventory", path.join(tmpDir, "main.tex")],
      { encoding: "utf8" },
    );
    const inv = JSON.parse(out);
    const labels = inv.items.map((i) => i.label);
    assert.ok(labels.includes("Table 2.1"), `Expected Table 2.1 in ${JSON.stringify(labels)}`);
    assert.ok(labels.includes("Table A.1"), `Expected Table A.1 in ${JSON.stringify(labels)}`);
    assert.equal(labels.includes("Table 8.8"), false, "Commented-out \\include must be ignored");
    assert.equal(labels.includes("Table 9.9"), false, "Path traversal outside thesis root must be blocked");
    assert.ok(inv.statements.some((s) => s.label === "Theorem 1.1"));
    assert.ok(inv.statements.some((s) => s.label === "Research Question 1"));
    assert.ok(inv.seeds.some((s) => s.language === "R" && s.seedValue === "2020"));
    assert.ok(inv.pageCount >= 3, `Expected \\include form feeds to split pages, got ${inv.pageCount}`);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    fs.rmSync(outsideFile, { force: true });
  }
});

test("Round-2 Fix 1 (Sorenson exact headings): trailing period, no-dot bold ALL-CAPS, and unbolded ALL-CAPS dotted sections", async () => {
  const pages = [
    {
      pageNumber: 1,
      text: "Stanford PhD Dissertation\nAbstract",
      lines: [{ text: "Stanford PhD Dissertation", bold: true, fontSize: 10.8 }],
    },
    {
      pageNumber: 9,
      text: "1. INTRODUCTION.\nA total of 90 subjects (N = 90) showed t(88) = 4.40, p = .520.\n1. The model converged. Bias was small.",
      lines: [
        { text: "1. INTRODUCTION.", bold: true, fontSize: 10.8 },
        { text: "A total of 90 subjects (N = 90) showed t(88) = 4.40, p = .520.", bold: false, fontSize: 10.8 },
        { text: "1. The model converged. Bias was small.", bold: true, fontSize: 10.8 },
      ],
    },
    {
      pageNumber: 24,
      text: "24 METHODS\n2 METHODS\n2 methods were compared across trials.",
      lines: [
        { text: "24 METHODS", bold: true, fontSize: 10.8 },
        { text: "2 METHODS", bold: true, fontSize: 10.8 },
        { text: "2 methods were compared across trials.", bold: false, fontSize: 10.8 },
      ],
    },
    {
      pageNumber: 29,
      text: "3. ANALYSES\n3.1 Behavioral Analyses\nRegression diagnostics followed standard protocols.",
      lines: [
        { text: "3. ANALYSES", bold: false, fontSize: 10.8 },
        { text: "3.1 Behavioral Analyses", bold: true, fontSize: 10.8 },
        { text: "Regression diagnostics followed standard protocols.", bold: false, fontSize: 10.8 },
      ],
    },
    {
      pageNumber: 35,
      text: "4. RESULTS\nPrimary findings are tabulated below.",
      lines: [
        { text: "4. RESULTS", bold: true, fontSize: 10.8 },
        { text: "Primary findings are tabulated below.", bold: false, fontSize: 10.8 },
      ],
    },
    {
      pageNumber: 80,
      text: "REFERENCES\nDoe, J. (2014). Cortical choice. Neuron, 81, 1-12.",
      lines: [
        { text: "REFERENCES", bold: true, fontSize: 10.8 },
        { text: "Doe, J. (2014). Cortical choice. Neuron, 81, 1-12.", bold: false, fontSize: 10.8 },
      ],
    },
  ];

  const segs = segmentDissertationChapters(pages);
  assert.deepEqual(
    segs.map((s) => [s.id, s.title, s.startPage]),
    [
      ["front-matter", "Front Matter", 1],
      ["section-1", "1. INTRODUCTION", 9],
      ["section-2", "2. METHODS", 24],
      ["section-3", "3. ANALYSES", 29],
      ["section-4", "4. RESULTS", 35],
      ["references", "REFERENCES", 80],
    ],
  );

  const audit = await auditDissertationByChapter(pages, {
    filename: "sorenson-2015.pdf",
    auditFrontMatter: false,
  });
  const sec1 = audit.chapters.find((c) => c.chapter.id === "section-1");
  assert.ok(sec1 && !sec1.skipped);
  assert.ok(
    sec1.findings.statChecks.length >= 1,
    "Section 1 must be audited even when auditFrontMatter is false",
  );
});

test("Round-2 Fix 2 (Denys stale CONTENTS running header): skips real ToC continuation pages while keeping Introduction/Resume figures", () => {
  const pages = [
    {
      pageNumber: 3,
      text: "Contents\nIntroduction . . . . . . . . . 7\nChapter 0 Preliminaries . . . . 31",
      lines: [
        { text: "Contents", bold: true, fontSize: 18 },
        { text: "Introduction . . . . . . . . . 7", bold: false, fontSize: 10 },
        { text: "Chapter 0 Preliminaries . . . . 31", bold: false, fontSize: 10 },
      ],
    },
    {
      pageNumber: 4,
      text: "4\tCONTENTS\n1.1 Semidefinite Bounds . . . . . 88\n1.2 Dual Certificates . . . . . . 95\nFigure 1 Schematic . . . . . . . 11",
      lines: [
        { text: "4\tCONTENTS", bold: false, fontSize: 9 },
        { text: "1.1 Semidefinite Bounds . . . . . 88", bold: false, fontSize: 10 },
        { text: "1.2 Dual Certificates . . . . . . 95", bold: false, fontSize: 10 },
        { text: "Figure 1 Schematic . . . . . . . 11", bold: false, fontSize: 10 },
      ],
    },
    {
      pageNumber: 17,
      text: "CONTENTS\t17\nFigure 5: Prepare-and-measure CV-QKD protocol overview.\nBody text discussing modulation variance.",
      lines: [
        { text: "CONTENTS\t17", bold: false, fontSize: 9 },
        { text: "Figure 5: Prepare-and-measure CV-QKD protocol overview.", bold: true, fontSize: 10 },
        { text: "Body text discussing modulation variance.", bold: false, fontSize: 10 },
      ],
      drawingOpCount: 64,
    },
    {
      pageNumber: 25,
      text: "25\tCONTENTS\nFigure 12: Resume en francais architecture diagram.\nTexte explicatif en francais.",
      lines: [
        { text: "25\tCONTENTS", bold: false, fontSize: 9 },
        { text: "Figure 12: Resume en francais architecture diagram.", bold: true, fontSize: 10 },
        { text: "Texte explicatif en francais.", bold: false, fontSize: 10 },
      ],
      hasLargeRasterImage: true,
    },
  ];

  const inv = buildSourceInventory(pages, { filename: "denys-intro-figures.pdf" });
  const byLabel = new Map(inv.items.map((i) => [i.label, i]));
  assert.equal(byLabel.has("Figure 1"), false, "ToC continuation page 4 must remain skipped");
  assert.equal(byLabel.get("Figure 5")?.page, 17);
  assert.equal(byLabel.get("Figure 5")?.mode, "vector");
  assert.equal(byLabel.get("Figure 12")?.page, 25);
  assert.equal(byLabel.get("Figure 12")?.mode, "raster");
});

test("Round-2 Fix 3: raw LaTeX floats/statements extraction (balanced braces, mixed vector/raster) and prose statement anti-FP guard", () => {
  const texDoc = [
    "\\documentclass{report}",
    "\\newtheorem{theorem}{Theorem}",
    "\\newtheorem{definition}{Definition}",
    "\\newtheorem{proposition}{Proposition}",
    "% \\begin{figure}\\caption{Commented Out Plot}\\includegraphics{commented.pdf}\\end{figure}",
    "\\begin{document}",
    "\\chapter{Theory and Simulation}",
    "\\begin{definition}[One-Sided Step Function]",
    "Let $g(x)$ denote the one-sided normal step density.",
    "\\end{definition}",
    "\\begin{theorem}",
    "Under regular sampling, the likelihood ratio converges almost surely.",
    "\\end{theorem}",
    "\\begin{proposition}",
    "The posterior mode is unique for all positive bandwidths.",
    "\\end{proposition}",
    "\\begin{figure}[htbp]",
    "  \\includegraphics[width=0.8\\textwidth]{figures/bias_curve.pdf}",
    "  \\caption[Bias curve]{\\label{fig:bias}Estimated \\emph{PNIE} bias across",
    "  sample sizes and effect levels.}",
    "\\end{figure}",
    "\\begin{figure*}[t]",
    "  \\includegraphics{figures/heatmap.png}",
    "  \\caption{\\label{fig:heat}Empirical heatmap of residual correlations.}",
    "\\end{figure*}",
    "\\begin{figure}[h]",
    "  \\begin{tikzpicture}\\draw (0,0) -- (1,1);\\end{tikzpicture}",
    "  \\caption{Causal directed acyclic graph for mediation.}",
    "\\end{figure}",
    "\\begin{table}[htbp]",
    "  \\caption{\\label{tab:desc}Descriptive Statistics and Correlation Matrix}",
    "  \\begin{tabular}{lcc} Var & Mean & SD \\\\ X & 3.4 & 0.8 \\\\ \\end{tabular}",
    "\\end{table}",
    "\\captionof{table}{Summary of Simulation Design Factors}",
    "\f",
    "\\chapter{Discussion}",
    "Proposition 1 shows the form of the one-sided normal step function in detail.",
    "Theorem 1 states that the likelihood ratio converges almost surely.",
    "Proposition 2 implies an auxiliary monotonicity property.",
    "\\end{document}",
  ].join("\n");

  const inv = buildSourceInventory(texDoc, { filename: "moss-and-vibemath.tex" });
  const byLabel = new Map(inv.items.map((i) => [i.label, i]));

  assert.equal(inv.items.length, 5, `Expected 5 floats, got ${JSON.stringify(inv.items)}`);
  assert.equal(byLabel.get("Figure 1")?.mode, "vector");
  assert.match(byLabel.get("Figure 1")?.title ?? "", /Estimated PNIE bias across sample sizes/);
  assert.equal(byLabel.get("Figure 2")?.mode, "raster");
  assert.equal(byLabel.get("Figure 3")?.mode, "vector");
  assert.equal(byLabel.get("Table 1")?.moments, true);
  assert.equal(byLabel.get("Table 2")?.title, "Summary of Simulation Design Factors");

  const stmtByLabel = new Map(inv.statements.map((s) => [s.label, s]));
  assert.deepEqual(
    [...stmtByLabel.keys()].toSorted(),
    ["Definition 1", "Proposition 1", "Theorem 1"],
  );
  assert.equal(stmtByLabel.get("Definition 1")?.title, "One-Sided Step Function");
  assert.deepEqual(
    stmtByLabel.get("Theorem 1")?.pages,
    [1],
    "Prose mention 'Theorem 1 states that...' on page 2 must not pollute pages",
  );
  assert.deepEqual(
    stmtByLabel.get("Proposition 1")?.pages,
    [1],
    "Prose mention 'Proposition 1 shows...' on page 2 must not pollute pages",
  );
});

test("Round-2 Fix 4: R useDingbats = TRUE vector scatter plots count ZapfDingbats glyphs into drawingOpCount", async () => {
  const pdfBuf = buildSyntheticPdf([
    {
      lines: [{ text: "Figure 1: R Scatter Plot With ZapfDingbats Markers", bold: true, fontSize: 11 }],
      vectorSegments: 35,
      dingbatsMarkers: 30,
    },
    {
      lines: [{ text: "Figure 2: Sparse Axis Box Without Dingbats Markers", bold: true, fontSize: 11 }],
      vectorSegments: 35,
      dingbatsMarkers: 0,
    },
  ]);

  const ab = pdfBuf.buffer.slice(pdfBuf.byteOffset, pdfBuf.byteOffset + pdfBuf.byteLength);
  const unpacked = await unpackDissertationPdf(ab, "moss-paperI-dingbats.pdf");
  const inv = buildSourceInventory(unpacked);
  const byLabel = new Map(inv.items.map((i) => [i.label, i]));

  assert.equal(unpacked.pagesMeta?.[0]?.drawingOpCount, 65);
  assert.equal(unpacked.pagesMeta?.[1]?.drawingOpCount, 35);
  assert.equal(byLabel.get("Figure 1")?.mode, "vector");
  assert.equal(byLabel.get("Figure 2")?.mode, "none");
});

test("Round-3 Fix 1 (Chumney CMEX10 radical product guard): suppresses false product flag under radical while catching true non-radical product errors", async () => {
  const pages = [
    {
      pageNumber: 1,
      text: [
        "Chapter 1: Latent Reliability",
        "The implied correlation equals √0.49 × 0.36 = 0.420 under tau-equivalence.",
        "Equivalently, sqrt(0.49 × 0.36) = 0.420 confirms exact agreement.",
      ].join("\n"),
    },
    {
      pageNumber: 2,
      text: [
        "Chapter 2: Unrooted Product Error",
        "The reported product is 0.49 × 0.36 = 0.420 in the table.",
      ].join("\n"),
    },
  ];

  const report = await auditDissertationByChapter(pages, {
    filename: "chumney-radical-product.pdf",
  });

  const ch1 = report.chapters.find((c) => c.chapter.id === "chapter-1");
  const ch2 = report.chapters.find((c) => c.chapter.id === "chapter-2");
  assert.ok(ch1 && ch2);
  assert.equal(
    ch1.findings.numberChecks.filter((c) => c.proof.method === "product").length,
    0,
    "Radical-prefixed √0.49 × 0.36 = 0.420 must not trigger a false product flag",
  );
  assert.equal(
    ch1.findingLocators.filter((loc) => loc.detector === "product").length,
    0,
  );
  assert.equal(ch1.totalFlags, 0);

  assert.equal(
    ch2.findings.numberChecks.filter((c) => c.proof.method === "product").length,
    1,
    "Genuine non-radical 0.49 × 0.36 = 0.420 must still be flagged",
  );
  assert.ok(
    ch2.findingLocators.some((loc) => loc.detector === "product" && loc.page === 2),
  );
});

test("Round-3 Fix 2 (vibe-math snake_case interop & CLI validate): validates snake_case source-inventory.json and array source_items plans", () => {
  const snakeInventory = {
    source_sha256: "b64a3c3fdeb43040875b88560b69d3b9b4f23c1a45b05f0834204e624a56eece",
    page_count: 222,
    tool: "replication-paper/scripts/source_items.py",
    items: [
      {
        label: "Table 3.1",
        kind: "table",
        page: 77,
        title: "Simulation Settings",
        moments: false,
      },
      {
        label: "Table 3.2",
        kind: "table",
        page: 82,
        title: "Superpopulation Generation Values",
        moments: true,
      },
      {
        label: "Figure 4.1",
        kind: "figure",
        page: 104,
        title: "Box-and-whisker plot of bias across population models",
        mode: "raster",
      },
    ],
  };

  const snakePlan = {
    source_sha256: snakeInventory.source_sha256,
    source_items: [
      {
        label: "Table 3.1",
        use: "read",
        data_file: "data/table-3-1.csv",
        identity_checks: "none",
        identity_reason: "Experimental design matrix listing simulation conditions only.",
      },
      {
        label: "Table 3.2",
        use: "read",
        data_file: "data/table-3-2.csv",
        identity_checks: [
          {
            identity: "Reported indirect path equals product a*b",
            holds: false,
            file: "checks/table-3-2.json",
            disagreement_id: "DIS-03",
          },
        ],
        sufficient_statistics: {
          found: true,
          what: "Superpopulation variance components and fixed effects",
          sufficient: true,
          why: "Parameters fully specify the data-generating multilevel model.",
        },
      },
      {
        label: "Figure 4.1",
        use: "excluded",
        reason: "Aggregated boxplot summary whose underlying quantiles are checked via simulation output.",
        uses_considered: {
          consistency: {
            useful: false,
            why: "No printed numeric totals exist in the boxplot to check algebraically.",
          },
          reconstruction: {
            useful: true,
            why: "Box whiskers could approximate quartiles if raw runs were unavailable.",
            declined_by_person: {
              date: "2026-12-20",
              channel: "review",
              summary: "User confirmed direct Monte Carlo re-estimation supersedes raster digitization.",
            },
          },
          evidence: {
            useful: false,
            why: "No recorded disagreement hinges on the aggregated visual whisker span.",
          },
        },
        reported_to_person: {
          date: "2026-12-20",
          channel: "review",
          summary: "Confirmed Figure 4.1 exclusion after direct simulation comparison.",
        },
      },
    ],
  };

  const directValidation = validateInventoryCoverage(snakeInventory, snakePlan);
  assert.equal(directValidation.valid, true, directValidation.errors.join("\n"));
  assert.equal(directValidation.totalExhibits, 3);
  assert.equal(directValidation.accountedExhibits, 3);
  assert.equal(directValidation.readCount, 2);
  assert.equal(directValidation.excludedCount, 1);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "pubbug-validate-"));
  try {
    const invPath = path.join(tmpDir, "source-inventory.json");
    const planPath = path.join(tmpDir, "plan.json");
    const badPlanPath = path.join(tmpDir, "bad-plan.json");
    fs.writeFileSync(invPath, JSON.stringify(snakeInventory, null, 2));
    fs.writeFileSync(planPath, JSON.stringify(snakePlan, null, 2));
    fs.writeFileSync(
      badPlanPath,
      JSON.stringify({ source_sha256: snakeInventory.source_sha256, source_items: [] }, null, 2),
    );

    const cliOut = execFileSync(
      process.execPath,
      [CLI_PATH, "validate", invPath, "--plan", planPath],
      { encoding: "utf8" },
    );
    const parsed = JSON.parse(cliOut);
    assert.equal(parsed.valid, true);
    assert.equal(parsed.accountedExhibits, 3);

    let badExit = 0;
    try {
      execFileSync(
        process.execPath,
        [CLI_PATH, "validate", invPath, "--plan", badPlanPath],
        { encoding: "utf8" },
      );
    } catch (err) {
      badExit = err.status;
    }
    assert.equal(badExit, 2, "validate CLI returns exit code 2 when coverage fails");
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("Round-4 Fix: raw LaTeX audit normalizes inline math, scientific notation, radicals, and delimiters without double-space FPs", async () => {
  const texManuscript = [
    "\\documentclass{article}",
    "\\begin{document}",
    "\\chapter{Results}",
    "% Commented-out false statcheck: t(35) = 9.99, p = 0.850",
    "In the primary contrast, we observed \\(t(35)=4.414\\), \\(p=9.3\\times 10^{-5}\\) with \\textbf{95\\%} confidence.",
    "Under tau-equivalence, the implied correlation equals \\(\\sqrt{0.49 \\times 0.36} = 0.420\\).",
    "Contrast weights across groups found $-7/16=-0.4375$ and $1/16=0.0625$ in the linear arm.",
    "Follow-up contrast weights also found $-7/16=-0.4375$ and $1/16=0.0625$ in the replication arm.",
    "However, the secondary test reported \\(t(35)=1.89\\), \\(p=0.073\\) in the printed table.",
    "\\end{document}",
  ].join("\n");

  const report = await auditDissertationByChapter(texManuscript, {
    filename: "overgeneral-memory/paper/paper.tex",
  });

  const ch = report.chapters.find((c) => c.chapter.id === "chapter-results");
  assert.ok(ch, "Expected audited LaTeX chapter-results segment");
  assert.equal(
    ch.findings.logicChecks.filter((f) => f.detector === "impossible_metric_bound").length,
    0,
    "Scientific notation p=9.3\\times 10^{-5} must not trigger impossible_metric_bound",
  );
  assert.equal(
    ch.findings.numberChecks.filter((c) => c.proof.method === "product").length,
    0,
    "\\sqrt{0.49 \\times 0.36} = 0.420 must not trigger a false product flag",
  );
  assert.equal(
    ch.findings.logicChecks.filter((f) => f.detector === "duplicate_numeric_row").length,
    0,
    "Stripping $...$ delimiters must not create double spaces that trigger duplicate_numeric_row",
  );
  assert.ok(
    ch.consistentChecks >= 1,
    `Expected >= 1 consistent check for t(35)=4.414, p=9.3e-5, got ${ch.consistentChecks}`,
  );
  assert.equal(
    ch.findings.statChecks.length,
    1,
    `Expected exactly 1 genuine statcheck flag for t(35)=1.89, p=0.073, got ${JSON.stringify(ch.findings.statChecks)}`,
  );
  assert.equal(report.totals.totalFlags, 1, "Expected zero false flags across entire .tex report");
  assert.ok(
    ch.findingLocators.some((loc) => loc.detector === "statcheck" && loc.page === 1),
    "Expected statcheck locator resolved to page 1 on normalized LaTeX page",
  );
});

test("Direct runStatCheckSummary catches LaTeX inline math statistics while preserving exact match offsets", () => {
  const { runStatCheckSummary } = tsReq("../src/lib/forensics/statcheck.ts");
  const tex = [
    "Budget was between $10 and $20 per participant.",
    "The group test is \\(t(35) = 1.89\\), \\(p = 0.073\\).",
    "Secondary check: $F(2, 45) = 4.12$, $p = 0.080$ and $t$(35) = 2.03, $p$ = 0.050.",
    "Omnibus: $\\chi^2(4) = 12.3$, $p \\le 0.001$.",
  ].join("\n");

  const positions = [];
  const res = runStatCheckSummary(tex, (reading, pos) => {
    positions.push({ pos, raw: reading.rawMatch, sliced: tex.slice(pos, pos + reading.rawMatch.length) });
  });

  assert.equal(res.checked, 4, `Expected 4 checked LaTeX statistics, got ${res.checked}`);
  assert.equal(res.findings.length, 3, `Expected 3 inconsistent LaTeX statistics, got ${JSON.stringify(res.findings)}`);
  for (const item of positions) {
    assert.equal(
      item.raw,
      item.sliced,
      `Expected exact 1-to-1 offset preservation for ${item.raw}`,
    );
  }
});

test("Round-5 Fix (Quinn 2014 pattern): multiline appendix/table titles, non-moment MSE/PRMSE anti-FP, title-page author, and dropped-equation warnings", async () => {
  const pages = [
    {
      pageNumber: 1,
      text: "BIFACTOR MODELS AND ECV\nHally O'Connor Quinn\nA thesis submitted to the faculty of UNC\n2014",
      lines: [
        { text: "BIFACTOR MODELS AND ECV", bold: true, fontSize: 14 },
        { text: "Hally O'Connor Quinn", bold: false, fontSize: 12 },
        { text: "A thesis submitted to the faculty of UNC", bold: false, fontSize: 11 },
      ],
    },
    {
      pageNumber: 10,
      text: [
        "CHAPTER 3. RESULTS",
        "Table 3",
        "Factor loading pattern 1: General dimension loadings = 0.50, secondary dimension loadings =",
        "0.50, ECV = 0.50",
        "PUC\tECV\tPRMSE ratio\tMean PRMSE ratio",
        "0.88\t0.50\t1.68\t0.90",
        "Note: PUC = percentage of uncontaminated correlations; PRMSE = proportional reduction in mean squared error.",
        "Figure 7. Relation between ECV and PRMSE ratio for bifactor models with 3 secondary",
        "dimensions.",
      ].join("\n"),
      lines: [
        { text: "CHAPTER 3. RESULTS", bold: true, fontSize: 12 },
        { text: "Table 3", bold: false, fontSize: 11 },
        {
          text: "Factor loading pattern 1: General dimension loadings = 0.50, secondary dimension loadings =",
          bold: false,
          fontSize: 11,
        },
        { text: "0.50, ECV = 0.50", bold: false, fontSize: 11 },
        { text: "PUC\tECV\tPRMSE ratio\tMean PRMSE ratio", bold: false, fontSize: 10 },
        { text: "0.88\t0.50\t1.68\t0.90", bold: false, fontSize: 10 },
        {
          text: "Note: PUC = percentage of uncontaminated correlations; PRMSE = proportional reduction in mean squared error.",
          bold: false,
          fontSize: 10,
        },
        {
          text: "Figure 7. Relation between ECV and PRMSE ratio for bifactor models with 3 secondary",
          bold: false,
          fontSize: 11,
        },
        { text: "dimensions.", bold: false, fontSize: 11 },
      ],
      drawingOpCount: 120,
    },
    {
      pageNumber: 12,
      text: [
        "APPENDIX B. PROPORTIONAL REDUCTION IN",
        "MEAN SQUARED ERROR (PRMSE)",
        "The reliability estimate for the general factor is:",
        "(22)",
        "Using this reliability estimate, we compute subscore PRMSE from its regression on [",
        "\t] for subscale k:",
        "(23)",
        "Next the error variance is computed:",
        "(24)",
      ].join("\n"),
      lines: [
        { text: "APPENDIX B. PROPORTIONAL REDUCTION IN", bold: true, fontSize: 12 },
        { text: "MEAN SQUARED ERROR (PRMSE)", bold: true, fontSize: 12 },
        { text: "The reliability estimate for the general factor is:", bold: false, fontSize: 11 },
        { text: "(22)", bold: false, fontSize: 11 },
        { text: "Using this reliability estimate, we compute subscore PRMSE [\t]:", bold: false, fontSize: 11 },
        { text: "(23)", bold: false, fontSize: 11 },
        { text: "Next the error variance is computed:", bold: false, fontSize: 11 },
        { text: "(24)", bold: false, fontSize: 11 },
      ],
    },
  ];

  const inv = buildSourceInventory(pages, { filename: "quinn-2014.pdf" });
  assert.equal(inv.author, "Hally O'Connor Quinn");

  const appB = inv.chapters.find((c) => c.id === "appendix-b");
  assert.equal(
    appB?.title,
    "Appendix B: PROPORTIONAL REDUCTION IN MEAN SQUARED ERROR (PRMSE)",
    "Multi-line ALL-CAPS/bold appendix title must not be truncated",
  );

  const tab3 = inv.items.find((i) => i.label === "Table 3");
  assert.equal(
    tab3?.title,
    "Factor loading pattern 1: General dimension loadings = 0.50, secondary dimension loadings = 0.50, ECV = 0.50",
    "Multi-line table caption must join wrapped continuation line",
  );
  assert.equal(
    tab3?.moments,
    false,
    "Mean squared error / Mean PRMSE ratio / uncontaminated correlations must not false-flag moments: true",
  );

  const fig7 = inv.items.find((i) => i.label === "Figure 7");
  assert.equal(
    fig7?.title,
    "Relation between ECV and PRMSE ratio for bifactor models with 3 secondary dimensions.",
  );

  const report = await auditDissertationByChapter(pages, { filename: "quinn-2014.pdf" });
  assert.ok(
    Array.isArray(report.extractionWarnings) &&
      report.extractionWarnings.some(
        (w) => w.code === "dropped_math_equations" && w.chapterId === "appendix-b" && w.blankEquationCount >= 3,
      ),
    `Expected dropped_math_equations extractionWarning for appendix-b, got ${JSON.stringify(report.extractionWarnings)}`,
  );
});

test("Round-6 Fix (Geerlings 2021 pattern): rotated margin tabs do not split chapters, plural Appendices, multi-line large-font titles, Dutch author, and scoped table moments", () => {
  const pages = [
    {
      pageNumber: 1,
      text: "Utrecht University Repository\nAuthors\tGeerlings, Jolien\nPublication Date\t2021-02-10",
      lines: [
        { text: "Utrecht University Repository", bold: true, fontSize: 12 },
        { text: "Authors\tGeerlings, Jolien", bold: false, fontSize: 10 },
      ],
    },
    {
      pageNumber: 11,
      text: "Chapter 1\nIntroduction and discussion\nBody paragraph explaining multilevel classrooms.",
      lines: [
        { text: "Chapter 1", bold: true, fontSize: 16 },
        { text: "Introduction and discussion", bold: false, fontSize: 12 },
        { text: "Body paragraph explaining multilevel classrooms.", bold: false, fontSize: 10 },
      ],
    },
    {
      pageNumber: 49,
      text: "Chapter 1\nIntroduction and discussion\n39",
      lines: [
        { text: "Chapter 1", bold: false, fontSize: 9, rotated: true },
        { text: "Introduction and discussion", bold: false, fontSize: 9, rotated: true },
        { text: "39", bold: false, fontSize: 10 },
      ],
    },
    {
      pageNumber: 51,
      text: "Chapter 2\nTeaching in ethnically diverse classrooms: Examining individual\ndifferences in teacher self-efficacy\nAbstract\nUsing data of 40 teachers...",
      lines: [
        { text: "Chapter 2", bold: true, fontSize: 16 },
        { text: "Teaching in ethnically diverse classrooms: Examining individual", bold: false, fontSize: 12 },
        { text: "differences in teacher self-efficacy", bold: false, fontSize: 12 },
        { text: "Abstract", bold: false, fontSize: 10 },
        { text: "Using data of 40 teachers...", bold: false, fontSize: 10 },
      ],
    },
    {
      pageNumber: 122,
      text: [
        "Additional analyses showed means are not significantly different for younger children (-1 SD) vs older children.",
        "Table 4.3 Study 2: Multilevel effects of student-teacher relationships on outgroup attitudes.",
        "Model 1\tModel 2\tModel 3",
        "B\tSE\tB\tSE",
        "0.11\t0.04\t0.10\t0.04",
      ].join("\n"),
      lines: [
        {
          text: "Additional analyses showed means are not significantly different for younger children (-1 SD) vs older children.",
          bold: false,
          fontSize: 10,
        },
        {
          text: "Table 4.3 Study 2: Multilevel effects of student-teacher relationships on outgroup attitudes.",
          bold: true,
          fontSize: 10,
        },
        { text: "Model 1\tModel 2\tModel 3", bold: false, fontSize: 9 },
        { text: "B\tSE\tB\tSE", bold: false, fontSize: 9 },
        { text: "0.11\t0.04\t0.10\t0.04", bold: false, fontSize: 9 },
      ],
    },
    {
      pageNumber: 165,
      text: "Appendices\nTable S3.1 Factor loadings and intercepts of items.",
      lines: [
        { text: "Appendices", bold: true, fontSize: 16 },
        { text: "Table S3.1 Factor loadings and intercepts of items.", bold: true, fontSize: 10 },
      ],
    },
  ];

  const inv = buildSourceInventory(pages, { filename: "geerlings-2021.pdf" });
  assert.equal(inv.author, "Jolien Geerlings");
  assert.equal(
    inv.chapters.filter((c) => c.id.startsWith("chapter-1")).length,
    1,
    "Rotated margin thumb-tab on blank separator page must not create chapter-1-2",
  );
  const ch2 = inv.chapters.find((c) => c.id === "chapter-2");
  assert.equal(
    ch2?.title,
    "Chapter 2: Teaching in ethnically diverse classrooms: Examining individual differences in teacher self-efficacy",
  );
  const app = inv.chapters.find((c) => c.kind === "appendix");
  assert.ok(app, "Plural 'Appendices' heading must open an appendix chapter");
  const t43 = inv.items.find((i) => i.label === "Table 4.3");
  assert.equal(
    t43?.moments,
    false,
    "Prose above Table 4.3 mentioning (-1 SD) must not false-flag Table 4.3 as moments: true",
  );
});

test("Round-7 Fix (Hietajarvi 2019 & Sanguras 2017 patterns): large-font numbered mixed-case chapters, canonical ALL-CAPS chapters, wrapped Table prose guard, degree-stripped & Nordic authors, and Appendix moment tables", () => {
  // Hietajarvi (2019) pattern: Nordic cover author, large-font mixed-case numbered chapters, Appendix A moment table
  const helsinkiPages = [
    {
      pageNumber: 1,
      text: "Helsinki Studies in Education, number 54\nLauri Hietajärvi\nADOLESCENTS' SOCIO-DIGITAL ENGAGEMENT\nTo be presented, with the permission of the Faculty of Educational Sciences",
      lines: [
        { text: "Helsinki Studies in Education, number 54", bold: false, fontSize: 11 },
        { text: "Lauri Hietajärvi", bold: false, fontSize: 14 },
        { text: "ADOLESCENTS' SOCIO-DIGITAL ENGAGEMENT", bold: false, fontSize: 15 },
        { text: "To be presented, with the permission of the Faculty of Educational Sciences", bold: false, fontSize: 11 },
      ],
    },
    {
      pageNumber: 13,
      text: "1 Introduction\nBody paragraph text explaining socio-digital participation.",
      lines: [
        { text: "1 Introduction", bold: false, fontSize: 16 },
        { text: "Body paragraph text explaining socio-digital participation.", bold: false, fontSize: 11 },
      ],
    },
    {
      pageNumber: 26,
      text: "2 Aims and methods of the study\nSample and instruments.",
      lines: [
        { text: "2 Aims and methods of the study", bold: false, fontSize: 16 },
        { text: "Sample and instruments.", bold: false, fontSize: 11 },
      ],
    },
    {
      pageNumber: 63,
      text: "References\nPrensky, M. (2001). Digital natives.",
      lines: [
        { text: "References", bold: false, fontSize: 16 },
        { text: "Prensky, M. (2001). Digital natives.", bold: false, fontSize: 11 },
      ],
    },
    {
      pageNumber: 78,
      text: "Appendix\nAppendix A. Summary of means, standard deviations, and internal consistencies of the scales.\nStudy I\tMean\tSD\tCronbach's alpha\nSocial networking\t4.22\t1.31\t.83",
      lines: [
        { text: "Appendix", bold: false, fontSize: 16 },
        { text: "Appendix A. Summary of means, standard deviations, and internal consistencies of the scales.", bold: false, fontSize: 8 },
        { text: "Study I\tMean\tSD\tCronbach's alpha", bold: false, fontSize: 8 },
        { text: "Social networking\t4.22\t1.31\t.83", bold: false, fontSize: 8 },
      ],
    },
  ];
  const hInv = buildSourceInventory(helsinkiPages, { filename: "hietajarvi-2019.pdf" });
  assert.equal(hInv.author, "Lauri Hietajärvi");
  assert.ok(hInv.chapters.some((c) => c.id === "section-1" && c.title === "1. Introduction"));
  assert.ok(hInv.chapters.some((c) => c.id === "section-2"));
  const appTable = hInv.items.find((i) => i.label === "Appendix A");
  assert.ok(appTable, "Unnumbered Appendix A moment table must be inventoried as a table exhibit");
  assert.equal(appTable?.kind, "table");
  assert.equal(appTable?.moments, true);

  // Sanguras (2017) pattern: degree-suffixed author, canonical ALL-CAPS chapters, prose-wrap "Table 14." guard
  const untPages = [
    {
      pageNumber: 1,
      text: "CONSTRUCT VALIDATION\nLaila Y. Sanguras, M.S.\nDissertation Prepared for the Degree of\nDOCTOR OF PHILOSOPHY",
      lines: [
        { text: "CONSTRUCT VALIDATION", bold: false, fontSize: 12 },
        { text: "Laila Y. Sanguras, M.S.", bold: false, fontSize: 12 },
        { text: "Dissertation Prepared for the Degree of", bold: false, fontSize: 12 },
        { text: "DOCTOR OF PHILOSOPHY", bold: false, fontSize: 12 },
      ],
    },
    {
      pageNumber: 7,
      text: "INTRODUCTION\nTest construction is an arduous process.",
      lines: [
        { text: "INTRODUCTION", bold: false, fontSize: 12 },
        { text: "Test construction is an arduous process.", bold: false, fontSize: 12 },
      ],
    },
    {
      pageNumber: 17,
      text: "METHODS\nA sample of middle school students completed the inventory.",
      lines: [
        { text: "METHODS", bold: false, fontSize: 12 },
        { text: "A sample of middle school students completed the inventory.", bold: false, fontSize: 12 },
      ],
    },
    {
      pageNumber: 32,
      text: "RESULTS\nSeveral t tests were performed with the items flagged for DIF removed as shown in\nTable 14. The differences between males and females were statistically significant for four factors.",
      lines: [
        { text: "RESULTS", bold: false, fontSize: 12 },
        { text: "Several t tests were performed with the items flagged for DIF removed as shown in", bold: false, fontSize: 12 },
        { text: "Table 14. The differences between males and females were statistically significant for four factors.", bold: false, fontSize: 12 },
      ],
    },
    {
      pageNumber: 33,
      text: "Table 14\nResults of t-Test and Descriptive Statistics for ACSI-28S Factors by Gender\nMale\tFemale\nM\tSD\tn\tM\tSD\tn\tt\tdf\n68.94\t12.19\t496\t69.55\t12.22\t541\t-.81\t1035",
      lines: [
        { text: "Table 14", bold: false, fontSize: 12 },
        { text: "Results of t-Test and Descriptive Statistics for ACSI-28S Factors by Gender", bold: false, fontSize: 12 },
        { text: "Male\tFemale", bold: false, fontSize: 11 },
        { text: "M\tSD\tn\tM\tSD\tn\tt\tdf", bold: false, fontSize: 11 },
        { text: "68.94\t12.19\t496\t69.55\t12.22\t541\t-.81\t1035", bold: false, fontSize: 11 },
      ],
    },
    {
      pageNumber: 34,
      text: "DISCUSSION\nThese results support construct validity.",
      lines: [
        { text: "DISCUSSION", bold: false, fontSize: 12 },
        { text: "These results support construct validity.", bold: false, fontSize: 12 },
      ],
    },
  ];
  const uInv = buildSourceInventory(untPages, { filename: "sanguras-2017.pdf" });
  assert.equal(uInv.author, "Laila Y. Sanguras");
  assert.deepEqual(
    uInv.chapters.map((c) => c.id),
    ["front-matter", "section-introduction", "section-methods", "section-results", "section-discussion"],
  );
  const t14 = uInv.items.find((i) => i.label === "Table 14");
  assert.ok(t14, "Expected real Table 14 to be indexed");
  assert.equal(t14?.page, 33, "Line-wrapped prose reference on p. 32 must not hijack real Table 14 on p. 33");
  assert.equal(t14?.moments, true, "Real Table 14 with M/SD/n must be flagged as moments: true");
});

test("Round-8 Fix (Wang 2017 pattern): 'by' author beats title before 'A dissertation submitted', Title-Case 'Test of ...' captions are kept, and stacked Unicode equations do not false-warn", async () => {
  const pages = [
    {
      pageNumber: 2,
      text: "Bayesian Approximate Measurement Invariance Approach\nA dissertation submitted to the\nGraduate School\nby\nShanshan Wang\nAugust 2017",
      lines: [
        { text: "Bayesian Approximate Measurement Invariance Approach", bold: false, fontSize: 14 },
        { text: "A dissertation submitted to the", bold: false, fontSize: 12 },
        { text: "Graduate School", bold: false, fontSize: 12 },
        { text: "by", bold: false, fontSize: 12 },
        { text: "Shanshan Wang", bold: false, fontSize: 12 },
        { text: "August 2017", bold: false, fontSize: 12 },
      ],
    },
    {
      pageNumber: 64,
      text: "Table 7\nTest of Measurement Invariance for Item Parameters in PISA 2009\nParameter\tVariance\tLow\tHigh",
      lines: [
        { text: "Table 7", bold: false, fontSize: 12 },
        { text: "Test of Measurement Invariance for Item Parameters in PISA 2009", bold: false, fontSize: 12 },
        { text: "Parameter\tVariance\tLow\tHigh", bold: false, fontSize: 11 },
      ],
    },
    {
      pageNumber: 97,
      text: [
        "The absolute parameter bias was calculated as:",
        "𝑝𝑒𝑏(𝑐) =",
        "1",
        "𝑛𝑐",
        "∑ (",
        "|𝑀𝑝𝑐 − 𝑒𝑝𝑐|",
        "𝑒𝑝𝑐",
        "),",
        "𝑛𝑐",
        "𝑐 = 1",
        "(19)",
        "In a similar way, the absolute standard error bias was calculated:",
        "𝑠𝑒𝑏(𝑐) =",
        "1",
        "𝑛𝑐",
        "∑ (",
        "|𝑀𝑆𝐸𝑝𝑐 − 𝑆𝐷𝑝𝑐|",
        "𝑆𝐷𝑝𝑐",
        "),",
        "(20)",
      ].join("\n"),
      lines: [
        { text: "The absolute parameter bias was calculated as:", bold: false, fontSize: 12 },
        { text: "𝑝𝑒𝑏(𝑐) =", bold: false, fontSize: 12 },
        { text: "(19)", bold: false, fontSize: 12 },
        { text: "In a similar way, the absolute standard error bias was calculated:", bold: false, fontSize: 12 },
        { text: "𝑠𝑒𝑏(𝑐) =", bold: false, fontSize: 12 },
        { text: "(20)", bold: false, fontSize: 12 },
      ],
    },
  ];
  const inv = buildSourceInventory(pages, { filename: "wang-2017.pdf" });
  assert.equal(inv.author, "Shanshan Wang");
  const t7 = inv.items.find((i) => i.label === "Table 7");
  assert.ok(t7, "Table 7 with Title-Case 'Test of ...' caption must not be dropped as a prose verb");
  const report = await auditDissertationByChapter(pages, { filename: "wang-2017.pdf" });
  assert.equal(
    (report.extractionWarnings ?? []).length,
    0,
    "Extracted stacked Unicode math equations must not trigger dropped_math_equations warning",
  );

  // Lortie (2019) pattern: two-line "A Dissertation\nSubmitted to..." submission header
  const lortieInv = buildSourceInventory(
    [
      {
        pageNumber: 1,
        text: "A STRUCTURAL EQUATION MODELING APPROACH\nBrendan Christopher Lortie\nA Dissertation\nSubmitted to the Graduate College",
        lines: [
          { text: "A STRUCTURAL EQUATION MODELING APPROACH", bold: false, fontSize: 12 },
          { text: "Brendan Christopher Lortie", bold: false, fontSize: 12 },
          { text: "A Dissertation", bold: false, fontSize: 12 },
          { text: "Submitted to the Graduate College", bold: false, fontSize: 12 },
        ],
      },
    ],
    { filename: "lortie-2019.pdf" },
  );
  assert.equal(lortieInv.author, "Brendan Christopher Lortie");
});

test("Round-9 Fix (Mulder 2024 pattern): TeX-matha glyph decoding, Appendix 6.B prose-wrap guard, and running-header Chapter repeat guard", () => {
  // decodeTexMathaGlyphs runs strictly on TeX-matha* font spans (not CMMI/CMR text spans)
  assert.equal(
    decodeTexMathaGlyphs("pq “ ´ ă ą rs tu ` ˆ ˝"),
    "() = - < > [] {} + × °",
  );

  const pages = [
    {
      pageNumber: 104,
      text: "CHAPTER 6\nEstimating causal effects of time-varying exposures\n" + "Causal text. ".repeat(200),
      lines: [
        { text: "CHAPTER 6", bold: true, fontSize: 16 },
        { text: "Estimating causal effects of time-varying exposures", bold: true, fontSize: 15 },
        { text: "Causal text. ".repeat(200), bold: false, fontSize: 10 },
      ],
    },
    {
      pageNumber: 116,
      text: "This is illustrated in\nAppendix 6.B where we further rewrite the g-formula representation.",
      lines: [
        { text: "This is illustrated in", bold: false, fontSize: 10 },
        { text: "Appendix 6.B where we further rewrite the g-formula representation.", bold: false, fontSize: 10 },
      ],
    },
    {
      pageNumber: 131,
      text: "Appendices\n6.A Derivation of the statistical estimand",
      lines: [
        { text: "Appendices", bold: true, fontSize: 16 },
        { text: "6.A Derivation of the statistical estimand", bold: true, fontSize: 12 },
      ],
    },
    {
      pageNumber: 133,
      text: "Chapter 6\nin g-formula representation on the right-hand side of Equality (5), it yields:",
      lines: [
        { text: "Chapter 6", bold: false, fontSize: 10 },
        { text: "in g-formula representation on the right-hand side of Equality (5), it yields:", bold: false, fontSize: 10 },
      ],
    },
  ];

  const inv = buildSourceInventory(pages, { filename: "mulder-2024.pdf" });
  assert.deepEqual(
    inv.chapters.map((c) => c.id),
    ["chapter-6", "appendix-all"],
    "Prose-wrapped 'Appendix 6.B' and body-size running header 'Chapter 6' must not split phantom chapters",
  );
});

test("Round-10 Fix (Hamilton 2018 & Halonen 2026 patterns): ALL-CAPS TABLE/FIGURE captions, per-appendix duplicate table numbers, and Master's/Doctoral thesis cover author", () => {
  // Halonen (2026) pattern: Master`s Thesis cover + ALL-CAPS TABLE 1 / FIGURE 1
  const halonenPages = [
    {
      pageNumber: 1,
      text: "DYADIC PROFILES\nMaija Halonen\nMaster`s Thesis in Sport and Exercise Psychology",
      lines: [
        { text: "DYADIC PROFILES", bold: true, fontSize: 16 },
        { text: "Maija Halonen", bold: false, fontSize: 12 },
        { text: "Master`s Thesis in Sport and Exercise Psychology", bold: false, fontSize: 12 },
      ],
    },
    {
      pageNumber: 23,
      text: "TABLE 1. Fit indices for latent profile models.\nAIC\tBIC\tSABIC",
      lines: [
        { text: "TABLE 1. Fit indices for latent profile models.", bold: true, fontSize: 11 },
        { text: "AIC\tBIC\tSABIC", bold: false, fontSize: 10 },
      ],
    },
    {
      pageNumber: 24,
      text: "FIGURE 1. Latent profile mean scores.",
      lines: [{ text: "FIGURE 1. Latent profile mean scores.", bold: true, fontSize: 11 }],
    },
  ];
  const hInv = buildSourceInventory(halonenPages, { filename: "halonen-2026.pdf" });
  assert.equal(hInv.author, "Maija Halonen");
  assert.ok(hInv.items.some((i) => i.label === "Table 1" && i.kind === "table"));
  assert.ok(hInv.items.some((i) => i.label === "Figure 1" && i.kind === "figure"));

  // Hamilton (2018) pattern: Appendix A and Appendix E both have Table 1 with distinct titles
  const hamiltonPages = [
    {
      pageNumber: 82,
      text: "Appendix A: TABLES\nTable 1\nDescriptive Statistics for Wave 4\nM\tSD\n1.2\t0.4",
      lines: [
        { text: "Appendix A: TABLES", bold: true, fontSize: 12 },
        { text: "Table 1", bold: false, fontSize: 12 },
        { text: "Descriptive Statistics for Wave 4", bold: false, fontSize: 12 },
        { text: "M\tSD", bold: false, fontSize: 11 },
      ],
    },
    {
      pageNumber: 107,
      text: "Appendix E: ADDITIONAL TABLES\nTable 1\nFrequency of Violence Exposure Items\nItem\tPercent",
      lines: [
        { text: "Appendix E: ADDITIONAL TABLES", bold: true, fontSize: 12 },
        { text: "Table 1", bold: false, fontSize: 12 },
        { text: "Frequency of Violence Exposure Items", bold: false, fontSize: 12 },
        { text: "Item\tPercent", bold: false, fontSize: 11 },
      ],
    },
  ];
  const bInv = buildSourceInventory(hamiltonPages, { filename: "hamilton-2018.pdf" });
  assert.ok(bInv.items.some((i) => i.label === "Table 1" && i.chapterId === "appendix-a"));
  assert.ok(
    bInv.items.some((i) => i.label === "Appendix E Table 1" && i.chapterId === "appendix-e"),
    `Expected Appendix E Table 1 to be preserved separately, got ${JSON.stringify(bInv.items)}`,
  );

  // Wrapped 2-line TOC continuation entry, numbered References, and multi-study Table 1 restart
  const multiStudyPages = [
    {
      pageNumber: 6,
      text: [
        "3.7. Results ......................................................... 28",
        "3.8. Discussion ...................................................... 35",
        "4. Study 2: A Practical Guide to SEM Forests in Structural",
        "Equation Modeling .................................................... 49",
        "4.1. Abstract ........................................................ 49",
      ].join("\n"),
      lines: [
        { text: "3.7. Results ......................................................... 28", bold: false, fontSize: 11 },
        { text: "3.8. Discussion ...................................................... 35", bold: false, fontSize: 11 },
        { text: "4. Study 2: A Practical Guide to SEM Forests in Structural", bold: true, fontSize: 11 },
        { text: "Equation Modeling .................................................... 49", bold: false, fontSize: 11 },
        { text: "4.1. Abstract ........................................................ 49", bold: false, fontSize: 11 },
      ],
    },
    {
      pageNumber: 23,
      text: "3. Study 1: Simulation Evaluation\nTable 1\nSimulation Design Conditions\nN\tBias",
      lines: [
        { text: "3. Study 1: Simulation Evaluation", bold: true, fontSize: 14 },
        { text: "Table 1", bold: false, fontSize: 11 },
        { text: "Simulation Design Conditions", bold: false, fontSize: 11 },
        { text: "N\tBias", bold: false, fontSize: 10 },
      ],
    },
    {
      pageNumber: 56,
      text: "4. Study 2: Practical Guide\nTable 1\nModel Fit Comparison Across Five Models\nCFI\tRMSEA",
      lines: [
        { text: "4. Study 2: Practical Guide", bold: true, fontSize: 14 },
        { text: "Table 1", bold: false, fontSize: 11 },
        { text: "Model Fit Comparison Across Five Models", bold: false, fontSize: 11 },
        { text: "CFI\tRMSEA", bold: false, fontSize: 10 },
      ],
    },
    {
      pageNumber: 89,
      text: "6. References for the General Introduction and Conclusions\nBollen, K. A. (1989).",
      lines: [
        { text: "6. References for the General Introduction and Conclusions", bold: true, fontSize: 14 },
        { text: "Bollen, K. A. (1989).", bold: false, fontSize: 11 },
      ],
    },
  ];
  const mInv = buildSourceInventory(multiStudyPages, { filename: "multi-study.pdf" });
  assert.deepEqual(
    mInv.chapters.map((c) => [c.id, c.skipProseAudit]),
    [
      ["section-3", false],
      ["section-4", false],
      ["references", true],
    ],
  );
  assert.ok(mInv.items.some((i) => i.label === "Table 1" && i.chapterId === "section-3"));
  assert.ok(mInv.items.some((i) => i.label === "Ch. 4 Table 1" && i.chapterId === "section-4"));

  // Lowercase statistical symbol prefix captions (e.g., "r-to-z Transformation", "p-Value Distribution")
  // must be indexed while genuine prose continuations ("shows the correlation") stay rejected.
  const statPrefixPages = [
    {
      pageNumber: 46,
      text: [
        "CHAPTER 3",
        "METHODOLOGY",
        "Figure 7",
        "r-to-z Transformation for Correlation Draw Function",
        "Table 2",
        "shows the demographic breakdown in the next section.",
      ].join("\n"),
      lines: [
        { text: "CHAPTER 3", bold: true, fontSize: 13 },
        { text: "METHODOLOGY", bold: true, fontSize: 13 },
        { text: "Figure 7", bold: false, fontSize: 11 },
        { text: "r-to-z Transformation for Correlation Draw Function", bold: false, fontSize: 11 },
        { text: "Table 2", bold: false, fontSize: 11 },
        { text: "shows the demographic breakdown in the next section.", bold: false, fontSize: 11 },
      ],
    },
  ];
  const spInv = buildSourceInventory(statPrefixPages, { filename: "chambers-2022.pdf" });
  assert.ok(
    spInv.items.some((i) => i.label === "Figure 7" && i.title.startsWith("r-to-z Transformation")),
    `Expected Figure 7 r-to-z caption to be indexed, got ${JSON.stringify(spInv.items)}`,
  );
  assert.ok(
    !spInv.items.some((i) => i.label === "Table 2"),
    `Expected prose continuation "Table 2 / shows..." to remain excluded, got ${JSON.stringify(spInv.items)}`,
  );

  // Ohio State ETD cover page ("By\nInhan Kang,") and chapter-supplementary figures ("Figure 2S.1", "Figure 3S.3")
  const osuPages = [
    {
      pageNumber: 1,
      text: "Psychometric Process Modeling\nDissertation\nBy\nInhan Kang,\nGraduate Program in Department of Psychology\nThe Ohio State University\n2022",
      lines: [
        { text: "Psychometric Process Modeling", bold: true, fontSize: 16 },
        { text: "Dissertation", bold: false, fontSize: 12 },
        { text: "By", bold: false, fontSize: 12 },
        { text: "Inhan Kang,", bold: false, fontSize: 12 },
        { text: "Graduate Program in Department of Psychology", bold: false, fontSize: 12 },
        { text: "The Ohio State University", bold: false, fontSize: 12 },
        { text: "2022", bold: false, fontSize: 12 },
      ],
    },
    {
      pageNumber: 95,
      text: "Chapter 2\nFigure 2S.1: Parameter Recovery of the Diffusion IRT Models.",
      lines: [
        { text: "Chapter 2", bold: true, fontSize: 18 },
        { text: "Figure 2S.1: Parameter Recovery of the Diffusion IRT Models.", bold: true, fontSize: 11 },
      ],
    },
  ];
  const osuInv = buildSourceInventory(osuPages, { filename: "kang-2022.pdf" });
  assert.equal(osuInv.author, "Inhan Kang");
  assert.ok(
    osuInv.items.some((i) => i.label === "Figure 2S.1" && i.kind === "figure"),
    `Expected Figure 2S.1 to be indexed, got ${JSON.stringify(osuInv.items)}`,
  );

  // Parenthesized preferred name + M.A.S. suffix (Li 2022) and "Copyrighted by\n<Author>"
  const liPages = [
    {
      pageNumber: 1,
      text: "Filling Gaps in the Research on IRTree\nBy\nZhaojun (Ivory) Li, M.A., M.A.S.\nThe Ohio State University",
      lines: [
        { text: "Filling Gaps in the Research on IRTree", bold: true, fontSize: 16 },
        { text: "By", bold: false, fontSize: 12 },
        { text: "Zhaojun (Ivory) Li, M.A., M.A.S.", bold: false, fontSize: 12 },
        { text: "The Ohio State University", bold: false, fontSize: 12 },
      ],
    },
  ];
  assert.equal(buildSourceInventory(liPages, { filename: "li-2022.pdf" }).author, "Zhaojun (Ivory) Li");
  const copyByPages = [
    {
      pageNumber: 2,
      text: "Copyrighted by\nZhaojun Li\n2022",
      lines: [
        { text: "Copyrighted by", bold: false, fontSize: 12 },
        { text: "Zhaojun Li", bold: false, fontSize: 12 },
        { text: "2022", bold: false, fontSize: 12 },
      ],
    },
  ];
  assert.equal(buildSourceInventory(copyByPages, { filename: "copy-by.pdf" }).author, "Zhaojun Li");
});

test("segmentDissertationChapters recognizes large-font bold numbered Appendix chapter headings (e.g. '7 Appendix') while still ignoring running headers", () => {
  const pages = [
    {
      pageNumber: 20,
      text: "1 Introduction\nBody text about composites in structural equation modeling.",
      lines: [
        { text: "1 Introduction", bold: true, fontSize: 17.2 },
        { text: "Body text about composites in structural equation modeling.", bold: false, fontSize: 12 },
      ],
    },
    {
      pageNumber: 136,
      text: "6 Epilogue\nFinal reflections on composite-based structural equation modeling.",
      lines: [
        { text: "6 Epilogue", bold: true, fontSize: 17.2 },
        { text: "Final reflections on composite-based structural equation modeling.", bold: false, fontSize: 12 },
      ],
    },
    {
      pageNumber: 137,
      text: "137 Appendix\nRunning header with page number should not start a new chapter.",
      lines: [
        { text: "137 Appendix", bold: false, fontSize: 10 },
        { text: "Running header with page number should not start a new chapter.", bold: false, fontSize: 12 },
      ],
    },
    {
      pageNumber: 139,
      text: "7 Appendix\n7.1 Elements of structural equation models\nSupplementary listings.",
      lines: [
        { text: "7 Appendix", bold: true, fontSize: 17.2 },
        { text: "7.1 Elements of structural equation models", bold: false, fontSize: 14.3 },
        { text: "Supplementary listings.", bold: false, fontSize: 12 },
      ],
    },
    {
      pageNumber: 274,
      text: "References\nHenseler, J. (2021). Composite-based SEM.",
      lines: [
        { text: "References", bold: true, fontSize: 17.2 },
        { text: "Henseler, J. (2021). Composite-based SEM.", bold: false, fontSize: 12 },
      ],
    },
  ];

  const segs = segmentDissertationChapters(pages);
  assert.deepEqual(
    segs.map((s) => [s.id, s.title, s.startPage]),
    [
      ["section-1", "1. Introduction", 20],
      ["section-6", "6. Epilogue", 136],
      ["section-7", "7. Appendix", 139],
      ["references", "References", 274],
    ],
  );

  // Numbered subsection headings (e.g. '4.1 Introduction') must not be joined onto chapter titles
  const subPages = [
    {
      pageNumber: 82,
      text: "CHAPTER 4\nSOFT-LABEL MEMORIZATION-GENERALIZATION\n4.1 Introduction\nBody text.",
      lines: [
        { text: "CHAPTER 4", bold: true, fontSize: 16 },
        { text: "SOFT-LABEL MEMORIZATION-GENERALIZATION", bold: true, fontSize: 16 },
        { text: "4.1 Introduction", bold: true, fontSize: 14 },
        { text: "Body text.", bold: false, fontSize: 12 },
      ],
    },
  ];
  const subSegs = segmentDissertationChapters(subPages);
  assert.equal(subSegs[0]?.title, "Chapter 4: SOFT-LABEL MEMORIZATION-GENERALIZATION");

  // Unbolded wrapped prose "Appendix. Table 4.3 presents..." and non-bold running header "Chapter 4"
  // followed by lowercase body text must not split Chapter 4 (Maas 2023 regression)
  const maasPages = [
    {
      pageNumber: 73,
      text: "Chapter 4\nCognitive diagnostic assessment in university statistics education\n" + "Body prose. ".repeat(180),
      lines: [
        { text: "Chapter 4", bold: true, fontSize: 18 },
        { text: "Cognitive diagnostic assessment in university statistics education", bold: true, fontSize: 16 },
        { text: "Body prose. ".repeat(180), bold: false, fontSize: 10 },
      ],
    },
    {
      pageNumber: 84,
      text: "Chapter 4\nDetails are provided in the\nAppendix. Table 4.3 presents the final Q-matrices (along with reduced DCMs, which",
      lines: [
        { text: "Chapter 4", bold: false, fontSize: 10 },
        { text: "Details are provided in the", bold: false, fontSize: 10 },
        { text: "Appendix. Table 4.3 presents the final Q-matrices (along with reduced DCMs, which", bold: false, fontSize: 10 },
      ],
    },
    {
      pageNumber: 86,
      text: "Chapter 4\nreduced models for all two-dimensional items: 13 and 2 items in assessments 1 and 2,",
      lines: [
        { text: "Chapter 4", bold: false, fontSize: 10 },
        { text: "reduced models for all two-dimensional items: 13 and 2 items in assessments 1 and 2,", bold: false, fontSize: 10 },
      ],
    },
  ];
  const maasSegs = segmentDissertationChapters(maasPages);
  assert.deepEqual(
    maasSegs.map((s) => s.id),
    ["chapter-4"],
    `Expected single chapter-4 segment without prose Appendix/running-header splits, got ${JSON.stringify(maasSegs.map((s) => [s.id, s.title]))}`,
  );
});

test("Rotated labels and interior numbers survive without splicing into data rows", () => {
  const { extractLayoutLines } = tsReq("../src/lib/forensics/pdf-extract.ts");
  const items = Array.from({length: 9}, (_, i) => ({
    str: String(i + 1), fontName: "Regular", transform: [10, 0, 0, 10, 100, 400 - i * 20],
  }));
  for (const [str, x] of [["Treatment", 100], ["42", 200], ["91", 590]]) {
    items.push({str, fontName: "Regular", transform: [0, 10, -10, 0, x, 400]});
  }
  const lines = extractLayoutLines({view: [0, 0, 600, 800]}, {items, styles: {}});
  const rotated = lines.filter(line => line.rotated).map(line => line.text).join(" ");
  assert.match(rotated, /Treatment/);
  assert.match(rotated, /42/);
  assert.doesNotMatch(rotated, /91/);
  assert.deepEqual(lines.filter(line => !line.rotated).map(line => line.text), items.slice(0, 9).map(item => item.str));
});
