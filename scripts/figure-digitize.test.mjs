import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { zlibSync } from "fflate";
import { runDigitizeCli } from "../bin/digitize.mjs";
import { require } from "./load-engine.mjs";

const { NextRequest } = require("next/server");
const {
  calibrateAxis,
  compareClaimToDigitizedValue,
  computeAxisReadingError,
  decodePngRgb,
  decodeRasterImageRgb,
  digitizePdfVectorPage,
  digitizeRasterColorBlobs,
  digitizeRasterImage,
  mapAxisValue,
} = require("../src/lib/figure-digitize.ts");
const { MCP_TOOLS } = require("../src/lib/mcp-tools.ts");
const mcpRoute = require("../src/app/api/mcp/route.ts");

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

function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

function encodePng({ width, height, colorType = 2, rawPixels, palette = null, varyFilters = false }) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = colorType;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const bpp = colorType === 2 ? 3 : colorType === 6 ? 4 : colorType === 3 ? 1 : 1;
  const stride = width * bpp;
  const scanlines = new Uint8Array(height * (stride + 1));

  for (let y = 0; y < height; y++) {
    const filter = varyFilters ? y % 5 : 0;
    const rowOut = y * (stride + 1);
    scanlines[rowOut] = filter;
    const rowIn = y * stride;
    for (let x = 0; x < stride; x++) {
      const cur = rawPixels[rowIn + x];
      const a = x >= bpp ? rawPixels[rowIn + x - bpp] : 0;
      const b = y > 0 ? rawPixels[rowIn - stride + x] : 0;
      const c = x >= bpp && y > 0 ? rawPixels[rowIn - stride + x - bpp] : 0;
      let encoded = cur;
      if (filter === 1) encoded = (cur - a) & 0xff;
      else if (filter === 2) encoded = (cur - b) & 0xff;
      else if (filter === 3) encoded = (cur - ((a + b) >> 1)) & 0xff;
      else if (filter === 4) encoded = (cur - paeth(a, b, c)) & 0xff;
      scanlines[rowOut + 1 + x] = encoded;
    }
  }

  const compressed = zlibSync(scanlines);
  const chunks = [
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    makePngChunk("IHDR", ihdr),
  ];
  if (palette) {
    chunks.push(makePngChunk("PLTE", palette));
  }
  chunks.push(makePngChunk("IDAT", compressed));
  chunks.push(makePngChunk("IEND", Buffer.alloc(0)));
  return new Uint8Array(Buffer.concat(chunks));
}

function buildMultiPageVectorPdf(pageStreams, width = 400, height = 300) {
  const objs = [];
  const pageObjNums = [];
  let nextObj = 3;
  for (let i = 0; i < pageStreams.length; i++) {
    const pageNum = nextObj++;
    const contentNum = nextObj++;
    pageObjNums.push({ pageNum, contentNum, stream: pageStreams[i] });
  }

  const kids = pageObjNums.map((p) => `${p.pageNum} 0 R`).join(" ");
  objs.push("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");
  objs.push(`2 0 obj\n<< /Type /Pages /Kids [${kids}] /Count ${pageObjNums.length} >>\nendobj\n`);

  for (const p of pageObjNums) {
    objs.push(
      `${p.pageNum} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Contents ${p.contentNum} 0 R >>\nendobj\n`,
    );
    objs.push(
      `${p.contentNum} 0 obj\n<< /Length ${p.stream.length} >>\nstream\n${p.stream}endstream\nendobj\n`,
    );
  }

  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  for (const obj of objs) {
    offsets.push(pdf.length);
    pdf += obj;
  }
  const xrefPos = pdf.length;
  pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i < offsets.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;
  return new Uint8Array(Buffer.from(pdf, "latin1"));
}

function xToPt(v) {
  return 200 + v * 300;
}

function yToPt(v) {
  return 50 + v * 35;
}

const SAMPLE_TWO_SERIES_JPEG_B64 =
  "/9j/2wBDAAMCAgICAgMCAgIDAwMDBAYEBAQEBAgGBgUGCQgKCgkICQkKDA8MCgsOCwkJDRENDg8QEBEQCgwSExIQEw8QEBD/2wBDAQMDAwQDBAgEBAgQCwkLEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBD/wAARCAAgACADAREAAhEBAxEB/8QAFgABAQEAAAAAAAAAAAAAAAAAAAkI/8QAGBABAAMBAAAAAAAAAAAAAAAAAAhGhcT/xAAXAQEBAQEAAAAAAAAAAAAAAAAACAYH/8QAHBEBAAAHAQAAAAAAAAAAAAAAAAYHQ0SCg8LD/9oADAMBAAIRAxEAPwCqYAAAAJ7udKwUIdFSeAAAy7NumaPM18K1sek/z0sNvmQkued0kVUcuSRd/q9GomQUAAAA/9k=";

function encodeAdam7RgbPng(width, height, rgb) {
  const x0s = [0, 4, 0, 2, 0, 1, 0];
  const dxs = [8, 8, 4, 4, 2, 2, 1];
  const y0s = [0, 0, 4, 0, 2, 0, 1];
  const dys = [8, 8, 8, 4, 4, 2, 2];
  const passChunks = [];

  for (let pass = 0; pass < 7; pass++) {
    const x0 = x0s[pass];
    const dx = dxs[pass];
    const y0 = y0s[pass];
    const dy = dys[pass];
    const passW = width > x0 ? Math.ceil((width - x0) / dx) : 0;
    const passH = height > y0 ? Math.ceil((height - y0) / dy) : 0;
    if (passW === 0 || passH === 0) continue;

    const stride = passW * 3;
    const passPixels = new Uint8Array(passH * stride);
    for (let py = 0; py < passH; py++) {
      const sy = y0 + py * dy;
      for (let px = 0; px < passW; px++) {
        const sx = x0 + px * dx;
        const sIdx = (sy * width + sx) * 3;
        const dIdx = py * stride + px * 3;
        passPixels[dIdx] = rgb[sIdx];
        passPixels[dIdx + 1] = rgb[sIdx + 1];
        passPixels[dIdx + 2] = rgb[sIdx + 2];
      }
    }

    const scan = new Uint8Array(passH * (stride + 1));
    for (let y = 0; y < passH; y++) {
      const filter = (pass + y) % 5;
      const rowOut = y * (stride + 1);
      scan[rowOut] = filter;
      const rowIn = y * stride;
      for (let x = 0; x < stride; x++) {
        const cur = passPixels[rowIn + x];
        const a = x >= 3 ? passPixels[rowIn + x - 3] : 0;
        const b = y > 0 ? passPixels[rowIn - stride + x] : 0;
        const c = x >= 3 && y > 0 ? passPixels[rowIn - stride + x - 3] : 0;
        let encoded = cur;
        if (filter === 1) encoded = (cur - a) & 0xff;
        else if (filter === 2) encoded = (cur - b) & 0xff;
        else if (filter === 3) encoded = (cur - ((a + b) >> 1)) & 0xff;
        else if (filter === 4) encoded = (cur - paeth(a, b, c)) & 0xff;
        scan[rowOut + 1 + x] = encoded;
      }
    }
    passChunks.push(scan);
  }

  const totalScan = passChunks.reduce((acc, s) => acc + s.length, 0);
  const allScans = new Uint8Array(totalScan);
  let offset = 0;
  for (const s of passChunks) {
    allScans.set(s, offset);
    offset += s.length;
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 1;

  return new Uint8Array(
    Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      makePngChunk("IHDR", ihdr),
      makePngChunk("IDAT", zlibSync(allScans)),
      makePngChunk("IEND", Buffer.alloc(0)),
    ]),
  );
}

function encodeSubBytePng({ width, height, bitDepth, colorType, samples, palette = null }) {
  const stride = Math.ceil((width * bitDepth) / 8);
  const scanlines = new Uint8Array(height * (stride + 1));
  const mask = (1 << bitDepth) - 1;
  for (let y = 0; y < height; y++) {
    const rowOut = y * (stride + 1);
    scanlines[rowOut] = 0;
    for (let x = 0; x < width; x++) {
      const val = samples[y * width + x] & mask;
      const bitOffset = x * bitDepth;
      const byteIdx = rowOut + 1 + (bitOffset >> 3);
      const shift = 8 - bitDepth - (bitOffset & 7);
      scanlines[byteIdx] |= val << shift;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = bitDepth;
  ihdr[9] = colorType;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const chunks = [
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    makePngChunk("IHDR", ihdr),
  ];
  if (palette) chunks.push(makePngChunk("PLTE", palette));
  chunks.push(makePngChunk("IDAT", zlibSync(scanlines)));
  chunks.push(makePngChunk("IEND", Buffer.alloc(0)));
  return new Uint8Array(Buffer.concat(chunks));
}

function circleBezierPath(cx, cy, r) {
  const k = r * 0.55228475;
  return [
    `${(cx + r).toFixed(3)} ${cy.toFixed(3)} m`,
    `${(cx + r).toFixed(3)} ${(cy + k).toFixed(3)} ${(cx + k).toFixed(3)} ${(cy + r).toFixed(3)} ${cx.toFixed(3)} ${(cy + r).toFixed(3)} c`,
    `${(cx - k).toFixed(3)} ${(cy + r).toFixed(3)} ${(cx - r).toFixed(3)} ${(cy + k).toFixed(3)} ${(cx - r).toFixed(3)} ${cy.toFixed(3)} c`,
    `${(cx - r).toFixed(3)} ${(cy - k).toFixed(3)} ${(cx - k).toFixed(3)} ${(cy - r).toFixed(3)} ${cx.toFixed(3)} ${(cy - r).toFixed(3)} c`,
    `${(cx + k).toFixed(3)} ${(cy - r).toFixed(3)} ${(cx + r).toFixed(3)} ${(cy - k).toFixed(3)} ${(cx + r).toFixed(3)} ${cy.toFixed(3)} c`,
    "h",
  ].join("\n");
}

function buildFontVectorPdf(stream, width = 400, height = 300) {
  const objs = [
    "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
    "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
    `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> /Contents 4 0 R >>\nendobj\n`,
    `4 0 obj\n<< /Length ${stream.length} >>\nstream\n${stream}endstream\nendobj\n`,
    "5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
    "6 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /ZapfDingbats >>\nendobj\n",
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  for (const obj of objs) {
    offsets.push(pdf.length);
    pdf += obj;
  }
  const xrefPos = pdf.length;
  pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i < offsets.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;
  return new Uint8Array(Buffer.from(pdf, "latin1"));
}

function jsonReq(body) {
  return new NextRequest("https://pubbug.org/api/mcp", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

test("calibrateAxis handles exact linear, 4-point OLS residual, log10, and rejects invalid refs", () => {
  const linear = calibrateAxis([
    { position: 100, value: -0.1 },
    { position: 300, value: 0.1 },
  ]);
  assert.ok(Math.abs(mapAxisValue(linear, 200) - 0.0) < 1e-12);
  assert.ok(Math.abs(mapAxisValue(linear, 400) - 0.2) < 1e-12);
  assert.ok(Math.abs(linear.residual) < 1e-12);
  assert.ok(Math.abs(computeAxisReadingError(linear, 1.0) - 0.001) < 1e-12);
  assert.ok(Math.abs(computeAxisReadingError(linear, 0.05) - 0.00005) < 1e-12);

  const ols = calibrateAxis([
    { position: 0, value: 0.0 },
    { position: 100, value: 1.0 },
    { position: 200, value: 2.05 },
    { position: 300, value: 2.98 },
  ]);
  assert.equal(ols.referenceCount, 4);
  assert.ok(ols.residual > 0.01);
  assert.ok(computeAxisReadingError(ols, 0.0) === ols.residual);
  assert.ok(computeAxisReadingError(ols, 0.05) > ols.residual);

  const logAxis = calibrateAxis(
    [
      { position: 0, value: 10 },
      { position: 100, value: 1000 },
    ],
    { log: true },
  );
  assert.ok(Math.abs(mapAxisValue(logAxis, 50) - 100) < 1e-9);
  const logErr = computeAxisReadingError(logAxis, 1.0, 50);
  const expectedLogErr = Math.abs(mapAxisValue(logAxis, 51) - mapAxisValue(logAxis, 49)) / 2;
  assert.ok(Math.abs(logErr - expectedLogErr) < 1e-9);

  const noisyLog = calibrateAxis(
    [
      { position: 0, value: 10 },
      { position: 50, value: 108 },
      { position: 100, value: 1000 },
    ],
    { log: true },
  );
  assert.ok(noisyLog.residual > 0);
  assert.ok(computeAxisReadingError(noisyLog, 0, 50) > 0);

  assert.throws(() => calibrateAxis([{ position: 5, value: 1 }]), /at least two/i);
  assert.throws(
    () =>
      calibrateAxis([
        { position: 5, value: 1 },
        { position: 5, value: 2 },
      ]),
    /distinct/i,
  );
  assert.throws(
    () =>
      calibrateAxis(
        [
          { position: 0, value: 0 },
          { position: 100, value: 10 },
        ],
        { log: true },
      ),
    /strictly positive/i,
  );
  assert.throws(
    () =>
      calibrateAxis(
        [
          { position: 0, value: -5 },
          { position: 100, value: 10 },
        ],
        { log: true },
      ),
    /strictly positive/i,
  );
});

test("digitizePdfVectorPage extracts markers, gridlines, CTM transforms, and calibrated data on any page", async () => {
  const truePoints = [
    [-0.348, 1.0],
    [-0.23, 2.0],
    [-0.083, 3.0],
    [0.004, 4.0],
    [0.12, 5.0],
  ];

  const commands = ["q"];
  commands.push("0 0 1 RG", "[2 2] 0 d");
  for (const v of [-0.1, 0.1]) {
    const px = xToPt(v).toFixed(3);
    commands.push(`${px} 50 m ${px} 260 l S`);
  }
  commands.push("1 0 0 RG", "[1 2] 0 d");
  for (const v of [-0.05, 0.05]) {
    const px = xToPt(v).toFixed(3);
    commands.push(`${px} 50 m ${px} 260 l S`);
  }
  commands.push("0.5 0.5 0.5 RG", "[] 0 d");
  for (const yv of [1, 3, 5]) {
    const py = yToPt(yv).toFixed(3);
    commands.push(`50 ${py} m 350 ${py} l S`);
  }
  commands.push("q", "1 0 0 1 10 20 cm", "0.9725 0.4627 0.4275 rg");
  for (const [xv, yv] of truePoints) {
    const lx = (xToPt(xv) - 10 - 3).toFixed(3);
    const ly = (yToPt(yv) - 20 - 3).toFixed(3);
    commands.push(`${lx} ${ly} 6 6 re f`);
  }
  commands.push("Q", "Q");

  const pdfBytes = buildMultiPageVectorPdf([
    "0 0 0 rg 10 10 10 10 re f\n",
    `${commands.join("\n")}\n`,
    "0 0 0 rg 20 20 10 10 re f\n",
  ]);

  const raw = await digitizePdfVectorPage(pdfBytes, 2);
  assert.equal(raw.pageNumber, 2);
  assert.equal(raw.pageCount, 3);
  assert.equal(raw.markers.length, 5);

  const verticalRefs = raw.lines
    .filter((ln) => ln.orientation === "vertical" && ln.dashed)
    .toSorted((a, b) => a.x0 - b.x0);
  assert.equal(verticalRefs.length, 4);

  const horizRefs = raw.lines
    .filter((ln) => ln.orientation === "horizontal" && !ln.dashed)
    .toSorted((a, b) => a.y0 - b.y0);
  assert.equal(horizRefs.length, 3);

  const xAxis = calibrateAxis([
    { position: verticalRefs[0].x0, value: -0.1 },
    { position: verticalRefs[1].x0, value: -0.05 },
    { position: verticalRefs[2].x0, value: 0.05 },
    { position: verticalRefs[3].x0, value: 0.1 },
  ]);
  const yAxis = calibrateAxis([
    { position: horizRefs[0].y0, value: 1 },
    { position: horizRefs[1].y0, value: 3 },
    { position: horizRefs[2].y0, value: 5 },
  ]);

  const calibrated = await digitizePdfVectorPage(pdfBytes, 2, { xAxis, yAxis });
  assert.equal(calibrated.markers.length, truePoints.length);
  for (let i = 0; i < truePoints.length; i++) {
    const m = calibrated.markers[i];
    const [wantX, wantY] = truePoints[i];
    assert.ok(Math.abs(m.fillRgb[0] - 248) <= 2);
    assert.ok(Math.abs(m.fillRgb[1] - 118) <= 2);
    assert.ok(Math.abs(m.fillRgb[2] - 109) <= 2);
    assert.ok(Math.abs(m.dataX - wantX) <= m.xReadingError + 1e-4);
    assert.ok(Math.abs(m.dataY - wantY) <= m.yReadingError + 1e-4);
  }

  await assert.rejects(() => digitizePdfVectorPage(pdfBytes, 9), /exceeds PDF page count/i);
  await assert.rejects(() => digitizePdfVectorPage(pdfBytes, 0), /1-based positive integer/i);
});

test("decodePngRgb and digitizeRasterColorBlobs decode filtered PNGs and separate two RGB series", () => {
  const width = 200;
  const height = 120;
  const rgb = new Uint8Array(width * height * 3);
  rgb.fill(255);

  const coral = [248, 118, 109];
  const teal = [0, 191, 196];

  const paintSquare = (cx, cy, half, color) => {
    for (let y = cy - half; y <= cy + half; y++) {
      for (let x = cx - half; x <= cx + half; x++) {
        const idx = (y * width + x) * 3;
        rgb[idx] = color[0];
        rgb[idx + 1] = color[1];
        rgb[idx + 2] = color[2];
      }
    }
  };

  const coralCenters = [
    [40, 90],
    [100, 60],
    [160, 30],
  ];
  const tealCenters = [
    [50, 80],
    [150, 40],
  ];
  for (const [cx, cy] of coralCenters) paintSquare(cx, cy, 3, coral);
  for (const [cx, cy] of tealCenters) paintSquare(cx, cy, 2, teal);

  rgb[(10 * width + 10) * 3] = coral[0];
  rgb[(10 * width + 10) * 3 + 1] = coral[1];
  rgb[(10 * width + 10) * 3 + 2] = coral[2];

  const png = encodePng({ width, height, colorType: 2, rawPixels: rgb, varyFilters: true });
  const decoded = decodePngRgb(png);
  assert.equal(decoded.width, width);
  assert.equal(decoded.height, height);
  assert.equal(decoded.data[(90 * width + 40) * 3], coral[0]);
  assert.equal(decoded.data[(80 * width + 50) * 3 + 2], teal[2]);

  const xAxis = calibrateAxis([
    { position: 40, value: 0.0 },
    { position: 160, value: 1.2 },
  ]);
  const yAxis = calibrateAxis([
    { position: 90, value: 0.2 },
    { position: 30, value: 0.8 },
  ]);

  const coralOut = digitizeRasterColorBlobs(png, {
    targetRgb: coral,
    tol: 30,
    minPixels: 4,
    xAxis,
    yAxis,
  });
  assert.equal(coralOut.blobs.length, 3);
  const byX = coralOut.blobs.toSorted((a, b) => a.x - b.x);
  assert.equal(byX[0].pixels, 49);
  assert.equal(byX[0].xError, 3.5);
  assert.equal(byX[0].yError, 3.5);
  assert.ok(Math.abs(byX[0].dataX - 0.0) <= byX[0].dataXError);
  assert.ok(Math.abs(byX[0].dataY - 0.2) <= byX[0].dataYError);
  assert.ok(Math.abs(byX[1].dataX - 0.6) <= byX[1].dataXError);
  assert.ok(Math.abs(byX[1].dataY - 0.5) <= byX[1].dataYError);
  assert.ok(Math.abs(byX[2].dataX - 1.2) <= byX[2].dataXError);
  assert.ok(Math.abs(byX[2].dataY - 0.8) <= byX[2].dataYError);

  const tealOut = digitizeRasterColorBlobs(decoded, {
    targetRgb: teal,
    tol: 25,
    minPixels: 4,
    xAxis,
    yAxis,
  });
  assert.equal(tealOut.blobs.length, 2);
  const tealByX = tealOut.blobs.toSorted((a, b) => a.x - b.x);
  assert.equal(tealByX[0].pixels, 25);
  assert.equal(tealByX[0].xError, 2.5);
  assert.ok(Math.abs(tealByX[0].dataX - 0.1) <= tealByX[0].dataXError);
  assert.ok(Math.abs(tealByX[1].dataX - 1.1) <= tealByX[1].dataXError);

  const palIdx = new Uint8Array([0, 1, 1, 0]);
  const palette = new Uint8Array([255, 255, 255, 10, 200, 30]);
  const indexedPng = encodePng({ width: 2, height: 2, colorType: 3, rawPixels: palIdx, palette });
  const indexedDecoded = decodePngRgb(indexedPng);
  assert.deepEqual(Array.from(indexedDecoded.data.slice(3, 6)), [10, 200, 30]);
});

test("compareClaimToDigitizedValue separates consistent, within_reading_error, and disagrees", () => {
  const exact = compareClaimToDigitizedValue({
    label: "Effect A",
    reported: "0.42",
    digitized: 0.423,
    readingError: 0.01,
  });
  assert.equal(exact.status, "consistent");
  assert.equal(exact.printedHalfStep, 0.005);
  assert.ok(Math.abs(exact.combinedTolerance - 0.015) < 1e-12);

  const within = compareClaimToDigitizedValue({
    label: "Effect B",
    reported: "0.42",
    digitized: 0.431,
    readingError: 0.01,
  });
  assert.equal(within.status, "within_reading_error");

  const clash = compareClaimToDigitizedValue({
    label: "Effect C",
    reported: "0.42",
    digitized: 0.51,
    readingError: 0.01,
  });
  assert.equal(clash.status, "disagrees");

  const belowConsistent = compareClaimToDigitizedValue({
    reported: "0.80",
    digitized: 0.72,
    readingError: 0.01,
    operator: "<",
  });
  assert.equal(belowConsistent.status, "consistent");

  const belowBorder = compareClaimToDigitizedValue({
    reported: "0.80",
    digitized: 0.804,
    readingError: 0.01,
    operator: "<",
  });
  assert.equal(belowBorder.status, "within_reading_error");

  const belowClash = compareClaimToDigitizedValue({
    reported: "0.80",
    digitized: 0.86,
    readingError: 0.01,
    operator: "<",
  });
  assert.equal(belowClash.status, "disagrees");
});

test("bin/digitize.mjs CLI runs vector, raster, compare, and rejects invalid arguments", () => {
  const dir = mkdtempSync(join(tmpdir(), "pubbug-digitize-cli-"));
  const cliPath = resolve(import.meta.dirname, "..", "bin", "digitize.mjs");
  try {
    const pdfPath = join(dir, "plot.pdf");
    const pdfBytes = buildMultiPageVectorPdf([
      "q\n0.97 0.46 0.43 rg\n147 197 6 6 re f\nQ\n",
    ]);
    writeFileSync(pdfPath, pdfBytes);

    const vecOut = JSON.parse(
      execFileSync(
        process.execPath,
        [cliPath, "vector", pdfPath, "1", "--x-refs", "100:0,200:1", "--y-refs", "100:0,200:10"],
        { encoding: "utf8" },
      ),
    );
    assert.equal(vecOut.markers.length, 1);
    assert.ok(Math.abs(vecOut.markers[0].dataX - 0.5) < 1e-6);
    assert.ok(Math.abs(vecOut.markers[0].dataY - 10) < 1e-6);

    const pngPath = join(dir, "plot.png");
    const rawRgb = new Uint8Array(40 * 40 * 3).fill(255);
    for (let y = 18; y <= 22; y++) {
      for (let x = 8; x <= 12; x++) {
        const idx = (y * 40 + x) * 3;
        rawRgb[idx] = 0;
        rawRgb[idx + 1] = 191;
        rawRgb[idx + 2] = 196;
      }
    }
    writeFileSync(pngPath, encodePng({ width: 40, height: 40, colorType: 2, rawPixels: rawRgb }));

    const rasOut = JSON.parse(
      execFileSync(
        process.execPath,
        [
          cliPath,
          "raster",
          pngPath,
          "--rgb",
          "0,191,196",
          "--tol",
          "20",
          "--x-refs",
          "0:0,20:100",
        ],
        { encoding: "utf8" },
      ),
    );
    assert.equal(rasOut.blobs.length, 1);
    assert.equal(rasOut.blobs[0].x, 10);
    assert.ok(Math.abs(rasOut.blobs[0].dataX - 50) < 1e-6);

    const cmpOut = JSON.parse(
      execFileSync(
        process.execPath,
        [
          cliPath,
          "compare",
          "--reported",
          "0.80",
          "--digitized",
          "0.91",
          "--reading-error",
          "0.02",
          "--operator",
          "<",
        ],
        { encoding: "utf8" },
      ),
    );
    assert.equal(cmpOut.status, "disagrees");

    assert.throws(
      () => execFileSync(process.execPath, [cliPath, "unknown"], { stdio: "pipe" }),
      (err) => err.status === 2,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("MCP digitize_figure tool contract and POST /api/mcp execution across all modes", async () => {
  const tool = MCP_TOOLS.find((t) => t.name === "digitize_figure");
  assert.ok(tool, "digitize_figure must be registered in MCP_TOOLS");
  assert.equal(tool.inputSchema.type, "object");
  assert.equal(tool.inputSchema.additionalProperties, false);
  assert.equal(tool.annotations.readOnlyHint, true);

  const axisRes = await mcpRoute.POST(
    jsonReq({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: {
        name: "digitize_figure",
        arguments: {
          mode: "axis_only",
          yAxisRefs: [
            { position: 0, value: 10 },
            { position: 100, value: 1000 },
          ],
          yLog: true,
          positions: [{ y: 50 }],
          claims: [{ label: "Midpoint", reported: "100", seriesIndex: 0, axis: "y", operator: "=" }],
        },
      },
    }),
  );
  assert.equal(axisRes.status, 200);
  const axisPayload = JSON.parse((await axisRes.json()).result.content[0].text);
  assert.ok(Math.abs(axisPayload.positions[0].dataY - 100) < 1e-6);
  assert.equal(axisPayload.claimChecks[0].status, "consistent");

  const pdfBytes = buildMultiPageVectorPdf([
    "q\n0.97 0.46 0.43 rg\n197 197 6 6 re f\nQ\n",
  ]);
  const vecRes = await mcpRoute.POST(
    jsonReq({
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: {
        name: "digitize_figure",
        arguments: {
          mode: "vector_pdf",
          pdfBase64: Buffer.from(pdfBytes).toString("base64"),
          page: 1,
          yAxisRefs: [
            { position: 100, value: 0 },
            { position: 200, value: 1 },
          ],
          claims: [{ label: "Bar 1", reported: "0.40", seriesIndex: 0, axis: "y", operator: "=" }],
        },
      },
    }),
  );
  assert.equal(vecRes.status, 200);
  const vecPayload = JSON.parse((await vecRes.json()).result.content[0].text);
  assert.equal(vecPayload.markers.length, 1);
  assert.equal(vecPayload.disagreementCount, 1);
  assert.equal(vecPayload.claimChecks[0].status, "disagrees");

  const rawRgb = new Uint8Array(60 * 60 * 3).fill(255);
  for (let y = 28; y <= 32; y++) {
    for (let x = 28; x <= 32; x++) {
      const idx = (y * 60 + x) * 3;
      rawRgb[idx] = 248;
      rawRgb[idx + 1] = 118;
      rawRgb[idx + 2] = 109;
    }
  }
  const pngBytes = encodePng({ width: 60, height: 60, colorType: 2, rawPixels: rawRgb });
  const rasRes = await mcpRoute.POST(
    jsonReq({
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: {
        name: "digitize_figure",
        arguments: {
          mode: "raster_png",
          pngBase64: Buffer.from(pngBytes).toString("base64"),
          targetRgb: [248, 118, 109],
          colorTolerance: 30,
          yAxisRefs: [
            { position: 50, value: 0 },
            { position: 10, value: 1 },
          ],
          claims: [{ label: "Point 0", reported: "0.50", seriesIndex: 0, axis: "y" }],
        },
      },
    }),
  );
  assert.equal(rasRes.status, 200);
  const rasPayload = JSON.parse((await rasRes.json()).result.content[0].text);
  assert.equal(rasPayload.blobs.length, 1);
  assert.equal(rasPayload.claimChecks[0].status, "consistent");

  const ssrfRes = await mcpRoute.POST(
    jsonReq({
      jsonrpc: "2.0",
      id: 4,
      method: "tools/call",
      params: {
        name: "digitize_figure",
        arguments: {
          mode: "raster_png",
          url: "http://127.0.0.1/internal.png",
          targetRgb: [248, 118, 109],
        },
      },
    }),
  );
  assert.equal(ssrfRes.status, 200);
  const ssrfJson = await ssrfRes.json();
  assert.equal(ssrfJson.result.isError, true);
  assert.match(ssrfJson.result.content[0].text, /Private or loopback URLs are not allowed/i);

  const jpgMcpRes = await mcpRoute.POST(
    jsonReq({
      jsonrpc: "2.0",
      id: 5,
      method: "tools/call",
      params: {
        name: "digitize_figure",
        arguments: {
          mode: "raster_png",
          imageBase64: SAMPLE_TWO_SERIES_JPEG_B64,
          targetRgb: [248, 118, 109],
          colorTolerance: 35,
          xAxisRefs: [
            { position: 0, value: 0 },
            { position: 32, value: 3.2 },
          ],
          claims: [{ label: "JPEG coral", reported: "1.15", seriesIndex: 0, axis: "x" }],
        },
      },
    }),
  );
  assert.equal(jpgMcpRes.status, 200);
  const jpgMcpPayload = JSON.parse((await jpgMcpRes.json()).result.content[0].text);
  assert.equal(jpgMcpPayload.blobs.length, 1);
  assert.equal(jpgMcpPayload.claimChecks[0].status, "consistent");
});

test("digitizePdfVectorPage captures stroked open-circle Bezier markers, batched subpaths, and stroked curves", async () => {
  const stream = [
    "q",
    "0.1 0.2 0.8 RG",
    circleBezierPath(120, 140, 2.7),
    "S",
    circleBezierPath(180, 170, 2.7),
    circleBezierPath(240, 210, 2.7),
    "S",
    "0.8 0.1 0.1 RG",
    "97.5 97.5 m 102.5 97.5 l 102.5 102.5 l 97.5 102.5 l h S",
    "147 100 m 153 100 l 150 105 l h S",
    "0 0 0 RG",
    "50 60 m 50 56 l S",
    "46 80 m 50 80 l S",
    "0 0.5 0 RG",
    "60 70 m 100 190 160 190 220 90 c S",
    "0.9 0.3 0.2 rg",
    circleBezierPath(280, 120, 2.5),
    circleBezierPath(310, 160, 2.5),
    "f",
    "Q",
  ].join("\n");

  const pdfBytes = buildMultiPageVectorPdf([`${stream}\n`]);
  const res = await digitizePdfVectorPage(pdfBytes, 1);

  const strokedMarkers = res.markers.filter((m) => m.paintMode === "stroke");
  const filledMarkers = res.markers.filter((m) => m.paintMode === "fill");
  assert.equal(strokedMarkers.length, 5);
  assert.equal(filledMarkers.length, 2);

  const circleXs = strokedMarkers
    .filter((m) => m.fillRgb[2] > 180)
    .map((m) => m.x)
    .toSorted((a, b) => a - b);
  assert.equal(circleXs.length, 3);
  assert.ok(Math.abs(circleXs[0] - 120) < 0.1);
  assert.ok(Math.abs(circleXs[1] - 180) < 0.1);
  assert.ok(Math.abs(circleXs[2] - 240) < 0.1);

  const filledXs = filledMarkers.map((m) => m.x).toSorted((a, b) => a - b);
  assert.ok(Math.abs(filledXs[0] - 280) < 0.1);
  assert.ok(Math.abs(filledXs[1] - 310) < 0.1);

  const greenCurveLines = res.lines.filter((ln) => ln.strokeRgb[1] > 100 && ln.strokeRgb[0] < 20);
  assert.equal(greenCurveLines.length, 8);
  assert.ok(Math.abs(greenCurveLines[0].x0 - 60) < 0.1);
  assert.ok(Math.abs(greenCurveLines[greenCurveLines.length - 1].x1 - 220) < 0.1);

  const blackTicks = res.lines.filter(
    (ln) => ln.strokeRgb[0] === 0 && ln.strokeRgb[1] === 0 && ln.strokeRgb[2] === 0,
  );
  assert.equal(blackTicks.length, 2);
});

test("digitizePdfVectorPage extracts ZapfDingbats glyph markers and axis tick text labels", async () => {
  const stream = [
    "BT /F1 8 Tf 95 40 Td (0.0) Tj ET",
    "BT /F1 8 Tf 195 40 Td (0.5) Tj ET",
    "BT /F1 8 Tf 295 40 Td (1.0) Tj ET",
    "BT /F1 8 Tf 40 100 Td (10) Tj ET",
    "BT /F1 8 Tf 40 200 Td (20) Tj ET",
    "BT /F2 6 Tf 150 150 Td (l) Tj ET",
    "BT /F2 6 Tf 250 180 Td (l) Tj ET",
  ].join("\n");

  const pdfBytes = buildFontVectorPdf(`${stream}\n`);
  const uncalibrated = await digitizePdfVectorPage(pdfBytes, 1);

  const labelTexts = new Set(uncalibrated.labels.map((l) => l.text));
  assert.ok(labelTexts.has("0.0"));
  assert.ok(labelTexts.has("0.5"));
  assert.ok(labelTexts.has("1.0"));
  assert.ok(labelTexts.has("10"));
  assert.ok(labelTexts.has("20"));

  const tick0 = uncalibrated.labels.find((l) => l.text === "0.0");
  const tick1 = uncalibrated.labels.find((l) => l.text === "1.0");
  const yTick10 = uncalibrated.labels.find((l) => l.text === "10");
  const yTick20 = uncalibrated.labels.find((l) => l.text === "20");
  assert.ok(tick0 && tick1 && yTick10 && yTick20);

  const xAxis = calibrateAxis([
    { position: tick0.x, value: 0.0 },
    { position: tick1.x, value: 1.0 },
  ]);
  const yAxis = calibrateAxis([
    { position: yTick10.y, value: 10 },
    { position: yTick20.y, value: 20 },
  ]);

  const calibrated = await digitizePdfVectorPage(pdfBytes, 1, { xAxis, yAxis });
  const glyphMarkers = calibrated.markers.filter((m) => m.paintMode === "glyph");
  assert.equal(glyphMarkers.length, 2);
  assert.deepEqual(glyphMarkers[0].fillRgb, [0, 0, 0]);
  assert.ok(glyphMarkers[0].dataX !== undefined && glyphMarkers[0].xReadingError !== undefined);
  assert.ok(glyphMarkers[0].dataY !== undefined && glyphMarkers[0].yReadingError !== undefined);
  assert.ok(glyphMarkers[1].dataX > glyphMarkers[0].dataX);
});

test("decodePngRgb decodes Adam7 interlaced RGB, 4-bit indexed PLTE, and 1-bit grayscale PNGs", () => {
  const width = 37;
  const height = 29;
  const rgb = new Uint8Array(width * height * 3).fill(255);
  const coral = [248, 118, 109];
  const teal = [0, 191, 196];
  for (let y = 6; y <= 10; y++) {
    for (let x = 8; x <= 12; x++) {
      const idx = (y * width + x) * 3;
      rgb[idx] = coral[0];
      rgb[idx + 1] = coral[1];
      rgb[idx + 2] = coral[2];
    }
  }
  for (let y = 18; y <= 22; y++) {
    for (let x = 24; x <= 28; x++) {
      const idx = (y * width + x) * 3;
      rgb[idx] = teal[0];
      rgb[idx + 1] = teal[1];
      rgb[idx + 2] = teal[2];
    }
  }

  const adam7Png = encodeAdam7RgbPng(width, height, rgb);
  const decodedAdam7 = decodePngRgb(adam7Png);
  assert.equal(decodedAdam7.width, width);
  assert.equal(decodedAdam7.height, height);
  assert.deepEqual(Array.from(decodedAdam7.data), Array.from(rgb));

  const adam7Coral = digitizeRasterColorBlobs(adam7Png, { targetRgb: coral, tol: 20 });
  assert.equal(adam7Coral.blobs.length, 1);
  assert.equal(adam7Coral.blobs[0].x, 10);
  assert.equal(adam7Coral.blobs[0].y, 8);
  assert.equal(adam7Coral.blobs[0].pixels, 25);

  const samples4 = new Uint8Array(15 * 11).fill(0);
  for (let y = 3; y <= 6; y++) {
    for (let x = 5; x <= 8; x++) {
      samples4[y * 15 + x] = 2;
    }
  }
  const palette4 = new Uint8Array([255, 255, 255, 0, 0, 0, 248, 118, 109, 0, 191, 196]);
  const png4 = encodeSubBytePng({
    width: 15,
    height: 11,
    bitDepth: 4,
    colorType: 3,
    samples: samples4,
    palette: palette4,
  });
  const blobs4 = digitizeRasterColorBlobs(png4, { targetRgb: coral, tol: 10 });
  assert.equal(blobs4.blobs.length, 1);
  assert.equal(blobs4.blobs[0].x, 6.5);
  assert.equal(blobs4.blobs[0].y, 4.5);
  assert.equal(blobs4.blobs[0].pixels, 16);

  const samples1 = new Uint8Array([1, 0, 1, 0, 0, 1, 0, 1, 1, 1, 0, 0]);
  const png1 = encodeSubBytePng({
    width: 6,
    height: 2,
    bitDepth: 1,
    colorType: 0,
    samples: samples1,
  });
  const dec1 = decodePngRgb(png1);
  assert.equal(dec1.data[0], 255);
  assert.equal(dec1.data[3], 0);
  assert.equal(dec1.data[(1 * 6 + 3) * 3], 255);
});

test("decodeRasterImageRgb, digitizeRasterImage, and CLI raster mode digitize JPEG figures", async () => {
  const jpegBytes = new Uint8Array(Buffer.from(SAMPLE_TWO_SERIES_JPEG_B64, "base64"));
  const decoded = await decodeRasterImageRgb(jpegBytes);
  assert.equal(decoded.width, 32);
  assert.equal(decoded.height, 32);

  const xAxis = calibrateAxis([
    { position: 0, value: 0 },
    { position: 32, value: 3.2 },
  ]);
  const coralRes = await digitizeRasterImage(jpegBytes, {
    targetRgb: [248, 118, 109],
    tol: 35,
    xAxis,
  });
  assert.equal(coralRes.blobs.length, 1);
  assert.ok(Math.abs(coralRes.blobs[0].x - 11.5) <= 0.5);
  assert.ok(Math.abs(coralRes.blobs[0].y - 11.5) <= 0.5);
  assert.ok(Math.abs(coralRes.blobs[0].dataX - 1.15) <= coralRes.blobs[0].dataXError);

  const tealRes = await digitizeRasterImage(jpegBytes, {
    targetRgb: [0, 191, 196],
    tol: 35,
    xAxis,
  });
  assert.equal(tealRes.blobs.length, 1);
  assert.ok(Math.abs(tealRes.blobs[0].x - 23.5) <= 0.5);
  assert.ok(Math.abs(tealRes.blobs[0].y - 19.5) <= 0.5);

  const dir = mkdtempSync(join(tmpdir(), "pubbug-digitize-jpg-"));
  const cliPath = resolve(import.meta.dirname, "..", "bin", "digitize.mjs");
  try {
    const jpgPath = join(dir, "series.jpg");
    writeFileSync(jpgPath, jpegBytes);
    const cliOut = JSON.parse(
      execFileSync(
        process.execPath,
        [cliPath, "raster", jpgPath, "--rgb", "0,191,196", "--tol", "35"],
        { encoding: "utf8" },
      ),
    );
    assert.equal(cliOut.blobs.length, 1);
    assert.ok(Math.abs(cliOut.blobs[0].x - 23.5) <= 0.5);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("digitizePdfVectorPage filters oversized filled panels, 1D hairlines, and clip paths while supporting maxMarkerSize opt-in", async () => {
  const stream = [
    "q",
    "1 1 1 rg",
    "20 20 80 60 re f",
    "0.85 0.85 0.9 rg",
    "110 20 42 12 re f",
    "0 0 0 rg",
    "50 100 m 50 106 l f",
    "60 110 m 66 110 l f",
    "10 10 300 250 re W n",
    "0.12 0.47 0.71 rg",
    circleBezierPath(120, 150, 0.8),
    "f",
    "0.84 0.15 0.16 rg",
    "160 150 4 4 re f",
    "0 0 0 RG",
    circleBezierPath(200, 150, 2.5),
    "S",
    "Q",
  ].join("\n");

  const pdfBytes = buildMultiPageVectorPdf([`${stream}\n`]);
  const defaultOut = await digitizePdfVectorPage(pdfBytes, 1);
  assert.equal(defaultOut.markers.length, 3);
  const defaultFilled = defaultOut.markers.filter((m) => m.paintMode === "fill");
  const defaultStroked = defaultOut.markers.filter((m) => m.paintMode === "stroke");
  assert.equal(defaultFilled.length, 2);
  assert.equal(defaultStroked.length, 1);
  for (const m of defaultOut.markers) {
    assert.ok(m.width > 1e-3 && m.height > 1e-3);
    assert.ok(m.width <= 24 && m.height <= 24);
  }

  const expandedOut = await digitizePdfVectorPage(pdfBytes, 1, { maxMarkerSize: 100 });
  assert.equal(expandedOut.markers.length, 5);
  assert.ok(expandedOut.markers.some((m) => Math.abs(m.width - 80) < 0.1 && Math.abs(m.height - 60) < 0.1));
  assert.ok(expandedOut.markers.some((m) => Math.abs(m.width - 42) < 0.1 && Math.abs(m.height - 12) < 0.1));

  await assert.rejects(
    () => digitizePdfVectorPage(pdfBytes, 1, { maxMarkerSize: 0 }),
    /maxMarkerSize must be a positive finite number/i,
  );
  await assert.rejects(
    () => digitizePdfVectorPage(pdfBytes, 1, { maxMarkerSize: -5 }),
    /maxMarkerSize must be a positive finite number/i,
  );
});

test("CLI --page / --max-marker-size / --min-subpath-ops and MCP digitize_figure maxMarkerSize parity", async () => {
  const dir = mkdtempSync(join(tmpdir(), "pubbug-digitize-parity-"));
  const stream = [
    "q",
    "1 1 1 rg",
    "20 20 80 60 re f",
    "0.97 0.46 0.43 rg",
    "147 197 6 6 re f",
    "Q",
  ].join("\n");
  const pdfBytes = buildMultiPageVectorPdf([`${stream}\n`]);
  try {
    const pdfPath = join(dir, "panel.pdf");
    writeFileSync(pdfPath, pdfBytes);

    const positionalOut = await runDigitizeCli(["vector", pdfPath, "1"]);
    assert.equal(positionalOut.markers.length, 1);

    const flagPageOut = await runDigitizeCli([
      "vector",
      pdfPath,
      "--page",
      "1",
      "--max-marker-size",
      "100",
      "--min-subpath-ops",
      "1",
    ]);
    assert.equal(flagPageOut.markers.length, 2);
    assert.ok(flagPageOut.markers.some((m) => Math.abs(m.width - 80) < 0.1));

    await assert.rejects(
      () => runDigitizeCli(["vector", pdfPath]),
      /requires <file\.pdf> and a 1-based <page>/i,
    );
    await assert.rejects(
      () => runDigitizeCli(["vector", pdfPath, "--page", "0"]),
      /Invalid 1-based page number/i,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }

  const defaultMcp = await mcpRoute.POST(
    jsonReq({
      jsonrpc: "2.0",
      id: 10,
      method: "tools/call",
      params: {
        name: "digitize_figure",
        arguments: {
          mode: "vector_pdf",
          pdfBase64: Buffer.from(pdfBytes).toString("base64"),
          page: 1,
        },
      },
    }),
  );
  assert.equal(defaultMcp.status, 200);
  const defaultPayload = JSON.parse((await defaultMcp.json()).result.content[0].text);
  assert.equal(defaultPayload.markers.length, 1);

  const expandedMcp = await mcpRoute.POST(
    jsonReq({
      jsonrpc: "2.0",
      id: 11,
      method: "tools/call",
      params: {
        name: "digitize_figure",
        arguments: {
          mode: "vector_pdf",
          pdfBase64: Buffer.from(pdfBytes).toString("base64"),
          page: 1,
          maxMarkerSize: 100,
        },
      },
    }),
  );
  assert.equal(expandedMcp.status, 200);
  const expandedPayload = JSON.parse((await expandedMcp.json()).result.content[0].text);
  assert.equal(expandedPayload.markers.length, 2);

  const invalidMcp = await mcpRoute.POST(
    jsonReq({
      jsonrpc: "2.0",
      id: 12,
      method: "tools/call",
      params: {
        name: "digitize_figure",
        arguments: {
          mode: "vector_pdf",
          pdfBase64: Buffer.from(pdfBytes).toString("base64"),
          page: 1,
          maxMarkerSize: -10,
        },
      },
    }),
  );
  assert.equal(invalidMcp.status, 200);
  const invalidJson = await invalidMcp.json();
  assert.equal(invalidJson.result.isError, true);
});
