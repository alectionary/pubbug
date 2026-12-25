import assert from "node:assert/strict";
import test from "node:test";
import { require as tsReq } from "./load-engine.mjs";

const { auditMlCodeFiles } = tsReq("../src/lib/forensics/code-audit.ts");
const { auditStataCodeFile } = tsReq("../src/lib/forensics/stata-code-audit.ts");
const { auditRGeneralCodeFile } = tsReq("../src/lib/forensics/r-general-code-audit.ts");
const { auditMatlabCodeFile } = tsReq("../src/lib/forensics/matlab-code-audit.ts");
const { auditBidsFiles } = tsReq("../src/lib/forensics/bids-audit.ts");
const {
  auditChemStructureFile,
  checkSmilesSanity,
  computeMolFormulaAndMw,
  parseMolV2000,
} = tsReq("../src/lib/forensics/chem-structure-audit.ts");
const {
  auditTrialRegistryRecord,
  extractTrialRegistryIds,
} = tsReq("../src/lib/forensics/trial-registry-audit.ts");
const { runLocalDossierAudit } = tsReq("../src/lib/local-dossier.ts");

const encodeUtf8 = (s) => new TextEncoder().encode(s);

test("Stata code-audit catches missing-as-infinity, row edits, pre-split egen, and seed loops with 0 FPs on guarded code", () => {
  const badDo = [
    "use survey.dta, clear",
    "gen high_inc = 1 if income > 50000",
    "replace outcome = 99.5 in 42",
    "egen z_score = std(income)",
    "splitsample, generate(split) split(0.8 0.2)",
    "forvalues s = 1/50 {",
    "  set seed `s'",
    "  reg outcome treatment",
    "}",
  ].join("\n");

  const hits = auditStataCodeFile({ name: "analysis.do", content: badDo });
  const rules = new Set(hits.map((h) => h.rule));
  assert.ok(rules.has("stata_missing_gt_trap"));
  assert.ok(rules.has("stata_hardcoded_row_replace"));
  assert.ok(rules.has("stata_presplit_egen"));
  assert.ok(rules.has("stata_seed_loop"));

  const cleanDo = [
    "use survey.dta, clear",
    "gen high_inc = 1 if income > 50000 & !missing(income)",
    "gen adult = 1 if age >= 18 & age < .",
    "splitsample, generate(split) split(0.8 0.2)",
    "egen z_train = std(income) if split == 1",
    "set seed 20261224",
    "reghdfe outcome treatment, absorb(firm year) vce(cluster firm)",
  ].join("\n");
  assert.equal(auditStataCodeFile({ name: "clean.do", content: cleanDo }).length, 0);
});

test("General R code-audit catches factor coercion, pre-split preprocessing, raw p-value DEG filter, and seed loops with 0 FPs on clean R", () => {
  const badR = [
    "library(DESeq2)",
    "grp <- factor(c('10', '20', '30'))",
    "grp_num <- as.numeric(grp)",
    "X_scaled <- scale(full_df)",
    "sp <- initial_split(full_df, prop = 0.8)",
    "sig_genes <- subset(res, pvalue < 0.05)",
    "for (i in 1:20) {",
    "  set.seed(i)",
    "  fit <- lm(y ~ x, data = df)",
    "}",
  ].join("\n");

  const hits = auditRGeneralCodeFile({ name: "pipeline.R", content: badR });
  const rules = new Set(hits.map((h) => h.rule));
  assert.ok(rules.has("r_as_numeric_factor"));
  assert.ok(rules.has("r_presplit_preprocess"));
  assert.ok(rules.has("r_omics_raw_pvalue_as_fdr"));
  assert.ok(rules.has("r_seed_scan_loop"));

  const cleanR = [
    "library(tidymodels)",
    "library(DESeq2)",
    "grp <- factor(c('10', '20', '30'))",
    "grp_num <- as.numeric(as.character(grp))",
    "set.seed(42)",
    "sp <- initial_split(full_df, prop = 0.8)",
    "tr <- training(sp)",
    "X_tr <- scale(tr)",
    "sig_genes <- subset(res, padj < 0.05)",
  ].join("\n");
  assert.equal(auditRGeneralCodeFile({ name: "clean.R", content: cleanR }).length, 0);
});

test("MATLAB code-audit catches pre-split zscore, filtfilt, and circular ROI double-dipping with 0 FPs on clean MATLAB and Objective-C", () => {
  const badM = [
    "X = zscore(rawData);",
    "X_filt = filtfilt(b, a, X);",
    "cv = cvpartition(labels, 'KFold', 5);",
    "sigVoxels = find(pvals < 0.05);",
    "mdl = fitcsvm(X(:, sigVoxels), labels);",
  ].join("\n");

  const hits = auditMatlabCodeFile({ name: "decode_fmri.m", content: badM });
  const rules = new Set(hits.map((h) => h.rule));
  assert.ok(rules.has("matlab_presplit_preprocess"));
  assert.ok(rules.has("matlab_presplit_filtfilt"));
  assert.ok(rules.has("matlab_circular_roi_selection"));

  const cleanM = [
    "cv = cvpartition(labels, 'KFold', 5);",
    "trainIdx = training(cv, 1);",
    "X_train = zscore(rawData(trainIdx, :));",
    "mdl = fitcsvm(X_train, labels(trainIdx));",
  ].join("\n");
  assert.equal(auditMatlabCodeFile({ name: "clean_fmri.m", content: cleanM }).length, 0);

  const objcM = "@interface Foo : NSObject\n@end\n@implementation Foo\n@end\n";
  assert.equal(auditMatlabCodeFile({ name: "Foo.m", content: objcM }).length, 0);
});

test("BIDS auditor catches manifest, duplicate/missing participants, negative event duration, and SliceTiming > TR while passing valid BIDS", () => {
  const badFiles = [
    { name: "dataset_description.json", content: JSON.stringify({ Name: "Study 1", DatasetType: "invalid" }) },
    { name: "participants.tsv", content: "participant_id\tage\nsub-01\t25\nsub-01\t26\n" },
    { name: "sub-02/func/sub-02_task-rest_events.tsv", content: "onset\tduration\ttrial_type\n1.0\t-0.5\tgo\n" },
    {
      name: "sub-01/func/sub-01_task-rest_bold.json",
      content: JSON.stringify({ RepetitionTime: 2.0, EchoTime: 30, SliceTiming: [0, 500, 1000] }),
    },
  ];
  const hits = auditBidsFiles(badFiles);
  const rules = new Set(hits.map((h) => h.rule));
  assert.ok(rules.has("bids_dataset_description_invalid"));
  assert.ok(rules.has("bids_participants_tsv_mismatch"));
  assert.ok(rules.has("bids_events_tsv_invalid"));
  assert.ok(rules.has("bids_bold_sidecar_bounds"));

  const cleanFiles = [
    { name: "dataset_description.json", content: JSON.stringify({ Name: "Clean BIDS", BIDSVersion: "1.9.0", DatasetType: "raw" }) },
    { name: "participants.tsv", content: "participant_id\tage\nsub-01\t25\nsub-02\t31\n" },
    { name: "sub-01/func/sub-01_task-rest_events.tsv", content: "onset\tduration\ttrial_type\n0.0\t2.0\trest\n4.0\t2.0\ttask\n" },
    { name: "sub-02/func/sub-02_task-rest_bold.json", content: JSON.stringify({ RepetitionTime: 2.0, EchoTime: 0.03, SliceTiming: [0.0, 0.5, 1.0, 1.5] }) },
  ];
  assert.equal(auditBidsFiles(cleanFiles).length, 0);
});

test("ChEMBL structure auditor catches pentavalent carbon, overlapping atoms, unstripped salt, and invalid SMILES while passing valid ethanol", () => {
  const cleanEthanol = [
    "Ethanol",
    "  PubBug",
    "",
    "  3  2  0  0  0  0  0  0  0  0999 V2000",
    "    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0",
    "    1.5400    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0",
    "    2.3000    1.2000    0.0000 O   0  0  0  0  0  0  0  0  0  0  0  0",
    "  1  2  1  0",
    "  2  3  1  0",
    "M  END",
  ].join("\n");
  const parsedClean = parseMolV2000(cleanEthanol);
  assert.ok(parsedClean);
  const summary = computeMolFormulaAndMw(parsedClean);
  assert.equal(summary.formula, "C2H6O");
  assert.ok(Math.abs(summary.molecularWeight - 46.069) < 0.05);
  assert.equal(auditChemStructureFile({ name: "ethanol.mol", content: cleanEthanol }).length, 0);

  const badMol = [
    "BadPentavalentSalt",
    "  PubBug",
    "",
    "  7  5  0  0  0  0  0  0  0  0999 V2000",
    "    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0",
    "    0.0100    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0",
    "    1.5000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0",
    "   -1.5000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0",
    "    0.0000    1.5000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0",
    "    0.0000   -1.5000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0",
    "    5.0000    0.0000    0.0000 Cl  0  5  0  0  0  0  0  0  0  0  0  0",
    "  1  2  1  0",
    "  1  3  1  0",
    "  1  4  1  0",
    "  1  5  1  0",
    "  1  6  1  0",
    "M  END",
  ].join("\n");
  const molHits = auditChemStructureFile({ name: "bad.sdf", content: badMol });
  const molRules = new Set(molHits.map((h) => h.rule));
  assert.ok(molRules.has("chem_mol_valence_violation"));
  assert.ok(molRules.has("chem_mol_atom_overlap"));
  assert.ok(molRules.has("chem_mol_disconnected_salt"));

  assert.equal(checkSmilesSanity("CCO").length, 0);
  assert.ok(checkSmilesSanity("C1CCC").length > 0);
  assert.ok(checkSmilesSanity("C(=O)(=O)(=O)").length > 0);
});

test("TrialsTracker auditor extracts NCT/ISRCTN/EudraCT IDs and flags retrospective registration, overdue results, and enrollment gaps at rung 1", () => {
  const extracted = extractTrialRegistryIds(
    "Registered at ClinicalTrials.gov (NCT04280705, ISRCTN12345678, EudraCT 2020-001234-56). Placeholder NCT00000000 and typo NCT123456.",
  );
  assert.deepEqual(extracted.nctIds, ["NCT04280705"]);
  assert.deepEqual(extracted.isrctnIds, ["ISRCTN12345678"]);
  assert.deepEqual(extracted.eudractIds, ["2020-001234-56"]);
  assert.equal(extracted.diagnostics.length, 2);

  const study = {
    protocolSection: {
      identificationModule: { nctId: "NCT04280705" },
      statusModule: {
        overallStatus: "COMPLETED",
        startDateStruct: { date: "2020-01-10" },
        studyFirstSubmitDate: "2020-09-15",
        primaryCompletionDateStruct: { date: "2022-01-10" },
      },
      designModule: {
        enrollmentInfo: { count: 400, type: "ACTUAL" },
      },
    },
    hasResults: false,
  };
  const diags = auditTrialRegistryRecord(study, {
    referenceDateIso: "2024-06-01",
    reportedSampleSize: 210,
  });
  const types = new Set(diags.map((d) => d.checkType));
  assert.ok(types.has("retrospective_registration"));
  assert.ok(types.has("overdue_unreported_results"));
  assert.ok(types.has("enrollment_n_discrepancy"));
  assert.ok(diags.every((d) => d.evidenceRung === "rung-1-documentation-gap"));

  const cleanStudy = {
    protocolSection: {
      identificationModule: { nctId: "NCT05551234" },
      statusModule: {
        overallStatus: "COMPLETED",
        startDateStruct: { date: "2023-03-01" },
        studyFirstSubmitDate: "2023-02-15",
        primaryCompletionDateStruct: { date: "2024-01-01" },
      },
      designModule: {
        enrollmentInfo: { count: 200, type: "ACTUAL" },
      },
    },
    hasResults: true,
  };
  assert.equal(
    auditTrialRegistryRecord(cleanStudy, { referenceDateIso: "2026-01-01", reportedSampleSize: 196 }).length,
    0,
  );
});

test("auditMlCodeFiles and runLocalDossierAudit dispatch Stata, R, MATLAB, BIDS, and SDF/SMILES end-to-end", async () => {
  const rep = auditMlCodeFiles(
    [
      { name: "econ.do", content: "gen hi = 1 if wage > 20\n" },
      { name: "neuro.m", content: "X = zscore(D);\ncv = cvpartition(y,'KFold',5);\n" },
      { name: "list.smi", content: "C1CCC badring\n" },
      { name: "dataset_description.json", content: '{"Name":"Test"}' },
    ],
    "mixed-repo",
  );
  const rules = new Set(rep.findings.map((f) => f.rule));
  assert.ok(rules.has("stata_missing_gt_trap"));
  assert.ok(rules.has("matlab_presplit_preprocess"));
  assert.ok(rules.has("chem_smiles_syntax_or_valence"));
  assert.ok(rules.has("bids_dataset_description_invalid"));

  const dossier = await runLocalDossierAudit({
    files: [
      { filePath: "scripts/econ.do", bytes: encodeUtf8("gen hi = 1 if wage > 20\n") },
      { filePath: "dataset_description.json", bytes: encodeUtf8('{"Name":"Test"}') },
      { filePath: "ligands.smi", bytes: encodeUtf8("C1CCC badring\n") },
    ],
  });
  const ruleIds = new Set(dossier.receipt.findings.map((f) => f.ruleId));
  assert.ok(ruleIds.has("code.stata_missing_gt_trap"));
  assert.ok(ruleIds.has("code.bids_dataset_description_invalid"));
  assert.ok(ruleIds.has("code.chem_smiles_syntax_or_valence"));
});
