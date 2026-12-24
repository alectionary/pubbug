import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { require as tsReq } from "./load-engine.mjs";

const {
  HC_EV_NM,
  TSIRELSON_BOUND,
  computeDistanceFromParallaxPc,
  computeDistanceModulus,
  computeDistanceFromModulusPc,
  computeStefanBoltzmannLuminosity,
  computeTransitDepth,
  computeKeplerPeriodYr,
  computeKeplerSemiMajorAu,
  computePhotonEnergyEvFromNm,
  computeWavelengthNmFromEv,
  computePhotonEnergyEvFromWavenumberCm1,
  computeBeerLambertAbsorbance,
  computeTransmittanceFromAbsorbance,
  computeBraggDSpacing,
  computeBraggTwoThetaDeg,
  computeScherrerSizeNm,
  computeReducedChi2,
  computeMinPurity,
  isChshWithinTsirelson,
  scanPhysAstroDistanceParallax,
  scanPhysAstroStellarExoplanet,
  scanPhysOpticsPhotonics,
  scanPhysXrdCondensed,
  scanPhysParticleFitStats,
  scanPhysQuantumBounds,
  scanFieldPhysicsAstro,
} = tsReq("../src/lib/forensics/field-physics-astro.ts");
const { runDeterministicAudit } = tsReq("../src/lib/forensics/audit.ts");

test("Pure Physics, Astronomy & Photonics math helpers satisfy exact physical identities", () => {
  assert.ok(Math.abs(computeDistanceFromParallaxPc(10) - 100) < 1e-12);
  assert.ok(Math.abs(computeDistanceModulus(100) - 5) < 1e-12);
  assert.ok(Math.abs(computeDistanceFromModulusPc(5) - 100) < 1e-12);
  assert.ok(Math.abs(computeDistanceModulus(10) - 0) < 1e-12);
  assert.ok(Number.isNaN(computeDistanceFromParallaxPc(-1)));

  assert.ok(Math.abs(computeStefanBoltzmannLuminosity(1, 5772) - 1) < 1e-12);
  assert.ok(Math.abs(computeStefanBoltzmannLuminosity(2, 5772) - 4) < 1e-12);
  assert.ok(Math.abs(computeTransitDepth(0.1, 1.0) - 0.01) < 1e-12);
  assert.ok(Math.abs(computeKeplerPeriodYr(1, 1) - 1) < 1e-12);
  assert.ok(Math.abs(computeKeplerSemiMajorAu(1, 1) - 1) < 1e-12);
  assert.ok(Math.abs(computeKeplerPeriodYr(4, 1) - 8) < 1e-12);

  assert.ok(Math.abs(computePhotonEnergyEvFromNm(532) - HC_EV_NM / 532) < 1e-9);
  assert.ok(Math.abs(computeWavelengthNmFromEv(computePhotonEnergyEvFromNm(632.8)) - 632.8) < 1e-9);
  assert.ok(Math.abs(computePhotonEnergyEvFromWavenumberCm1(10000) - HC_EV_NM / 1000) < 1e-9);
  assert.ok(Math.abs(computeBeerLambertAbsorbance(0.1) - 1) < 1e-12);
  assert.ok(Math.abs(computeTransmittanceFromAbsorbance(2) - 0.01) < 1e-12);

  const dSi111 = computeBraggDSpacing(28.442, 1.5406);
  assert.ok(Math.abs(dSi111 - 3.1355) < 0.002);
  assert.ok(Math.abs(computeBraggTwoThetaDeg(dSi111, 1.5406) - 28.442) < 1e-9);

  const dScherrer = computeScherrerSizeNm(0.4, 30, 1.5406, 0.9);
  assert.ok(Math.abs(dScherrer - 20.57) < 0.1);

  assert.ok(Math.abs(computeReducedChi2(142.5, 100) - 1.425) < 1e-12);
  assert.ok(Math.abs(computeMinPurity(2) - 0.5) < 1e-12);
  assert.ok(Math.abs(computeMinPurity(4) - 0.25) < 1e-12);
  assert.equal(isChshWithinTsirelson(2.82), true);
  assert.equal(isChshWithinTsirelson(TSIRELSON_BOUND + 0.01), false);
});

test("phys_astro_distance_parallax: catches parallax-distance and distance modulus contradictions while guarding Bailer-Jones, large σ_ϖ/ϖ, and unstated extinction", () => {
  const badPlxDist = [
    "Table 1. Gaia DR3 trigonometric parallaxes and direct distances for nearby stars",
    "Star\tϖ (mas)\td (pc)\tμ (mag)",
    "HD 101\t20.00 ± 0.10\t85.0\t3.49",
    "HD 102\t10.00 ± 0.05\t100.0\t6.85",
  ].join("\n");
  const hits = scanPhysAstroDistanceParallax(badPlxDist);
  assert.ok(hits.every((h) => h.detector === "phys_astro_distance_parallax"));
  assert.ok(hits.some((h) => /Parallax-distance closure contradicts/.test(h.label)));
  assert.ok(hits.some((h) => /Distance modulus μ contradicts/.test(h.label)));

  const badExtTable = [
    "Table 2. Cluster photometry with V-band extinction A_V",
    "Cluster\tm_V\tM_V\tA_V\td (pc)",
    "OC-1\t12.50\t2.00\t0.50\t2500",
  ].join("\n");
  const extHits = scanPhysAstroDistanceParallax(badExtTable);
  assert.equal(extHits.length, 1);
  assert.match(extHits[0].label, /Apparent\/absolute magnitudes contradict/);

  const cleanExtTable = [
    "Table 2. Cluster photometry with V-band extinction A_V",
    "Cluster\tm_V\tM_V\tA_V\td (pc)",
    "OC-1\t12.50\t2.00\t0.50\t1000",
  ].join("\n");
  assert.equal(scanPhysAstroDistanceParallax(cleanExtTable).length, 0);

  const cleanUnstatedExtinction = [
    "All targets suffer substantial interstellar extinction A_V along the Galactic plane.",
    "Table 3. Photometry and distances",
    "Star\tm_V\tM_V\td (pc)",
    "G-1\t13.80\t2.00\t1000",
  ].join("\n");
  assert.equal(scanPhysAstroDistanceParallax(cleanUnstatedExtinction).length, 0);

  const cleanBailerJones = [
    "Table 4. Photogeometric Bayesian distances from Bailer-Jones et al. (2021) using an EDSD prior",
    "Star\tϖ (mas)\td (pc)",
    "Gaia-1\t0.85 ± 0.25\t950",
  ].join("\n");
  assert.equal(scanPhysAstroDistanceParallax(cleanBailerJones).length, 0);

  const cleanLargeParallaxErr = [
    "Table 5. Distant OB stars with noisy parallaxes",
    "Star\tϖ (mas)\td (pc)",
    "OB-1\t1.00 ± 0.35\t750",
  ].join("\n");
  assert.equal(scanPhysAstroDistanceParallax(cleanLargeParallaxErr).length, 0);

  const cleanRoundingAndUnits = [
    "Table 6. Nearby stars in kpc and ly",
    "Star\tϖ (mas)\td (kpc)\tμ (mag)",
    "S-1\t2.0\t0.50\t8.49",
    "S-2\t100.0\t0.010\t0.00",
  ].join("\n");
  assert.equal(scanPhysAstroDistanceParallax(cleanRoundingAndUnits).length, 0);

  const badProse = "The star has a parallax of 25.0 ± 0.2 mas corresponding to a distance of 80.0 pc.";
  assert.equal(scanPhysAstroDistanceParallax(badProse).length, 1);
});

test("phys_astro_stellar_exoplanet: catches Stefan-Boltzmann, transit depth (ppm/%, R_E/R_J), and Kepler 3rd law errors while guarding grazing/binary/rounding", () => {
  const badSb = [
    "Table 1. Host star fundamental parameters",
    "Star\tR (R☉)\tT_eff (K)\tL (L☉)\tlog(L/L☉)",
    "Star A\t2.00\t5772\t9.50\t0.60",
    "Star B\t1.00\t5772\t1.00\t0.55",
  ].join("\n");
  const sbHits = scanPhysAstroStellarExoplanet(badSb);
  assert.equal(sbHits.length, 2);
  assert.ok(sbHits.every((h) => h.detector === "phys_astro_stellar_exoplanet"));
  assert.ok(sbHits.some((h) => /Stefan-Boltzmann luminosity contradicts/.test(h.label)));
  assert.ok(sbHits.some((h) => /Stefan-Boltzmann log\(L\/L☉\) contradicts/.test(h.label)));

  const badTransit = [
    "Table 2. Transiting exoplanet parameters",
    "Planet\tR_p (R_⊕)\tR_* (R☉)\tTransit depth (ppm)",
    "TOI-1 b\t2.00\t1.00\t1500",
  ].join("\n");
  const trHits = scanPhysAstroStellarExoplanet(badTransit);
  assert.equal(trHits.length, 1);
  assert.match(trHits[0].label, /Exoplanet transit depth contradicts/);

  const badTransitJupPct = [
    "Table 3. Hot Jupiter transit parameters",
    "Planet\tR_p (R_J)\tR_* (R☉)\tDepth (%)",
    "WASP-X b\t1.00\t1.00\t4.50",
  ].join("\n");
  assert.equal(scanPhysAstroStellarExoplanet(badTransitJupPct).length, 1);

  const cleanTransitUnits = [
    "Table 4. Clean transiting exoplanets",
    "Planet\tR_p (R_⊕)\tR_* (R☉)\tTransit depth (ppm)",
    "Earth-twin\t1.00\t1.00\t84",
    "Super-Earth\t2.00\t1.00\t336",
  ].join("\n");
  assert.equal(scanPhysAstroStellarExoplanet(cleanTransitUnits).length, 0);

  const cleanGrazing = [
    "Table 5. Grazing transiting candidates",
    "Planet\tR_p (R_J)\tR_* (R☉)\tb\tTransit depth (%)",
    "Grazing-1 b\t1.20\t1.00\t0.96\t0.45",
  ].join("\n");
  assert.equal(scanPhysAstroStellarExoplanet(cleanGrazing).length, 0);

  const badKepler = [
    "Table 6. Exoplanet orbital parameters",
    "Planet\tP (days)\ta (AU)\tM_* (M☉)",
    "Kepler-bad b\t365.25\t2.50\t1.00",
  ].join("\n");
  const kepHits = scanPhysAstroStellarExoplanet(badKepler);
  assert.equal(kepHits.length, 1);
  assert.match(kepHits[0].label, /Kepler's third law/);

  const cleanKeplerAndSb = [
    "Table 7. Clean exoplanet host and orbit",
    "Planet\tR_* (R☉)\tT_eff (K)\tL (L☉)\tP (days)\ta (AU)\tM_* (M☉)",
    "HD 209458 b\t1.16\t6065\t1.64\t3.525\t0.047\t1.12",
  ].join("\n");
  assert.equal(scanPhysAstroStellarExoplanet(cleanKeplerAndSb).length, 0);

  const cleanBinary = [
    "Table 8. Eclipsing binary orbital parameters (primary M_1 listed)",
    "System\tP (yr)\ta (AU)\tM_* (M☉)",
    "Bin-1\t1.00\t1.26\t1.00",
  ].join("\n");
  assert.equal(scanPhysAstroStellarExoplanet(cleanBinary).length, 0);
});

test("phys_optics_photonics: catches E = hc/λ (nm, μm, cm⁻¹), R+T+A conservation, and Beer-Lambert errors while separating absorptance vs absorbance", () => {
  const badOptics = [
    "Table 1. Optical transition wavelengths and energies",
    "Sample\tλ_edge (nm)\tE_g (eV)",
    "ZnO-bad\t500\t3.40",
    "TiO2-ok\t387\t3.20",
  ].join("\n");
  const hvHits = scanPhysOpticsPhotonics(badOptics);
  assert.equal(hvHits.length, 1);
  assert.equal(hvHits[0].detector, "phys_optics_photonics");

  const badWavenumber = [
    "Table 2. Infrared vibrational transition table",
    "Mode\tWavenumber (cm⁻¹)\tPhoton energy (eV)",
    "Stretch\t8065\t2.40",
  ].join("\n");
  assert.equal(scanPhysOpticsPhotonics(badWavenumber).length, 1);

  const cleanWavenumberAndMicron = [
    "Table 2b. Clean IR transitions",
    "Mode\tWavelength (μm)\tPhoton energy (eV)",
    "Telecom\t1.55\t0.800",
  ].join("\n");
  assert.equal(scanPhysOpticsPhotonics(cleanWavenumberAndMicron).length, 0);

  const badInlineHv = "The laser wavelength was 532 nm (1.75 eV) at room temperature.";
  assert.equal(scanPhysOpticsPhotonics(badInlineHv).length, 1);

  const cleanInlineHv = "The Nd:YAG laser operates at 532 nm (2.33 eV) and 1064 nm (1.165 eV).";
  assert.equal(scanPhysOpticsPhotonics(cleanInlineHv).length, 0);

  const badRta = [
    "Table 3. Hemispherical optical reflectance, transmittance, and absorptance",
    "Film\tR (%)\tT (%)\tAbsorptance (%)",
    "Over\t45.0\t42.0\t28.0",
    "Under\t20.0\t30.0\t25.0",
    "Exact\t25.0\t50.0\t25.0",
  ].join("\n");
  const rtaHits = scanPhysOpticsPhotonics(badRta);
  assert.equal(rtaHits.length, 2);
  assert.ok(rtaHits.some((h) => /R \+ T \+ A > 1/.test(h.label)));
  assert.ok(rtaHits.some((h) => /falls short of 100%/.test(h.label)));

  const cleanBeerLambertWithR = [
    "Table 4. UV-Vis spectrophotometry transmittance and Beer-Lambert absorbance (OD)",
    "Sample\tR (%)\tT (%)\tAbsorbance (OD)",
    "Dye-1\t5.0\t10.0\t1.00",
    "Dye-2\t4.0\t50.0\t0.301",
  ].join("\n");
  assert.equal(scanPhysOpticsPhotonics(cleanBeerLambertWithR).length, 0);

  const badBeerLambert = [
    "Table 5. Optical transmittance and Beer-Lambert absorbance",
    "Sample\tT (%)\tAbsorbance (OD)",
    "Sol-1\t10.0\t0.45",
  ].join("\n");
  const blHits = scanPhysOpticsPhotonics(badBeerLambert);
  assert.equal(blHits.length, 1);
  assert.match(blHits[0].label, /Beer-Lambert absorbance contradicts/);

  const cleanScattering = [
    "Table 6. Specular optical fluxes of turbid film with strong diffuse scattering loss",
    "Film\tR (%)\tT (%)\tAbsorptance (%)",
    "Turbid-1\t15.0\t40.0\t10.0",
  ].join("\n");
  assert.equal(scanPhysOpticsPhotonics(cleanScattering).length, 0);
});

test("phys_xrd_condensed: catches Bragg d-spacing and Scherrer size contradictions while guarding instrumental broadening and Williamson-Hall", () => {
  const badXrd = [
    "Table 1. Powder XRD peak list collected with Cu Kα radiation (λ = 1.5406 Å)",
    "Peak\t2θ (°)\td-spacing (Å)\tFWHM (°)\tCrystallite size (nm)",
    "(111)\t28.44\t4.250\t0.40\t65.0",
    "(220)\t47.30\t1.920\t0.45\t19.4",
  ].join("\n");
  const xrdHits = scanPhysXrdCondensed(badXrd);
  assert.equal(xrdHits.length, 2);
  assert.ok(xrdHits.every((h) => h.detector === "phys_xrd_condensed"));
  assert.ok(xrdHits.some((h) => /Bragg's law d-spacing contradicts/.test(h.label)));
  assert.ok(xrdHits.some((h) => /Scherrer crystallite size contradicts/.test(h.label)));

  const cleanMoKa = [
    "Table 2. Single-crystal XRD reflections using Mo Kα (λ = 0.71073 Å)",
    "hkl\t2θ (°)\td (nm)",
    "(100)\t10.20\t0.3998",
  ].join("\n");
  assert.equal(scanPhysXrdCondensed(cleanMoKa).length, 0);

  const cleanInstBroadening = [
    "XRD was measured with Cu Kα radiation; instrumental broadening was corrected using a LaB6 standard before applying Scherrer.",
    "Table 3. Observed peak widths and corrected crystallite sizes",
    "Sample\t2θ (°)\tFWHM (°)\tCrystallite size (nm)",
    "NP-1\t30.00\t0.40\t32.5",
  ].join("\n");
  assert.equal(scanPhysXrdCondensed(cleanInstBroadening).length, 0);

  const cleanWilliamsonHall = [
    "Table 4. Williamson-Hall crystallite size and microstrain analysis (Cu Kα)",
    "Sample\t2θ (°)\tFWHM (°)\tCrystallite size (nm)",
    "Film-1\t34.40\t0.35\t68.0",
  ].join("\n");
  assert.equal(scanPhysXrdCondensed(cleanWilliamsonHall).length, 0);

  const cleanScherrerRad = [
    "Table 5. XRD Scherrer calculation with FWHM in radians (Cu Kα = 1.5406 Å)",
    "Peak\t2θ (°)\tFWHM (rad)\tD (nm)",
    "(101)\t25.30\t0.0070\t20.5",
  ].join("\n");
  assert.equal(scanPhysXrdCondensed(cleanScherrerRad).length, 0);
});

test("phys_particle_fit_stats: catches reduced χ² mismatch, BR > 1, and exhaustive branching sum violations while guarding SEM, inclusive modes, and uncertainties", () => {
  const badFit = [
    "Table 1. XSPEC spectral fit parameters across epochs",
    "Epoch\tχ²\tdof\tχ²_red",
    "E1\t142.5\t100\t2.15",
    "E2\t118.0\t100\t1.18",
  ].join("\n");
  const fitHits = scanPhysParticleFitStats(badFit);
  assert.equal(fitHits.length, 1);
  assert.equal(fitHits[0].detector, "phys_particle_fit_stats");
  assert.match(fitHits[0].label, /Reduced χ² contradicts/);

  const badInlineFit = "The spectral fit yielded χ²/ndf = 240.0/120 = 1.35 across the 2-10 keV band.";
  assert.equal(scanPhysParticleFitStats(badInlineFit).length, 1);

  const badBranching = [
    "Table 2. Exhaustive decay modes of X0 meson",
    "Decay mode\tBR (%)",
    "X0 → π+ π-\t62.0 ± 1.0",
    "X0 → K+ K-\t54.0 ± 1.0",
    "X0 → γ γ\t105.0 ± 0.5",
  ].join("\n");
  const brHits = scanPhysParticleFitStats(badBranching);
  assert.ok(brHits.length >= 2);
  assert.ok(brHits.some((h) => /outside \[0, 1\]/.test(h.label)));
  assert.ok(brHits.some((h) => /sum above 100%/.test(h.label)));

  const cleanPdgWithinErr = [
    "Table 3. Exhaustive decay modes of Y0 boson",
    "Decay mode\tBR (%)",
    "Y0 → e+ e-\t51.2 ± 1.5",
    "Y0 → μ+ μ-\t50.4 ± 1.5",
  ].join("\n");
  assert.equal(scanPhysParticleFitStats(cleanPdgWithinErr).length, 0);

  const cleanMultiParent = [
    "Table 4. Dominant branching ratios of distinct mesons",
    "Decay mode\tBR (%)",
    "π0 → γ γ\t98.8",
    "η → γ γ\t39.4",
  ].join("\n");
  assert.equal(scanPhysParticleFitStats(cleanMultiParent).length, 0);

  const cleanSemSkipped = [
    "Confirmatory factor analysis was estimated in lavaan with Satorra-Bentler scaling (CFI, TLI, RMSEA, SRMR).",
    "Table 5. Model fit indices",
    "Model\tχ²\tdf\tχ²/df\tCFI\tRMSEA",
    "M1\t142.5\t100\t1.92\t0.96\t0.04",
  ].join("\n");
  assert.equal(scanPhysParticleFitStats(cleanSemSkipped).length, 0);
});

test("phys_quantum_bounds: catches fidelity/purity bounds, CHSH > 2√2, EQE > IQE, and IQE > 100% while guarding PR-boxes, ±σ fluctuations, and MEG", () => {
  const badQuantum = [
    "Table 1. Single-qubit state tomography and Bell-CHSH test results",
    "State\tFidelity\tPurity\tS_CHSH",
    "Bell-A\t1.08 ± 0.01\t0.32 ± 0.01\t3.15 ± 0.04",
    "Bell-B\t0.96 ± 0.02\t1.12 ± 0.01\t2.74 ± 0.03",
  ].join("\n");
  const qHits = scanPhysQuantumBounds(badQuantum);
  assert.ok(qHits.every((h) => h.detector === "phys_quantum_bounds"));
  assert.ok(qHits.some((h) => /Quantum fidelity outside/.test(h.label)));
  assert.ok(qHits.some((h) => /purity Tr\(ρ²\) below 1\/d/.test(h.label)));
  assert.ok(qHits.some((h) => /purity Tr\(ρ²\) exceeds 1/.test(h.label)));
  assert.ok(qHits.some((h) => /exceeds Tsirelson ceiling/.test(h.label)));

  const badQe = [
    "Table 2. Perovskite LED quantum efficiency performance",
    "Device\tEQE (%)\tIQE (%)",
    "LED-1\t28.5\t21.0",
    "LED-2\t42.0\t114.0",
  ].join("\n");
  const qeHits = scanPhysQuantumBounds(badQe);
  assert.equal(qeHits.length, 2);
  assert.ok(qeHits.some((h) => /External quantum efficiency exceeds internal/.test(h.label)));
  assert.ok(qeHits.some((h) => /Internal quantum efficiency exceeds 100%/.test(h.label)));

  const cleanChshFluctuation =
    "Our photonic Bell-CHSH inequality test measured S = 2.84 ± 0.03, consistent with Tsirelson's bound within 1σ.";
  assert.equal(scanPhysQuantumBounds(cleanChshFluctuation).length, 0);

  const cleanPrBox =
    "A non-signaling Popescu-Rohrlich PR-box achieves the algebraic maximum CHSH value S = 4.00 without violating relativity.";
  assert.equal(scanPhysQuantumBounds(cleanPrBox).length, 0);

  const cleanMegSolar = [
    "Table 3. Quantum dot solar cell exhibiting multi-exciton generation (MEG) and carrier multiplication",
    "Cell\tEQE (%)\tIQE (%)",
    "PbSe-1\t108.0\t124.0",
  ].join("\n");
  assert.equal(scanPhysQuantumBounds(cleanMegSolar).length, 0);

  const cleanQuantumTable = [
    "Table 4. Two-qubit quantum state tomography",
    "State\tFidelity\tPurity\tS_CHSH",
    "Phi+\t0.985 ± 0.012\t0.972 ± 0.015\t2.78 ± 0.03",
    "Mixed\t0.510 ± 0.020\t0.260 ± 0.010\t1.92 ± 0.04",
  ].join("\n");
  assert.equal(scanPhysQuantumBounds(cleanQuantumTable).length, 0);

  const badProseQuantum = [
    "Single-qubit state tomography yielded state fidelity = 1.09 and state purity = 0.35.",
    "The photonic Bell-CHSH inequality test reached S = 3.04 ± 0.02.",
    "The OLED achieved EQE = 38.0% and IQE = 24.0%.",
  ].join("\n");
  const pqHits = scanPhysQuantumBounds(badProseQuantum);
  assert.equal(pqHits.length, 4);
});

test("Rounding-interval (±0.5 ULP) and unit-conversion edge cases produce zero false positives", () => {
  const ulpCases = [
    "Table 1. Coarse parallax rounding\nStar\tϖ (mas)\td (pc)\nS1\t3.0\t330",
    "Table 2. Coarse parallax in arcsec and distance in ly\nStar\tϖ (arcsec)\td (ly)\nProxima\t0.77\t4.24",
    "Table 3. Coarse Stefan-Boltzmann (T_sun = 5778 K convention)\nStar\tR (R☉)\tT_eff (K)\tL (L☉)\nSol-like\t1.0\t5778\t1.0",
    "Table 4. Coarse photon energy with 1240/λ rounding\nLine\tλ (nm)\tPhoton energy (eV)\nVis\t500\t2.5",
    "Table 5. Coarse XRD Cu Kα1 vs Kα_avg (1.5406 vs 1.5418 Å)\nPeak\t2θ (°)\td (Å)\n(111)\t28.4\t3.14",
    "Table 6. Coarse reduced chi-squared rounding\nFit\tχ²\tdof\tχ²_red\nF1\t105\t100\t1.1",
    "Table 7. Optical absorption peak vs Tauc band gap (Stokes/onset separation must not FP)\nSample\tλ_max (nm)\tE_g (eV)\nDye-A\t420\t2.40",
    "Table 8. Linear-inversion quantum tomography within 1σ of boundary\nState\tFidelity\tPurity\nQ1\t1.01 ± 0.02\t1.01 ± 0.02",
  ];
  for (const doc of ulpCases) {
    assert.equal(scanFieldPhysicsAstro(doc).length, 0, `Unexpected FP on clean ULP/unit case: ${doc.split("\n")[0]}`);
  }
});

test("Synthetic mutation benchmark: 12/12 (100%) recall across all 6 Field 16 detectors with 0% FP on clean baselines", () => {
  const cases = [
    {
      detector: "phys_astro_distance_parallax",
      clean: "Gaia parallax table\nStar\tϖ (mas)\td (pc)\nA\t10.0\t100.0",
      mutated: "Gaia parallax table\nStar\tϖ (mas)\td (pc)\nA\t10.0\t180.0",
    },
    {
      detector: "phys_astro_distance_parallax",
      clean: "True distance modulus table\nStar\td (pc)\t(m - M)_0\nA\t1000\t10.00",
      mutated: "True distance modulus table\nStar\td (pc)\t(m - M)_0\nA\t1000\t12.40",
    },
    {
      detector: "phys_astro_stellar_exoplanet",
      clean: "Stellar parameters\nStar\tR (R☉)\tT_eff (K)\tL (L☉)\nS1\t2.00\t5772\t4.00",
      mutated: "Stellar parameters\nStar\tR (R☉)\tT_eff (K)\tL (L☉)\nS1\t2.00\t5772\t11.20",
    },
    {
      detector: "phys_astro_stellar_exoplanet",
      clean: "Exoplanet transit table\nPlanet\tR_p/R_*\tTransit depth (ppm)\nP1\t0.050\t2500",
      mutated: "Exoplanet transit table\nPlanet\tR_p/R_*\tTransit depth (ppm)\nP1\t0.050\t5000",
    },
    {
      detector: "phys_optics_photonics",
      clean: "Photonics table\nLine\tλ (nm)\tPhoton energy (eV)\nL1\t500\t2.48",
      mutated: "Photonics table\nLine\tλ (nm)\tPhoton energy (eV)\nL1\t500\t3.90",
    },
    {
      detector: "phys_optics_photonics",
      clean: "Optical flux table\nFilm\tR (%)\tT (%)\tAbsorptance (%)\nF1\t30.0\t50.0\t20.0",
      mutated: "Optical flux table\nFilm\tR (%)\tT (%)\tAbsorptance (%)\nF1\t30.0\t50.0\t45.0",
    },
    {
      detector: "phys_xrd_condensed",
      clean: "XRD with Cu Kα (λ = 1.5406 Å)\nPeak\t2θ (°)\td (Å)\nP1\t28.44\t3.136",
      mutated: "XRD with Cu Kα (λ = 1.5406 Å)\nPeak\t2θ (°)\td (Å)\nP1\t28.44\t2.136",
    },
    {
      detector: "phys_xrd_condensed",
      clean: "XRD Scherrer table with Cu Kα (1.5406 Å)\nPeak\t2θ (°)\tFWHM (°)\tD (nm)\nP1\t30.00\t0.40\t20.6",
      mutated: "XRD Scherrer table with Cu Kα (1.5406 Å)\nPeak\t2θ (°)\tFWHM (°)\tD (nm)\nP1\t30.00\t0.40\t5.2",
    },
    {
      detector: "phys_particle_fit_stats",
      clean: "Spectral fit table\nModel\tχ²\tdof\tχ²_red\nM1\t150.0\t100\t1.50",
      mutated: "Spectral fit table\nModel\tχ²\tdof\tχ²_red\nM1\t150.0\t100\t3.20",
    },
    {
      detector: "phys_particle_fit_stats",
      clean: "Exhaustive decay modes of Z0\nMode\tBR (%)\nZ0 → q qbar\t70.0\nZ0 → l+ l-\t30.0",
      mutated: "Exhaustive decay modes of Z0\nMode\tBR (%)\nZ0 → q qbar\t70.0\nZ0 → l+ l-\t55.0",
    },
    {
      detector: "phys_quantum_bounds",
      clean: "Quantum Bell-CHSH experiment\nRun\tFidelity\tS_CHSH\nR1\t0.98\t2.75",
      mutated: "Quantum Bell-CHSH experiment\nRun\tFidelity\tS_CHSH\nR1\t0.98\t3.10",
    },
    {
      detector: "phys_quantum_bounds",
      clean: "OLED quantum efficiency\nDev\tEQE (%)\tIQE (%)\nD1\t22.0\t88.0",
      mutated: "OLED quantum efficiency\nDev\tEQE (%)\tIQE (%)\nD1\t65.0\t45.0",
    },
  ];

  let caught = 0;
  for (const c of cases) {
    assert.equal(scanFieldPhysicsAstro(c.clean).length, 0, `Clean baseline FP for ${c.detector}`);
    const hits = scanFieldPhysicsAstro(c.mutated).filter((h) => h.detector === c.detector);
    assert.ok(hits.length >= 1, `Mutation missed for ${c.detector}`);
    caught++;
  }
  assert.equal(caught, 12);
});

test("runDeterministicAudit wires scanFieldPhysicsAstro cleanly and preserves EXAMPLE_TEXT (0 new findings, 2 total leads)", async () => {
  const exampleText =
    "Example only. For the 12 students, M = 3.43, n = 12. The test gave t(28) = 1.20, p = .004.";
  const exampleReport = await runDeterministicAudit(exampleText);
  assert.equal(exampleReport.coverage.detectorErrors.length, 0);
  assert.equal(scanFieldPhysicsAstro(exampleText).length, 0);
  assert.equal(exampleReport.totalFlags, 2);

  const physSample = [
    "Table 1. Powder XRD with Cu Kα radiation (λ = 1.5406 Å)",
    "Peak\t2θ (°)\td-spacing (Å)",
    "(111)\t28.44\t4.850",
  ].join("\n");
  const physReport = await runDeterministicAudit(physSample);
  assert.equal(physReport.coverage.detectorErrors.length, 0);
  assert.ok(physReport.advancedChecks.some((f) => f.detector === "phys_xrd_condensed"));
});

test("field-physics-astro.ts: pure MIT TypeScript with zero external imports and zero inline comments", () => {
  const srcPath = path.resolve(import.meta.dirname, "../src/lib/forensics/field-physics-astro.ts");
  const src = fs.readFileSync(srcPath, "utf8");
  const imports = [...src.matchAll(/^\s*import\s+.*?from\s+["']([^"']+)["']/gm)].map((m) => m[1]);
  assert.ok(imports.every((i) => i.startsWith(".")));
  assert.equal(/^\s*\/\//m.test(src), false, "Inline // comments are disallowed");
  assert.equal(/\/\*/.test(src), false, "Inline /* */ comments are disallowed");
});
