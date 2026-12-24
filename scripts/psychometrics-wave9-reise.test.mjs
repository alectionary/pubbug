import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { require as tsReq } from "./load-engine.mjs";

const {
  computeBifactorPuc,
  computeItemEcv,
  computeScaleEcv,
  computeSpecificEcvSs,
  computeSpecificEcvSg,
  computeHancockH,
  computeBifactorOmega,
  computeSubscaleOmega,
  scanBifactorPuc,
  scanBifactorEcvReplay,
  scanHancockHReplay,
  scanBifactorOmegaReplay,
  scanPsychometricsWave9Reise,
} = tsReq("../src/lib/forensics/psychometrics-wave9-reise.ts");

test("Pure Wave-9 Reise & McDonald bifactor math helpers satisfy textbook identities", () => {
  assert.ok(Math.abs(computeBifactorPuc(9, [3, 3, 3]) - 0.75) < 1e-12);
  assert.ok(Math.abs(computeBifactorPuc(21, [7, 7, 7]) - 0.7) < 1e-12);
  assert.ok(Math.abs(computeBifactorPuc(17, [6, 5, 6]) - 96 / 136) < 1e-12);
  assert.ok(Math.abs(computeBifactorPuc(12, [4, 4, 4]) - 48 / 66) < 1e-12);
  assert.ok(Math.abs(computeBifactorPuc(10, [3, 4]) - (45 - 3 - 6) / 45) < 1e-12);
  assert.ok(Number.isNaN(computeBifactorPuc(5, [3, 4])));
  assert.ok(Number.isNaN(computeBifactorPuc(2, [1, 1])));

  assert.ok(Math.abs(computeItemEcv(0.66, [0.53, 0, 0]) - 0.607955) < 1e-5);
  assert.ok(Math.abs(computeItemEcv(0.569, [-0.018, 0]) - 0.999000) < 1e-5);
  assert.ok(Number.isNaN(computeItemEcv(0, [0, 0])));

  const g = [0.7, 0.7, 0.7, 0.7, 0.7, 0.7];
  const sPerItem = [[0.4, 0], [0.4, 0], [0.4, 0], [0, 0.3], [0, 0.3], [0, 0.3]];
  const expectedEcv = (6 * 0.49) / (6 * 0.49 + 3 * 0.16 + 3 * 0.09);
  assert.ok(Math.abs(computeScaleEcv(g, sPerItem) - expectedEcv) < 1e-12);

  const ss1 = computeSpecificEcvSs([
    { g: 0.7, s: 0.4 },
    { g: 0.7, s: 0.4 },
    { g: 0.7, s: 0.4 },
  ]);
  assert.ok(Math.abs(ss1 - 0.16 / (0.49 + 0.16)) < 1e-12);
  const sg1 = computeSpecificEcvSg([0.4, 0.4, 0.4], 6 * 0.49 + 3 * 0.16 + 3 * 0.09);
  assert.ok(Math.abs(sg1 - (3 * 0.16) / (6 * 0.49 + 3 * 0.16 + 3 * 0.09)) < 1e-12);

  const expectedH = 1 / (1 + 1 / (6 * (0.49 / 0.51)));
  assert.ok(Math.abs(computeHancockH(g) - expectedH) < 1e-12);
  assert.ok(Number.isNaN(computeHancockH([0.7, 1.0])));

  const sCols = [
    [0.4, 0.4, 0.4, 0, 0, 0],
    [0, 0, 0, 0.3, 0.3, 0.3],
  ];
  const wRes = computeBifactorOmega(g, sCols);
  const sumG = 4.2;
  const sumS1 = 1.2;
  const sumS2 = 0.9;
  const sumE = 3 * (1 - 0.49 - 0.16) + 3 * (1 - 0.49 - 0.09);
  const totalV = sumG * sumG + sumS1 * sumS1 + sumS2 * sumS2 + sumE;
  assert.ok(Math.abs(wRes.omega - (sumG * sumG + sumS1 * sumS1 + sumS2 * sumS2) / totalV) < 1e-12);
  assert.ok(Math.abs(wRes.omegaH - (sumG * sumG) / totalV) < 1e-12);

  const subRes = computeSubscaleOmega([
    { g: 0.7, s: 0.4 },
    { g: 0.7, s: 0.4 },
    { g: 0.7, s: 0.4 },
  ]);
  const vSub = 2.1 * 2.1 + 1.2 * 1.2 + 3 * 0.35;
  assert.ok(Math.abs(subRes.omegaS - (2.1 * 2.1 + 1.2 * 1.2) / vSub) < 1e-12);
  assert.ok(Math.abs(subRes.omegaHs - (1.2 * 1.2) / vSub) < 1e-12);
});

test("psych_bifactor_puc: flags combinatorial PUC contradictions in tables and prose (positive)", () => {
  const badTable = [
    "Table 3. Standardized factor loadings for the 12-item bifactor CFA model",
    "Item\tGeneral\tS1\tS2\tS3",
    "I1\t0.70\t0.40\t\t",
    "I2\t0.68\t0.38\t\t",
    "I3\t0.72\t0.35\t\t",
    "I4\t0.65\t0.41\t\t",
    "I5\t0.74\t\t0.39\t",
    "I6\t0.71\t\t0.36\t",
    "I7\t0.69\t\t0.42\t",
    "I8\t0.67\t\t0.33\t",
    "I9\t0.73\t\t\t0.44",
    "I10\t0.75\t\t\t0.37",
    "I11\t0.66\t\t\t0.40",
    "I12\t0.70\t\t\t0.38",
    "PUC\t0.54",
  ].join("\n");
  const tableHits = scanBifactorPuc(badTable);
  assert.equal(tableHits.length, 1);
  assert.equal(tableHits[0]?.detector, "psych_bifactor_puc");
  assert.equal(tableHits[0]?.severity, "CRITICAL");
  assert.match(tableHits[0]?.computed ?? "", /0\.727/);

  const badProse =
    "For the 21-item scale with three specific factors of 7 items each, the bifactor PUC = 0.85.";
  const proseHits = scanBifactorPuc(badProse);
  assert.equal(proseHits.length, 1);
  assert.match(proseHits[0]?.computed ?? "", /0\.700/);
});

test("psych_bifactor_puc: 0 FPs on valid partitions including ungrouped S-1 items and marginal markers (negative)", () => {
  const cleanTable = [
    "Table 4. Bifactor model standardized loadings for the 14-item MHC-SF",
    "Item\tGeneral\tEmotional\tSocial\tPsychological",
    "a\t.73*** (.02)\t.46*** (.03)\t\t",
    "b\t.76*** (.02)\t.38*** (.03)\t\t",
    "c\t.82*** (.02)\t.41*** (.03)\t\t",
    "d\t.71*** (.02)\t\t-.05 (.03)\t",
    "e\t.69*** (.02)\t\t.06° (.03)\t",
    "f\t.60*** (.03)\t\t.62*** (.04)\t",
    "g\t.62*** (.03)\t\t.34*** (.03)\t",
    "h\t.61*** (.03)\t\t.61*** (.04)\t",
    "i\t.74*** (.02)\t\t\t.28*** (.05)",
    "j\t.69*** (.03)\t\t\t.41*** (.06)",
    "k\t.78*** (.02)\t\t\t.17*** (.04)",
    "l\t.73*** (.02)\t\t\t.02 (.05)",
    "m\t.67*** (.02)\t\t\t.32*** (.06)",
    "n\t.86*** (.02)\t\t\t.03 (.04)",
    "Percentage of Uncontaminated Correlations (PUC)\t69%",
  ].join("\n");
  assert.equal(scanBifactorPuc(cleanTable).length, 0);

  const cleanS1 = [
    "Table 2. Bifactor S-1 model with 2 ungrouped reference items",
    "Item\tGeneral\tS1\tS2",
    "Q1\t0.70\t0.40\t",
    "Q2\t0.72\t0.38\t",
    "Q3\t0.68\t0.42\t",
    "Q4\t0.75\t\t0.35",
    "Q5\t0.71\t\t0.41",
    "Q6\t0.69\t\t0.39",
    "Q7\t0.82\t\t",
    "Q8\t0.80\t\t",
    "PUC\t0.786",
  ].join("\n");
  assert.equal(scanBifactorPuc(cleanS1).length, 0);
});

test("psych_bifactor_ecv_replay: flags mismatched I-ECV rows and scale ECV contradictions (positive)", () => {
  const badIecv = [
    "Table 2. Confirmatory bifactor loadings and Item Explained Common Variance (IECV)",
    "Item\tGeneral factor\tCON\tAVH\tSD\tIECV",
    "1\t.23\t.49\t\t\t.40",
    "2\t.56\t\t.05\t\t.99",
    "3\t.58\t\t\t-.01\t.44",
    "4\t.35\t\t\t.68\t1.00",
    "5\t.60\t.30\t\t\t.80",
    "6\t.70\t\t.20\t\t.92",
    "ECV\t0.40",
  ].join("\n");
  const hits = scanBifactorEcvReplay(badIecv);
  assert.ok(hits.some((h) => h.detector === "psych_bifactor_ecv_replay" && /Item I-ECV/.test(h.label)));
  assert.ok(hits.some((h) => h.detector === "psych_bifactor_ecv_replay" && /Scale ECV/.test(h.label)));
  assert.ok(hits.some((h) => h.severity === "CRITICAL"));
});

test("psych_bifactor_ecv_replay: 0 FPs on Reise PMC10262960 Communication column, S² subcolumns, and ESEM suppressed tables (negative)", () => {
  const cleanReise = [
    "Table 3. Confirmatory bifactor model and item-level explained common variance (I-ECV)",
    "Item Key #\tTruncated item text\tGeneral Factor\tNavigation Factor\tSelf-Management Factor\tCommunication Factor\tItem-ECV",
    "14\tget in touch\t0.66\t0.53\t0\t0\t0.61",
    "12\tmain concerns\t0.71\t0.46\t0\t0\t0.70",
    "23\tkeep healthy\t0.60\t0\t0.48\t0\t0.61",
    "21\tgoals\t0.57\t0\t0.45\t0\t0.62",
    "5\ttell provider\t0.73\t0\t0\t0.39\t0.78",
    "1\tplan change\t0.69\t0\t0\t0.38\t0.77",
  ].join("\n");
  assert.equal(scanBifactorEcvReplay(cleanReise).length, 0);

  const cleanS2Cols = [
    "Table 5. Item parameters for the bifactor model",
    "Subtest\tGeneral\t\tPhysical\t\tPsychological\t\tI-ECV",
    "\tStandardized loading (SE)\tS 2\tStandardized loading (SE)\tS 2\tStandardized loading (SE)\tS 2\t",
    "PL global\t0.76 (0.03)\t0.58\t\t\t\t\t1.00",
    "PACER\t0.41 (0.05)\t0.16\t0.70 (0.04)\t0.49\t\t\t0.25",
    "Push-ups\t0.35 (0.05)\t0.12\t0.67 (0.05)\t0.45\t\t\t0.21",
    "Motivation\t0.74 (0.04)\t0.55\t\t\t0.31 (0.11)\t0.10\t0.85",
    "Confidence\t0.76 (0.04)\t0.58\t\t\t0.58 (0.08)\t0.34\t0.63",
  ].join("\n");
  assert.equal(scanBifactorEcvReplay(cleanS2Cols).length, 0);

  const cleanSuppressedEsem = [
    "Table 3. Statistically significant factor loadings (p < .001) in the bifactor ESEM pattern matrix.",
    "Item\tGeneral\tExhaustion\tMental\tI-ECV",
    "EX1\t0.75\t-0.11\t\t0.93",
    "EX2\t0.57\t\t\t0.85",
    "EX3\t0.63\t0.34\t\t0.68",
    "EX4\t0.71\t\t\t0.82",
  ].join("\n");
  assert.equal(scanBifactorEcvReplay(cleanSuppressedEsem).length, 0);
});

test("psych_hancock_h_replay: flags Hancock-Mueller H contradictions and guards saturated loadings (positive + negative)", () => {
  const badH = [
    "Table 2. Standardized bifactor CFA factor loadings and indices",
    "Item\tGeneral\tF1\tF2",
    "I1\t0.70\t0.40\t",
    "I2\t0.70\t0.40\t",
    "I3\t0.70\t0.40\t",
    "I4\t0.70\t\t0.30",
    "I5\t0.70\t\t0.30",
    "I6\t0.70\t\t0.30",
    "H\t0.62\t0.36\t0.23",
  ].join("\n");
  const hits = scanHancockHReplay(badH);
  assert.equal(hits.length, 1);
  assert.equal(hits[0]?.detector, "psych_hancock_h_replay");
  assert.equal(hits[0]?.severity, "CRITICAL");
  assert.match(hits[0]?.computed ?? "", /0\.852/);

  const saturatedClean = [
    "Table 2. Standardized bifactor CFA factor loadings and indices",
    "Item\tGeneral\tF1\tF2",
    "I1\t0.99\t0.10\t",
    "I2\t0.70\t0.40\t",
    "I3\t0.70\t0.40\t",
    "I4\t0.70\t\t0.30",
    "I5\t0.70\t\t0.30",
    "H\t0.91\t0.28\t0.17",
  ].join("\n");
  assert.equal(scanHancockHReplay(saturatedClean).length, 0);
});

test("psych_bifactor_omega_replay: flags continuous MLR omega/omega_H contradictions and skips WLSMV/DWLS ordinal omega (positive + negative)", () => {
  const badMlr = [
    "Models were estimated using robust maximum likelihood (MLR) in Mplus.",
    "Table 2. Bifactor CFA standardized factor loadings",
    "Item\tGeneral\tF1\tF2",
    "I1\t0.70\t0.40\t",
    "I2\t0.70\t0.40\t",
    "I3\t0.70\t0.40\t",
    "I4\t0.70\t\t0.30",
    "I5\t0.70\t\t0.30",
    "I6\t0.70\t\t0.30",
    "ω\t0.74\t0.85\t0.81",
    "ω_H\t0.55\t0.21\t0.13",
  ].join("\n");
  const hits = scanBifactorOmegaReplay(badMlr);
  assert.equal(hits.length, 2);
  assert.ok(hits.every((h) => h.detector === "psych_bifactor_omega_replay"));
  assert.ok(hits.some((h) => /ω contradicts/.test(h.label)));
  assert.ok(hits.some((h) => /ω_H contradicts/.test(h.label)));

  const cleanWlsmv = [
    "Ordinal items were analyzed using the WLSMV estimator with polychoric correlations.",
    "Table 2. Bifactor CFA standardized factor loadings",
    "Item\tGeneral\tF1\tF2",
    "I1\t0.70\t0.40\t",
    "I2\t0.70\t0.40\t",
    "I3\t0.70\t0.40\t",
    "I4\t0.70\t\t0.30",
    "I5\t0.70\t\t0.30",
    "I6\t0.70\t\t0.30",
    "ω\t0.80\t0.78\t0.75",
    "ω_H\t0.68\t0.18\t0.10",
  ].join("\n");
  assert.equal(scanBifactorOmegaReplay(cleanWlsmv).length, 0);

  const cleanCorrelatedResid = [
    "Table 2. Bifactor CFA with correlated residuals (θ 1.2 = .20)",
    "Item\tGeneral\tF1\tF2",
    "I1\t0.70\t0.40\t",
    "I2\t0.70\t0.40\t",
    "I3\t0.70\t0.40\t",
    "I4\t0.70\t\t0.30",
    "I5\t0.70\t\t0.30",
    "I6\t0.70\t\t0.30",
    "ω\t0.74\t0.85\t0.81",
    "ω_H\t0.55\t0.21\t0.13",
  ].join("\n");
  assert.equal(scanBifactorOmegaReplay(cleanCorrelatedResid).length, 0);
});

test("psychometrics-wave9-reise: pure MIT TypeScript, zero external imports, zero inline comments", () => {
  const srcPath = path.resolve("src/lib/forensics/psychometrics-wave9-reise.ts");
  const src = fs.readFileSync(srcPath, "utf8");
  const imports = [...src.matchAll(/^\s*import\s+[^;]+from\s+["']([^"']+)["']/gm)].map(
    (m) => m[1],
  );
  assert.ok(
    imports.every((spec) => spec?.startsWith("./") || spec?.startsWith("../")),
    `Unexpected non-local imports: ${imports.join(", ")}`,
  );
  assert.equal(/^\s*\/\//m.test(src), false, "Unexpected line comments in module");
  assert.equal(/\/\*/.test(src), false, "Unexpected block comments in module");
  assert.equal(scanPsychometricsWave9Reise("").length, 0);
});
