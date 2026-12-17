import assert from "node:assert/strict";
import { deflateSync } from "node:zlib";
import { test } from "node:test";
import { require } from "./load-engine.mjs";

const { scanGrayCopyMove } = require("../src/lib/forensics/panel-challenge.ts");
const { decodePngToGray, decodeImageBufferToGray } = require("../src/lib/forensics/image-decode.ts");
const {
  SAMPLE_CLINICAL_TABLE_TEXT,
  scanClinicalAndMatrixTables,
} = require("../src/lib/forensics/clinical-tables.ts");
const { MCP_TOOLS } = require("../src/lib/mcp-tools.ts");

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

function makeChunk(type, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 4, "ascii");
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}

function encodeGrayPng(width, height, gray) {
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
      raw[y * (width + 1) + 1 + x] = Math.max(0, Math.min(255, Math.round(gray[y * width + x])));
    }
  }
  const idat = deflateSync(raw);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    makeChunk("IHDR", ihdr),
    makeChunk("IDAT", idat),
    makeChunk("IEND", Buffer.alloc(0)),
  ]);
}

test("decodePngToGray and scanGrayCopyMove catch cloned blot patch and beat 16 shift controls", async () => {
  const w = 240;
  const h = 160;
  const pixels = new Float32Array(w * h);
  let seed = 1337;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967295;
  };
  for (let i = 0; i < pixels.length; i++) {
    pixels[i] = 195 + rand() * 30;
  }
  for (let y = 20; y < 96; y++) {
    for (let x = 20; x < 92; x++) {
      const dx1 = x - 44;
      const dy1 = y - 48;
      const dx2 = x - 72;
      const dy2 = y - 66;
      const band1 = Math.exp(-(dx1 * dx1) / 85 - (dy1 * dy1) / 45) * 155;
      const band2 = Math.exp(-(dx2 * dx2) / 70 - (dy2 * dy2) / 38) * 130;
      const texture = (rand() - 0.5) * 32;
      pixels[y * w + x] = Math.max(8, Math.min(248, 215 - band1 - band2 + texture));
    }
  }
  for (let py = 0; py < 76; py++) {
    for (let px = 0; px < 72; px++) {
      pixels[(20 + py) * w + (122 + px)] = pixels[(20 + py) * w + (20 + px)];
    }
  }

  const png = encodeGrayPng(w, h, pixels);
  const decoded = decodePngToGray(new Uint8Array(png));
  assert.equal(decoded.width, w);
  assert.equal(decoded.height, h);

  const viaAuto = await decodeImageBufferToGray(new Uint8Array(png));
  assert.equal(viaAuto.width, w);

  const hits = scanGrayCopyMove(viaAuto, { maxHits: 5 });
  assert.ok(hits.length > 0, "Expected at least one copy-move hit");
  const strong = hits.filter((hit) => hit.challenge.status === "beats_displaced_controls");
  assert.ok(strong.length > 0, "Expected a hit that strictly beats all 16 displaced controls");
  assert.ok(strong[0].score > 0.95);
});

test("MCP tool catalog exposes scan_image, scan_tables, and URL-capable xray_spreadsheet", () => {
  const byName = new Map(MCP_TOOLS.map((t) => [t.name, t]));
  assert.ok(byName.has("scan_image"), "scan_image tool missing from MCP_TOOLS");
  assert.ok(byName.has("scan_tables"), "scan_tables tool missing from MCP_TOOLS");
  const xray = byName.get("xray_spreadsheet");
  assert.ok(xray, "xray_spreadsheet tool missing");
  assert.ok(xray.inputSchema.properties.url, "xray_spreadsheet should accept url");
  assert.ok(xray.inputSchema.properties.xlsxBase64, "xray_spreadsheet should accept xlsxBase64");

  const tableOut = scanClinicalAndMatrixTables(SAMPLE_CLINICAL_TABLE_TEXT);
  assert.ok(tableOut.tablesParsed >= 1);
  assert.ok(tableOut.findings.length >= 1, "Expected clinical/matrix table contradictions");
});
