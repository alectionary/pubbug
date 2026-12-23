import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { require as tsReq } from "./load-engine.mjs";

const { unpackPdfFile, unpackDissertationPdf } = tsReq(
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
  const imageObj = fontBoldObj + 1;

  objects.push("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");
  objects.push(
    `2 0 obj\n<< /Type /Pages /Kids [${pageObjNums.map((n) => `${n} 0 R`).join(" ")}] /Count ${totalPages} >>\nendobj\n`,
  );

  for (let i = 0; i < totalPages; i++) {
    const spec = pageSpecs[i];
    const parts = [];
    let y = 740;
    for (const ln of spec.lines ?? []) {
      const font = ln.bold ? "/F2" : "/F1";
      if (Array.isArray(ln.cols) && ln.cols.length > 0) {
        let x = 72;
        for (const col of ln.cols) {
          parts.push(`BT ${font} 11 Tf ${x} ${y} Td (${escapePdfString(col)}) Tj ET`);
          x += 130;
        }
      } else {
        parts.push(`BT ${font} 11 Tf 72 ${y} Td (${escapePdfString(ln.text)}) Tj ET`);
      }
      y -= 18;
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

    if (spec.largeRaster) {
      parts.push("q 320 0 0 240 120 260 cm /Im1 Do Q");
    }

    const stream = `${parts.join("\n")}\n`;
    const xObjectRes = spec.largeRaster ? ` /XObject << /Im1 ${imageObj} 0 R >>` : "";
    objects.push(
      `${pageObjNums[i]} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ${fontRegularObj} 0 R /F2 ${fontBoldObj} 0 R >>${xObjectRes} >> /Contents ${contentObjNums[i]} 0 R >>\nendobj\n`,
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
