import test from "node:test";
import assert from "node:assert/strict";
import { require as tsReq } from "./load-engine.mjs";

const {
  computePermanovaF,
  computeIsoperimetricSurfaceFloor,
  scanEcoPermanovaClosure,
  scanEcoBiovolumeIsoperimetric,
  scanFieldEcologyGenetics,
} = tsReq("../src/lib/forensics/field-ecology-genetics.ts");
const { runDeterministicAudit } = tsReq("../src/lib/forensics/audit.ts");

test("Pure helpers: computePermanovaF and computeIsoperimetricSurfaceFloor", () => {
  assert.ok(Math.abs(computePermanovaF(5.29, 2, 24.34, 63) - 6.846138044) < 1e-6);
  assert.ok(Math.abs(computePermanovaF(0.2, 2, 18.11, 99) - 0.546659304) < 1e-6);
  assert.ok(Number.isNaN(computePermanovaF(1.0, 0, 10.0, 20)));
  assert.ok(Number.isNaN(computePermanovaF(1.0, 1, 0, 20)));

  const r = 5;
  const vol = (4 / 3) * Math.PI * r ** 3;
  const sa = 4 * Math.PI * r ** 2;
  assert.ok(Math.abs(computeIsoperimetricSurfaceFloor(vol) - sa) < 1e-9);
  assert.ok(Math.abs(computeIsoperimetricSurfaceFloor(2936.4) - 991.6558) < 1e-3);
  assert.ok(Number.isNaN(computeIsoperimetricSurfaceFloor(0)));
  assert.ok(Number.isNaN(computeIsoperimetricSurfaceFloor(-10)));
});

test("eco_permanova_closure: checks Df, R² and F but cannot infer pairwise permutation probabilities from F alone", () => {
  const spaceCopyPasteFAndPairwise = [
    "Table 4.5 PERMANOVA and pairwise PERMANOVA results for invertebrate community composition.",
    "PERMANOVA",
    "Df SumOfSqs R2 F Pr(>F) Significance",
    "GSt block 2 1.10 0.06 3.55 0.001 ***",
    "Season 2 0.20 0.01 1.05 0.943",
    "Year 1 0.09 0.01 0.89 0.862",
    "Residual 99 18.11 0.93",
    "Total 104 19.58 1.00",
    "Pairwise PERMANOVA",
    "pairs Df SumsOfSqs R2 F.Model p.adjusted Significance",
    "EB vs FB 1 0.89 0.07 4.89 0.002 *",
    "EB vs MB 1 0.87 0.07 0.59 0.002 *",
    "FB vs MB 1 0.13 0.01 0.74 0.661",
  ].join("\n");

  const hits1 = scanEcoPermanovaClosure(spaceCopyPasteFAndPairwise);
  assert.ok(hits1.some((h) => h.id.startsWith("eco-permanova-f-") && /Season/.test(h.label)));
  assert.ok(hits1.some((h) => h.id.startsWith("eco-permanova-f-") && /Year/.test(h.label)));
  assert.ok(!hits1.some((h) => /EB vs MB/.test(h.label)));
  assert.ok(!hits1.some((h) => /FB vs MB|EB vs FB/.test(h.label)));
  assert.ok(!hits1.some((h) => h.id.startsWith("eco-permanova-df-")));
  assert.ok(!hits1.some((h) => h.id.startsWith("eco-permanova-r2sum-")));

  const spaceDfDeficitAndF = [
    "Table 4.9 PERMANOVA results for Coleoptera species composition.",
    "PERMANOVA",
    "Df SumOfSqs R2 F Pr(>F) Significance",
    "Site 2 5.29 0.15 2.28 0.001 ***",
    "Season 2 2.28 0.07 2.96 0.001 ***",
    "Year 1 0.85 0.03 2.20 0.001 ***",
    "Residual 63 24.34 0.75",
    "Total 72 32.28 1.000",
  ].join("\n");

  const hits2 = scanEcoPermanovaClosure(spaceDfDeficitAndF);
  assert.ok(hits2.some((h) => h.id.startsWith("eco-permanova-df-") && /68 ≠ 72/.test(h.label)));
  assert.ok(hits2.some((h) => h.id.startsWith("eco-permanova-f-") && /Site/.test(h.label)));
  assert.ok(!hits2.some((h) => /Season|Year/.test(h.label)));

  const spaceDfExcessAndR2Sum = [
    "Table 5.6 PERMANOVA results for urban invertebrate community composition.",
    "PERMANOVA",
    "Df SumOfSqs R2 F Pr(>F) Significance",
    "Season 2 1.65 0.10 4.5907 0.001 ***",
    "Year 2 1.31 0.08 3.6608 0.001 ***",
    "Plant species 4 1.58 0.09 2.1979 0.004 **",
    "Residuals 419 69.08 0.85",
    "Total 426 80.82 1.00",
  ].join("\n");

  const hits3 = scanEcoPermanovaClosure(spaceDfExcessAndR2Sum);
  assert.ok(hits3.some((h) => h.id.startsWith("eco-permanova-df-") && /427 ≠ 426/.test(h.label)));
  assert.ok(hits3.some((h) => h.id.startsWith("eco-permanova-r2sum-") && /1\.12/.test(h.label)));

  const tabPairwiseAndPctR2 = [
    "Table 2. PERMANOVA (vegan::adonis2) with percentage R².",
    "Source\tDf\tSumOfSqs\tR2 (%)\tF\tPr(>F)",
    "Treatment\t2\t4.00\t22.0\t4.00\t0.001",
    "Block\t3\t6.00\t30.0\t6.00\t0.001",
    "Residual\t40\t20.00\t60.0\t\t",
    "Total\t50\t30.00\t100.0\t\t",
    "",
    "Table 3. Pairwise PERMANOVA (pairwise.adonis).",
    "pairs\tDf\tSumsOfSqs\tR2\tF.Model\tp.adjusted",
    "Urban vs Natural\t1\t8.854\t0.09\t0.09\t0.001",
    "Forest vs Meadow\t1\t3.100\t0.05\t0.22\t<0.001",
  ].join("\n");

  const hits4 = scanEcoPermanovaClosure(tabPairwiseAndPctR2);
  assert.ok(hits4.some((h) => h.id.startsWith("eco-permanova-df-") && /45 ≠ 50/.test(h.label)));
  assert.ok(hits4.some((h) => h.id.startsWith("eco-permanova-r2sum-") && /112\.00%/.test(h.label)));
  assert.ok(hits4.some((h) => h.id.startsWith("eco-permanova-f-") && /Block/.test(h.label)));
  assert.ok(!hits4.some((h) => /Urban vs Natural|Forest vs Meadow/.test(h.label)));
});

test("eco_permanova_closure: 0 FPs on valid adonis2, stacked submodels, marginal/Type III, PRIMER nested, wrapped PDF rows, and misaligned tab widths", () => {
  const cleanTables = [
    [
      "Table 4.4 PERMANOVA and pairwise PERMANOVA results.",
      "PERMANOVA",
      "Df SumOfSqs R2 F Pr(>F) Significance",
      "Site 2 1.38 0.05 3.550 0.001 ***",
      "Season 2 0.41 0.02 1.049 0.384",
      "Year 1 0.17 0.01 0.891 0.498",
      "Residual 132 25.57 0.93",
      "Total 137 27.50 1.00",
      "Pairwise PERMANOVA",
      "pairs Df SumOfSqs R2 F.Model p.adjusted Significance",
      "UoO vs GSt 1 0.96 0.04 4.96 0.002 *",
      "UoO vs ToB 1 0.09 0.01 0.45 0.941",
      "GSt vs ToB 1 0.64 0.03 3.40 0.002 *",
    ].join("\n"),
    [
      "Table 1: PERMANOVA analysis comparing species compositions between sites.",
      "Source Df SumOfSqs R2 F Pr_F",
      "Group 1 0.1954 0.0475 0.6981 0.501",
      "Residual 14 3.9197 0.9525 NA NA",
      "Total 15 4.1151 1.0000 NA NA",
    ].join("\n"),
    [
      "PERMANOVA across three forest subsets.",
      "Model / Term Df SumOfSqs F p",
      "Combined model",
      "Year 1 0.32 4.33 <0.001",
      "Year × Location 1 0.29 3.9 0.002",
      "Residual 37 2.74",
      "Tropicalised forest",
      "Year 1 0.34 4.44 0.002",
      "Residual 18 1.39",
      "Un-tropicalised forest",
      "Year 1 0.26 3.78 0.007",
      "Residual 19 1.34",
    ].join("\n"),
    [
      "Table 5.3 PERMANOVA with PDF-wrapped Residual Df.",
      "PERMANOVA",
      "Df SumOfSqs R2 F Pr(>F) Significance",
      "Habitat type 2 17.48 0.15 57.87 0.001 ***",
      "Season 2 2.00 0.02 6.62 0.001 ***",
      "Year 2 3.86 0.03 12.79 0.001 ***",
      "Residuals 64",
      "3",
      "97.11 0.81",
      "Total 64",
    ].join("\n"),
    [
      "Table 4. Marginal PERMANOVA (adonis2 by = 'margin', Type III SS).",
      "Source\tDf\tSumOfSqs\tR2\tF\tPr(>F)",
      "Treatment:Season\t2\t5.00\t0.35\t5.00\t0.001",
      "Residual\t20\t10.00\t0.75\t\t",
      "Total\t25\t13.33\t1.00\t\t",
    ].join("\n"),
    [
      "Table 5. Nested PERMANOVA+ in PRIMER with random factor Plot(Site).",
      "Source\tdf\tSS\tMS\tPseudo-F\tP(perm)",
      "Site\t2\t40.0\t20.0\t2.00\t0.140",
      "Plot(Site)\t6\t60.0\t10.0\t5.00\t0.001",
      "Residual\t30\t60.0\t2.0\t\t",
      "Total\t38\t160.0\t\t\t",
    ].join("\n"),
    [
      "Table 6. Malformed tab row width in PERMANOVA.",
      "Source\tDf\tSumOfSqs\tR2\tF\tPr(>F)",
      "Site\t2\t4.00\t0.20\t4.00",
      "Residual\t40\t16.00\t0.80\t\t",
      "Total\t45\t20.00\t1.00\t\t",
    ].join("\n"),
  ];

  for (const txt of cleanTables) {
    assert.deepEqual(scanEcoPermanovaClosure(txt), []);
  }
});

test("biovolume_isoperimetric_bound: catches Thalassiosira and tab-table 3D isoperimetric violations", () => {
  const lankfordTable6 = [
    "Table 6: Cell volume and surface area estimated via light microscopy",
    "Group, Genus Cell volume (μm3) Cell surface area (μm2) SA:V ratio",
    "mean s.d. mean s.d. mean s.d.",
    "Diatoms",
    "Chaetoceros 959.7 144.4 547.4 38.6 0.6 0.1",
    "Cylindrotheca 184.4 54.9 294.3 48.7 1.6 0.5",
    "Thalassionema 2,021.9 675.1 1,587.6 259.1 0.8 0.3",
    "Thalassiosira 2,936.4 566.0 567.9 160.6 0.2 0.1",
    "Haptophytes",
    "Gephyrocapsa 138.1 28.7 129.2 22.0 0.9 0.3",
    "Dinoflagellates",
    "Heterocapsa 1,054.8 196.7 492.3 84.5 0.5 0.1",
    "Other",
    "Pelagomonas 17.9 3.7 33.1 5.6 1.8 0.5",
    "Prasinoderma 31.0 9.7 47.7 12.2 1.5 0.6",
    "Rhodomonas 452.7 73.8 295.3 44.1 0.7 0.1",
  ].join("\n");

  const hits1 = scanEcoBiovolumeIsoperimetric(lankfordTable6);
  assert.equal(hits1.length, 1);
  assert.match(hits1[0].id, /^eco-biovolume-iso-/);
  assert.match(hits1[0].label, /Thalassiosira/);
  assert.equal(hits1[0].severity, "CRITICAL");
  assert.match(hits1[0].computed, /991\.7 μm²/);

  const tabBiovolume = [
    "Table 2. Phytoplankton cell biovolume and surface area, individual cells or mean ± SD.",
    "Species\tBiovolume (mm³)\tSurface Area (mm²)",
    "SphereOk\t100.0\t104.2",
    "BadCell\t100.0 ± 0.1\t65.0",
    "BadPmCell\t2936.4 ± 566.0\t567.9 ± 160.6",
  ].join("\n");

  const hits2 = scanEcoBiovolumeIsoperimetric(tabBiovolume);
  assert.equal(hits2.length, 2);
  assert.ok(hits2.some((h) => /BadCell/.test(h.label)));
  assert.ok(hits2.some((h) => /BadPmCell/.test(h.label)));
  assert.ok(!hits2.some((h) => /SphereOk/.test(h.label)));
});

test("biovolume_isoperimetric_bound: 0 FPs on spheres, high-dispersion Jensen slack, mismatched units, BET pore tables, and open-surface domains", () => {
  const cleanCases = [
    [
      "Table 1. Spherical and near-spherical cells within 3% tolerance.",
      "Species\tCell volume (μm³)\tCell surface area (μm²)",
      "ExactSphere\t138.1\t129.2",
      "NearSphere\t1054.8\t492.3",
    ].join("\n"),
    [
      "Table 2. Polydisperse spheres with large volume CV = 1.0 (Jensen's inequality).",
      "Taxon\tCell volume (μm³)\tSD\tCell surface area (μm²)\tSD",
      "Polydisperse\t1000.0\t1000.0\t405.0\t180.0",
    ].join("\n"),
    [
      "Table 3. Mismatched units (mm³ vs μm²) must be skipped.",
      "Taxon\tBiovolume (mm³)\tSurface area (μm²)",
      "SampleA\t100.0\t50.0",
    ].join("\n"),
    [
      "Table 4. BET surface area and pore volume of porous COFs.",
      "Sample\tPore volume (cm3 g-1)\tBET surface area (cm2 g-1)",
      "COF-1\t1.20\t0.50",
    ].join("\n"),
    [
      "Table 5. Reservoir volume and lake surface area across basins.",
      "Basin\tLake volume (m³)\tLake surface area (m²)",
      "DeepLake\t1000000\t5000",
    ].join("\n"),
    [
      "Table 6. Mismatched row width in tab table.",
      "Species\tBiovolume (μm³)\tSurface area (μm²)\tNotes",
      "BrokenRow\t1000.0\t100.0",
    ].join("\n"),
  ];

  for (const txt of cleanCases) {
    assert.deepEqual(scanEcoBiovolumeIsoperimetric(txt), []);
  }
});

test("scanFieldEcologyGenetics and runDeterministicAudit wire both new detectors cleanly", async () => {
  const combined = [
    "Table 1. PERMANOVA results for benthic communities.",
    "Source\tDf\tSumOfSqs\tR2\tF\tPr(>F)",
    "Habitat\t2\t5.29\t0.15\t2.28\t0.001",
    "Season\t2\t2.28\t0.07\t2.96\t0.001",
    "Residual\t63\t24.34\t0.75\t\t",
    "Total\t72\t32.28\t1.00\t\t",
    "",
    "Table 2. Cell volume and surface area of diatoms (mean ± SD).",
    "Taxon\tCell volume (μm³)\tCell surface area (μm²)",
    "Thalassiosira\t2936.4 ± 566.0\t567.9",
  ].join("\n");

  const ecoHits = scanFieldEcologyGenetics(combined);
  assert.ok(ecoHits.some((h) => h.id.startsWith("eco-permanova-df-")));
  assert.ok(ecoHits.some((h) => h.id.startsWith("eco-permanova-f-")));
  assert.ok(ecoHits.some((h) => h.id.startsWith("eco-biovolume-iso-")));

  const audit = await runDeterministicAudit(combined);
  assert.ok(audit.advancedChecks.some((h) => h.id.startsWith("eco-permanova-df-")));
  assert.ok(audit.advancedChecks.some((h) => h.id.startsWith("eco-biovolume-iso-")));
});

test("a mixture of spheres need not satisfy the single-body bound at its mean volume", () => {
  for (const separator of ["\t", " "]) {
    const table = ["Table 1. Population means", ["Species", "Mean cell volume (μm³)", "Mean surface area (μm²)"].join(separator), ["Mixture", "500.5", "244.2"].join(separator)];
    assert.deepEqual(scanEcoBiovolumeIsoperimetric(table.join("\n")), []);
    table[1] = ["Taxon", "Cell volume (μm³)", "Surface area (μm²)"].join(separator);
    table.splice(2, 0, "mean SE mean SE");
    table[3] = ["Mixture", "500.5", "1.0", "244.2", "0.5"].join(separator);
    assert.deepEqual(scanEcoBiovolumeIsoperimetric(table.join("\n")), []);
  }
  const single = "Table 1. Individual cells\nCell ID\tCell volume (μm³)\tSurface area (μm²)\nCellA\t500.5\t244.2";
  assert.equal(scanEcoBiovolumeIsoperimetric(single).length, 1);
});
