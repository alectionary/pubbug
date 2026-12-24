import assert from "node:assert/strict";
import test from "node:test";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { deflateSync } from "node:zlib";
import { strToU8, zipSync } from "fflate";
import { require } from "./load-engine.mjs";

const {
  auditLocalManuscriptText,
  extractLocalDocxText,
  extractLocalPdfPages,
  extractLocalPdfText,
  formatPdfTextItems,
  isBinaryTypesetDocumentImage,
  normalizeLatexForAudit,
  runLocalDossierAudit,
  shouldKeepCsvAnomaly,
  shouldSweepCsvSpectra,
} = require("../src/lib/local-dossier.ts");
const { parseCsvCurves } = require("../src/lib/forensics/spectra.ts");
const { inspect, limit, reconstructPdfPageText } = require("@/app/notebook/check");

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBytes = Buffer.from(type, "ascii");
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([typeBytes, data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}

function buildGrayscalePng(width, height, pixelFn) {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 0;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const raw = Buffer.alloc(height * (width + 1));
  for (let y = 0; y < height; y++) {
    raw[y * (width + 1)] = 0;
    for (let x = 0; x < width; x++) {
      raw[y * (width + 1) + 1 + x] = pixelFn(x, y);
    }
  }
  return Buffer.concat([
    sig,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", deflateSync(raw)),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

function escPdfText(s) {
  return s.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}

function buildMinimalPdf(pages) {
  const objs = [];
  const pageIds = [];
  const fontId = 3;
  let nextId = 4;

  const pageEntries = pages.map((items) => {
    const pageId = nextId++;
    const contentId = nextId++;
    pageIds.push(pageId);
    const stream =
      "BT\n/F1 11 Tf\n" +
      items
        .map((it) => `1 0 0 1 ${it.x} ${it.y} Tm (${escPdfText(it.text)}) Tj`)
        .join("\n") +
      "\nET";
    return { pageId, contentId, stream };
  });

  objs.push("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");
  objs.push(
    `2 0 obj\n<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pageIds.length} >>\nendobj\n`,
  );
  objs.push(
    `${fontId} 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n`,
  );

  for (const entry of pageEntries) {
    objs.push(
      `${entry.pageId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ${fontId} 0 R >> >> /Contents ${entry.contentId} 0 R >>\nendobj\n`,
    );
    objs.push(
      `${entry.contentId} 0 obj\n<< /Length ${Buffer.byteLength(entry.stream)} >>\nstream\n${entry.stream}\nendstream\nendobj\n`,
    );
  }

  let out = "%PDF-1.4\n";
  const offsets = [0];
  for (const obj of objs) {
    offsets.push(Buffer.byteLength(out));
    out += obj;
  }
  const xref = Buffer.byteLength(out);
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i < offsets.length; i++) {
    out += String(offsets[i]).padStart(10, "0") + " 00000 n \n";
  }
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new Uint8Array(Buffer.from(out, "binary"));
}

function buildMinimalDocx(bodyXml) {
  const docXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
    `<w:body>${bodyXml}</w:body></w:document>`;
  return zipSync({
    "[Content_Types].xml": strToU8(
      '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"></Types>',
    ),
    "word/document.xml": strToU8(docXml),
  });
}

test("multi-page local PDF preserves 2D table layout and catches table, SEM, and cross-page drift offline", async () => {
  const pdfBytes = buildMinimalPdf([
    [
      { x: 50, y: 740, text: "Chapter 1 Study Overview" },
      { x: 50, y: 720, text: "We enrolled N = 45 participants in the study cohort." },
      { x: 50, y: 700, text: "Overall 3 of 8 (37.5%) completed the baseline module." },
    ],
    [
      { x: 50, y: 740, text: "Table 1 Regression Results (N = 200)" },
      { x: 50, y: 715, text: "Predictor" },
      { x: 180, y: 715, text: "B" },
      { x: 260, y: 715, text: "t" },
      { x: 50, y: 695, text: "Age" },
      { x: 180, y: 695, text: "0.50" },
      { x: 260, y: 695, text: "-2.80**" },
      { x: 50, y: 675, text: "Income" },
      { x: 180, y: 675, text: "0.35" },
      { x: 260, y: 675, text: "3.10**" },
      { x: 50, y: 640, text: "Model fit: chi2(40) = 180.0, N = 200, RMSEA = 0.020." },
    ],
    [
      { x: 50, y: 740, text: "Follow-up comparison yielded t(120) = 2.45, p = .016." },
    ],
  ]);

  const extracted = await extractLocalPdfText(pdfBytes);
  assert.equal(extracted.pageCount, 3);
  assert.match(extracted.text, /\[Page 1\]/);
  assert.match(extracted.text, /\[Page 2\]/);
  assert.match(extracted.text, /\[Page 3\]/);
  assert.match(extracted.pages[1], /Predictor\tB\tt/);
  assert.match(extracted.pages[1], /Age\t0\.50\t-2\.80\*\*/);

  const work = await mkdtemp(join(tmpdir(), "pubbug-pdf-dossier-"));
  try {
    const pdfPath = join(work, "draft.pdf");
    await writeFile(pdfPath, pdfBytes);

    const dossier = await runLocalDossierAudit({ targetPath: pdfPath });
    assert.equal(dossier.summary.pagesExtracted, 3);
    assert.equal(dossier.receipt.status, "needs_review");
    assert.ok(dossier.receipt.consistent >= 1);
    assert.ok(
      dossier.receipt.findings.some((f) => f.ruleId === "advanced.regression_table"),
      "expected regression table finding on local PDF",
    );
    assert.ok(
      dossier.receipt.findings.some((f) => f.ruleId === "advanced.sem_fit_algebra"),
      "expected SEM RMSEA finding on local PDF",
    );

    const cliRun = spawnSync(
      process.execPath,
      [resolve("bin/pubbug.mjs"), "dossier", pdfPath, "--ci"],
      { encoding: "utf8" },
    );
    assert.equal(cliRun.status, 1);
    const cliReceipt = JSON.parse(cliRun.stdout);
    assert.equal(cliReceipt.status, "needs_review");
    assert.ok(cliReceipt.flagged >= 2);

    const sarifOut = execFileSync(
      process.execPath,
      [resolve("bin/pubbug.mjs"), "verify", pdfPath, "--sarif"],
      { encoding: "utf8" },
    );
    const sarif = JSON.parse(sarifOut);
    assert.equal(sarif.version, "2.1.0");
    assert.ok(sarif.runs[0].results.length >= 2);
  } finally {
    await rm(work, { recursive: true, force: true });
  }

  const nb = inspect(extracted.pages, true);
  assert.ok(
    nb.flags.some((f) => f.where === "Page 2" && /sign mismatch|regression/i.test(f.label + " " + f.reason)),
    "notebook inspect should catch regression table discrepancy on Page 2",
  );
  assert.ok(
    nb.flags.some((f) => f.where === "Page 2" && /RMSEA/i.test(f.label + " " + f.reason)),
    "notebook inspect should catch SEM RMSEA discrepancy on Page 2",
  );

  const crossPageDrift = inspect(
    [
      "We enrolled N = 45 participants in the study cohort.",
      "Discussion of demographics.",
      "Follow-up comparison yielded t(120) = 2.45, p = .016.",
    ],
    true,
  );
  assert.ok(
    crossPageDrift.flags.some((f) => /Degrees of freedom exceed declared sample size/i.test(f.label)),
    "notebook inspect should catch cross-page sample_size_drift when pages.length > 1",
  );

  const layoutCheck = reconstructPdfPageText([
    { str: "Metric", transform: [1, 0, 0, 1, 40, 700], width: 32, height: 11 },
    { str: " ", transform: [1, 0, 0, 1, 72, 700], width: 108, height: 0 },
    { str: "Value", transform: [1, 0, 0, 1, 180, 700], width: 28, height: 11 },
    { str: "Alpha", transform: [1, 0, 0, 1, 40, 682], width: 28, height: 11 },
    { str: "0.85", transform: [1, 0, 0, 1, 180, 682], width: 22, height: 11 },
  ]);
  assert.equal(layoutCheck, "Metric\tValue\nAlpha\t0.85");
});

test("local DOCX extracts Word tables without DOMParser and flags discrepancies across local-dossier, CLI verify, and revision", async () => {
  const docxBytes = buildMinimalDocx(`
    <w:p><w:r><w:t>Results summary for the draft manuscript.</w:t></w:r></w:p>
    <w:del><w:r><w:delText>Deleted 1 of 5 (99.0%) should be ignored.</w:delText></w:r></w:del>
    <w:p><w:r><w:t>Response rate was 3 of 8 (75.0%) in Group B.</w:t></w:r></w:p>
    <w:tbl>
      <w:tr>
        <w:tc><w:p><w:r><w:t>Predictor</w:t></w:r></w:p></w:tc>
        <w:tc><w:p><w:r><w:t>B</w:t></w:r></w:p></w:tc>
        <w:tc><w:p><w:r><w:t>t</w:t></w:r></w:p></w:tc>
      </w:tr>
      <w:tr>
        <w:tc><w:p><w:r><w:t>Treatment</w:t></w:r></w:p></w:tc>
        <w:tc><w:p><w:r><w:t>0.60</w:t></w:r></w:p></w:tc>
        <w:tc><w:p><w:r><w:t>-3.20**</w:t></w:r></w:p></w:tc>
      </w:tr>
      <w:tr>
        <w:tc><w:p><w:r><w:t>Baseline</w:t></w:r></w:p></w:tc>
        <w:tc><w:p><w:r><w:t>0.25</w:t></w:r></w:p></w:tc>
        <w:tc><w:p><w:r><w:t>2.40*</w:t></w:r></w:p></w:tc>
      </w:tr>
    </w:tbl>
  `);

  const extracted = extractLocalDocxText(docxBytes);
  assert.equal(extracted.tableCount, 1);
  assert.doesNotMatch(extracted.text, /99\.0%/);
  assert.match(extracted.text, /Predictor\tB\tt/);
  assert.match(extracted.text, /Treatment\t0\.60\t-3\.20\*\*/);

  const work = await mkdtemp(join(tmpdir(), "pubbug-docx-dossier-"));
  try {
    const docxPath = join(work, "manuscript.docx");
    await writeFile(docxPath, docxBytes);

    const dossier = await runLocalDossierAudit({ targetPath: docxPath });
    assert.equal(dossier.summary.docxTablesExtracted, 1);
    assert.ok(
      dossier.receipt.findings.some((f) => f.ruleId === "arithmetic.percent"),
      "expected percentage mismatch from DOCX paragraph",
    );
    assert.ok(
      dossier.receipt.findings.some((f) => f.ruleId === "advanced.regression_table"),
      "expected regression table mismatch from DOCX <w:tbl>",
    );

    const verifyRun = spawnSync(
      process.execPath,
      [resolve("bin/pubbug.mjs"), "verify", docxPath, "--ci"],
      { encoding: "utf8" },
    );
    assert.equal(verifyRun.status, 1);
    const verifyReceipt = JSON.parse(verifyRun.stdout);
    assert.ok(verifyReceipt.flagged >= 2);

    const revRun = spawnSync(
      process.execPath,
      [resolve("bin/revision.mjs"), "manuscript.docx"],
      { cwd: work, encoding: "utf8", env: { PATH: process.env.PATH } },
    );
    assert.equal(revRun.status, 1);
    assert.match(revRun.stdout, /Review needed/);
    assert.match(revRun.stdout, /Flags: [2-9]/);
  } finally {
    await rm(work, { recursive: true, force: true });
  }
});

test("dissertation-length (>350k chars) manuscripts are chunked without truncation across CLI, revision, and notebook", async () => {
  assert.ok(limit >= 2_500_000);
  const fillerLine =
    "Qualitative background narrative discussing institutional context and historical archival sources without numerical claims.\n";
  const prefixLines = 2700;
  const prefix = "# Chapter 1\n\n" + fillerLine.repeat(prefixLines);
  assert.ok(prefix.length > 310_000, `expected prefix > 310k chars, got ${prefix.length}`);

  const lateSection =
    "\n# Chapter 11 Results\n\n" +
    "Late chapter evaluation reported t(28) = 0.50, p = 0.001 and 3 of 8 (75.0%) responders.\n\n";
  const suffix = "# Chapter 12 Conclusion\n\n" + fillerLine.repeat(400);
  const fullText = prefix + lateSection + suffix;
  assert.ok(fullText.length > 350_000);

  const audit = await auditLocalManuscriptText(fullText);
  assert.ok(audit.chunksScanned >= 2);
  assert.equal(audit.scannedCharCount, fullText.trim().length);
  assert.ok(audit.statChecks.length >= 1, "expected late statcheck finding past char 310k");
  assert.ok(audit.numberChecks.length >= 1, "expected late arithmetic finding past char 310k");

  const nb = inspect([fullText], false);
  assert.ok(nb.flags.length >= 2);
  assert.ok(
    nb.flags.some((f) => f.where === `Line ${prefixLines + 6}`),
    `expected accurate line number near ${prefixLines + 6}, got ${nb.flags.map((f) => f.where).join(", ")}`,
  );

  const work = await mkdtemp(join(tmpdir(), "pubbug-dissertation-"));
  try {
    const mdPath = join(work, "dissertation.md");
    await writeFile(mdPath, fullText, "utf8");

    const verifyRun = spawnSync(
      process.execPath,
      [resolve("bin/pubbug.mjs"), "verify", mdPath, "--ci"],
      { encoding: "utf8" },
    );
    assert.equal(verifyRun.status, 1);
    const verifyJson = JSON.parse(verifyRun.stdout);
    assert.ok(verifyJson.flagged >= 2);

    const revRun = spawnSync(
      process.execPath,
      [resolve("bin/revision.mjs"), "dissertation.md"],
      { cwd: work, encoding: "utf8", env: { PATH: process.env.PATH } },
    );
    assert.equal(revRun.status, 1);
    assert.match(revRun.stdout, /Flags: [2-9]/);
    assert.match(revRun.stdout, new RegExp(`near line ${prefixLines + 6}`));
  } finally {
    await rm(work, { recursive: true, force: true });
  }
});

test("offline CLI verify audits .R, .inp, and .out SEM/simulation code files", async () => {
  const work = await mkdtemp(join(tmpdir(), "pubbug-sem-code-"));
  try {
    await writeFile(
      join(work, "simulate.R"),
      [
        "group_var <- var(baseline_scores)",
        "sim_draws <- rnorm(500, mean = 0, sd = group_var)",
      ].join("\n"),
      "utf8",
    );
    await writeFile(
      join(work, "model.inp"),
      [
        "VARIABLE:",
        "  NAMES ARE y1 y2 y3;",
        "  USEVARIABLES ARE y1 y2 y3;",
        "  CATEGORICAL ARE y1 y2 y3;",
        "ANALYSIS:",
        "  ESTIMATOR = ML;",
        "MODEL:",
        "  f1 BY y1 y2 y3;",
      ].join("\n"),
      "utf8",
    );
    await writeFile(
      join(work, "model.out"),
      [
        "Mplus VERSION 8.8",
        "UNIVARIATE SAMPLE STATISTICS",
        "Variable    Mean    Variance   Skewness  Kurtosis   Minimum   Maximum",
        "ITEM1      -42.100   12500.400   -4.200    16.500   -999.000     5.000",
        "MODEL FIT INFORMATION",
      ].join("\n"),
      "utf8",
    );

    const cliRun = spawnSync(
      process.execPath,
      [resolve("bin/pubbug.mjs"), "verify", work, "--ci"],
      { encoding: "utf8" },
    );
    assert.equal(cliRun.status, 1);
    const receipt = JSON.parse(cliRun.stdout);
    assert.equal(receipt.filesScanned, 3);
    const ruleIds = new Set(receipt.findings.map((f) => f.ruleId));
    assert.ok(ruleIds.has("code.r_rnorm_variance_as_sd"), "expected R rnorm variance-as-SD bug");
    assert.ok(ruleIds.has("code.mplus_out_undeclared_missing"), "expected Mplus -999 sentinel bug");
    assert.ok(ruleIds.has("code.mplus_or_lavaan_estimator_pitfall"), "expected Mplus CATEGORICAL+ML pitfall");
  } finally {
    await rm(work, { recursive: true, force: true });
  }
});

test("CLI exposes reanalyze (including derive) and reproduce subcommands", async () => {
  const listOut = execFileSync(
    process.execPath,
    [resolve("bin/pubbug.mjs"), "reanalyze"],
    { encoding: "utf8" },
  );
  const listJson = JSON.parse(listOut);
  assert.ok(listJson.methods.includes("logit"));
  assert.ok(listJson.methods.includes("overlap"));
  assert.ok(listJson.methods.includes("derive"));

  const logitOut = execFileSync(
    process.execPath,
    [resolve("bin/pubbug.mjs"), "reanalyze", "logit", "0.693147", "0.25"],
    { encoding: "utf8" },
  );
  const logitJson = JSON.parse(logitOut);
  assert.equal(logitJson.method, "logit");
  assert.match(logitJson.result, /Odds ratio = 2\b/);

  const overlapOut = execFileSync(
    process.execPath,
    [resolve("bin/pubbug.mjs"), "reanalyze", "overlap", "30", "40", "50"],
    { encoding: "utf8" },
  );
  const overlapJson = JSON.parse(overlapOut);
  assert.match(overlapJson.result, /20 to 30 of 50/);

  const deriveFormulaOut = execFileSync(
    process.execPath,
    [
      resolve("bin/pubbug.mjs"),
      "reanalyze",
      "derive",
      "--formula",
      "(x1-x2)/x3",
      "--label",
      "SMD",
      "--inputs",
      "Mean A,Mean B,SD",
      "12",
      "8",
      "2",
    ],
    { encoding: "utf8" },
  );
  const deriveFormulaJson = JSON.parse(deriveFormulaOut);
  assert.equal(deriveFormulaJson.method, "derive");
  assert.equal(deriveFormulaJson.steps[0].value, "2");

  const deriveWorkOut = execFileSync(
    process.execPath,
    [
      resolve("bin/pubbug.mjs"),
      "reanalyze",
      "derive",
      "--work",
      JSON.stringify({
        inputs: ["Events", "Total"],
        steps: [{ label: "Percent", formula: "100*x1/x2" }],
      }),
      "3",
      "8",
    ],
    { encoding: "utf8" },
  );
  const deriveWorkJson = JSON.parse(deriveWorkOut);
  assert.equal(deriveWorkJson.steps[0].value, "37.5");

  const reproNoArgs = spawnSync(
    process.execPath,
    [resolve("bin/pubbug.mjs"), "reproduce"],
    { encoding: "utf8" },
  );
  assert.equal(reproNoArgs.status, 2);
  assert.match(reproNoArgs.stderr, /Usage: pubbug reproduce/);

  const work = await mkdtemp(join(tmpdir(), "pubbug-repro-cli-"));
  try {
    const planPath = join(work, "plan.json");
    await writeFile(
      planPath,
      JSON.stringify({ runtime: "invalid-runtime", manuscript: "paper.md" }),
      "utf8",
    );
    await writeFile(join(work, "paper.md"), "Clean draft text.\n", "utf8");
    const reproBad = spawnSync(
      process.execPath,
      [resolve("bin/pubbug.mjs"), "reproduce", planPath],
      { encoding: "utf8" },
    );
    assert.equal(reproBad.status, 2);
    assert.match(reproBad.stderr, /Choose docker or podman/i);
  } finally {
    await rm(work, { recursive: true, force: true });
  }
});

test("clean negative-control multi-format dossier yields zero false positives", async () => {
  const work = await mkdtemp(join(tmpdir(), "pubbug-clean-dossier-"));
  try {
    const cleanPdf = buildMinimalPdf([
      [
        { x: 50, y: 740, text: "Table 1 Clean Regression" },
        { x: 50, y: 715, text: "Predictor" },
        { x: 180, y: 715, text: "B" },
        { x: 260, y: 715, text: "SE" },
        { x: 340, y: 715, text: "t" },
        { x: 420, y: 715, text: "p" },
        { x: 50, y: 695, text: "Age" },
        { x: 180, y: 695, text: "0.50" },
        { x: 260, y: 695, text: "0.25" },
        { x: 340, y: 695, text: "2.00" },
        { x: 420, y: 695, text: "0.048" },
      ],
    ]);
    const cleanDocx = buildMinimalDocx(
      "<w:p><w:r><w:t>In the control cohort, 3 of 8 (37.5%) completed follow-up.</w:t></w:r></w:p>",
    );
    await writeFile(join(work, "paper.pdf"), cleanPdf);
    await writeFile(join(work, "notes.docx"), cleanDocx);
    await writeFile(
      join(work, "draft.tex"),
      "We observed t(28) = 2.45, p = .021 and 4 of 16 (25.0%).\n",
      "utf8",
    );
    await writeFile(
      join(work, "sim.R"),
      "group_var <- var(x)\ndraws <- rnorm(100, mean = 0, sd = sqrt(group_var))\n",
      "utf8",
    );
    await writeFile(
      join(work, "train.py"),
      [
        "from sklearn.model_selection import train_test_split",
        "from sklearn.preprocessing import StandardScaler",
        "X_train, X_test, y_train, y_test = train_test_split(X, y, test_size=0.2)",
        "scaler = StandardScaler()",
        "X_train_s = scaler.fit_transform(X_train)",
        "X_test_s = scaler.transform(X_test)",
      ].join("\n"),
      "utf8",
    );
    await writeFile(
      join(work, "data.csv"),
      "id,score\n1,12.4\n2,15.1\n3,11.8\n4,14.9\n5,13.2\n6,16.5\n",
      "utf8",
    );

    const out = execFileSync(
      process.execPath,
      [resolve("bin/pubbug.mjs"), "verify", work, "--ci"],
      { encoding: "utf8" },
    );
    const receipt = JSON.parse(out);
    assert.equal(receipt.status, "clean");
    assert.equal(receipt.flagged, 0);
    assert.equal(receipt.filesScanned, 6);
    assert.ok(receipt.consistent >= 2);
  } finally {
    await rm(work, { recursive: true, force: true });
  }
});

test("extractLocalPdfPages and extractLocalPdfText accept Node Buffer inputs directly", async () => {
  const pdfUint8 = buildMinimalPdf([
    [{ x: 50, y: 720, text: "Buffer check: 3 of 8 (37.5%) completed." }],
  ]);
  const work = await mkdtemp(join(tmpdir(), "pubbug-pdf-buf-"));
  try {
    const pdfPath = join(work, "buf.pdf");
    await writeFile(pdfPath, pdfUint8);
    const nodeBuf = await readFile(pdfPath);
    assert.equal(Buffer.isBuffer(nodeBuf), true);

    const pages = await extractLocalPdfPages(nodeBuf);
    assert.equal(pages.length, 1);
    assert.match(pages[0], /3 of 8 \(37\.5%\)/);

    const extracted = await extractLocalPdfText(Buffer.from(pdfUint8));
    assert.equal(extracted.pageCount, 1);
    assert.match(extracted.text, /\[Page 1\]/);
    assert.match(extracted.text, /37\.5%/);
  } finally {
    await rm(work, { recursive: true, force: true });
  }
});

test("CSV false-positive guards suppress simulation/comparison tables while retaining genuine spectral noise clones", async () => {
  const work = await mkdtemp(join(tmpdir(), "pubbug-csv-guards-"));
  try {
    const simRows = ["cond,icc,J,n_sig,prop_sig,sd,mcse,ours,pub,diff"];
    for (let i = 0; i < 60; i++) {
      const cond = (i % 6) + 1;
      const icc = (0.05 + (i % 5) * 0.05).toFixed(2);
      const J = 20 + (i % 4) * 10;
      const nSig = 400 + i * 37;
      const propSig = (nSig * 0.0001).toFixed(4);
      const sd = (1.15 + (i % 11) * 0.13).toFixed(4);
      const mcse = (Number(sd) * 0.031623).toFixed(6);
      const ours = (0.42 + i * 0.0041).toFixed(5);
      const pub = (Number(ours) + 0.001).toFixed(5);
      const diff = (Number(ours) - Number(pub)).toFixed(5);
      simRows.push(`${cond},${icc},${J},${nSig},${propSig},${sd},${mcse},${ours},${pub},${diff}`);
    }
    const simCsvText = simRows.join("\n") + "\n";
    const simPath = join(work, "simulation_results.csv");
    await writeFile(simPath, simCsvText, "utf8");

    const simCurves = parseCsvCurves(simCsvText, simPath);
    assert.equal(shouldSweepCsvSpectra(simCsvText, simCurves), false);
    assert.equal(
      shouldKeepCsvAnomaly(simPath, {
        id: "test-1",
        kind: "constant_ratio",
        severity: "HIGH",
        sheet: "CSV",
        location: "CSV!F:F -> G:G",
        title: "Exact constant literal ratio",
        detail: 'Every literal value in G ("mcse") equals 0.031623 x F ("sd") with 0 formulas.',
        cells: [],
        meta: { literalOnly: true },
      }),
      false,
    );
    assert.equal(
      shouldKeepCsvAnomaly(simPath, {
        id: "test-2",
        kind: "partial_reuse",
        severity: "HIGH",
        sheet: "CSV",
        location: "CSV!A1:A60",
        title: "Partial reuse",
        detail: "Repeated block across factorial rows.",
        cells: [],
      }),
      false,
    );
    assert.equal(
      shouldKeepCsvAnomaly("data/clinical_trial_subjects.csv", {
        id: "test-3",
        kind: "fixed_triplet_ratios",
        severity: "HIGH",
        sheet: "CSV",
        location: "CSV!B:D",
        title: "Fixed triplet ratios across 12 rows",
        detail: "Columns exhibit fixed triplet ratios with 0 formulas.",
        cells: [],
      }),
      false,
    );
    assert.equal(
      shouldKeepCsvAnomaly("simulation/out/validate_personfit.csv", {
        id: "test-4",
        kind: "duplicate_data_rows",
        severity: "HIGH",
        sheet: "CSV",
        location: "CSV!rows 4,9",
        title: "Duplicate numeric data rows",
        detail: "Repeated validation rows in parameter grid.",
        cells: [],
      }),
      false,
    );
    assert.equal(
      shouldKeepCsvAnomaly("simulation/out/validate_personfit.csv", {
        id: "test-5",
        kind: "constant_group_sd",
        severity: "HIGH",
        sheet: "CSV",
        location: "CSV!E2:E25",
        title: "Constant group SD across conditions",
        detail: "Deterministic zero/constant SD across validation conditions.",
        cells: [],
      }),
      false,
    );
    assert.equal(
      shouldKeepCsvAnomaly("data/clinical_trial_subjects.csv", {
        id: "test-6",
        kind: "duplicate_data_rows",
        severity: "HIGH",
        sheet: "CSV",
        location: "CSV!rows 4,9",
        title: "Duplicate numeric data rows",
        detail: "Identical empirical subject rows across 8 biomarkers.",
        cells: [],
      }),
      true,
    );
    assert.equal(
      shouldKeepCsvAnomaly("data/clinical_trial_subjects.csv", {
        id: "test-7",
        kind: "constant_group_sd",
        severity: "HIGH",
        sheet: "CSV",
        location: "CSV!E2:E25",
        title: "Constant group SD across arms",
        detail: "Identical SD across independent empirical cohorts.",
        cells: [],
      }),
      true,
    );

    const simAudit = await runLocalDossierAudit({ targetPath: simPath });
    assert.equal(simAudit.receipt.status, "clean");
    assert.equal(simAudit.receipt.flagged, 0);

    const specRows = ["wavenumber_cm-1,intensity_a,intensity_b,intensity_c"];
    let s1 = 1337;
    let s2 = 90210;
    for (let i = 0; i < 64; i++) {
      s1 = (s1 * 1664525 + 1013904223) >>> 0;
      s2 = (s2 * 1664525 + 1013904223) >>> 0;
      const n1 = (s1 / 4294967295 - 0.5) * 4.2;
      const n2 = (s2 / 4294967295 - 0.5) * 4.2;
      const wn = (400 + i * 12.5).toFixed(1);
      const sig = 20 + 40 * Math.exp(-(((i - 28) / 8) ** 2));
      const a = (sig + n1).toFixed(6);
      const b = (sig * 1.15 + 18.0 + n1 * 1.15).toFixed(6);
      const c = (sig * 1.1 + 35.0 + n2 * 1.1).toFixed(6);
      specRows.push(`${wn},${a},${b},${c}`);
    }
    const specCsvText = specRows.join("\n") + "\n";
    const specPath = join(work, "raman_spectra.csv");
    await writeFile(specPath, specCsvText, "utf8");
    const specCurves = parseCsvCurves(specCsvText, specPath);
    assert.equal(shouldSweepCsvSpectra(specCsvText, specCurves), true);

    const specAudit = await runLocalDossierAudit({ targetPath: specPath });
    assert.ok(
      specAudit.receipt.findings.some((f) => f.ruleId === "spectra.cloned_noise"),
      "expected genuine spectral cloned-noise finding to remain active",
    );
  } finally {
    await rm(work, { recursive: true, force: true });
  }
});

test("LaTeX math/comment normalization and PDF CMEX10 radical baseline prevent false flags", async () => {
  const texSource = [
    "% Commented old draft with p = 9.3 and 1 of 5 (99.0%)",
    "The Wald test yielded \\(p=9.3\\times 10^{-5}\\) with \\textbf{3 of 8 (37.5\\%)} completing.",
    "We also verified $\\sqrt{0.49 \\times 0.36} = 0.420$ and $\\alpha \\le 0.05$.",
    "However, Group B reported \\emph{3 of 8 (75.0\\%)} responders.",
  ].join("\n");

  const normalized = normalizeLatexForAudit(texSource);
  assert.equal(normalized.split("\n").length, texSource.split("\n").length);
  assert.doesNotMatch(normalized, /99\.0%/);
  assert.match(normalized, /p=9\.3e-5/);
  assert.match(normalized, /sqrt\(0\.49 × 0\.36\) = 0\.420/);

  const work = await mkdtemp(join(tmpdir(), "pubbug-tex-rad-"));
  try {
    const texPath = join(work, "paper.tex");
    await writeFile(texPath, texSource, "utf8");

    const audit = await runLocalDossierAudit({ targetPath: texPath });
    assert.ok(
      !audit.receipt.findings.some((f) => f.ruleId === "logic.impossible_metric_bound"),
      "scientific notation p=9.3\\times 10^{-5} must not trigger impossible p-value",
    );
    assert.ok(
      !audit.receipt.findings.some((f) => f.ruleId === "arithmetic.product"),
      "\\sqrt{0.49 \\times 0.36} = 0.420 must not trigger product mismatch",
    );
    assert.ok(
      audit.receipt.findings.some((f) => f.ruleId === "arithmetic.percent"),
      "real escaped-percent mismatch 3 of 8 (75.0\\%) should still be caught",
    );

    const rev = spawnSync(
      process.execPath,
      [resolve("bin/revision.mjs"), texPath],
      { encoding: "utf8", env: { PATH: process.env.PATH } },
    );
    assert.equal(rev.status, 1);
    assert.match(rev.stdout, /Flags: 1/);
    assert.match(rev.stdout, /near line 4/);
  } finally {
    await rm(work, { recursive: true, force: true });
  }

  const radicalItems = [
    { str: "The value is", transform: [1, 0, 0, 1, 50, 700], width: 55, height: 10 },
    { str: "√", transform: [1, 0, 0, 1, 108, 707.8], width: 8, height: 10 },
    { str: "0.49 × 0.36 = 0.420.", transform: [1, 0, 0, 1, 116, 700], width: 92, height: 10 },
  ];
  const fromDossier = formatPdfTextItems(radicalItems);
  const fromNotebook = reconstructPdfPageText(radicalItems);
  assert.equal(fromDossier, fromNotebook);
  assert.equal(fromDossier.includes("\n"), false);
  assert.match(fromDossier, /√\(0\.49 × 0\.36\) = 0\.420/);

  const radAudit = await auditLocalManuscriptText(fromDossier);
  assert.equal(radAudit.numberChecks.length, 0);
  const radNb = inspect([fromNotebook], true);
  assert.equal(radNb.flags.length, 0);

  const repeatedInlineMathTex = [
    "Section 1: We found $-7/16=-0.4375$ and $1/16=0.0625$ while the printed table has $-0.435$ and $0.065$.",
    "Intermediate methodological discussion paragraph.",
    "Section 2: We found $-7/16=-0.4375$ and $1/16=0.0625$ while the printed table has $-0.435$ and $0.065$.",
  ].join("\n");
  const normalizedProse = normalizeLatexForAudit(repeatedInlineMathTex);
  assert.equal(normalizedProse.split("\n").length, 3);
  assert.doesNotMatch(normalizedProse, /  /);
  assert.match(
    normalizedProse,
    /We found -7\/16=-0\.4375 and 1\/16=0\.0625 while the printed table has -0\.435 and 0\.065\./,
  );
  const proseAudit = await auditLocalManuscriptText(normalizedProse);
  assert.equal(
    proseAudit.logicChecks.filter((f) => f.detector === "duplicate_numeric_row").length,
    0,
    "normalizeLatexForAudit must not create double spaces that trigger duplicate_numeric_row on narrative prose",
  );
});

test("PNG table-crop guard skips binary white-background tables, maxFiles reports truncation, and revision supports PDF + absolute paths", async () => {
  const tablePng = buildGrayscalePng(120, 120, (x, y) => {
    const isHorizontalRule = y % 20 === 10 && x >= 12 && x <= 108;
    const isGlyphBand = (y % 20 === 14 || y % 20 === 15) && x % 12 >= 2 && x % 12 <= 4 && x >= 16 && x <= 104;
    return isHorizontalRule || isGlyphBand ? 0 : 255;
  });
  const grayData = new Float32Array(120 * 120);
  for (let y = 0; y < 120; y++) {
    for (let x = 0; x < 120; x++) {
      const isHorizontalRule = y % 20 === 10 && x >= 12 && x <= 108;
      const isGlyphBand = (y % 20 === 14 || y % 20 === 15) && x % 12 >= 2 && x % 12 <= 4 && x >= 16 && x <= 104;
      grayData[y * 120 + x] = isHorizontalRule || isGlyphBand ? 0 : 255;
    }
  }
  assert.equal(isBinaryTypesetDocumentImage({ width: 120, height: 120, data: grayData }), true);

  const work = await mkdtemp(join(tmpdir(), "pubbug-png-trunc-rev-"));
  try {
    await writeFile(join(work, "table1.png"), tablePng);
    const pngAudit = await runLocalDossierAudit({ targetPath: join(work, "table1.png") });
    assert.equal(pngAudit.receipt.flagged, 0);

    const truncDir = join(work, "many");
    await writeFile(join(work, "a.txt"), "Clean 3 of 8 (37.5%).\n", "utf8");
    await writeFile(join(work, "b.txt"), "Clean 4 of 16 (25.0%).\n", "utf8");
    await writeFile(join(work, "c.txt"), "Clean 2 of 8 (25.0%).\n", "utf8");
    const limited = await runLocalDossierAudit({ targetPath: work, maxFiles: 2 });
    assert.equal(limited.summary.filesDiscovered, 2);
    assert.equal(limited.summary.filesTruncated, true);
    const full = await runLocalDossierAudit({ targetPath: work });
    assert.equal(full.summary.filesDiscovered, 4);
    assert.equal(full.summary.filesTruncated, false);
    assert.ok(truncDir.length > 0);

    const gitDir = join(work, "repo");
    const git = (...args) =>
      execFileSync("git", args, {
        cwd: gitDir,
        env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null" },
      })
        .toString()
        .trim();
    execFileSync("git", ["init", "-q", gitDir], {
      env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null" },
    });

    const badPdf = buildMinimalPdf([
      [{ x: 50, y: 720, text: "Draft result: 3 of 8 (75.0%) responded." }],
    ]);
    const pdfAbsPath = join(gitDir, "draft.pdf");
    await writeFile(pdfAbsPath, badPdf);
    git("add", "draft.pdf");
    git("-c", "user.email=test@example.org", "-c", "user.name=Test", "commit", "-qm", "v1");
    const baseSha = git("rev-parse", "HEAD");

    const revBad = spawnSync(
      process.execPath,
      [resolve("bin/revision.mjs"), pdfAbsPath],
      { encoding: "utf8", env: { PATH: process.env.PATH, GIT_CONFIG_GLOBAL: "/dev/null" } },
    );
    assert.equal(revBad.status, 1);
    assert.match(revBad.stdout, /Review needed/);
    assert.match(revBad.stdout, /Flags: 1/);

    const goodPdf = buildMinimalPdf([
      [{ x: 50, y: 720, text: "Draft result: 3 of 8 (37.5%) responded." }],
    ]);
    await writeFile(pdfAbsPath, goodPdf);
    const revFixed = spawnSync(
      process.execPath,
      [resolve("bin/revision.mjs"), pdfAbsPath, baseSha],
      { encoding: "utf8", env: { PATH: process.env.PATH, GIT_CONFIG_GLOBAL: "/dev/null" } },
    );
    assert.equal(revFixed.status, 0);
    assert.match(revFixed.stdout, /No longer detected: 1/);
  } finally {
    await rm(work, { recursive: true, force: true });
  }
});

test("multi-page inspect suppresses single-page sample_size_drift context starvation while preserving genuine cross-page drift", () => {
  const page1RepeatedMeasuresN39 =
    "Participants were N = 39 adults (20 depressed and 19 nondepressed) tested in a 3-level within-subject repeated-measures Valence ANOVA.";
  const page3SubgroupN37WithF2_70 =
    "In the complete-case subgroup (n = 37), the Valence interaction was significant, F(2, 70) = 4.12, p = .020.";

  const repeatedRes = inspect([page1RepeatedMeasuresN39, page3SubgroupN37WithF2_70], true);
  assert.equal(
    repeatedRes.flags.filter((f) => /Degrees of freedom exceed declared sample size/i.test(f.label)).length,
    0,
    "multi-page repeated-measures context on Page 1 must prevent false sample_size_drift on Page 3",
  );

  const genuineDrift = inspect(
    [
      "We recruited N = 40 participants.",
      "The group comparison gave t(85) = 2.10, p = .039.",
    ],
    true,
  );
  const driftFlags = genuineDrift.flags.filter((f) =>
    /Degrees of freedom exceed declared sample size/i.test(f.label),
  );
  assert.equal(driftFlags.length, 1);
  assert.equal(driftFlags[0].where, "Page 2");
});

test("bin/pubbug.mjs exits cleanly without unhandled EPIPE when stdout closes early", async () => {
  const work = await mkdtemp(join(tmpdir(), "pubbug-epipe-"));
  try {
    const lines = [];
    for (let i = 1; i <= 150; i++) {
      lines.push(`Row ${i}: 3 of 8 (75.${i % 9}%) reported in study arm ${i}.`);
    }
    const bigDraft = join(work, "many-flags.txt");
    await writeFile(bigDraft, lines.join("\n") + "\n", "utf8");

    const child = spawn(
      process.execPath,
      [resolve("bin/pubbug.mjs"), "dossier", bigDraft],
      { stdio: ["ignore", "pipe", "pipe"] },
    );
    let stderr = "";
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    child.stdout.once("data", () => {
      child.stdout.destroy();
    });
    const code = await new Promise((done) => child.once("close", done));
    assert.equal(code, 0);
    assert.doesNotMatch(stderr, /EPIPE|Unhandled|Error:/i);
  } finally {
    await rm(work, { recursive: true, force: true });
  }
});
