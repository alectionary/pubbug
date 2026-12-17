import assert from "node:assert/strict";
import test from "node:test";
import { require } from "./load-engine.mjs";

const {analyzeSheets,parseDelimited} = require("../src/lib/forensics/spreadsheet.ts");
const {analyzeXlsxBuffer,analyzeCsvText} = require("../src/lib/forensics/xray-sheet.ts");
const scan = rows => analyzeSheets([{name:"Example",rows}],"example.csv");
const signal = Array.from({length:32},(_,i) => i*7%31);

test("offsets retain magnitude, residuals and actual row coordinates",()=>{
  const report=scan([["First","Second"],...signal.map((v,i)=>[v,v+100000+(i===5?0.00001:0)])]);
  const f=report.findings[0];
  assert.ok(f.maxResidual>0);
  assert.match(f.summary,/100000/);
  assert.doesNotMatch(f.draft,/ equals /);
  assert.ok(f.excelFormula.includes(String(f.intercept)));
  assert.equal(parseDelimited("A,B\n\n1,2")[0].rows[2][1],2);
});
test("gaps do not generate a claim that the full Excel range agrees",()=>{
  const report=scan([["First","Second"],...signal.map((v,i)=>[v,i===8?null:v])]);
  assert.equal(report.findings.length,0);
  assert.match(report.notes.join(" "),/gap/i);
});
test("incomplete coverage cannot produce an unqualified clean result",()=>{
  assert.throws(()=>parseDelimited("1,2\n".repeat(50001)),/50,000/);
  assert.throws(()=>parseDelimited('A,B\n"one\ntwo",2'),/quoted/i);
  assert.throws(()=>scan([Array(201).fill(1)]),/200/);
  const report=scan([Array.from({length:12},(_,i)=>'Group '+i),...signal.map(v=>Array(12).fill(v))]);
  assert.match(report.notes.join(" "),/60 of 66/);
});
test("power comparisons use the same units in the formula and result",()=>{
  for (const [j,v,p,scale] of [["A","V","mW",1000],["mA","V","W",0.001],["mA","mV","mW",0.001]]) {
    const rows=[["Current density ("+j+" cm-2)","Voltage ("+v+")","Power density ("+p+" cm-2)"],[0,0,0],...Array.from({length:10},(_,i)=>[i+1,20-i,(i+1)*(20-i)*scale*1.05])];
    const f=scan(rows).findings.find(x=>x.kind==="joule_violation");
    assert.equal(f.startRow,3);
    assert.ok(f.excelFormula.includes("*"+scale));
    assert.ok(Math.abs(f.maxResidual-0.05)<1e-10);
    for(const row of rows.slice(2))row[2]=row[0]*row[1]*scale;
    assert.equal(scan(rows).findings.length,0);
  }
});
test("multi-triplet power sheets scan beyond the first triplet and track clean controls",()=>{
  const rows=[
    ["Clean A",null,null,"Inflated B",null,null,"Inflated C",null,null],
    [
      "Current density (A/cm2)","Voltage (V)","Power density (W/cm2)",
      "Current density (A/cm2)","Voltage (V)","Power density (W/cm2)",
      "Current density (A/cm2)","Voltage (V)","Power density (W/cm2)",
    ],
    ...Array.from({length:12},(_,i)=>{
      const j=(i+1)*0.1;
      const v=0.9-i*0.04;
      const p=j*v;
      return [j,v,p, j,v,p*1.05, j,v,p*1.08];
    }),
  ];
  const rep=scan(rows);
  const joules=rep.findings.filter(x=>x.kind==="joule_violation");
  assert.equal(joules.length,2);
  assert.equal(joules[0].colA,"D");
  assert.match(joules[0].headerA,/Inflated B/);
  assert.equal(joules[1].colA,"G");
  assert.match(joules[1].headerA,/Inflated C/);
  assert.equal(rep.jouleTripletsChecked,3);
  assert.equal(rep.cleanJouleTriplets,1);
  assert.match(rep.notes.join(" "),/1 of 3 power-density sweeps/);
});
test("dense clean polarization logs with near-zero rounding tails do not trigger false positives",()=>{
  const rows=[
    ["Current density (A/cm2)","Voltage (V)","Power density (W/cm2)"],
    ...Array.from({length:200},(_,i)=>{
      const j=(i+1)*0.005;
      const v=0.95-i*0.002;
      const p=i<6?Number((j*v*1.06).toFixed(4)):j*v;
      return [j,v,p];
    }),
  ];
  const rep=scan(rows);
  assert.equal(rep.findings.filter(x=>x.kind==="joule_violation").length,0);
  assert.equal(rep.jouleTripletsChecked,1);
  assert.equal(rep.cleanJouleTriplets,1);
});
test("non-monotonic voltage signals are scanned while uniform triangular potential ramps are skipped",()=>{
  const noisy=Array.from({length:40},(_,i)=>Math.sin(i*0.7)*10+((i*13)%7)*0.4);
  const vRows=[
    ["Time (s)","Device A","Device B","Control C"],
    ["Time (s)","Voltage (mV)","Voltage (mV)","Voltage (mV)"],
    ...noisy.map((v,i)=>[i*5,Number(v.toFixed(5)),Number((v*0.5746).toFixed(5)),Math.cos(i*0.5)*3+((i*5)%11)*0.2]),
  ];
  const vRep=scan(vRows);
  const hit=vRep.findings.find(x=>x.kind==="affine_scaling");
  assert.ok(hit);
  assert.equal(hit.colA,"B");
  assert.equal(hit.colB,"C");
  assert.equal(vRep.cleanSignalPairs,2);
  assert.equal(vRep.signalPairsChecked,3);

  const tri=[...Array.from({length:20},(_,i)=>Number((i*0.05).toFixed(3))),...Array.from({length:20},(_,i)=>Number(((19-i)*0.05).toFixed(3)))];
  const cvRows=[
    ["Run 1 Potential (V)","Run 2 Potential (V)"],
    ...tri.map(v=>[v,v]),
  ];
  assert.equal(scan(cvRows).findings.length,0);
});
test("sparse group headers unlock paired columns and load-sweep P = I^2 R consistency",()=>{
  const rows=[
    [null,"With light",null,"Without light",null],
    ["Load resistance (kΩ)","Current density (μA cm-2)","Power density (μW cm-2)","Current density (μA cm-2)","Power density (μW cm-2)"],
    ...Array.from({length:32},(_,i)=>{
      const r=i*5;
      const i1=17*Math.exp(-i*0.08)+((i*7)%5)*0.03;
      const p1=Math.sin((i+1)*0.11)*0.9+0.2+((i*11)%7)*0.015;
      return [r,Number(i1.toFixed(5)),Number(p1.toFixed(5)),Number((i1*0.7288).toFixed(5)),Number((p1*0.61).toFixed(5))];
    }),
  ];
  const rep=scan(rows);
  assert.ok(rep.findings.some(x=>x.kind==="affine_scaling"&&x.colA==="C"&&x.colB==="E"));
  const law=rep.findings.find(x=>x.kind==="joule_violation");
  assert.ok(law);
  assert.match(law.summary,/P = I²R/);
  assert.match(law.excelFormula,/\^2\)/);
  const okRows=rows.map((row,idx)=>idx<2?row:[row[0],row[1],row[2],row[3],Number((row[2]*0.7288*0.7288).toFixed(5))]);
  assert.equal(scan(okRows).findings.filter(x=>x.kind==="joule_violation").length,0);
});
test("propagated condition headers containing % do not mask measured signal columns",()=>{
  const rows=[
    [null,"water fractions: 95%",null,null,"water fractions: 50%",null],
    ["Wavelength (nm)","0 min","2 min","6 min","0 min","2 min"],
    ...Array.from({length:36},(_,i)=>{
      const base=Math.sin(i*0.35)*5+((i*9)%7)*0.3;
      const ctrl=Math.cos(i*0.4)*4+((i*5)%11)*0.25;
      const ctrl2=Math.sin(i*0.2)*3+((i*3)%13)*0.2;
      return [375+i*5,Number(base.toFixed(4)),Number((base*0.59).toFixed(4)),Number(ctrl.toFixed(4)),Number(ctrl2.toFixed(4)),Number((ctrl2*0.4+ctrl*0.6).toFixed(4))];
    }),
  ];
  const rep=scan(rows);
  const hit=rep.findings.find(x=>x.kind==="affine_scaling");
  assert.ok(hit);
  assert.equal(hit.colA,"B");
  assert.equal(hit.colB,"C");
  assert.match(hit.headerA,/water fractions: 95%/);
  assert.match(hit.headerB,/water fractions: 95%/);
});
test("group labels with single letters do not shadow leaf units and superscript area units match",()=>{
  const rows=[
    ["Clean A",null,null,"Sample J",null,null],
    [
      "Current density (mA/cm²)","Voltage (V)","Power density (mW/cm²)",
      "Current density (mA/cm²)","Voltage (V)","Power density (mW/cm²)",
    ],
    ...Array.from({length:12},(_,i)=>{
      const j=(i+1)*10;
      const v=0.9-i*0.04;
      const p=j*v;
      return [j,v,p, j,v,p*1.06];
    }),
  ];
  const rep=scan(rows);
  const joules=rep.findings.filter(x=>x.kind==="joule_violation");
  assert.equal(joules.length,1);
  assert.equal(joules[0].colA,"D");
  assert.equal(rep.jouleTripletsChecked,2);
  assert.equal(rep.cleanJouleTriplets,1);

  const mismatchedArea=[
    ["Current density (mA/cm²)","Voltage (V)","Power density (mW/m²)"],
    ...Array.from({length:10},(_,i)=>[10*(i+1),0.8,10*(i+1)*0.8*1.1]),
  ];
  assert.equal(scan(mismatchedArea).findings.filter(x=>x.kind==="joule_violation").length,0);
});
test("omega-only resistance header works and multi-resistance sheets do not cross-compare",()=>{
  const rows=[
    [null,"Cond 1",null,"Cond 2",null],
    ["R (kΩ)","Current density (μA cm-2)","Power density (μW cm-2)","Current density (μA cm-2)","Power density (μW cm-2)"],
    ...Array.from({length:20},(_,i)=>{
      const r=(i+1)*5;
      const i1=12*Math.exp(-i*0.05);
      const p1=0.8+i*0.04;
      return [r,Number(i1.toFixed(5)),Number(p1.toFixed(5)),Number((i1*0.7).toFixed(5)),Number((p1*0.65).toFixed(5))];
    }),
  ];
  assert.equal(scan(rows).findings.filter(x=>x.kind==="joule_violation").length,1);

  const separateR=[
    ["R1 (kΩ)","Current density (μA cm-2)","Power density (μW cm-2)","R2 (kΩ)","Current density (μA cm-2)","Power density (μW cm-2)"],
    ...Array.from({length:20},(_,i)=>{
      const r1=(i+1)*5;
      const r2=(i+1)*10;
      const i1=12*Math.exp(-i*0.05);
      const i2=8*Math.exp(-i*0.05);
      return [r1,i1,i1*i1*r1*0.001,r2,i2,i2*i2*r2*0.001];
    }),
  ];
  assert.equal(scan(separateR).findings.filter(x=>x.kind==="joule_violation").length,0);
});
test("two-row potential unit header still skips uniform triangular CV ramps",()=>{
  const tri=[...Array.from({length:20},(_,i)=>Number((i*0.05).toFixed(3))),...Array.from({length:20},(_,i)=>Number(((19-i)*0.05).toFixed(3)))];
  const rows=[
    ["Run 1 Potential","Run 2 Potential"],
    ["V","V"],
    ...tri.map(v=>[v,v]),
  ];
  assert.equal(scan(rows).findings.length,0);
});

function buildStoredZip(files) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;
  for (const [name, text] of files) {
    const nameBuf = Buffer.from(name, "utf8");
    const dataBuf = Buffer.from(text, "utf8");
    const local = Buffer.alloc(30 + nameBuf.length + dataBuf.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt32LE(dataBuf.length, 18);
    local.writeUInt32LE(dataBuf.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    nameBuf.copy(local, 30);
    dataBuf.copy(local, 30 + nameBuf.length);
    localParts.push(local);

    const central = Buffer.alloc(46 + nameBuf.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt32LE(dataBuf.length, 20);
    central.writeUInt32LE(dataBuf.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    nameBuf.copy(central, 46);
    centralParts.push(central);
    offset += local.length;
  }
  const cdBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  const out = Buffer.concat([...localParts, cdBuf, eocd]);
  return out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength);
}

test("xray-sheet skips self-closing empty XML cells without shifting column letters and computes within-group mean shift", async () => {
  const rowXml = [];
  rowXml.push('<row r="1"><c r="A1" t="s"><v>0</v></c></row>');
  rowXml.push('<row r="2"><c r="A2" t="s"><v>1</v></c><c r="B2" t="s"><v>2</v></c><c r="BM2" t="s"><v>3</v></c></row>');
  for (let i = 0; i < 12; i++) {
    const r = i + 3;
    const t = Number((i * 6.5).toFixed(3));
    const hi1 = Number((30 + Math.sin(i * 0.7) * 4).toFixed(4));
    const hi2 = Number((28 + Math.cos(i * 0.6) * 3).toFixed(4));
    const lo = Number((10 + Math.sin(i * 0.9) * 2).toFixed(4));
    const tilLo = Number((4 + Math.sin(i * 1.1) * 1.5).toFixed(4));
    const tilHi = Number((9 + Math.cos(i * 0.8) * 1.8).toFixed(4));
    // Styled self-closing empty cells AV..BL precede BM..BO (matching Excel sparse-group exports).
    rowXml.push(
      `<row r="${r}">` +
      `<c r="A${r}"><v>${t}</v></c>` +
      `<c r="B${r}"><v>${hi1}</v></c>` +
      `<c r="C${r}"><v>${hi2}</v></c>` +
      `<c r="D${r}"><v>${lo}</v></c>` +
      `<c r="E${r}"><v>${lo}</v></c>` +
      `<c r="AV${r}" s="1"/>` +
      `<c r="AW${r}" s="1"/>` +
      `<c r="BM${r}"><v>${tilLo}</v></c>` +
      `<c r="BN${r}"><v>${tilHi}</v></c>` +
      `<c r="BO${r}"><v>${tilLo}</v></c>` +
      `</row>`,
    );
  }
  const ab = buildStoredZip([
    ["xl/workbook.xml", '<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>'],
    ["xl/_rels/workbook.xml.rels", '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>'],
    ["xl/sharedStrings.xml", '<?xml version="1.0"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><si><t>Extended Data Figure 1c</t></si><si><t>Time (min)</t></si><si><t>Control Group</t></si><si><t>TIL Treg</t></si></sst>'],
    ["xl/worksheets/sheet1.xml", `<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rowXml.join("")}</sheetData></worksheet>`],
  ]);
  const xr = await analyzeXlsxBuffer(ab, "sparse_groups.xlsx");
  const clones = xr.anomalies.filter((a) => a.kind === "cloned_column");
  assert.equal(clones.length, 2);
  const bmClone = clones.find((a) => a.location === "Sheet1!BM:BM & BO:BO");
  assert.ok(bmClone, "BM === BO must not be shifted onto empty column AV");
  assert.equal(bmClone.severity, "HIGH");
  assert.equal(bmClone.meta?.withinGroup, true);
  assert.equal(bmClone.meta?.groupRawN, 3);
  assert.equal(bmClone.meta?.groupDedupN, 2);
  assert.ok((bmClone.meta?.groupMeanShift ?? 0) > 0, "removing low-value duplicate raises group mean");

  const ctrlClone = clones.find((a) => a.location === "Sheet1!D:D & E:E");
  assert.ok(ctrlClone);
  assert.equal(ctrlClone.severity, "HIGH");
  assert.equal(ctrlClone.meta?.groupRawN, 4);
  assert.equal(ctrlClone.meta?.groupDedupN, 3);
  assert.ok((ctrlClone.meta?.groupMeanShift ?? 0) > 0);
});

test("xray-sheet keeps cross-condition clones CRITICAL while calibrating within-group duplicates to HIGH", () => {
  const lines = ["GroupA,GroupB"];
  for (let i = 0; i < 12; i++) {
    const v = Number((5 + Math.sin(i * 0.9) * 3).toFixed(4));
    lines.push(`${v},${v}`);
  }
  const rep = analyzeCsvText(lines.join("\n"), "cross_group.csv");
  const clone = rep.anomalies.find((a) => a.kind === "cloned_column");
  assert.ok(clone);
  assert.equal(clone.severity, "CRITICAL");
  assert.equal(clone.meta?.withinGroup, false);
});

test("spreadsheet baseline note qualifies cross-header pairs when partial_splice catches same-header duplicates", () => {
  const rows = [
    ["Group A", "Group A", "Group B"],
    ...Array.from({ length: 20 }, (_, i) => {
      const a = Number((10 + Math.sin(i * 0.8) * 3 + ((i * 7) % 5) * 0.2).toFixed(4));
      const b = Number((20 + Math.cos(i * 0.6) * 4 + ((i * 5) % 7) * 0.3).toFixed(4));
      return [a, a, b];
    }),
  ];
  const rep = scan(rows);
  assert.ok(rep.findings.some((f) => f.kind === "partial_splice"));
  const baselineNote = rep.notes.find((n) => n.startsWith("Negative-control baseline:"));
  assert.ok(baselineNote);
  assert.match(baselineNote, /cross-header signal pairs/);
  assert.match(baselineNote, /1 additional partial\/same-header splice flagged/);
});

test("xray-sheet catches oversampled smooth affine-scaled spectra as CRITICAL and skips rounded linear ramps", () => {
  // Build an oversampled smooth non-monotonic FTIR-like curve (low 2nd-diff sign-change rate ~10-15%)
  // paired with an exact affine transform (1.5625 * R - 47.1875), plus two 2-dp rounded linear capacity ramps.
  const lines = ["Wavenumber,cap_1,cap_2,slice_4,slice_7,slice_5"];
  for (let i = 0; i < 200; i++) {
    const wn = (650 + i * 0.5).toFixed(2);
    const cap1 = (0.01 + i * 0.02667).toFixed(2);
    const cap2 = (0.01 + i * 0.02667 + ((i % 7) === 0 ? 0.01 : 0)).toFixed(2);
    const base =
      90 -
      8 * Math.exp(-(((i - 55) / 14) ** 2)) -
      5 * Math.exp(-(((i - 135) / 18) ** 2)) +
      0.04 * Math.sin(i * 0.45);
    const r = Number(base.toFixed(5));
    const u = Number((1.5625 * r - 47.1875).toFixed(5));
    const s = Number(
      (
        88 -
        12 * Math.exp(-(((i - 52) / 16) ** 2)) -
        3 * Math.exp(-(((i - 140) / 15) ** 2)) +
        0.06 * Math.cos(i * 0.61)
      ).toFixed(5),
    );
    lines.push(`${wn},${cap1},${cap2},${r},${u},${s}`);
  }
  const rep = analyzeCsvText(lines.join("\n"), "ftir-oversampled.csv");
  const affineHits = rep.anomalies.filter((a) => a.id.startsWith("affine-"));
  assert.equal(affineHits.length, 1);
  assert.equal(affineHits[0].severity, "CRITICAL");
  assert.match(affineHits[0].location, /D:D & E:E/);
  assert.match(affineHits[0].detail, /1\.5625 × D \+ -47\.1875/);
  assert.match(affineHits[0].detail, /relMaxResidual/);
  // Rounded linear capacity ramps (B & C) must not emit noisy affine anomalies
  assert.equal(
    rep.anomalies.some((a) => a.location.includes("B:B") || a.location.includes("C:C")),
    false,
  );
});
