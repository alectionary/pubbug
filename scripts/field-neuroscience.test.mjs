import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { require as tsReq } from "./load-engine.mjs";

const {
  computeNormInv,
  computeNormCdf,
  computeSdtMetrics,
  computeDtiMd,
  computeDtiMdFromEigenvalues,
  computeDtiFaFromEigenvalues,
  computeTToZ,
  computeSmallWorldSigma,
  computeLateralityIndex,
  computeWeberFraction,
  scanNeuroSdtReplay,
  scanNeuroDtiTensor,
  scanNeuroFmriCluster,
  scanNeuroEegSpectral,
  scanNeuroConnectomeGraph,
  scanNeuroLateralityPsychophysics,
  scanFieldNeuroscience,
} = tsReq("../src/lib/forensics/field-neuroscience.ts");
const { scanPsychometricsWave16Corr } = tsReq("../src/lib/forensics/psychometrics-wave16-corr.ts");
const { scanPsychometricsWave10Borsboom } = tsReq("../src/lib/forensics/psychometrics-wave10-borsboom.ts");
const { runDeterministicAudit } = tsReq("../src/lib/forensics/audit.ts");

test("Pure Neuroscience & Neuroimaging math helpers satisfy Macmillan-Creelman, Basser DTI, Friston/Nichols, Rubinov-Sporns, and psychophysics identities", () => {
  assert.ok(Math.abs(computeNormInv(0.5)) < 1e-9);
  assert.ok(Math.abs(computeNormInv(0.975) - 1.9599639845) < 1e-6);
  assert.ok(Math.abs(computeNormCdf(1.9599639845) - 0.975) < 1e-6);

  const sdt = computeSdtMetrics(0.8413447, 0.1586553);
  assert.ok(Math.abs(sdt.dPrime - 2.0) < 1e-4);
  assert.ok(Math.abs(sdt.dPrime2Afc - Math.SQRT2) < 1e-4);
  assert.ok(Math.abs(sdt.criterion) < 1e-4);
  assert.ok(Math.abs(sdt.beta - 1.0) < 1e-4);
  assert.ok(Math.abs(sdt.pr - (0.8413447 - 0.1586553)) < 1e-7);
  assert.ok(sdt.aPrime > 0.85 && sdt.aPrime < 0.95);

  assert.ok(Math.abs(computeDtiMd(1.5, 0.6) - 0.9) < 1e-9);
  assert.ok(Math.abs(computeDtiMdFromEigenvalues(1.5, 0.7, 0.5) - 0.9) < 1e-9);
  const faIso = computeDtiFaFromEigenvalues(0.8, 0.8, 0.8);
  assert.ok(Math.abs(faIso) < 1e-9);
  const faAniso = computeDtiFaFromEigenvalues(1.8, 0.4, 0.4);
  assert.ok(faAniso > 0.7 && faAniso < 0.8);

  const zFromT = computeTToZ(4.06, 150);
  assert.ok(zFromT > 3.85 && zFromT < 3.96);

  assert.ok(Math.abs(computeSmallWorldSigma(2.4, 1.2) - 2.0) < 1e-9);
  assert.ok(Math.abs(computeLateralityIndex(75, 25) - 0.5) < 1e-9);
  assert.ok(Math.abs(computeWeberFraction(12, 100) - 0.12) < 1e-9);
});

test("neuro_sdt_replay: catches bad d', c, beta, A', Pr, and impossible rates while passing clean 2AFC, group-mean, Br, and trial-count tables", () => {
  const badSdt = [
    "Table 1. Signal detection theory performance of single observer",
    "Condition\tHit rate\tFA rate\td'\tc\tbeta\tA'\tPr",
    "High contrast\t0.84\t0.16\t0.95\t0.85\t4.50\t0.55\t0.42",
    "Impossible\t1.15\t0.10\t2.10\t0.00\t1.00\t1.25\t0.80",
  ].join("\n");
  const hits = scanNeuroSdtReplay(badSdt);
  assert.ok(hits.every((h) => h.detector === "neuro_sdt_replay"));
  assert.ok(hits.some((h) => /d' contradicts/.test(h.label)));
  assert.ok(hits.some((h) => /criterion c contradicts/.test(h.label)));
  assert.ok(hits.some((h) => /likelihood ratio β/.test(h.label)));
  assert.ok(hits.some((h) => /Nonparametric sensitivity A' contradicts/.test(h.label)));
  assert.ok(hits.some((h) => /Discrimination index Pr/.test(h.label)));
  assert.ok(hits.some((h) => /A' outside \[0, 1\]/.test(h.label)));

  const cleanSdt = [
    "Table 2. Signal detection performance across participants (Mean ± SD)",
    "Condition\tHit rate\tFalse alarm rate\td'\tResponse Bias",
    "Familiar\t0.79 (0.12)\t0.23 (0.12)\t1.62 (0.40)\t0.53 (0.16)",
    "Novel\t0.70 (0.10)\t0.20 (0.10)\t1.38 (0.35)\t0.40 (0.15)",
  ].join("\n");
  assert.equal(scanNeuroSdtReplay(cleanSdt).length, 0);

  const cleanHitCounts = [
    "Table 3. Signal detection counts across 30 trials per condition",
    "Condition\tHits\tFalse Alarms\td'",
    "Emotional\t21.7 (4.6)\t8.1 (4.0)\t1.45 (0.30)",
    "Neutral\t20.3 (5.0)\t8.8 (4.8)\t1.22 (0.31)",
  ].join("\n");
  assert.equal(scanNeuroSdtReplay(cleanHitCounts).length, 0);
});

test("neuro_dti_tensor: catches MD != (AD + 2*RD)/3, eigenvalue mismatches, AD < RD, and FA bounds while passing clean DTI, median, and p-value tables", () => {
  const badDti = [
    "Table 2. White matter diffusion tensor imaging (DTI) metrics (×10⁻³ mm²/s)",
    "Tract\tFA\tMD\tAD\tRD",
    "Corpus callosum\t0.65 ± 0.04\t3.79 ± 0.11\t1.63 ± 0.03\t1.08 ± 0.04",
    "Cingulum\t1.24 ± 0.05\t0.85 ± 0.03\t1.40 ± 0.04\t0.58 ± 0.03",
    "Fornix\t0.42 ± 0.03\t0.88 ± 0.04\t0.72 ± 0.03\t1.29 ± 0.04",
  ].join("\n");
  const hits = scanNeuroDtiTensor(badDti);
  assert.ok(hits.every((h) => h.detector === "neuro_dti_tensor"));
  assert.ok(hits.some((h) => /Mean Diffusivity contradicts/.test(h.label)));
  assert.ok(hits.some((h) => /Fractional Anisotropy \(FA\) outside/.test(h.label)));
  assert.ok(hits.some((h) => /Axial Diffusivity is smaller than Radial/.test(h.label)));

  const cleanDti = [
    "Table 2. White matter DTI metrics (×10⁻³ mm²/s)",
    "Tract\tFA\tMD\tAD\tRD",
    "Corpus callosum\t0.68 ± 0.04\t0.82 ± 0.03\t1.42 ± 0.05\t0.52 ± 0.03",
    "Uncinate fasciculus\t0.48 ± 0.03\t0.79 ± 0.02\t1.25 ± 0.04\t0.56 ± 0.02",
  ].join("\n");
  assert.equal(scanNeuroDtiTensor(cleanDti).length, 0);

  const cleanMedianDti = [
    "Table 3. DTI diffusivity medians and IQR (×10⁻³ mm²/s)",
    "Tract\tMD (median, IQR)\tAD (median, IQR)\tRD (median, IQR)",
    "CST\t0.72 (0.68–0.79)\t1.35 (1.28–1.42)\t0.52 (0.48–0.58)",
  ].join("\n");
  assert.equal(scanNeuroDtiTensor(cleanMedianDti).length, 0);
});

test("neuro_fmri_cluster: catches voxel-volume contradiction, MNI bounds, |Z| > |t|, exact df Z mismatch, and p_unc > p_FWE while passing clean SPM/FSL tables", () => {
  const badFmri = [
    "Table 4. Whole-brain fMRI activation clusters (MNI coordinates, df = 40)",
    "Region\tk (voxels)\tVolume (mm³)\tx\ty\tz\tPeak t\tPeak Z\tp_unc\tp_FWE",
    "Left insula\t100\t800\t-34\t18\t4\t5.10\t4.47\t0.0001\t0.008",
    "Right ACC\t150\t1200\t6\t24\t32\t4.60\t4.11\t0.0002\t0.015",
    "Left fusiform\t200\t1600\t-42\t-58\t-16\t4.20\t3.80\t0.0004\t0.022",
    "Corrupted peak\t120\t2400\t142\t-22\t18\t3.10\t4.85\t0.028\t0.003",
  ].join("\n");
  const hits = scanNeuroFmriCluster(badFmri);
  assert.ok(hits.every((h) => h.detector === "neuro_fmri_cluster"));
  assert.ok(hits.some((h) => /Cluster volume contradicts voxel count/.test(h.label)));
  assert.ok(hits.some((h) => /MNI\/Talairach coordinate outside/.test(h.label)));
  assert.ok(hits.some((h) => /Peak \|Z\| exceeds peak \|t\|/.test(h.label)));
  assert.ok(hits.some((h) => /p-value hierarchy inverted/.test(h.label)));

  const cleanSpm = [
    "Table 2. SPM12 fMRI activation table (MNI, voxel size 2×2×2 mm³)",
    "Region\tk\tVolume (mm³)\tx\ty\tz\tT\tZ\tp_unc\tq_FDR\tp_FWE",
    "Superior temporal gyrus\t125\t1000\t-54\t-22\t6\t5.84\t5.11\t0.0001\t0.014\t0.005",
    "Middle frontal gyrus\t80\t640\t42\t16\t30\t4.52\t4.15\t0.0002\t0.021\t0.019",
  ].join("\n");
  assert.equal(scanNeuroFmriCluster(cleanSpm).length, 0);

  const cleanFslVoxelIdx = [
    "Table 1. FSL cluster peaks in 1 mm MNI space",
    "Region\tk\tT\tx\ty\tz",
    "Left CST\t567\t6.07\t110\t124\t99",
    "Right CST\t275\t4.31\t145\t137\t108",
  ].join("\n");
  assert.equal(scanNeuroFmriCluster(cleanFslVoxelIdx).length, 0);
});

test("neuro_eeg_spectral: catches relative band power sum != 100% and spectral ratio errors while passing clean relative/absolute EEG tables", () => {
  const badEeg = [
    "Table 3. Resting-state EEG relative spectral power (%) and ratios across channels (single participant)",
    "Channel\tDelta (%)\tTheta (%)\tAlpha (%)\tBeta (%)\tGamma (%)\tTheta/Beta",
    "Fz\t35.0\t28.0\t32.0\t22.0\t10.0\t2.95",
    "Pz\t20.0\t15.0\t25.0\t12.0\t5.0\t1.25",
  ].join("\n");
  const hits = scanNeuroEegSpectral(badEeg);
  assert.ok(hits.every((h) => h.detector === "neuro_eeg_spectral"));
  assert.ok(hits.some((h) => /sum above 100%/.test(h.label)));
  assert.ok(hits.some((h) => /fail to sum to 100%/.test(h.label)));
  assert.ok(hits.some((h) => /θ\/β spectral ratio contradicts/.test(h.label)));

  const cleanEeg = [
    "Table 4. Resting-state EEG relative power (%) across groups",
    "Group\tDelta (%)\tTheta (%)\tAlpha (%)\tBeta (%)\tGamma (%)",
    "Controls\t24.5 ± 4.1\t18.2 ± 3.2\t34.8 ± 6.4\t16.3 ± 3.5\t6.2 ± 1.4",
    "Patients\t31.0 ± 5.0\t22.4 ± 3.9\t26.1 ± 5.8\t14.5 ± 3.1\t6.0 ± 1.2",
  ].join("\n");
  assert.equal(scanNeuroEegSpectral(cleanEeg).length, 0);
});

test("neuro_connectome_graph: catches sigma != gamma/lambda, Q outside [-0.5, 1], and binary bounds while passing clean GRETNA AUC & binary tables", () => {
  const badGraph = [
    "Table 2. Binary unweighted brain connectome graph theory metrics",
    "Network\tγ\tλ\tσ\tEglob\tEloc\tLp\tModularity Q",
    "Patient group\t2.40\t1.20\t3.15\t1.35\t0.72\t0.65\t2.10",
  ].join("\n");
  const hits = scanNeuroConnectomeGraph(badGraph);
  assert.ok(hits.every((h) => h.detector === "neuro_connectome_graph"));
  assert.ok(hits.some((h) => /Small-worldness σ contradicts γ \/ λ/.test(h.label)));
  assert.ok(hits.some((h) => /Global efficiency outside \[0, 1\]/.test(h.label)));
  assert.ok(hits.some((h) => /characteristic path length Lp < 1/.test(h.label)));
  assert.ok(hits.some((h) => /modularity Q outside/.test(h.label)));

  const cleanAucGraph = [
    "Table 2. AUC of global topological properties integrated over sparsity 0.05–0.40 (GRETNA)",
    "Metric\tPatients\tControls\tP-value",
    "γ\t0.858 ± 0.11\t0.901 ± 0.15\t0.469",
    "λ\t0.491 ± 0.016\t0.494 ± 0.017\t0.255",
    "σ\t0.765 ± 0.08\t0.796 ± 0.09\t0.614",
    "Lp\t0.858 ± 0.047\t0.862 ± 0.070\t0.405",
  ].join("\n");
  assert.equal(scanNeuroConnectomeGraph(cleanAucGraph).length, 0);
});

test("neuro_laterality_psychophysics: catches bad Laterality Index, Acc+Err != 100%, and Weber fraction errors while passing clean tables", () => {
  const badLat = [
    "Table 3. Language fMRI hemispheric laterality index and behavioral psychophysics",
    "Subject\tLeft\tRight\tLaterality Index\tAccuracy (%)\tError rate (%)\tJND\tReference\tWeber fraction",
    "S01\t800\t200\t0.15\t88.0\t24.0\t12.0\t100.0\t0.32",
    "S02\t600\t300\t1.45\t75.0\t10.0\t8.0\t80.0\t0.10",
  ].join("\n");
  const hits = scanNeuroLateralityPsychophysics(badLat);
  assert.ok(hits.every((h) => h.detector === "neuro_laterality_psychophysics"));
  assert.ok(hits.some((h) => /Laterality Index contradicts Left and Right/.test(h.label)));
  assert.ok(hits.some((h) => /Laterality Index outside/.test(h.label)));
  assert.ok(hits.some((h) => /Accuracy \+ Error rate exceeds/.test(h.label)));
  assert.ok(hits.some((h) => /Accuracy \+ Error rate fails to sum/.test(h.label)));
  assert.ok(hits.some((h) => /Weber fraction contradicts/.test(h.label)));

  const cleanLat = [
    "Table 3. Hemispheric laterality index and behavioral task outcomes (with omissions)",
    "Subject\tLeft\tRight\tLI\tAccuracy (%)\tError rate (%)\tOmission (%)",
    "S01\t800\t200\t0.60\t85.0\t10.0\t5.0",
    "S02\t300\t700\t0.40\t80.0\t15.0\t5.0",
  ].join("\n");
  assert.equal(scanNeuroLateralityPsychophysics(cleanLat).length, 0);
});

test("Synthetic mutation benchmark: 14/14 (100%) recall across all 6 Field 11 detectors with 0% FP on clean baselines", () => {
  const cases = [
    {
      detector: "neuro_sdt_replay",
      clean: "Signal detection task\nCond\tHit rate\tFA rate\td'\nA\t0.84\t0.16\t1.99",
      mutated: "Signal detection task\nCond\tHit rate\tFA rate\td'\nA\t0.84\t0.16\t0.82",
    },
    {
      detector: "neuro_sdt_replay",
      clean: "Signal detection task\nCond\tHit rate\tFA rate\tc\nA\t0.84\t0.16\t0.00",
      mutated: "Signal detection task\nCond\tHit rate\tFA rate\tc\nA\t0.84\t0.16\t0.92",
    },
    {
      detector: "neuro_sdt_replay",
      clean: "Signal detection task\nCond\tHit rate\tFA rate\tPr\nA\t0.82\t0.18\t0.64",
      mutated: "Signal detection task\nCond\tHit rate\tFA rate\tPr\nA\t0.82\t0.18\t0.41",
    },
    {
      detector: "neuro_dti_tensor",
      clean: "Diffusion tensor imaging (DTI) white matter tracts\nTract\tAD\tRD\tMD\nCC\t1.50 ± 0.04\t0.60 ± 0.03\t0.90 ± 0.02",
      mutated: "Diffusion tensor imaging (DTI) white matter tracts\nTract\tAD\tRD\tMD\nCC\t1.50 ± 0.04\t0.60 ± 0.03\t2.70 ± 0.02",
    },
    {
      detector: "neuro_dti_tensor",
      clean: "Diffusion tensor imaging (DTI) eigenvalues\nROI\tλ1\tλ2\tλ3\tMD\nCST\t1.50\t0.70\t0.50\t0.90",
      mutated: "Diffusion tensor imaging (DTI) eigenvalues\nROI\tλ1\tλ2\tλ3\tMD\nCST\t1.50\t0.70\t0.50\t1.25",
    },
    {
      detector: "neuro_fmri_cluster",
      clean: "fMRI cluster table (MNI, voxel size 2×2×2 mm³)\nRegion\tk\tVolume (mm³)\tx\ty\tz\nInsula\t100\t800\t-34\t18\t4\nACC\t150\t1200\t6\t24\t32\nPFC\t200\t1600\t40\t32\t18",
      mutated: "fMRI cluster table (MNI, voxel size 2×2×2 mm³)\nRegion\tk\tVolume (mm³)\tx\ty\tz\nInsula\t100\t800\t-34\t18\t4\nACC\t150\t1200\t6\t24\t32\nPFC\t200\t3200\t40\t32\t18",
    },
    {
      detector: "neuro_fmri_cluster",
      clean: "fMRI activation peaks (MNI)\nRegion\tx\ty\tz\tPeak t\tPeak Z\nPiriform L\t-16\t-4\t-12\t4.06\t3.90",
      mutated: "fMRI activation peaks (MNI)\nRegion\tx\ty\tz\tPeak t\tPeak Z\nPiriform L\t-16\t-4\t-12\t1.06\t3.90",
    },
    {
      detector: "neuro_fmri_cluster",
      clean: "fMRI activation peaks (MNI)\nRegion\tx\ty\tz\tp_unc\tp_FWE\nPremotor L\t-27\t-7\t55\t0.0002\t0.014",
      mutated: "fMRI activation peaks (MNI)\nRegion\tx\ty\tz\tp_unc\tp_FWE\nPremotor L\t-27\t-7\t55\t0.014\t0.002",
    },
    {
      detector: "neuro_eeg_spectral",
      clean: "EEG relative spectral power (%)\nSite\tDelta (%)\tTheta (%)\tAlpha (%)\tBeta (%)\tGamma (%)\nCz\t25.0\t20.0\t30.0\t18.0\t7.0",
      mutated: "EEG relative spectral power (%)\nSite\tDelta (%)\tTheta (%)\tAlpha (%)\tBeta (%)\tGamma (%)\nCz\t35.0\t30.0\t30.0\t25.0\t12.0",
    },
    {
      detector: "neuro_eeg_spectral",
      clean: "EEG spectral power and theta/beta ratio\nSite\tTheta\tBeta\tTheta/Beta\nFz\t24.0\t12.0\t2.00",
      mutated: "EEG spectral power and theta/beta ratio\nSite\tTheta\tBeta\tTheta/Beta\nFz\t24.0\t12.0\t4.20",
    },
    {
      detector: "neuro_connectome_graph",
      clean: "Brain connectome small-worldness metrics\nGroup\tγ\tλ\tσ\nHC\t2.20\t1.10\t2.00",
      mutated: "Brain connectome small-worldness metrics\nGroup\tγ\tλ\tσ\nHC\t2.20\t1.10\t3.45",
    },
    {
      detector: "neuro_connectome_graph",
      clean: "Brain connectome graph modularity\nBand\tClustering coefficient\tModularity\nTheta\t0.315 ± 0.010\t0.420 ± 0.050",
      mutated: "Brain connectome graph modularity\nBand\tClustering coefficient\tModularity\nTheta\t0.315 ± 0.010\t2.667 ± 0.958",
    },
    {
      detector: "neuro_laterality_psychophysics",
      clean: "Hemispheric laterality index (fMRI)\nSubj\tLeft\tRight\tLaterality Index\nS1\t750\t250\t0.50",
      mutated: "Hemispheric laterality index (fMRI)\nSubj\tLeft\tRight\tLaterality Index\nS1\t750\t250\t0.12",
    },
    {
      detector: "neuro_laterality_psychophysics",
      clean: "Psychophysics Weber fraction\nTask\tJND\tReference\tWeber fraction\nWeight\t10.0\t100.0\t0.10",
      mutated: "Psychophysics Weber fraction\nTask\tJND\tReference\tWeber fraction\nWeight\t10.0\t100.0\t0.35",
    },
  ];

  let caught = 0;
  for (const c of cases) {
    assert.equal(scanFieldNeuroscience(c.clean).length, 0, `Clean baseline FP for ${c.detector}`);
    const hits = scanFieldNeuroscience(c.mutated).filter((h) => h.detector === c.detector);
    assert.ok(hits.length >= 1, `Mutation missed for ${c.detector}`);
    caught++;
  }
  assert.equal(caught, 14);
});

test("VoR-verified live OA neuroscience true positives reproduce verbatim", () => {
  const pmc11683243 = [
    "Mean and histogram widths for each site before and after harmonization.",
    "Diffusion metric\tMeasure, mean (SD)\tBefore Harmonization\t\tAfter Harmonization\t",
    "\t\tTEBC (n = 86)\tdHCP (n = 287)\tTEBC (n = 86)\tdHCP (n = 287)",
    "Fractional anisotropy\tMean\t0.265 (0.014)\t0.254 (0.019)\t0.265 (0.014)\t0.255 (0.019)",
    "Mean Diffusivity\tMean\t3.79 (0.114)\t3.65 (0.156)\t3.64 (0.119)\t3.69 (0.155)",
    "Axial Diffusivity\tMean\t1.63 (0.031)\t1.55 (0.041)\t1.56 (0.031)\t1.57 (0.041)",
    "Radial Diffusivity\tMean\t1.08 (0.043)\t1.05 (0.059)\t1.04 (0.044)\t1.06 (0.058)",
  ].join("\n");
  assert.ok(scanNeuroDtiTensor(pmc11683243).length >= 3);

  const pmc13219962 = [
    "MRI DTI Quantitative values (mean (SD))",
    "MRI\tQuantitative values a\t\t",
    "\tPre\tPost\tPost 30 min",
    "FA\t0.27 (0.020)\t0.28 (0.040)\t0.27 (0.010)",
    "MD\t0.27 (0.050)\t0.28 (0.080)\t0.27 (0.040)",
    "AD\t2.10 (0.070)\t2.28 (0.16)\t2.15 (0.050)",
    "RD\t1.34 (0.050)\t1.43 (0.060)\t1.39 (0.040)",
  ].join("\n");
  assert.equal(scanNeuroDtiTensor(pmc13219962).length, 3);

  const pmc10662919 = [
    "Comparison of DKI diffusivity metrics (×10−3 mm2/s) between MS patients.",
    "Metrics\tPatients with T2 hyperintense (n = 15)\tPatients with no T2 hyperintense (n = 33)",
    "MD\t1.14 ± 0.01\t0.80 ± 0.01",
    "FA\t0.42 ± 0.01\t0.66 ± 0.02",
    "AD\t2.03 ± 0.03\t2.27 ± 0.02",
    "RD\t0.75 ± 0.02\t0.97 ± 0.03",
  ].join("\n");
  assert.ok(scanNeuroDtiTensor(pmc10662919).some((h) => /43\.0%/.test(h.computed)));

  const pmc9570671 = [
    "fMRI cluster table (MNI coordinates)",
    "k\tp\tT\tRegion\tx\ty\tz",
    "184\t<0.001\t4.03\tCalcarine_L\t−9\t−64\t4",
    "321\t<0.001\t4.97\tCaudate_L + R\t321\t21\t38",
    "162\t0.001\t4.79\tFrontal_Sup_L + R\t162\t15\t41",
  ].join("\n");
  assert.equal(scanNeuroFmriCluster(pmc9570671).length, 2);

  const pmc7268037 = [
    "fMRI activation clusters (MNI coordinates)",
    "Region\tSide\tk\tx\ty\tz\tp\tT\tZ",
    "Putamen\tL\t726\t−30\t−4\t−10\t<.0001\t4.68\t4.45",
    "Piriform cortex\tL\t\t−16\t−4\t−12\t\t1.06\t3.90",
  ].join("\n");
  assert.equal(scanNeuroFmriCluster(pmc7268037).length, 1);

  const pmc6902029 = [
    "First-level fMRI analysis (MNI coordinates)",
    "Anatomical area\t\t\t\tMNI Coordinates\t\t\tP-value\t\t",
    "Structure\tHemisphere\tBA\tK\tx\ty\tz\tFWE\tFDR\tUncorr",
    "Premotor cortex\tL\t6\t2\t−27\t−7\t55\t0.002\t0.035\t0.014",
  ].join("\n");
  assert.equal(scanNeuroFmriCluster(pmc6902029).length, 1);

  const pmc10226190 = [
    "Graph theory measures across frequency bands in HC and SAD groups (BCT).",
    "Graph theory measure\tGroup\tDelta\tTheta\tAlpha\tBeta",
    "Clustering coefficient\tSevere\t0.102 ± 0.008\t0.315 ± 0.010\t0.188 ± 0.009\t0.009 ± 0.001",
    "Local efficiency\tSevere\t0.105 ± 0.008\t0.144 ± 0.033\t0.113 ± 0.001\t0.108 ± 0.009",
    "Modularity\tSevere\t2.100 ± 0.711\t2.667 ± 0.958\t1.466 ± 0.507\t1.53 ± 0.51",
  ].join("\n");
  assert.equal(scanNeuroConnectomeGraph(pmc10226190).length, 4);
});

test("Disjoint FP hardening (psychometrics-wave16-corr.ts & psychometrics-wave10-borsboom.ts): eliminates real meta-analysis, cross-validated R², Spearman-OLS, and bootstrap CI FPs with 0 TP loss", () => {
  const metaTable1631075 = [
    "This meta-analysis used a random-effects model with heterogeneity I² and forest plots.",
    "Table 3. Adjusted effect sizes under publication bias methods.",
    "Variable\tAnalysis model\tρ\t95% CI",
    "Authoritarian leadership\tTrim-and-Fill adjustment\t0.48\t[−0.29, −0.08]",
    "",
    "Table 4. Bivariate relationships between leadership and perceived insider status.",
    "Variable\tk\tn\tr\tρ\t95% CI\tz-value\tp",
    "Leader-member exchange\t35\t11,198\t0.40\t0.47\t[0.39, 0.55]\t9.93\t<0.001",
    "Differential leadership\t20\t8,014\t0.41\t0.49\t[0.29, 0.66]\t4.34\t<0.001",
    "Inclusive leadership\t17\t5,495\t0.54\t0.63\t[0.51, 0.72]\t8.47\t<0.001",
    "Empowering leadership\t16\t4,955\t0.49\t0.57\t[0.47, 0.65]\t9.34\t<0.001",
  ].join("\n");
  const w16MetaHits = scanPsychometricsWave16Corr(metaTable1631075);
  assert.equal(w16MetaHits.length, 1);
  assert.equal(w16MetaHits[0].detector, "psych_fisher_r_ci");
  assert.ok(/falls outside its reported confidence interval/.test(w16MetaHits[0].label));

  const cvPredictiveNeuro = [
    "Longitudinally stable, brain-based predictive models evaluated via cross-validation.",
    "Model\tr\tR2\tMAE\tRMSE",
    "N-Back\t0.402\t0.072\t0.664\t0.857",
    "MID\t0.202\t0.013\t0.738\t0.944",
    "Stacked_Best\t0.438\t0.175\t0.666\t0.846",
  ].join("\n");
  assert.equal(scanPsychometricsWave16Corr(cvPredictiveNeuro).length, 0);

  const spearmanWithOls = [
    "Table 3. Correlational and regression analysis between early EEG and MRI features.",
    "MRI feature\tEEG feature\tρ\tp(ρ)\tR2\tb (ci lower, ci upper)\tp(b)",
    "Cerebellar height\tComplexity index\t0.44\t0.04\t0.31\t0.27 (0.01; 0.54)\t0.04",
    "Cerebellar width\tAlpha power\t−0.45\t0.00\t0.23\t−50.34 (−82.75; −17.92)\t0.00",
  ].join("\n");
  assert.equal(scanPsychometricsWave16Corr(spearmanWithOls).length, 0);

  const proseSpearmanR2 =
    "Age differences showed Spearman association (ρ = −0.67; R2 = 0.479, p = 0.001, N = 78).";
  assert.equal(scanPsychometricsWave16Corr(proseSpearmanR2).length, 0);

  const docBcaBootstrap = [
    "The CIs were computed via bias-corrected and accelerated bootstrap.",
    "Table 2. Correlations with histological parameters.",
    "Metric\tr (95% CI)",
    "Average length\t−0.278 (−0.46, 0.09)",
  ].join("\n");
  assert.equal(scanPsychometricsWave16Corr(docBcaBootstrap).length, 0);

  const trueWave16Tp1 =
    "The regression analysis for the alpha band revealed baseline (R = 0.73, R2 = 0.54, p < 0.001) and task (R = 0.86, R2 = 0.47, p < 0.001).";
  assert.equal(scanPsychometricsWave16Corr(trueWave16Tp1).length, 1);

  const trueWave16Tp2 =
    "Lateralized visual field correlation: RVF, r = .07, 95% CI = [−.37, .24], p = .657.";
  assert.equal(scanPsychometricsWave16Corr(trueWave16Tp2).length, 1);

  const cleanConnectomeForBorsboom = [
    "Brain functional network analysis of 90 AAL regions in GRETNA.",
    "Metric\tPatients\tControls",
    "Small-worldness σ\t1.85 ± 0.14\t1.92 ± 0.16",
    "Global efficiency\t0.42 ± 0.03\t0.45 ± 0.02",
  ].join("\n");
  assert.equal(scanPsychometricsWave10Borsboom(cleanConnectomeForBorsboom).length, 0);

  const trueBorsboomTp =
    "The EBICglasso symptom network had 10 nodes and 60 possible edges, with 30 of 60 possible edges (50.0%) nonzero.";
  assert.ok(
    scanPsychometricsWave10Borsboom(trueBorsboomTp).some((f) => f.detector === "psych_network_density"),
  );
});

test("runDeterministicAudit wires scanFieldNeuroscience cleanly and preserves /audit EXAMPLE_TEXT (0 new findings, 2 total leads)", async () => {
  const exampleText =
    "Example only. For the 12 students, M = 3.43, n = 12. The test gave t(28) = 1.20, p = .004.";
  const exampleReport = await runDeterministicAudit(exampleText);
  assert.equal(exampleReport.coverage.detectorErrors.length, 0);
  assert.equal(scanFieldNeuroscience(exampleText).length, 0);
  assert.equal(exampleReport.totalFlags, 2);

  const neuroSample = [
    "White matter DTI metrics (×10⁻³ mm²/s)",
    "Tract\tAD\tRD\tMD",
    "Corpus callosum\t1.63 ± 0.03\t1.08 ± 0.04\t3.79 ± 0.11",
  ].join("\n");
  const neuroReport = await runDeterministicAudit(neuroSample);
  assert.equal(neuroReport.coverage.detectorErrors.length, 0);
  assert.ok(neuroReport.advancedChecks.some((f) => f.detector === "neuro_dti_tensor"));
});

test("neuro_fmri_cluster: suppresses SPM RFT E[m] < 1 cluster p_FWE < p_uncorr (PMC6902029) while preserving swapped-column and peak-level TPs", () => {
  const pmc6902029WithFootnote = [
    "Table 5. First-level analysis. Brain responses in the entire population (N = 15).",
    "Anatomical area\t\t\t\tMNI Coordinates\t\t\tP-value\t\t",
    "Structure\tHemisphere\tBA\tK\tx\ty\tz\tFWE\tFDR\tUncorr",
    "Premotor cortex\tL\t6\t2\t-27\t-7\t55\t0.002\t0.035\t0.014",
    "Posterior insula\tL\t13\t2\t-39\t-4\t-2\t0.002\t0.016\t0.010",
    "Premotor cortex\tL\t6\t2\t-45\t5\t31\t0.002\t0.024\t0.013",
    "Height threshold T = 7.76, P < 0.05 FWE, df = 1,14, Extent threshold: k = 2 voxels.",
  ].join("\n");
  assert.equal(scanNeuroFmriCluster(pmc6902029WithFootnote).length, 0);

  const pmc6902029WithoutFootnote = [
    "Table 5. First-level analysis. Brain responses in the entire population (N = 15).",
    "Anatomical area\t\t\t\tMNI Coordinates\t\t\tP-value\t\t",
    "Structure\tHemisphere\tBA\tK\tx\ty\tz\tFWE\tFDR\tUncorr",
    "Premotor cortex\tL\t6\t2\t-27\t-7\t55\t0.002\t0.035\t0.014",
    "Posterior insula\tL\t13\t2\t-39\t-4\t-2\t0.002\t0.016\t0.010",
    "Hippocampus\tL\t54\t2\t-24\t-28\t-8\t0.002\t0.017\t0.012",
  ].join("\n");
  assert.equal(scanNeuroFmriCluster(pmc6902029WithoutFootnote).length, 0);

  const swappedFweUncorrCols = [
    "Table 5. Whole-brain fMRI clusters (MNI coordinates).",
    "Anatomical area\t\t\tMNI Coordinates\t\t\tP-value\t\t",
    "Structure\tHemisphere\tK\tx\ty\tz\tFWE\tFDR\tUncorr",
    "Premotor cortex\tL\t42\t-27\t-7\t55\t0.002\t0.016\t0.035",
    "Posterior insula\tL\t38\t-39\t-4\t-2\t0.001\t0.012\t0.028",
  ].join("\n");
  const swapHits = scanNeuroFmriCluster(swappedFweUncorrCols);
  assert.equal(swapHits.length, 2);
  assert.ok(swapHits.every((h) => /p-value hierarchy inverted/.test(h.label)));

  const peakLevelInversionWithFweThreshold = [
    "Table 5. Whole-brain fMRI peaks (Height threshold T = 7.76, P < 0.05 FWE).",
    "Region\tk\tx\ty\tz\tPeak p_FWE\tPeak q_FDR\tPeak p_unc",
    "Premotor cortex\t12\t-27\t-7\t55\t0.002\t0.035\t0.014",
  ].join("\n");
  assert.equal(scanNeuroFmriCluster(peakLevelInversionWithFweThreshold).length, 1);
});

test("field-neuroscience.ts: pure MIT TypeScript with zero external imports and zero inline comments", () => {
  const srcPath = path.resolve(import.meta.dirname, "../src/lib/forensics/field-neuroscience.ts");
  const src = fs.readFileSync(srcPath, "utf8");
  const imports = [...src.matchAll(/^\s*import\s+.*?from\s+["']([^"']+)["']/gm)].map((m) => m[1]);
  assert.ok(imports.every((i) => i.startsWith(".")));
  assert.equal(/^\s*\/\//m.test(src), false, "Inline // comments are disallowed");
  assert.equal(/\/\*/.test(src), false, "Inline /* */ comments are disallowed");
});
