import assert from "node:assert/strict";
import test from "node:test";
import { require } from "./load-engine.mjs";

const {
  compareSpectraCurves,
  computeSiblingBaseline,
  parseCsvCurves,
  sweepSpectraPairs,
} = require("../src/lib/forensics/spectra.ts");
const { runAntiFalsePositivePreflight } = require("../src/lib/forensics/anti-fp.ts");
const {
  buildEditorEmailDraft,
  buildPubPeerDraft,
} = require("../src/lib/forensics/proof-bundle.ts");

function prng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967295 - 0.5;
  };
}

function makeSmoothFluorescenceCsv() {
  const n = 120;
  const rng1 = prng(101);
  const rng2 = prng(202);
  const rng3 = prng(303);
  const rng4 = prng(404);
  const rows = ["Wavelength,t0,t2_scaled,t4_real,t6_real,t8_real"];
  for (let i = 0; i < n; i++) {
    const wl = 380 + i;
    const base =
      420000 * Math.exp(-Math.pow((wl - 428) / 14, 2)) +
      260000 * Math.exp(-Math.pow((wl - 406) / 9, 2)) +
      190000 * Math.exp(-Math.pow((wl - 453) / 16, 2)) +
      2500;
    const t0 = Number((base * (1 + rng1() * 0.0012)).toFixed(3));
    const t2Scaled = Number((t0 * 0.59).toFixed(3));
    const drift4 = 1 + 0.02 * Math.sin((wl - 380) / 25);
    const drift6 = 1 - 0.03 * Math.cos((wl - 380) / 20);
    const drift8 = 1 + 0.015 * Math.sin((wl - 380) / 18);
    const t4 = Number((base * 0.96 * drift4 * (1 + rng2() * 0.0012)).toFixed(3));
    const t6 = Number((base * 0.91 * drift6 * (1 + rng3() * 0.0012)).toFixed(3));
    const t8 = Number((base * 0.87 * drift8 * (1 + rng4() * 0.0012)).toFixed(3));
    rows.push(`${wl},${t0},${t2Scaled},${t4},${t6},${t8}`);
  }
  return rows.join("\n");
}

test("sibling baseline separates exact 3-dp scalar scaling from smooth fluorescence controls", async () => {
  const curves = parseCsvCurves(makeSmoothFluorescenceCsv(), "smooth-fluor.csv");
  assert.equal(curves.length, 5);

  const scaledCmp = compareSpectraCurves(curves[0], curves[1]);
  assert.ok(scaledCmp);
  assert.ok(scaledCmp.relMaxResidual < 1e-6);
  const scaledBaseline = computeSiblingBaseline(curves, 0, 1, scaledCmp);
  assert.ok(scaledBaseline);
  assert.equal(scaledBaseline.pairCount, 9);
  assert.equal(scaledBaseline.isResidualOutlier, true);
  assert.ok((scaledBaseline.residualSeparationFactor ?? 0) > 1000);

  const realCmp = compareSpectraCurves(curves[2], curves[3]);
  assert.ok(realCmp);
  assert.ok(realCmp.secondDiffR > 0.9);
  assert.ok(realCmp.relMaxResidual > 1e-3);
  const realBaseline = computeSiblingBaseline(curves, 2, 3, realCmp);
  assert.ok(realBaseline);
  assert.equal(realBaseline.isResidualOutlier, false);
  assert.match(realBaseline.calibratedNote, /smooth spectra|within the sibling-pair distribution/i);

  const fpCheck = await runAntiFalsePositivePreflight(
    {
      lens: "Spectra / Vector",
      location: "Supp. Fig. 23 · 4 min vs 6 min",
      summary: "Two smooth fluorescence curves correlate closely.",
      secondDiffR: realCmp.secondDiffR,
      controlSecondDiffR: realBaseline.secondDiffR.median,
      relResidual: realCmp.relMaxResidual,
      controlRelResidual: realBaseline.relMaxResidual.median,
      competingExplanationsTested: ["Checked sibling fluorescence controls"],
    },
    null,
    { skipNetwork: true },
  );
  assert.equal(fpCheck.status, "BLOCK_LIKELY_FP");
  assert.ok(fpCheck.blockers.some((b) => b.id === "spectra-noise"));

  const tpCheck = await runAntiFalsePositivePreflight(
    {
      lens: "Spectra / Vector",
      location: "Supp. Fig. 13 · 95% water · 0 min vs 2 min",
      summary: "2 min fluorescence trace matches 0.59x 0 min trace to 3-decimal rounding.",
      secondDiffR: scaledCmp.secondDiffR,
      controlSecondDiffR: scaledBaseline.secondDiffR.median,
      relResidual: scaledCmp.relMaxResidual,
      controlRelResidual: scaledBaseline.relMaxResidual.median,
      sourceSha256: "c4696ca00e98333f9251cb814626c8195777a259c0eacb063a4ff7958632feb8",
      competingExplanationsTested: ["Swept all 6 water fractions (0%-95%) and checked Main Fig. 2D"],
    },
    null,
    { skipNetwork: true },
  );
  assert.equal(tpCheck.status, "PASS");
  assert.equal(tpCheck.readinessScore, 100);
  assert.ok(tpCheck.passed.some((p) => p.id === "spectra-noise"));
  assert.ok(tpCheck.passed.some((p) => p.id === "source-hash"));
});

test("parseCsvCurves reads >24 scans and sweepSpectraPairs isolates scaled tail from normal XRD baseline", () => {
  const n = 90;
  const numScans = 28;
  const header = ["2theta", ...Array.from({ length: numScans }, (_, i) => `Scan${i + 1}`)];
  const gens = Array.from({ length: numScans }, (_, i) => prng(500 + i * 17));
  const scans = Array.from({ length: numScans }, () => []);

  for (let r = 0; r < n; r++) {
    const theta = 22.5 + r * 0.06;
    const peak =
      380000 -
      14000 * (theta - 22.5) +
      45000 * Math.exp(-Math.pow((theta - 26.7) / 0.45, 2));
    for (let s = 0; s < 23; s++) {
      scans[s].push(Math.round(peak + gens[s]() * 14000));
    }
    const ref = scans[22][r];
    scans[23].push(ref);
    scans[24].push(Number((ref * 1.01).toFixed(2)));
    scans[25].push(Number((ref * 1.04).toFixed(2)));
    scans[26].push(Number((ref * 1.07).toFixed(2)));
    scans[27].push(Number((ref * 1.12).toFixed(2)));
  }

  const lines = [header.join(",")];
  for (let r = 0; r < n; r++) {
    const theta = (22.5 + r * 0.06).toFixed(2);
    lines.push([theta, ...scans.map((s) => s[r])].join(","));
  }

  const curves = parseCsvCurves(lines.join("\n"), "operando-xrd.csv");
  assert.equal(curves.length, 28);

  const sweep = sweepSpectraPairs(curves);
  assert.equal(sweep.curveCount, 28);
  assert.equal(sweep.pairsChecked, (28 * 27) / 2);
  assert.equal(sweep.flaggedPairs.length, 15);
  assert.ok(sweep.flaggedPairs.every((p) => p.colA >= 22 && p.colB >= 22));
  assert.ok(sweep.normalBaseline);
  assert.equal(sweep.normalPairCount, sweep.pairsChecked - 15);
  assert.ok(sweep.normalBaseline.relMaxResidual.min > 1e-2);
});

test("preflight remains backward-compatible without control fields, warns when control r2 is high without residuals, and package_draft includes decisiveArtifact", async () => {
  const legacyPass = await runAntiFalsePositivePreflight(
    {
      lens: "Spectra / Vector",
      location: "Fig. 3b",
      summary: "Exact second-difference noise match across 301 points.",
      secondDiffR: 1.0,
      competingExplanationsTested: ["Checked neighboring earlier scans"],
    },
    null,
    { skipNetwork: true },
  );
  assert.equal(legacyPass.status, "PASS");
  assert.equal(legacyPass.readinessScore, 100);

  const warnMissingResiduals = await runAntiFalsePositivePreflight(
    {
      lens: "Spectra / Vector",
      location: "Supp. Fig. 13",
      summary: "High r2 on smooth curves without residual comparison.",
      secondDiffR: 0.999,
      controlSecondDiffR: 0.995,
      competingExplanationsTested: ["Checked control r2"],
    },
    null,
    { skipNetwork: true },
  );
  assert.equal(warnMissingResiduals.status, "WARN_CHECK_CONTEXT");
  assert.ok(warnMissingResiduals.warnings.some((w) => w.id === "spectra-noise"));

  const malformedSha = await runAntiFalsePositivePreflight(
    {
      lens: "Math / Tables",
      location: "Table 2",
      summary: "Reported balanced accuracy exceeds both sensitivity and specificity.",
      sourceSha256: "not-a-sha",
      competingExplanationsTested: ["Checked rounding bounds"],
    },
    null,
    { skipNetwork: true },
  );
  assert.ok(malformedSha.warnings.some((w) => w.id === "source-hash"));

  const pubpeer = buildPubPeerDraft({
    doi: "10.1038/example",
    lens: "Spectra / Vector",
    location: "Supp. Fig. 13",
    summary: "Exact scalar scaling across 176 wavelengths.",
    observations: ["AR = 0.59 * AQ"],
    caveats: ["Checked 0%-80% water controls."],
    contextChecks: [],
    sourceName: "source.xlsx",
    sourceHash: "c4696ca00e98333f9251cb814626c8195777a259c0eacb063a4ff7958632feb8",
    decisiveArtifact: "Unprocessed fluorometer exports for 95% water RuDA.",
  });
  assert.match(pubpeer, /Source file SHA-256 \(source\.xlsx\): c4696ca00e98333f/);
  assert.match(pubpeer, /Artifact that would resolve this: Unprocessed fluorometer exports/);

  const editor = buildEditorEmailDraft({
    doi: "10.1038/example",
    lens: "Spectra / Vector",
    location: "Supp. Fig. 13",
    summary: "Exact scalar scaling across 176 wavelengths.",
    observations: ["AR = 0.59 * AQ"],
    caveats: ["Checked 0%-80% water controls."],
    contextChecks: [],
    sourceName: "source.xlsx",
    sourceHash: "c4696ca00e98333f9251cb814626c8195777a259c0eacb063a4ff7958632feb8",
    decisiveArtifact: "Unprocessed fluorometer exports for 95% water RuDA.",
  });
  assert.match(editor, /c4696ca00e98333f9251cb814626c8195777a259c0eacb063a4ff7958632feb8/);
  assert.match(editor, /Single artifact that would resolve the open cause:/);
});

test("flat channels and large offsets do not create affine matches", () => {
  const csv = ["x,flat,offset,other", ...Array.from({ length: 32 }, (_, i) =>
    [i, 5, 1e8 + Math.sin(i), Math.cos(i)].join(",")
  )].join("\n");
  const curves = parseCsvCurves(csv, "offset");
  assert.equal(compareSpectraCurves(curves[0], curves[1]), null);
  assert.equal(compareSpectraCurves(curves[1], curves[0]), null);
  assert.equal(sweepSpectraPairs(curves).flaggedPairs.length, 0);
});

test("parseCsvCurves extracts Origin-style multi-row header side-by-side FTIR blocks and interleaved XPS pairs", () => {
  // Origin-style sheet with blank Col A, metadata rows, electrochem block in C-D, blank Col E, FTIR block in F-I
  const ftirRows = [
    "Figure 3c,,,,,,,,",
    ",long name,voltage,capacity,,Wavenumber,transmittance/%,transmittance/%,transmittance/%",
    ",unit,V,mAh/g,,cm-1,,,",
    ",annotation,cycle 1,cycle 1,,,,,",
  ];
  for (let i = 0; i < 60; i++) {
    const wn = (800 + i * 2).toFixed(2);
    const s1 = (90 - 6 * Math.exp(-(((i - 20) / 7) ** 2)) + 0.05 * Math.sin(i * 1.1)).toFixed(5);
    const s2 = (1.5625 * Number(s1) - 47.1875).toFixed(5);
    const s3 = (85 - 9 * Math.exp(-(((i - 35) / 8) ** 2)) + 0.08 * Math.cos(i * 1.7)).toFixed(5);
    ftirRows.push(`,${i === 0 ? "" : ""},${(0.1 + i * 0.03).toFixed(3)},${(i * 0.5).toFixed(2)},,${wn},${s1},${s2},${s3}`);
  }
  const ftirCurves = parseCsvCurves(ftirRows.join("\n"), "origin-ftir.csv");
  assert.equal(ftirCurves.length, 3);
  assert.match(ftirCurves[0].label, /Col G/);
  assert.match(ftirCurves[1].label, /Col H/);
  const sweep = sweepSpectraPairs(ftirCurves);
  assert.equal(sweep.flaggedPairs.length, 1);
  assert.equal(sweep.flaggedPairs[0].curveA, ftirCurves[0].label);
  assert.equal(sweep.flaggedPairs[0].curveB, ftirCurves[1].label);

  // Interleaved (Binding Energy, Counts/s, Binding Energy, Counts/s) XPS block must not pair X axes as Y traces
  const xpsRows = [
    "Figure 3d,,,,,",
    ",long name,Binding Energy (E),,Binding Energy (E),",
    ",unit,eV,Counts / s,eV,Counts / s",
  ];
  for (let i = 0; i < 40; i++) {
    const be = (696 - i * 0.2).toFixed(2);
    const y1 = (1000 + 800 * Math.exp(-(((i - 15) / 4) ** 2)) + ((i * 37) % 19)).toFixed(1);
    const y2 = (1200 + 600 * Math.exp(-(((i - 22) / 5) ** 2)) + ((i * 53) % 23)).toFixed(1);
    xpsRows.push(`,,${be},${y1},${be},${y2}`);
  }
  const xpsCurves = parseCsvCurves(xpsRows.join("\n"), "origin-xps.csv");
  assert.equal(xpsCurves.length, 2);
  assert.equal(sweepSpectraPairs(xpsCurves).flaggedPairs.length, 0);
});
