import test from "node:test";
import assert from "node:assert/strict";
import { require as tsRequire } from "./load-engine.mjs";

const { analyzeCsvText } = tsRequire("../src/lib/forensics/xray-sheet.ts");

test("Batch 11: high-leverage numeric header row does not false-flag affine shifted_column", () => {
  const rows = ["Cycles,W1,W2"];
  rows.push("0,222.42,224.01");
  const base = [
    0.00501, 0.00506, 0.00376, 0.00316, 0.00291, 0.00274, 0.00265, 0.00248,
    0.00231, 0.00219, 0.00208, 0.00197, 0.00188, 0.00179, 0.00171, 0.00163,
    0.00156, 0.00149, 0.00142, 0.00136,
  ];
  const jitter = [
    0.00029, -0.00019, -0.00007, -0.00008, 0.00014, -0.00011, 0.00009, -0.00012,
    0.00011, -0.00006, 0.00008, -0.00009, 0.00007, -0.00005, 0.00006, -0.00008,
    0.00009, -0.00007, 0.00005, -0.00006,
  ];
  for (let i = 0; i < base.length; i++) {
    rows.push(
      `${(i + 1) * 500},${base[i].toFixed(5)},${(base[i] + jitter[i]).toFixed(5)}`,
    );
  }
  const rep = analyzeCsvText(rows.join("\n"), "uvvis-header-row.csv");
  assert.equal(
    rep.anomalies.filter((a) => a.kind === "shifted_column").length,
    0,
  );
});

test("Batch 11: microampere-scale unrelated curves do not false-flag constant-shifted column", () => {
  const rows = ["VG,IG1,IG2"];
  for (let i = 0; i < 20; i++) {
    const ig1 = (1.0 + i * 0.35 + ((i * 7) % 5) * 0.12) * 1e-6;
    const ig2 = (2.1 + i * 0.19 - ((i * 11) % 6) * 0.18) * 1e-6;
    rows.push(`${(i * 0.05).toFixed(2)},${ig1.toExponential(4)},${ig2.toExponential(4)}`);
  }
  const rep = analyzeCsvText(rows.join("\n"), "microamp.csv");
  assert.equal(
    rep.anomalies.filter((a) => a.kind === "shifted_column").length,
    0,
  );
});

test("Batch 11: segmented monotonic XPS binding-energy grid with a cropped scan gap is skipped", () => {
  const rows = ["BE1,Int1,BE2,Int2"];
  for (let i = 0; i < 60; i++) {
    const gap = i >= 30 ? -0.8 : 0;
    const be1 = 532.0 - i * 0.05 + gap;
    const be2 = 532.1424 - i * 0.05 + gap;
    const int1 = 5000 + Math.sin(i * 0.4) * 900 + ((i * 37) % 113);
    const int2 = 4200 + Math.cos(i * 0.3) * 700 + ((i * 53) % 97);
    rows.push(
      `${be1.toFixed(4)},${int1.toFixed(3)},${be2.toFixed(4)},${int2.toFixed(3)}`,
    );
  }
  const rep = analyzeCsvText(rows.join("\n"), "xps-gap.csv");
  assert.equal(
    rep.anomalies.filter((a) => a.kind === "shifted_column").length,
    0,
  );
});

test("Batch 11: slash-unit axes, area-dose axes, and MaxQuant redundant export pairs do not false-flag", () => {
  const rows = [
    "E/eV,Y1,E/eV,Y2,Time/h,A1,Time/h,A2,Area dose (uC/cm2),Z1,Area dose (uC/cm2),Z2,Peptide counts (all),Peptides,Sequence length,Sequence lengths",
  ];
  const eVals = [0.12, 0.27, 0.48, 0.71, 0.99, 1.35, 1.82, 2.41];
  const tVals = [0.5, 1.5, 3, 6, 12, 24, 48, 72];
  const dVals = [10, 25, 60, 140, 310, 680, 1250, 2500];
  const pVals = [14, 9, 27, 6, 19, 31, 11, 22];
  const sVals = [412, 287, 619, 194, 528, 731, 345, 489];
  for (let i = 0; i < eVals.length; i++) {
    rows.push(
      [
        eVals[i],
        (10 + i * 3.1).toFixed(2),
        eVals[i],
        (22 - i * 1.4).toFixed(2),
        tVals[i],
        (1.1 + i * 0.4).toFixed(2),
        tVals[i],
        (3.8 - i * 0.2).toFixed(2),
        dVals[i],
        (0.5 + i * 0.2).toFixed(2),
        dVals[i],
        (0.9 + i * 0.3).toFixed(2),
        pVals[i],
        pVals[i],
        sVals[i],
        sVals[i],
      ].join(","),
    );
  }
  const rep = analyzeCsvText(rows.join("\n"), "axes-maxquant.csv");
  assert.equal(
    rep.anomalies.filter((a) => a.kind === "cloned_column").length,
    0,
  );
});

test("Batch 11: exact_divisor_pattern skips hardware-ADC {0,5} quantized steps and preserves real factor-of-3 clones", () => {
  const adcRows = ["Point,Current"];
  for (let i = 1; i <= 30; i++) {
    const val = (i * 15) / 1e5;
    adcRows.push(`${i},${val.toFixed(5)}`);
  }
  const adcRep = analyzeCsvText(adcRows.join("\n"), "potentiostat-adc.csv");
  assert.equal(
    adcRep.anomalies.filter((a) => a.kind === "exact_divisor_pattern").length,
    0,
  );

  const scaledRows = ["Sample,T0,T24,T48,T72"];
  for (let i = 1; i <= 6; i++) {
    const a = ((123457 + i * 713) * 3) / 1e6;
    const b = ((211112 + i * 521) * 3) / 1e6;
    const c = ((317203 + i * 419) * 3) / 1e6;
    const d = ((405113 + i * 617) * 3) / 1e6;
    scaledRows.push(
      `S${i},${a.toFixed(6)},${b.toFixed(6)},${c.toFixed(6)},${d.toFixed(6)}`,
    );
  }
  const scaledRep = analyzeCsvText(scaledRows.join("\n"), "real-div3.csv");
  assert.equal(
    scaledRep.anomalies.filter((a) => a.kind === "exact_divisor_pattern").length,
    1,
  );
});
