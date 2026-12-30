import test from "node:test";
import assert from "node:assert/strict";
import zlib from "node:zlib";
import { require as tsRequire } from "./load-engine.mjs";

const { analyzeXlsxBuffer } = tsRequire("../src/lib/forensics/xray-sheet.ts");

function buildZip(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const [name, content] of Object.entries(entries)) {
    const nameBuf = Buffer.from(name, "utf8");
    const rawBuf = Buffer.from(content, "utf8");
    const compBuf = zlib.deflateRawSync(rawBuf);
    const crc = crc32(rawBuf);

    const local = Buffer.alloc(30 + nameBuf.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(8, 8);
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(compBuf.length, 18);
    local.writeUInt32LE(rawBuf.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    nameBuf.copy(local, 30);

    localParts.push(local, compBuf);

    const central = Buffer.alloc(46 + nameBuf.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(compBuf.length, 20);
    central.writeUInt32LE(rawBuf.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    nameBuf.copy(central, 46);
    centralParts.push(central);

    offset += local.length + compBuf.length;
  }

  const centralSize = centralParts.reduce((s, b) => s + b.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(Object.keys(entries).length, 8);
  eocd.writeUInt16LE(Object.keys(entries).length, 10);
  eocd.writeUInt32LE(centralSize, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  const buf = Buffer.concat([...localParts, ...centralParts, eocd]);
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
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

function colRef(colIdx) {
  let n = colIdx + 1;
  let out = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

function makeSheetXml(rows) {
  const rowXml = rows
    .map((cells, rIdx) => {
      const rNum = rIdx + 1;
      const cellXml = cells
        .map((cell, cIdx) => {
          if (cell === null || cell === undefined) return "";
          const ref = `${colRef(cIdx)}${rNum}`;
          if (typeof cell === "object" && cell.f) {
            return `<c r="${ref}"><f>${cell.f}</f><v>${cell.v}</v></c>`;
          }
          if (typeof cell === "number") {
            return `<c r="${ref}"><v>${cell}</v></c>`;
          }
          return `<c r="${ref}" t="inlineStr"><is><t>${String(cell)
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")}</t></is></c>`;
        })
        .join("");
      return `<row r="${rNum}">${cellXml}</row>`;
    })
    .join("");
  return `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rowXml}</sheetData></worksheet>`;
}

function makeWorkbook(sheets) {
  const entries = {};
  const sheetTags = [];
  const relTags = [];
  sheets.forEach((s, idx) => {
    const id = idx + 1;
    sheetTags.push(`<sheet name="${s.name}" sheetId="${id}" r:id="rId${id}"/>`);
    relTags.push(
      `<Relationship Id="rId${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${id}.xml"/>`,
    );
    entries[`xl/worksheets/sheet${id}.xml`] = makeSheetXml(s.rows);
  });
  entries["xl/workbook.xml"] =
    `<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheetTags.join("")}</sheets></workbook>`;
  entries["xl/_rels/workbook.xml.rels"] =
    `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${relTags.join("")}</Relationships>`;
  return buildZip(entries);
}

test("LagouSage/NoFake audit_formulas: catches vertical wrong-column formula reference discontinuity", async () => {
  const ab = makeWorkbook([
    {
      name: "Figure 4",
      rows: [
        ["Condition", "PHF1_Exp1", "GAPDH_Exp1", "GAPDH_Exp2", "Norm_Exp1"],
        ["Scramble", 10653.631, 1.994, 1.78, { f: "B2/C2", v: 5342.844 }],
        ["siRNA", 16365.966, 1.451, 1.0, { f: "B3/D3", v: 16365.966 }],
        ["KRI", 11972.995, 1.124, 1.0, { f: "B4/C4", v: 10652.131 }],
        ["siRNA+KRI", 21179.652, 1.0, 1.1, { f: "B5/C5", v: 21179.652 }],
      ],
    },
  ]);
  const rep = await analyzeXlsxBuffer(ab, "ali-pattern.xlsx");
  const hits = rep.anomalies.filter(
    (a) => a.kind === "formula_reference_discontinuity",
  );
  assert.equal(hits.length, 1);
  assert.equal(hits[0].location, "Figure 4!E3");
  assert.match(hits[0].title, /B3\/D3/);
  assert.match(hits[0].title, /=B3\/C3/);
});

test("LagouSage/NoFake audit_formulas: zero FPs on horizontal alternating (raw, 100-raw) pairs and algebraically equivalent formulas", async () => {
  const ab = makeWorkbook([
    {
      name: "S5B Fig",
      rows: [
        ["Row", "Raw1", "Comp1", "Raw2", "Comp2", "Raw3", "Comp3"],
        ["R1", 41, { f: "100-B2", v: 59 }, 16, { f: "100-D2", v: 84 }, 18, { f: "100-F2", v: 82 }],
        ["R2", 53, { f: "100-B3", v: 47 }, 10, { f: "100-D3", v: 90 }, 27, { f: "100-F3", v: 73 }],
        ["R3", 48, { f: "100-B4", v: 52 }, 21, { f: "100-D4", v: 79 }, 15, { f: "100-F4", v: 85 }],
      ],
    },
    {
      name: "Equivalent",
      rows: [
        ["X", "Y", "Ratio"],
        [10, 2, { f: "A2/B2", v: 5 }],
        [12, 3, { f: "(A3)/(B3)", v: 4 }],
        [15, 5, { f: "A4/B4", v: 3 }],
      ],
    },
  ]);
  const rep = await analyzeXlsxBuffer(ab, "benign-formulas.xlsx");
  assert.equal(
    rep.anomalies.filter((a) => a.kind === "formula_reference_discontinuity").length,
    0,
  );
});

test("LagouSage/NoFake joint: catches short cross-sheet and stacked multi-column row-record copies", async () => {
  const ab = makeWorkbook([
    {
      name: "5A",
      rows: [
        ["Spike", null, null, null, null],
        ["DPV", "V1", "V2", "V3", "V4"],
        [14, 16.16728, 1857.769, 4.29763, 267.967],
        [28, 111.0808, 21380.8, 344.3056, 1118.31],
        [42, 2872.226, 26993.76, 4919.059, 31357.47],
        [56, 26061.58, 8416.054, 19194.08, 2045.661],
        [null, null, null, null, null],
        ["RBD", null, null, null, null],
        ["DPV", "V1", "V2", "V3", "V4"],
        [14, 7.392744, 451.3378, 1.0, 1.0],
        [28, 33.13922, 8688.221, 168.684, 279.8615],
        [42, 299.8328, 12023.41, 2182.279, 7945.543],
        [56, 7612.8, 3268.676, 8861.152, 68.44],
      ],
    },
    {
      name: "5D",
      rows: [
        ["Spike", null, null, null, null],
        ["DPV", "V1", "V2", "V3", "V4"],
        [14, 273.1, 10129.4, 2014.2, 7748.6],
        [28, 650.2, 27802.1, 12745.3, 4640.5],
        [42, 7271.4, 25299.8, 23032.7, 21216.9],
        [56, 12021.3, 17006.2, 10258.1, 2505.4],
        [null, null, null, null, null],
        ["RBD", null, null, null, null],
        ["DPV", "V1", "V2", "V3", "V4"],
        [14, 7.392744, 451.3378, 1.0, 1.0],
        [28, 33.13922, 8688.221, 168.684, 279.8615],
        [42, 299.8328, 12023.41, 2182.279, 7945.543],
        [56, 7612.8, 3268.676, 8861.152, 68.44],
      ],
    },
    {
      name: "Fig. S10",
      rows: [
        ["size", "IPM1", "IPM2", "IPM3", "LNP1"],
        [1, 96.6, 93.84, 94.73, 100.9],
        [2, 89.91, 88.8, 88.0, 100.1],
        [3, 92.13, 91.38, 90.48, 100.2],
        [4, 88.7, 88.3, 87.17, 101.0],
        [null, null, null, null, null],
        ["PDI", "IPM1", "IPM2", "IPM3", "LNP1"],
        [1, 96.6, 93.84, 94.73, 100.9],
        [2, 89.91, 88.8, 88.0, 100.1],
        [3, 92.13, 91.38, 90.48, 100.2],
        [4, 88.7, 88.3, 87.17, 101.0],
      ],
    },
  ]);

  const rep = await analyzeXlsxBuffer(ab, "short-blocks.xlsx");
  const hits = rep.anomalies.filter((a) => a.kind === "joint_row_record_reuse");
  assert.equal(hits.length, 2);
  assert.ok(hits.some((h) => h.location.includes("5A!") && h.location.includes("5D!")));
  assert.ok(hits.some((h) => h.location.includes("Fig. S10!A2:E5") && h.location.includes("Fig. S10!A8:E11")));
});

test("LagouSage/NoFake joint: zero FPs on main-vs-supplement cohorts, same-entity cross-sheet replots, linear grids, and scattered summary rows", async () => {
  const sharedRows = [
    ["Entity", "M1", "M2", "M3", "M4"],
    ["WM", 17.0922, 14.9242, 13.1262, 21.3711],
    ["SpWM", 26.433, 25.3919, 19.9615, 28.3315],
    ["PWM", 19.2079, 29.8483, 19.0218, 33.7259],
    ["SWM", 16.9017, 28.0157, 22.3207, 32.6621],
  ];
  const ab = makeWorkbook([
    { name: "Figure 6a", rows: sharedRows },
    { name: "Figure 6d", rows: sharedRows },
    { name: "Figure S1", rows: sharedRows },
    {
      name: "LinearGrid",
      rows: [
        ["X", "Y1", "Y2", "Y3"],
        [0.1, 1.1, 2.1, 3.1],
        [0.2, 1.2, 2.2, 3.2],
        [0.3, 1.3, 2.3, 3.3],
        [0.4, 1.4, 2.4, 3.4],
        [null, null, null, null],
        [0.1, 1.1, 2.1, 3.1],
        [0.2, 1.2, 2.2, 3.2],
        [0.3, 1.3, 2.3, 3.3],
        [0.4, 1.4, 2.4, 3.4],
      ],
    },
    {
      name: "ScatteredSummary",
      rows: [
        ["Metric", "G1", "G2", "G3", "G4"],
        ["Other1", 0.2803, 0.4004, 0.4103, 0.4777],
        ["Other2", 0.3737, 0.3773, 0.2683, 0.0657],
        ["HSC", 0.8181, 0.7495, 0.7072, 0.9044],
        [null, null, null, null, null],
        ["Other3", 0.3043, 0.4176, 0.4364, 0.5044],
        ["Other4", 0.3873, 0.3911, 0.2966, 0.0906],
        ["HSC", 0.8227, 0.7562, 0.7143, 0.9068],
        [null, null, null, null, null],
        ["Other5", 0.5273, 0.6791, 0.7377, 0.4915],
        ["Other6", 0.5308, 0.5576, 0.5801, 0.2445],
        ["HSC", 0.8644, 0.8681, 0.7815, 0.7068],
        [null, null, null, null, null],
        ["Summary_HSC_1", 0.8181, 0.7495, 0.7072, 0.9044],
        ["Summary_HSC_2", 0.8227, 0.7562, 0.7143, 0.9068],
        ["Summary_HSC_3", 0.8644, 0.8681, 0.7815, 0.7068],
      ],
    },
    {
      name: "GeoAxisA",
      rows: [
        ["TMR1", "Val1", "TMR2", "Val2", "TMR3", "Val3"],
        [1.0, 0, 1.0, 0, 1.0, 0],
        [1.1498, 0, 1.1498, 0, 1.1498, 0],
        [1.3219, 0, 1.3219, 0, 1.3219, 0],
        [1.5199, 0, 1.5199, 0, 1.5199, 0],
        [1.7475, 0, 1.7475, 0, 1.7475, 0],
      ],
    },
    {
      name: "GeoAxisB",
      rows: [
        ["TMR1", "Val1", "TMR2", "Val2", "TMR3", "Val3"],
        [1.0, 0, 1.0, 0, 1.0, 0],
        [1.1498, 0, 1.1498, 0, 1.1498, 0],
        [1.3219, 0, 1.3219, 0, 1.3219, 0],
        [1.5199, 0, 1.5199, 0, 1.5199, 0],
        [1.7475, 0, 1.7475, 0, 1.7475, 0],
      ],
    },
    {
      name: "StepDiagA",
      rows: [
        ["X1", "E1", "X2", "E2"],
        [1.0, 4.92, 1.0, 1.36],
        [1.5, 4.92, 1.5, 1.36],
        [2.0, 5.2, 2.0, 1.64],
        [2.5, 5.2, 2.5, 1.64],
      ],
    },
    {
      name: "StepDiagB",
      rows: [
        ["X1", "E1", "X2", "E2"],
        [1.0, 4.92, 1.0, 1.36],
        [1.5, 4.92, 1.5, 1.36],
        [2.0, 5.2, 2.0, 1.64],
        [2.5, 5.2, 2.5, 1.64],
      ],
    },
  ]);
  const rep = await analyzeXlsxBuffer(ab, "benign-joint.xlsx");
  assert.equal(
    rep.anomalies.filter((a) => a.kind === "joint_row_record_reuse").length,
    0,
  );
});
