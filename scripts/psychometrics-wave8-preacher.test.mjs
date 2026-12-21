import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { require as tsReq } from "./load-engine.mjs";

const {
  computeSobelSe,
  computeAroianSe,
  computeGoodmanSe,
  computeSobelZ,
  scanParallelMediationSum,
  scanMediationProduct,
  scanSobelReplay,
  scanJohnsonNeymanBoundary,
  scanPsychometricsWave8Preacher,
} = tsReq("../src/lib/forensics/psychometrics-wave8-preacher.ts");

test("Pure Sobel, Aroian, and Goodman math helpers satisfy Preacher-Hayes-MacKinnon identities", () => {
  const res = computeSobelZ(0.45, 0.08, 0.36, 0.06);
  const sobelManual = Math.sqrt(0.36 * 0.36 * 0.08 * 0.08 + 0.45 * 0.45 * 0.06 * 0.06);
  const aroianManual = Math.sqrt(
    0.36 * 0.36 * 0.08 * 0.08 + 0.45 * 0.45 * 0.06 * 0.06 + 0.08 * 0.08 * 0.06 * 0.06,
  );
  const goodmanManual = Math.sqrt(
    0.36 * 0.36 * 0.08 * 0.08 + 0.45 * 0.45 * 0.06 * 0.06 - 0.08 * 0.08 * 0.06 * 0.06,
  );
  assert.ok(Math.abs(computeSobelSe(0.45, 0.08, 0.36, 0.06) - sobelManual) < 1e-12);
  assert.ok(Math.abs(computeAroianSe(0.45, 0.08, 0.36, 0.06) - aroianManual) < 1e-12);
  assert.ok(Math.abs(computeGoodmanSe(0.45, 0.08, 0.36, 0.06) - goodmanManual) < 1e-12);
  assert.ok(res.aroianSe > res.sobelSe && res.sobelSe > res.goodmanSe);
  assert.ok(res.goodmanZ > res.sobelZ && res.sobelZ > res.aroianZ);
  assert.ok(Number.isNaN(computeSobelSe(0.45, 0, 0.36, 0.06)));
});

test("psych_parallel_mediation_sum: flags broken specific indirect sums, Direct+Indirect!=Total, and % contradictions (positive)", () => {
  const badTable = [
    "Table 4. Serial and parallel multiple mediation results (PROCESS Model 6)",
    "Effect type\tPathway\tEffect\tBootSE\t95% CI\tRelative mediating effect",
    "Total effect\tX → Y\t0.600\t0.050\t[0.502, 0.698]\t100%",
    "Direct effect\tX → Y\t0.240\t0.048\t[0.146, 0.334]\t40.0%",
    "Total indirect effect\tTotal indirect\t0.280\t0.035\t[0.211, 0.349]\t46.7%",
    "Ind1\tX → M1 → Y\t0.140\t0.025\t[0.091, 0.189]\t35.0%",
    "Ind2\tX → M2 → Y\t0.090\t0.020\t[0.051, 0.129]\t15.0%",
    "Ind3\tX → M1 → M2 → Y\t0.010\t0.005\t[0.001, 0.020]\t1.7%",
    "Contrast (C1)\tInd1 - Ind2\t0.050\t0.028\t[-0.005, 0.105]\t-",
  ].join("\n");
  const hits = scanParallelMediationSum(badTable);
  assert.ok(hits.length >= 3);
  assert.ok(hits.every((h) => h.detector === "psych_parallel_mediation_sum"));
  assert.ok(hits.some((h) => /sum of specific indirect/i.test(h.label)));
  assert.ok(hits.some((h) => /Direct \+ Total indirect/i.test(h.label)));
  assert.ok(hits.some((h) => /proportion mediated/i.test(h.label)));
});

test("psych_parallel_mediation_sum: 0 FPs on valid parallel mediation with contrasts and suppression (negative)", () => {
  const cleanTable = [
    "Table 3. Parallel mediation analysis",
    "Effect type\tEffect size\tBoot SE\tBootstrap 95% CI\tRelative mediating effect",
    "Total effect\t0.554\t0.057\t[0.442, 0.666]\t100%",
    "Direct effect\t0.428\t0.057\t[0.315, 0.540]\t77.26%",
    "Total indirect effect\t0.126\t0.023\t[0.082, 0.175]\t22.74%",
    "- M1\t0.112\t0.022\t[0.072, 0.158]\t20.22%",
    "- M2\t0.014\t0.007\t[0.002, 0.030]\t2.52%",
    "(C1)\t0.098\t0.023\t[0.056, 0.147]\t-",
    "",
    "Table 4. Suppression mediation model",
    "Effect type\tEffect\tBootSE\tProportion",
    "Total effect\t0.180\t0.050\t100%",
    "Direct effect\t0.280\t0.055\t155.6%",
    "Total indirect effect\t-0.100\t0.030\t55.6%",
    "Ind1\t-0.120\t0.025\t66.7%",
    "Ind2\t0.020\t0.010\t11.1%",
  ].join("\n");
  assert.equal(scanParallelMediationSum(cleanTable).length, 0);
});

test("psych_mediation_product: flags a*b and serial a1*d21*b2 contradictions (positive)", () => {
  const badColTable = [
    "Table 2. Linear mediation path products",
    "Mediator\tPath a\tPath b\ta×b\tSE",
    "Self-efficacy\t0.500\t0.400\t0.200\t0.031",
    "Resilience\t0.600\t0.350\t0.310\t0.042",
  ].join("\n");
  const colHits = scanMediationProduct(badColTable);
  assert.equal(colHits.length, 1);
  assert.equal(colHits[0]?.detector, "psych_mediation_product");
  assert.match(colHits[0]?.computed ?? "", /0\.210/);

  const badChainTable = [
    "Table 3. Standardized direct and serial indirect effects",
    "Path\tβ\tSE\t95% CI",
    "Stress → Burnout\t0.500\t0.050\t[0.402, 0.598]",
    "Burnout → Depression\t0.400\t0.045\t[0.312, 0.488]",
    "Depression → Absenteeism\t0.300\t0.040\t[0.222, 0.378]",
    "Stress → Burnout → Depression → Absenteeism\t0.145\t0.022\t[0.102, 0.188]",
  ].join("\n");
  const chainHits = scanMediationProduct(badChainTable);
  assert.equal(chainHits.length, 1);
  assert.match(chainHits[0]?.computed ?? "", /0\.060/);
});

test("psych_mediation_product: 0 FPs on valid products and logistic nonlinear mediation (negative)", () => {
  const cleanAndLogistic = [
    "Table 2. Linear mediation path products",
    "Mediator\tPath a\tPath b\ta×b",
    "Coping\t0.42\t0.31\t0.13",
    "",
    "Table 3. Logistic regression mediation with binary outcome (odds ratio)",
    "Mediator\tPath a\tPath b\tIndirect effect",
    "Biomarker\t0.80\t0.60\t0.22",
  ].join("\n");
  assert.equal(scanMediationProduct(cleanAndLogistic).length, 0);
});

test("psych_sobel_replay: flags Sobel/Aroian/Goodman formula and z-vs-p contradictions (positive)", () => {
  const badTable = [
    "Table 5. Sobel mediation tests",
    "Path\ta\tSE_a\tb\tSE_b\tSobel z\tp",
    "M1\t0.45\t0.08\t0.36\t0.06\t4.15\t<0.001",
    "M2\t0.45\t0.08\t0.36\t0.06\t1.95\t0.051",
  ].join("\n");
  const hits = scanSobelReplay(badTable);
  assert.equal(hits.length, 1);
  assert.equal(hits[0]?.detector, "psych_sobel_replay");
  assert.match(hits[0]?.reported ?? "", /1\.95/);

  const badProse =
    "The Sobel test confirmed significant mediation (Sobel z = 4.25, p = 0.042; second path Sobel z = 4.25, p = 0.142).";
  const proseHits = scanSobelReplay(badProse);
  assert.equal(proseHits.length, 2);
  assert.ok(proseHits.some((h) => h.severity === "HIGH"));
  assert.ok(proseHits.some((h) => h.severity === "CRITICAL"));
});

test("psych_sobel_replay: 0 FPs across Sobel, Aroian, and Goodman variants and rounding (negative)", () => {
  const cleanTable = [
    "Table 5. Sobel, Aroian, and Goodman mediation tests",
    "Path\ta\tSE_a\tb\tSE_b\tSobel z\tp",
    "Sobel\t0.45\t0.08\t0.36\t0.06\t4.11\t<0.001",
    "Aroian\t0.45\t0.08\t0.36\t0.06\t4.08\t<0.001",
    "Goodman\t0.45\t0.08\t0.36\t0.06\t4.14\t<0.001",
    "",
    "Indirect effect and significance using the normal distribution",
    "Test\tValue\tSE\tZ\tp",
    "Sobel\t0.14\t0.04\t4.10\t0.00",
  ].join("\n");
  assert.equal(scanSobelReplay(cleanTable).length, 0);
});

test("psych_jn_boundary: flags Effect/SE!=t, non-zero boundary CI at p=0.05, |t|<1.96 at p=0.05, and non-monotonic linear slopes (positive)", () => {
  const badJn = [
    "Table 6. Conditional effect of focal predictor at values of the moderator (Johnson-Neyman)",
    "W\tEffect\tSE\tt\tp\tLLCI\tULCI",
    "-1.50\t0.050\t0.060\t0.833\t0.405\t-0.068\t0.168",
    "-0.50\t0.118\t0.060\t1.967\t0.050\t0.050\t0.236",
    "0.50\t0.220\t0.055\t4.000\t<0.001\t0.112\t0.328",
    "1.50\t0.110\t0.062\t2.900\t0.004\t-0.012\t0.232",
    "2.50\t0.360\t0.070\t5.143\t<0.001\t0.223\t0.497",
  ].join("\n");
  const hits = scanJohnsonNeymanBoundary(badJn);
  assert.ok(hits.length >= 3);
  assert.ok(hits.every((h) => h.detector === "psych_jn_boundary"));
  assert.ok(hits.some((h) => /Effect \/ SE = t/.test(h.label)));
  assert.ok(hits.some((h) => /touch zero/.test(h.label)));
  assert.ok(hits.some((h) => /non-monotonic/.test(h.label)));
});

test("psych_jn_boundary: 0 FPs on valid PROCESS Johnson-Neyman table and quadratic moderation (negative)", () => {
  const cleanJn = [
    "Moderator value(s) defining Johnson-Neyman significance region(s)",
    "Value\t% below\t% above",
    "1.2130\t96.2672\t3.7328",
    "Conditional effect of focal predictor at values of the moderator",
    "W\tEffect\tSE\tt\tp\tLLCI\tULCI",
    "-2.0033\t0.9977\t0.0862\t11.5679\t<0.001\t0.8283\t1.1672",
    "1.2029\t0.1127\t0.0556\t2.0258\t0.043\t0.0034\t0.2220",
    "1.2130\t0.1099\t0.0559\t1.9647\t0.050\t0.0000\t0.2198",
    "1.3717\t0.0661\t0.0611\t1.0821\t0.280\t-0.0539\t0.1861",
    "",
    "Table 7. Quadratic curvilinear Johnson-Neyman probing",
    "W\tEffect\tSE\tt\tp\tLLCI\tULCI",
    "-2.0\t0.10\t0.05\t2.00\t0.046\t0.002\t0.198",
    "-1.0\t0.30\t0.05\t6.00\t<0.001\t0.202\t0.398",
    "0.0\t0.40\t0.05\t8.00\t<0.001\t0.302\t0.498",
    "1.0\t0.25\t0.05\t5.00\t<0.001\t0.152\t0.348",
    "2.0\t0.05\t0.05\t1.00\t0.318\t-0.048\t0.148",
  ].join("\n");
  assert.equal(scanJohnsonNeymanBoundary(cleanJn).length, 0);
});

test("psychometrics-wave8-preacher: pure MIT TypeScript with zero external imports and zero inline comments", () => {
  const srcPath = path.resolve("src/lib/forensics/psychometrics-wave8-preacher.ts");
  const src = fs.readFileSync(srcPath, "utf8");
  const imports = [...src.matchAll(/^\s*import\s+[^;]+from\s+["']([^"']+)["']/gm)].map(
    (m) => m[1],
  );
  assert.ok(
    imports.every((spec) => spec?.startsWith("./") || spec?.startsWith("../")),
    `Unexpected non-local imports: ${imports.join(", ")}`,
  );
  assert.ok(!/(?:^|\s)\/\//.test(src) && !/\/\*/.test(src), "Unexpected inline comment in source");
  assert.equal(scanPsychometricsWave8Preacher("").length, 0);
});
