import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { require as tsReq } from "./load-engine.mjs";
import {
  BUILTIN_CLEAN_CONTROLS,
  clopperPearsonUpper95,
  evaluateCorpus,
} from "./calibrate-fields.mjs";

const { calculate, ProofSchema } = tsReq("../src/lib/proof.ts");
const { buildVerifiedProof } = tsReq("../src/lib/forensics/field-proofs.ts");
const {
  SCIENCE_MAP,
  buildCrossDomainGuardrails,
  getScienceMapSummary,
  lookupScienceMapEntry,
} = tsReq("../src/lib/forensics/science-map.ts");
const { DETECTOR_CALIBRATIONS } = tsReq("../src/lib/ledger.ts");
const { scanFieldMlBenchmarks } = tsReq("../src/lib/forensics/field-ml-benchmarks.ts");
const { scanFieldClinicalEpi } = tsReq("../src/lib/forensics/field-clinical-epi.ts");
const { scanFieldEarthEnv } = tsReq("../src/lib/forensics/field-earth-env.ts");
const { scanFieldEcologyGenetics } = tsReq("../src/lib/forensics/field-ecology-genetics.ts");
const { scanFieldEconometrics } = tsReq("../src/lib/forensics/field-econometrics.ts");
const { scanFieldPharmaId } = tsReq("../src/lib/forensics/field-pharma-id.ts");
const { scanFieldChemistryMaterials } = tsReq("../src/lib/forensics/field-chemistry-materials.ts");
const { scanFieldEngOmics } = tsReq("../src/lib/forensics/field-eng-omics.ts");
const { scanIndustrialEngineering } = tsReq("../src/lib/forensics/field-industrial-eng.ts");
const { scanFieldNeuroscience } = tsReq("../src/lib/forensics/field-neuroscience.ts");
const { scanFieldOrgPsych } = tsReq("../src/lib/forensics/field-org-psych.ts");
const { scanFieldSociology } = tsReq("../src/lib/forensics/field-sociology.ts");
const { scanFieldPersonalityPsych } = tsReq("../src/lib/forensics/field-personality-psych.ts");
const { scanFieldPsychometricsCapstone } = tsReq("../src/lib/forensics/field-psychometrics-capstone.ts");
const { scanFieldMolbioStruct } = tsReq("../src/lib/forensics/field-molbio-struct.ts");
const { scanFieldPhysicsAstro } = tsReq("../src/lib/forensics/field-physics-astro.ts");
const { scanFieldEeChemeSys } = tsReq("../src/lib/forensics/field-ee-cheme-sys.ts");
const { scanFieldBayesianTrials } = tsReq("../src/lib/forensics/field-bayesian-trials.ts");

test("buildVerifiedProof returns a Proof only on verified mismatches and rejects consistent or invalid inputs", () => {
  const mismatch = buildVerifiedProof("diceIou", [0.6], "0.88");
  assert.ok(mismatch);
  assert.equal(ProofSchema.safeParse(mismatch).success, true);
  assert.equal(calculate(mismatch).mismatch, true);

  assert.equal(buildVerifiedProof("diceIou", [0.6], "0.75"), undefined);
  assert.equal(buildVerifiedProof("reciprocal", [0], "1.0"), undefined);
  assert.equal(buildVerifiedProof("halfLifeRate", [0.1], "6.93"), undefined);
  assert.ok(buildVerifiedProof("halfLifeRate", [0.1], "12.50"));
});

test("all 18 field modules emit valid, replayable Proof objects on planted contradictions", () => {
  const cases = [
    {
      name: "field-ml-benchmarks (diceIou)",
      findings: scanFieldMlBenchmarks(
        "Table 1. Segmentation overlap.\nModel\tDice\tIoU\nModel A\t0.92\t0.60",
      ),
      method: "diceIou",
    },
    {
      name: "field-clinical-epi (ratio DOR)",
      findings: scanFieldClinicalEpi(
        "Table 1. Diagnostic accuracy.\nTest\tLR+\tLR−\tDOR\nAssay A\t8.00\t0.25\t95.00",
      ),
      method: "ratio",
    },
    {
      name: "field-earth-env (nseRsr)",
      findings: scanFieldEarthEnv(
        "Table 1. Hydrological performance.\nStation\tNSE\tRSR\nS1\t0.85\t0.80",
      ),
      method: "nseRsr",
    },
    {
      name: "field-ecology-genetics (shannonEvenness)",
      findings: scanFieldEcologyGenetics(
        "Table 1. Alpha diversity metrics.\nSite\tS\tH'\tJ'\nSite A\t20\t1.50\t0.910",
      ),
      method: "shannonEvenness",
    },
    {
      name: "field-econometrics (reciprocal VIF)",
      findings: scanFieldEconometrics(
        "Table 1. Collinearity diagnostics.\nPredictor\tTolerance\tVIF\nIncome\t0.500\t4.500",
      ),
      method: "reciprocal",
    },
    {
      name: "field-pharma-id (halfLifeRate)",
      findings: scanFieldPharmaId(
        "Table 1. Non-compartmental pharmacokinetics (single profile).\nParameter\tArm A\nλz (h⁻¹)\t0.100\nt1/2 (h)\t18.50",
      ),
      method: "halfLifeRate",
    },
    {
      name: "field-chemistry-materials (gibbsFreeEnergy)",
      findings: scanFieldChemistryMaterials(
        "Table 1. Thermodynamic adsorption parameters.\nT (K)\tΔH° (kJ/mol)\tΔS° (J/mol·K)\tΔG° (kJ/mol)\n298.15\t-30.00\t-50.00\t-44.91",
      ),
      method: "gibbsFreeEnergy",
    },
    {
      name: "field-eng-omics (log2FoldChange)",
      findings: scanFieldEngOmics(
        "Table 1. Differential gene expression.\nGene\tlog2FC\tFC\nTP53\t2.00\t9.50",
      ),
      method: "log2FoldChange",
    },
    {
      name: "field-industrial-eng (ratio DEA)",
      findings: scanIndustrialEngineering(
        "Table 1. DEA efficiency scores.\nDMU\tCRS\tVRS\tSE\nPlant A\t0.600\t0.800\t0.950",
      ),
      method: "ratio",
    },
    {
      name: "field-neuroscience (ratio small-world)",
      findings: scanFieldNeuroscience(
        "Table 1. Brain connectome graph topology.\nGroup\tγ\tλ\tσ\nPatients\t1.80\t1.20\t2.40",
      ),
      method: "ratio",
    },
    {
      name: "field-org-psych (ratio selection ratio)",
      findings: scanFieldOrgPsych(
        "Table 1. Adverse impact selection ratios.\nGroup\tApplied\tSelected\tSelection Ratio\nGroup A\t200\t100\t0.820",
      ),
      method: "ratio",
    },
    {
      name: "field-sociology (ratio incidence rate)",
      findings: scanFieldSociology(
        "Table 1. Cohort incidence rates per 1,000 person-years.\nGroup\tEvents\tPerson-years\tIncidence rate\nExposed\t45\t9000\t14.50",
      ),
      method: "ratio",
    },
    {
      name: "field-personality-psych (product Falconer)",
      findings: scanFieldPersonalityPsych(
        "Table 1. Twin correlations and Falconer heritability.\nTrait\tr_MZ\tr_DZ\th²\nOpenness\t0.54\t0.28\t0.85",
      ),
      method: "product",
    },
    {
      name: "field-psychometrics-capstone (ratio lavaan SB)",
      findings: scanFieldPsychometricsCapstone(
        "Table 1. MLR Satorra-Bentler scaling.\nModel\tχ²_ML\tc\tχ²_scaled\nM1\t120.0\t1.20\t144.0",
      ),
      method: "ratio",
    },
    {
      name: "field-molbio-struct (difference qPCR ΔCt)",
      findings: scanFieldMolbioStruct(
        "Table 1. RT-qPCR gene expression (Livak 2^-ΔΔCt method).\nCondition\tCt target\tCt GAPDH\tΔCt\nControl\t24.00\t18.00\t6.00\nTreated\t22.00\t18.00\t2.50",
      ),
      method: "difference",
    },
    {
      name: "field-physics-astro (ratio reduced χ²)",
      findings: scanFieldPhysicsAstro(
        "Table 1. Spectral fit statistics.\nModel\tχ²\tν\tχ²_red\nPower-law\t120.0\t100\t2.80",
      ),
      method: "ratio",
    },
    {
      name: "field-ee-cheme-sys (product reactor Y=X·S)",
      findings: scanFieldEeChemeSys(
        "Table 1. Catalytic reactor performance.\nCatalyst\tConversion (%)\tSelectivity (%)\tYield (%)\nCat-A\t80.0\t75.0\t74.0",
      ),
      method: "product",
    },
    {
      name: "field-bayesian-trials (reciprocal BF)",
      findings: scanFieldBayesianTrials(
        "Table 1. Bayesian model comparison.\nHypothesis\tBF10\tBF01\nH1 vs H0\t4.00\t0.80",
      ),
      method: "reciprocal",
    },
  ];

  for (const tc of cases) {
    const withProof = tc.findings.find((f) => f.proof && f.proof.method === tc.method);
    assert.ok(withProof, `${tc.name}: expected finding with proof method ${tc.method}, got ${JSON.stringify(tc.findings.map((f) => ({ d: f.detector, p: f.proof?.method })))}`);
    assert.equal(ProofSchema.safeParse(withProof.proof).success, true, `${tc.name}: ProofSchema failed`);
    const replay = calculate(withProof.proof);
    assert.equal(replay.mismatch, true, `${tc.name}: proof did not replay as mismatch`);
    assert.equal(replay.inconclusive, false, `${tc.name}: proof was inconclusive`);
  }
});

test("SCIENCE_MAP covers 100% of AdvancedFinding detectors with no duplicates", () => {
  const advSrc = fs.readFileSync(
    path.resolve(import.meta.dirname, "../src/lib/forensics/advanced.ts"),
    "utf8",
  );
  const block = advSrc.slice(advSrc.indexOf("detector:"), advSrc.indexOf("label: string;"));
  const declared = [...block.matchAll(/"([a-z0-9_]+)"/g)].map((m) => m[1]);
  const mapped = SCIENCE_MAP.flatMap((e) => e.detectors);
  assert.equal(new Set(mapped).size, mapped.length, "Duplicate detector ID in SCIENCE_MAP");
  assert.deepEqual([...mapped].toSorted(), [...declared].toSorted());

  const summary = getScienceMapSummary(DETECTOR_CALIBRATIONS);
  assert.equal(summary.length, SCIENCE_MAP.length);
  assert.ok(lookupScienceMapEntry("neuro_connectome_graph")?.id === "field_neuroscience");
});

test("buildCrossDomainGuardrails flags out-of-domain hits and stays silent on in-domain text", () => {
  const dummyFinding = {
    id: "test-1",
    detector: "earth_hydro_nse_rsr",
    label: "NSE/RSR mismatch",
    severity: "HIGH",
    excerpt: "Row 1 | NSE=0.8 | RSR=0.9",
    reported: "0.8",
    computed: "0.19",
    explanation: "test",
    assumption: "test",
  };

  const outOfDomain = buildCrossDomainGuardrails(
    "A clinical cardiology randomized trial of beta blockers.",
    [dummyFinding],
  );
  assert.equal(outOfDomain.length, 1);
  assert.equal(outOfDomain[0].kind, "cross_domain_match");

  const inDomain = buildCrossDomainGuardrails(
    "Watershed hydrology calibration with Nash-Sutcliffe efficiency (NSE) and RSR.",
    [dummyFinding],
  );
  assert.equal(inDomain.length, 0);
});

test("clopperPearsonUpper95 matches exact binomial bounds and self-check sweep achieves 0 FPs", () => {
  assert.ok(Math.abs(clopperPearsonUpper95(0, 1000) - 0.00368) < 1e-4);
  assert.ok(Math.abs(clopperPearsonUpper95(0, 500) - 0.00735) < 1e-4);
  assert.ok(Math.abs(clopperPearsonUpper95(2, 420) - 0.0171) < 2e-4);
  assert.ok(Math.abs(clopperPearsonUpper95(0, 50) - 0.0711) < 2e-4);

  const sweep = evaluateCorpus(BUILTIN_CLEAN_CONTROLS);
  assert.equal(sweep.documentCount, 18);
  assert.equal(sweep.results.length, 18);
  for (const r of sweep.results) {
    assert.equal(r.inDomainFlags, 0, `In-domain FP on ${r.detectorId}: ${JSON.stringify(r.flaggedDocs)}`);
    assert.equal(r.crossDomainFlags, 0, `Cross-domain FP bleed on ${r.detectorId}: ${JSON.stringify(r.flaggedDocs)}`);
  }
});
