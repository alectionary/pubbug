#!/usr/bin/env node
/**
 * Field-level negative-control calibration harness for PubBug's Map of Science.
 *
 * Computes exact Clopper-Pearson 95% upper confidence bounds for both in-domain
 * false-positive rates and cross-field bleed across clean control excerpts or a
 * local OA full-text corpus directory.
 *
 * Usage:
 *   node scripts/calibrate-fields.mjs --self-check
 *   node scripts/calibrate-fields.mjs --corpus-dir /path/to/oa-texts [--json out.json]
 */

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { require as tsReq } from "./load-engine.mjs";

const { scanIndustrialEngineering } = tsReq("../src/lib/forensics/field-industrial-eng.ts");
const { scanFieldSociology } = tsReq("../src/lib/forensics/field-sociology.ts");
const { scanFieldPersonalityPsych } = tsReq("../src/lib/forensics/field-personality-psych.ts");
const { scanFieldPsychometricsCapstone } = tsReq("../src/lib/forensics/field-psychometrics-capstone.ts");
const { scanFieldOrgPsych } = tsReq("../src/lib/forensics/field-org-psych.ts");
const { scanFieldClinicalEpi } = tsReq("../src/lib/forensics/field-clinical-epi.ts");
const { scanFieldMlBenchmarks } = tsReq("../src/lib/forensics/field-ml-benchmarks.ts");
const { scanFieldEcologyGenetics } = tsReq("../src/lib/forensics/field-ecology-genetics.ts");
const { scanFieldEarthEnv } = tsReq("../src/lib/forensics/field-earth-env.ts");
const { scanFieldChemistryMaterials } = tsReq("../src/lib/forensics/field-chemistry-materials.ts");
const { scanFieldEngOmics } = tsReq("../src/lib/forensics/field-eng-omics.ts");
const { scanFieldEconometrics } = tsReq("../src/lib/forensics/field-econometrics.ts");
const { scanFieldPharmaId } = tsReq("../src/lib/forensics/field-pharma-id.ts");
const { scanFieldNeuroscience } = tsReq("../src/lib/forensics/field-neuroscience.ts");
const { scanFieldMolbioStruct } = tsReq("../src/lib/forensics/field-molbio-struct.ts");
const { scanFieldPhysicsAstro } = tsReq("../src/lib/forensics/field-physics-astro.ts");
const { scanFieldEeChemeSys } = tsReq("../src/lib/forensics/field-ee-cheme-sys.ts");
const { scanFieldBayesianTrials } = tsReq("../src/lib/forensics/field-bayesian-trials.ts");
const { extractLocalPdfText, extractLocalDocxText } = tsReq("../src/lib/local-dossier.ts");

function logGamma(z) {
  const g = 7;
  const p = [
    0.99999999999980993, 676.5203681218851, -1259.1392167224028,
    771.32342877765313, -176.61502916214059, 12.507343278686905,
    -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7,
  ];
  if (z < 0.5) {
    return Math.log(Math.PI / Math.sin(Math.PI * z)) - logGamma(1 - z);
  }
  const zm = z - 1;
  let x = p[0];
  for (let i = 1; i < g + 2; i++) x += p[i] / (zm + i);
  const t = zm + g + 0.5;
  return 0.5 * Math.log(2 * Math.PI) + (zm + 0.5) * Math.log(t) - t + Math.log(x);
}

function betacf(a, b, x) {
  const MAXIT = 200;
  const EPS = 3e-12;
  const FPMIN = 1e-30;
  const qab = a + b;
  const qap = a + 1;
  const qam = a - 1;
  let c = 1;
  let d = 1 - (qab * x) / qap;
  if (Math.abs(d) < FPMIN) d = FPMIN;
  d = 1 / d;
  let h = d;
  for (let m = 1; m <= MAXIT; m++) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((qam + m2) * (a + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c;
    if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d;
    h *= d * c;
    aa = (-(a + m) * (qab + m) * x) / ((a + m2) * (qap + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c;
    if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < EPS) break;
  }
  return h;
}

function regularizedIncompleteBeta(x, a, b) {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const bt = Math.exp(
    logGamma(a + b) - logGamma(a) - logGamma(b) + a * Math.log(x) + b * Math.log(1 - x),
  );
  if (x < (a + 1) / (a + b + 2)) {
    return (bt * betacf(a, b, x)) / a;
  }
  return 1 - (bt * betacf(b, a, 1 - x)) / b;
}

/**
 * Exact two-sided 95% Clopper-Pearson upper confidence bound (alpha = 0.05 -> 0.975 quantile).
 */
export function clopperPearsonUpper95(k, n) {
  if (!Number.isInteger(k) || !Number.isInteger(n) || n <= 0 || k < 0 || k > n) {
    return null;
  }
  if (k === n) return 1;
  const alpha = 0.05;
  if (k === 0) {
    return Number((1 - Math.pow(alpha / 2, 1 / n)).toPrecision(4));
  }
  const target = 1 - alpha / 2;
  const a = k + 1;
  const b = n - k;
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 80; i++) {
    const mid = 0.5 * (lo + hi);
    const cdf = regularizedIncompleteBeta(mid, a, b);
    if (cdf < target) lo = mid;
    else hi = mid;
  }
  return Number((0.5 * (lo + hi)).toPrecision(4));
}

export const FIELD_SCANNERS = [
  { id: "field_industrial_eng", scan: scanIndustrialEngineering },
  { id: "field_sociology", scan: scanFieldSociology },
  { id: "field_personality_psych", scan: scanFieldPersonalityPsych },
  { id: "field_psychometrics_capstone", scan: scanFieldPsychometricsCapstone },
  { id: "field_org_psych", scan: scanFieldOrgPsych },
  { id: "field_clinical_epi", scan: scanFieldClinicalEpi },
  { id: "field_ml_benchmarks", scan: scanFieldMlBenchmarks },
  { id: "field_ecology_genetics", scan: scanFieldEcologyGenetics },
  { id: "field_earth_env", scan: scanFieldEarthEnv },
  { id: "field_chemistry_materials", scan: scanFieldChemistryMaterials },
  { id: "field_eng_omics", scan: scanFieldEngOmics },
  { id: "field_econometrics", scan: scanFieldEconometrics },
  { id: "field_pharma_id", scan: scanFieldPharmaId },
  { id: "field_neuroscience", scan: scanFieldNeuroscience },
  { id: "field_molbio_struct", scan: scanFieldMolbioStruct },
  { id: "field_physics_astro", scan: scanFieldPhysicsAstro },
  { id: "field_ee_cheme_sys", scan: scanFieldEeChemeSys },
  { id: "field_bayesian_trials", scan: scanFieldBayesianTrials },
];

export const BUILTIN_CLEAN_CONTROLS = [
  {
    id: "clean-ie-1",
    domain: "field_industrial_eng",
    text: "Table 1. DEA efficiency.\nDMU\tCRS\tVRS\tSE\nPlant A\t0.800\t0.800\t1.000\nPlant B\t0.720\t0.900\t0.800",
  },
  {
    id: "clean-soc-1",
    domain: "field_sociology",
    text: "Table 1. Cohort incidence rates per 1,000 person-years.\nGroup\tEvents\tPerson-years\tIncidence rate\nExposed\t45\t9000\t5.00\nUnexposed\t30\t10000\t3.00",
  },
  {
    id: "clean-pers-1",
    domain: "field_personality_psych",
    text: "Table 1. Twin correlations and Falconer heritability.\nTrait\tr_MZ\tr_DZ\th²\nExtraversion\t0.54\t0.28\t0.52",
  },
  {
    id: "clean-psych-1",
    domain: "field_psychometrics_capstone",
    text: "Table 1. MLR Satorra-Bentler scaling.\nModel\tχ²_ML\tc\tχ²_scaled\nM1\t120.0\t1.20\t100.0",
  },
  {
    id: "clean-org-1",
    domain: "field_org_psych",
    text: "Table 1. Adverse impact selection ratios.\nGroup\tApplied\tSelected\tSelection Ratio\nGroup A\t200\t100\t0.500\nGroup B\t100\t45\t0.450",
  },
  {
    id: "clean-epi-1",
    domain: "field_clinical_epi",
    text: "Table 1. Diagnostic accuracy.\nTest\tSensitivity\tSpecificity\tLR+\tLR−\tDOR\nAssay A\t0.80\t0.90\t8.00\t0.22\t36.00",
  },
  {
    id: "clean-ml-1",
    domain: "field_ml_benchmarks",
    text: "Table 1. Segmentation overlap.\nModel\tDice\tIoU\tRMSE\tMSE\nUNet\t0.750\t0.600\t0.400\t0.160",
  },
  {
    id: "clean-eco-1",
    domain: "field_ecology_genetics",
    text: "Table 1. Alpha diversity metrics.\nSite\tS\tH'\tJ'\nForest A\t20\t2.40\t0.801",
  },
  {
    id: "clean-earth-1",
    domain: "field_earth_env",
    text: "Table 1. Hydrological performance.\nStation\tNSE\tRSR\tKGE\tr\tα\tβ\nS1\t0.75\t0.50\t0.86\t0.90\t0.90\t1.00",
  },
  {
    id: "clean-chem-1",
    domain: "field_chemistry_materials",
    text: "Table 1. Thermodynamic adsorption parameters.\nT (K)\tΔH° (kJ/mol)\tΔS° (J/mol·K)\tΔG° (kJ/mol)\n298.15\t-30.00\t-50.00\t-15.09",
  },
  {
    id: "clean-eng-1",
    domain: "field_eng_omics",
    text: "Table 1. Differential gene expression.\nGene\tlog2FC\tFC\tP-value\tFDR\nTP53\t2.00\t4.00\t0.0001\t0.002",
  },
  {
    id: "clean-econ-1",
    domain: "field_econometrics",
    text: "Table 1. Collinearity diagnostics.\nPredictor\tTolerance\tVIF\nIncome\t0.500\t2.000\nAge\t0.800\t1.250",
  },
  {
    id: "clean-pharma-1",
    domain: "field_pharma_id",
    text: "Table 1. Non-compartmental pharmacokinetics.\nParameter\tArm A\nλz (h⁻¹)\t0.100\nt1/2 (h)\t6.93",
  },
  {
    id: "clean-neuro-1",
    domain: "field_neuroscience",
    text: "Table 1. Brain connectome graph topology.\nGroup\tγ\tλ\tσ\tQ\nControl\t1.80\t1.20\t1.50\t0.42",
  },
  {
    id: "clean-molbio-1",
    domain: "field_molbio_struct",
    text: "Table 1. RT-qPCR gene expression.\nSample\tCt(target)\tCt(ref)\tΔCt\nControl\t24.50\t20.00\t4.50\nTreated\t22.50\t20.00\t2.50",
  },
  {
    id: "clean-phys-1",
    domain: "field_physics_astro",
    text: "Table 1. Spectral fit statistics.\nModel\tχ²\tν\tχ²_red\nPower-law\t120.0\t100\t1.20",
  },
  {
    id: "clean-ee-1",
    domain: "field_ee_cheme_sys",
    text: "Table 1. Catalytic reactor performance.\nCatalyst\tConversion (%)\tSelectivity (%)\tYield (%)\nCat-A\t80.0\t75.0\t60.0",
  },
  {
    id: "clean-bayes-1",
    domain: "field_bayesian_trials",
    text: "Table 1. Bayesian model comparison.\nHypothesis\tBF10\tBF01\nH1 vs H0\t4.00\t0.25",
  },
];

export function evaluateCorpus(documents) {
  const hash = crypto.createHash("sha256");
  for (const d of documents) {
    hash.update(d.id);
    hash.update("\0");
    hash.update(d.text);
    hash.update("\0");
  }
  const corpusSha256 = hash.digest("hex");

  const results = [];
  for (const scanner of FIELD_SCANNERS) {
    let inDomainTotal = 0;
    let inDomainFlags = 0;
    let crossDomainTotal = 0;
    let crossDomainFlags = 0;
    const flaggedDocs = [];

    for (const doc of documents) {
      let hits = [];
      try {
        hits = scanner.scan(doc.text);
      } catch {
        hits = [];
      }
      const isFlagged = hits.length > 0;
      const isInDomain = doc.domain === scanner.id || doc.domain === "all";
      if (isInDomain) {
        inDomainTotal++;
        if (isFlagged) inDomainFlags++;
      } else {
        crossDomainTotal++;
        if (isFlagged) crossDomainFlags++;
      }
      if (isFlagged) {
        flaggedDocs.push({
          docId: doc.id,
          docDomain: doc.domain,
          count: hits.length,
          detectors: [...new Set(hits.map((h) => h.detector))],
        });
      }
    }

    const totalTested = inDomainTotal + crossDomainTotal;
    const totalFlags = inDomainFlags + crossDomainFlags;
    results.push({
      detectorId: scanner.id,
      negativeControlsTested: totalTested,
      falsePositivesObserved: totalFlags,
      empiricalFpr: totalTested > 0 ? Number((totalFlags / totalTested).toPrecision(4)) : null,
      fprUpper95Ci: clopperPearsonUpper95(totalFlags, totalTested),
      inDomainTested: inDomainTotal,
      inDomainFlags,
      crossDomainTested: crossDomainTotal,
      crossDomainFlags,
      flaggedDocs,
    });
  }

  return {
    schema: "bunsen.calibrations.sweep.v1",
    generatedAt: new Date().toISOString(),
    documentCount: documents.length,
    corpusSha256,
    results,
  };
}

async function loadCorpusDir(dirPath) {
  const docs = [];
  const textExts = new Set([".txt", ".md", ".nxml", ".xml"]);
  const binExts = new Set([".pdf", ".docx"]);
  const files = [];
  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name.startsWith(".") || entry.name === "node_modules") continue;
        walk(full);
      } else {
        const ext = path.extname(entry.name).toLowerCase();
        if (textExts.has(ext) || binExts.has(ext)) {
          const stat = fs.statSync(full);
          if (stat.size > 0 && stat.size < 30_000_000) {
            files.push({ full, rel: path.relative(dirPath, full), ext });
          }
        }
      }
    }
  }
  walk(dirPath);
  for (const f of files.toSorted((a, b) => a.rel.localeCompare(b.rel))) {
    if (textExts.has(f.ext)) {
      docs.push({ id: f.rel, domain: "all", text: fs.readFileSync(f.full, "utf8") });
    } else if (f.ext === ".pdf") {
      try {
        const res = await extractLocalPdfText(new Uint8Array(fs.readFileSync(f.full)));
        if (res.text) docs.push({ id: f.rel, domain: "all", text: res.text });
      } catch {
        // skip unreadable PDFs
      }
    } else if (f.ext === ".docx") {
      try {
        const res = extractLocalDocxText(new Uint8Array(fs.readFileSync(f.full)));
        if (res.text) docs.push({ id: f.rel, domain: "all", text: res.text });
      } catch {
        // skip unreadable DOCX
      }
    }
  }
  return docs;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const selfCheck = args.includes("--self-check");
  const corpusIdx = args.indexOf("--corpus-dir");
  const jsonIdx = args.indexOf("--json");
  const jsonOut = jsonIdx >= 0 ? args[jsonIdx + 1] : null;

  let docs;
  if (corpusIdx >= 0 && args[corpusIdx + 1]) {
    docs = await loadCorpusDir(path.resolve(args[corpusIdx + 1]));
  } else if (selfCheck || args.length === 0) {
    docs = BUILTIN_CLEAN_CONTROLS;
  } else {
    console.error("Usage: node scripts/calibrate-fields.mjs [--self-check | --corpus-dir <dir>] [--json <out.json>]");
    process.exit(1);
  }

  const report = evaluateCorpus(docs);
  if (jsonOut) {
    fs.writeFileSync(path.resolve(jsonOut), JSON.stringify(report, null, 2) + "\n");
  }
  console.log(`Calibration sweep: ${report.documentCount} docs (SHA-256 ${report.corpusSha256.slice(0, 12)})`);
  let totalFps = 0;
  for (const r of report.results) {
    totalFps += r.falsePositivesObserved;
    console.log(
      `  ${r.detectorId.padEnd(30)} FP=${r.falsePositivesObserved}/${r.negativeControlsTested} (in=${r.inDomainFlags}/${r.inDomainTested}, cross=${r.crossDomainFlags}/${r.crossDomainTested}) 95%CI<=${r.fprUpper95Ci}`,
    );
  }
  if (selfCheck && totalFps > 0) {
    console.error(`Self-check failed with ${totalFps} false positives on clean controls.`);
    process.exit(1);
  }
}
