import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { zlibSync } from "fflate";
import { require as tsReq } from "./load-engine.mjs";

const { NextRequest } = tsReq("next/server");
const { MCP_TOOLS } = tsReq("../src/lib/mcp-tools.ts");
const mcpRoute = tsReq("../src/app/api/mcp/route.ts");

const ROOT_DIR = resolve(fileURLToPath(new URL("..", import.meta.url)));
const PUBBUG_BIN = join(ROOT_DIR, "bin", "pubbug.mjs");

function jsonRpcReq(body) {
  return new NextRequest("https://pubbug.org/api/mcp", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

async function callMcpTool(name, args, id = 1) {
  const res = await mcpRoute.POST(
    jsonRpcReq({
      jsonrpc: "2.0",
      id,
      method: "tools/call",
      params: { name, arguments: args },
    }),
  );
  assert.equal(res.status, 200);
  const envelope = await res.json();
  assert.equal(envelope.id, id);
  const result = envelope.result;
  const payload = JSON.parse(result.content[0].text);
  return { isError: Boolean(result.isError), payload, result };
}

function runPubbugCli(args) {
  try {
    const stdout = execFileSync(process.execPath, [PUBBUG_BIN, ...args], {
      cwd: ROOT_DIR,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
    return { status: 0, stdout, stderr: "" };
  } catch (err) {
    return {
      status: typeof err.status === "number" ? err.status : 1,
      stdout: typeof err.stdout === "string" ? err.stdout : "",
      stderr: typeof err.stderr === "string" ? err.stderr : "",
    };
  }
}

function escapePdfString(text) {
  return text.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}

function buildSyntheticDissertationPdf(pageSpecs) {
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
      const size = ln.fontSize ?? 11;
      parts.push(`BT ${font} ${size} Tf 72 ${y} Td (${escapePdfString(ln.text)}) Tj ET`);
      y -= 18;
    }
    if (spec.vectorSegments && spec.vectorSegments > 0) {
      parts.push("q 1 w 72 300 m");
      for (let k = 1; k <= spec.vectorSegments; k++) {
        parts.push(`${72 + (k % 180) * 2} ${300 + ((k * 7) % 120)} l`);
      }
      parts.push("S Q");
    }
    if (spec.vectorMarker) {
      parts.push("q 0.97 0.46 0.43 rg 147 197 6 6 re f Q");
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

  objects.push(`${fontRegularObj} 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n`);
  objects.push(`${fontBoldObj} 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n`);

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

function makePngChunk(type, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 4, "ascii");
  Buffer.from(data).copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}

function buildSimpleRgbPng(width, height, blockRect, blockRgb) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const stride = width * 3;
  const scanlines = new Uint8Array(height * (stride + 1));
  for (let y = 0; y < height; y++) {
    const rowOut = y * (stride + 1);
    scanlines[rowOut] = 0;
    for (let x = 0; x < width; x++) {
      const inside =
        x >= blockRect.x0 && x <= blockRect.x1 && y >= blockRect.y0 && y <= blockRect.y1;
      const rgb = inside ? blockRgb : [255, 255, 255];
      scanlines[rowOut + 1 + x * 3] = rgb[0];
      scanlines[rowOut + 1 + x * 3 + 1] = rgb[1];
      scanlines[rowOut + 1 + x * 3 + 2] = rgb[2];
    }
  }
  const compressed = zlibSync(scanlines);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    makePngChunk("IHDR", ihdr),
    makePngChunk("IDAT", compressed),
    makePngChunk("IEND", Buffer.alloc(0)),
  ]);
}

const SAMPLE_DISSERTATION_MD = [
  "TABLE OF CONTENTS",
  "Chapter 1: Introduction .................... 2",
  "Chapter 2: Empirical Analysis .............. 3",
  "\f",
  "# Chapter 1: Introduction",
  "**Hypothesis 1.1:** Higher dosage increases recovery rate.",
  "Simulation scripts call set.seed(202604) before sampling.",
  "**Table 1.1: Descriptive Statistics and Correlation Matrix**",
  "Means, standard deviations, and correlations across N = 120 participants.",
  "\f",
  "# Chapter 2: Empirical Analysis",
  "**Theorem 2.1:** Under regularity conditions the estimator is consistent.",
  "**Figure 2.1: Dose-Response Calibration Curve**",
  "We observed a group effect of t(48) = 0.50, p = 0.001 in the primary cohort.",
  "\f",
  "# References",
  "Smith, J. (2020). Statistical checks in behavioral science. t(40) = 0.20, p = 0.001.",
].join("\n");

test("MCP registry and discovery advertise inventory_dissertation and validate_dissertation_coverage", async () => {
  const invTool = MCP_TOOLS.find((t) => t.name === "inventory_dissertation");
  const valTool = MCP_TOOLS.find((t) => t.name === "validate_dissertation_coverage");
  assert.ok(invTool, "inventory_dissertation must be registered in MCP_TOOLS");
  assert.ok(valTool, "validate_dissertation_coverage must be registered in MCP_TOOLS");
  assert.equal(invTool.inputSchema.additionalProperties, false);
  assert.equal(invTool.annotations.readOnlyHint, true);
  assert.equal(valTool.inputSchema.additionalProperties, false);
  assert.equal(valTool.annotations.readOnlyHint, true);
  assert.deepEqual(valTool.inputSchema.required, ["inventory", "plan"]);

  const listRes = await mcpRoute.POST(
    jsonRpcReq({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
  );
  assert.equal(listRes.status, 200);
  const listBody = await listRes.json();
  const names = new Set(listBody.result.tools.map((t) => t.name));
  assert.ok(names.has("inventory_dissertation"));
  assert.ok(names.has("validate_dissertation_coverage"));

  const getRes = await mcpRoute.GET(new NextRequest("https://pubbug.org/api/mcp"));
  assert.equal(getRes.status, 200);
  const getBody = await getRes.json();
  const getNames = new Set(getBody.tools.map((t) => t.name));
  assert.ok(getNames.has("inventory_dissertation"));
  assert.ok(getNames.has("validate_dissertation_coverage"));
});

test("MCP inventory_dissertation supports text, explicit SHA override, plan stubs, and chapter audit", async () => {
  const expectedSha = createHash("sha256")
    .update(Buffer.from(SAMPLE_DISSERTATION_MD, "utf8"))
    .digest("hex");

  const invCall = await callMcpTool("inventory_dissertation", {
    text: SAMPLE_DISSERTATION_MD,
    filename: "thesis.md",
    includePlanStub: true,
    stubFormat: "yaml",
  });
  assert.equal(invCall.isError, false);
  assert.equal(invCall.payload.inventory.filename, "thesis.md");
  assert.equal(invCall.payload.inventory.sourceSha256, expectedSha);
  assert.equal(invCall.payload.inventory.summary.tables, 1);
  assert.equal(invCall.payload.inventory.summary.momentTables, 1);
  assert.equal(invCall.payload.inventory.summary.figures, 1);
  assert.equal(invCall.payload.inventory.summary.statements, 2);
  assert.equal(invCall.payload.inventory.summary.seedCount, 1);
  assert.match(invCall.payload.planStub, /Table 1\.1/);
  assert.match(invCall.payload.planStub, /Figure 2\.1/);

  const customSha = "A".repeat(64);
  const validPlan = {
    sourceSha256: customSha.toLowerCase(),
    items: {
      "Table 1.1": {
        use: "read",
        identityChecks: [{ identity: "Correlation diagonal equals 1.00", holds: true }],
        sufficientStatistics: {
          found: true,
          sufficient: true,
          why: "Means, SDs, correlations, and N reconstruct the regression model.",
        },
      },
      "Figure 2.1": {
        use: "excluded",
        reason: "Illustrative schematic diagram without numerical data series.",
        usesConsidered: {
          consistency: {
            useful: false,
            why: "No plotted numerical quantities to check against table entries.",
          },
          reconstruction: {
            useful: false,
            why: "Schematic curve contains no raw sample observations for replay.",
          },
          evidence: {
            useful: false,
            why: "Figure does not support a distinct quantitative hypothesis claim.",
          },
        },
      },
    },
  };

  const auditCall = await callMcpTool("inventory_dissertation", {
    text: SAMPLE_DISSERTATION_MD,
    sourceSha256: customSha,
    includePlanStub: true,
    stubFormat: "json",
    runChapterAudit: true,
    coveragePlan: validPlan,
  });
  assert.equal(auditCall.isError, false);
  assert.equal(auditCall.payload.inventory.sourceSha256, customSha.toLowerCase());
  assert.equal(auditCall.payload.chapterAudit.coverageValidation.valid, true);
  assert.ok(auditCall.payload.chapterAudit.totals.chaptersAudited >= 2);
  assert.ok(auditCall.payload.chapterAudit.totals.chaptersSkipped >= 1);
  assert.ok(auditCall.payload.chapterAudit.totals.totalFlags >= 1);
  const parsedStub = JSON.parse(auditCall.payload.planStub);
  assert.equal(parsedStub.sourceSha256, customSha.toLowerCase());
  assert.ok(parsedStub.items["Table 1.1"]);
  assert.ok(parsedStub.items["Figure 2.1"]);
});

test("MCP inventory_dissertation supports pages array, pdfBase64, and enforces validation & SSRF guards", async () => {
  const pagesCall = await callMcpTool("inventory_dissertation", {
    pages: [
      {
        pageNumber: 1,
        text: "Chapter 1: Methods\nFigure 1.1 Vector Trajectory\n",
        drawingOpCount: 65,
        rasterImageCount: 0,
        hasLargeRasterImage: false,
      },
      {
        pageNumber: 2,
        text: "Figure 1.2 Microscopy Scan\n",
        drawingOpCount: 4,
        rasterImageCount: 1,
        hasLargeRasterImage: true,
      },
    ],
  });
  assert.equal(pagesCall.isError, false);
  assert.equal(pagesCall.payload.inventory.filename, "manuscript.txt");
  const fig1 = pagesCall.payload.inventory.items.find((i) => i.label === "Figure 1.1");
  const fig2 = pagesCall.payload.inventory.items.find((i) => i.label === "Figure 1.2");
  assert.equal(fig1?.mode, "vector");
  assert.equal(fig2?.mode, "raster");

  const pdfBytes = buildSyntheticDissertationPdf([
    {
      lines: [
        { text: "Chapter 1: Simulation Study", bold: true },
        { text: "Figure 1.1 Vector Scatter Plot", bold: true },
      ],
      vectorSegments: 55,
    },
    {
      lines: [
        { text: "Table 1.1 Descriptive Statistics and Correlations", bold: true },
        { text: "Means and standard deviations across N = 80 subjects.", bold: false },
      ],
      largeRaster: false,
    },
  ]);
  const pdfSha = createHash("sha256").update(pdfBytes).digest("hex");
  const pdfCall = await callMcpTool("inventory_dissertation", {
    pdfBase64: `data:application/pdf;base64,${pdfBytes.toString("base64")}`,
  });
  assert.equal(pdfCall.isError, false);
  assert.equal(pdfCall.payload.inventory.filename, "manuscript.pdf");
  assert.equal(pdfCall.payload.inventory.sourceSha256, pdfSha);
  assert.equal(pdfCall.payload.inventory.summary.vectorFigures, 1);
  assert.equal(pdfCall.payload.inventory.summary.momentTables, 1);

  const missingSource = await callMcpTool("inventory_dissertation", {});
  assert.equal(missingSource.isError, true);
  assert.match(missingSource.payload.error, /requires one of text, pages, pdfBase64, or url/i);

  const badSha = await callMcpTool("inventory_dissertation", {
    text: "Chapter 1: Intro",
    sourceSha256: "not-hex",
  });
  assert.equal(badSha.isError, true);

  const ssrfLoopback = await callMcpTool("inventory_dissertation", {
    url: "http://127.0.0.1:8080/secret.pdf",
  });
  assert.equal(ssrfLoopback.isError, true);
  assert.match(ssrfLoopback.payload.error, /private or loopback/i);
});

test("MCP validate_dissertation_coverage validates camelCase/snake_case plans and rejects malformed inputs", async () => {
  const sha = "b".repeat(64);
  const snakeInventory = {
    source_sha256: sha,
    items: [
      { label: "Table 1", kind: "table", page: 2, title: "Correlation Matrix", moments: true },
      { label: "Figure 1", kind: "figure", page: 4, title: "Trend Plot", mode: "vector" },
    ],
  };

  const validSnakePlan = {
    source_sha256: sha,
    source_items: [
      {
        label: "Table 1",
        use: "read",
        identity_checks: [{ identity: "Subgroup counts sum to N = 100", holds: true }],
        sufficient_statistics: {
          found: true,
          sufficient: false,
          why: "Pairwise correlations omit nonlinear interaction terms.",
        },
      },
      {
        label: "Figure 1",
        use: "read",
        data_file: "fig1_digitized.csv",
      },
    ],
  };

  const validCall = await callMcpTool("validate_dissertation_coverage", {
    inventory: snakeInventory,
    plan: validSnakePlan,
  });
  assert.equal(validCall.isError, false);
  assert.equal(validCall.payload.valid, true);
  assert.equal(validCall.payload.accountedExhibits, 2);
  assert.equal(validCall.payload.readCount, 2);
  assert.deepEqual(validCall.payload.errors, []);

  const semanticFail = await callMcpTool("validate_dissertation_coverage", {
    inventory: snakeInventory,
    plan: {
      sourceSha256: "c".repeat(64),
      items: {
        "Table 1": {
          use: "read",
          identityChecks: [{ identity: "Row percentages sum to 100%", holds: false }],
        },
        "Table 99": {
          use: "read",
          identityChecks: [{ identity: "Unknown table check", holds: true }],
        },
      },
    },
  });
  assert.equal(semanticFail.isError, false);
  assert.equal(semanticFail.payload.valid, false);
  assert.deepEqual(semanticFail.payload.missingLabels, ["Figure 1"]);
  assert.deepEqual(semanticFail.payload.unknownLabels, ["Table 99"]);
  assert.ok(semanticFail.payload.errors.some((e) => /sourceSha256/i.test(e)));
  assert.ok(semanticFail.payload.errors.some((e) => /disagreementId/i.test(e)));
  assert.ok(semanticFail.payload.errors.some((e) => /sufficientStatistics/i.test(e)));

  const malformed = await callMcpTool("validate_dissertation_coverage", {
    inventory: { items: [] },
    plan: {},
  });
  assert.equal(malformed.isError, true);
  assert.ok(typeof malformed.payload.error === "string" && malformed.payload.error.length > 0);
});

test("Unified pubbug CLI delegates digitize and dissertation subcommands cleanly", () => {
  const workDir = mkdtempSync(join(tmpdir(), "pubbug-cli-wiring-"));
  try {
    const compareRun = runPubbugCli([
      "digitize",
      "compare",
      "--reported",
      "0.50",
      "--digitized",
      "0.51",
      "--reading-error",
      "0.02",
      "--label",
      "Fig 2a",
    ]);
    assert.equal(compareRun.status, 0, compareRun.stderr);
    const compareJson = JSON.parse(compareRun.stdout);
    assert.equal(compareJson.label, "Fig 2a");
    assert.equal(compareJson.status, "within_reading_error");

    const compareOutPath = join(workDir, "compare-out.json");
    const compareOutRun = runPubbugCli([
      "digitize",
      "compare",
      "--reported",
      "0.50",
      "--digitized",
      "0.80",
      "--reading-error",
      "0.02",
      "--out",
      compareOutPath,
    ]);
    assert.equal(compareOutRun.status, 0, compareOutRun.stderr);
    assert.equal(compareOutRun.stdout.trim(), "");
    const writtenCompare = JSON.parse(readFileSync(compareOutPath, "utf8"));
    assert.equal(writtenCompare.status, "disagrees");

    const pngPath = join(workDir, "plot.png");
    writeFileSync(
      pngPath,
      buildSimpleRgbPng(24, 24, { x0: 8, x1: 12, y0: 10, y1: 14 }, [248, 118, 109]),
    );
    const rasterOutPath = join(workDir, "raster-out.json");
    const rasterRun = runPubbugCli([
      "digitize",
      "raster",
      pngPath,
      "--rgb",
      "248,118,109",
      "--tol",
      "20",
      `--out=${rasterOutPath}`,
    ]);
    assert.equal(rasterRun.status, 0, rasterRun.stderr);
    const rasterJson = JSON.parse(readFileSync(rasterOutPath, "utf8"));
    assert.equal(rasterJson.blobs.length, 1);
    assert.equal(rasterJson.blobs[0].x, 10);
    assert.equal(rasterJson.blobs[0].y, 12);

    const vectorPdfPath = join(workDir, "vector.pdf");
    writeFileSync(
      vectorPdfPath,
      buildSyntheticDissertationPdf([{ lines: [{ text: "Figure 1", bold: true }], vectorMarker: true }]),
    );
    const vectorRun = runPubbugCli(["digitize", "vector", vectorPdfPath, "--page", "1"]);
    assert.equal(vectorRun.status, 0, vectorRun.stderr);
    const vectorJson = JSON.parse(vectorRun.stdout);
    assert.equal(vectorJson.markers.length, 1);

    const badDigitize = runPubbugCli(["digitize", "compare", "--digitized", "0.5"]);
    assert.equal(badDigitize.status, 2);
    assert.match(badDigitize.stderr, /--reported/i);
    assert.match(badDigitize.stderr, /Usage:/);

    const badOutFlag = runPubbugCli(["digitize", "compare", "--out"]);
    assert.equal(badOutFlag.status, 2);
    assert.match(badOutFlag.stderr, /Missing value for option --out/);

    const thesisPath = join(workDir, "thesis.md");
    writeFileSync(thesisPath, SAMPLE_DISSERTATION_MD, "utf8");
    const invPath = join(workDir, "inventory.json");
    const invRun = runPubbugCli(["dissertation", "inventory", thesisPath, "--out", invPath]);
    assert.equal(invRun.status, 0, invRun.stderr);
    assert.doesNotMatch(invRun.stderr, /unsettled top-level await/i);
    const invJson = JSON.parse(readFileSync(invPath, "utf8"));
    assert.equal(
      invJson.sourceSha256,
      createHash("sha256").update(Buffer.from(SAMPLE_DISSERTATION_MD, "utf8")).digest("hex"),
    );
    assert.equal(invJson.summary.totalExhibits, 2);

    const stubRun = runPubbugCli([
      "dissertation",
      "inventory",
      thesisPath,
      "--stub",
      "--stub-format",
      "json",
    ]);
    assert.equal(stubRun.status, 0, stubRun.stderr);
    const stubJson = JSON.parse(stubRun.stdout);
    assert.ok(stubJson.items["Table 1.1"]);
    assert.ok(stubJson.items["Figure 2.1"]);

    const invalidPlanPath = join(workDir, "invalid-plan.json");
    writeFileSync(
      invalidPlanPath,
      JSON.stringify({ sourceSha256: invJson.sourceSha256, items: {} }, null, 2),
      "utf8",
    );
    const invalidValRun = runPubbugCli([
      "dissertation",
      "validate",
      invPath,
      "--plan",
      invalidPlanPath,
    ]);
    assert.equal(invalidValRun.status, 2);
    const invalidValJson = JSON.parse(invalidValRun.stdout);
    assert.equal(invalidValJson.valid, false);
    assert.equal(invalidValJson.missingLabels.length, 2);

    const validPlanPath = join(workDir, "valid-plan.json");
    writeFileSync(
      validPlanPath,
      JSON.stringify(
        {
          sourceSha256: invJson.sourceSha256,
          items: {
            "Table 1.1": {
              use: "read",
              identityChecks: [{ identity: "N = 120 verified against text", holds: true }],
              sufficientStatistics: {
                found: true,
                sufficient: false,
                why: "Summary table omits covariates needed for adjusted model.",
              },
            },
            "Figure 2.1": {
              use: "read",
              dataFile: "fig2_1.csv",
            },
          },
        },
        null,
        2,
      ),
      "utf8",
    );
    const validValRun = runPubbugCli([
      "dissertation",
      "validate",
      invPath,
      "--plan",
      validPlanPath,
    ]);
    assert.equal(validValRun.status, 0, validValRun.stderr);
    assert.equal(JSON.parse(validValRun.stdout).valid, true);

    const auditRun = runPubbugCli([
      "dissertation",
      "audit",
      thesisPath,
      "--plan",
      validPlanPath,
    ]);
    assert.equal(auditRun.status, 0, auditRun.stderr);
    const auditJson = JSON.parse(auditRun.stdout);
    assert.equal(auditJson.coverageValidation.valid, true);
    assert.ok(auditJson.totals.totalFlags >= 1);

    const noSubcmdDissert = runPubbugCli(["dissertation"]);
    assert.equal(noSubcmdDissert.status, 1);
    assert.match(noSubcmdDissert.stderr, /Usage:/);

    const unknownCmd = runPubbugCli(["not-a-real-subcommand"]);
    assert.equal(unknownCmd.status, 1);
    assert.match(unknownCmd.stderr, /dissertation <inventory\|audit\|validate>/);
    assert.match(unknownCmd.stderr, /digitize <vector\|raster\|compare>/);
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
});
