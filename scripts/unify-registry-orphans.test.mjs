import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { require } from "./load-engine.mjs";

const {
  TEXT_ADVANCED_SCANNERS,
  runRegisteredAdvancedScanners,
} = require("../src/lib/forensics/scanner-registry.ts");
const { runDeterministicAudit } = require("../src/lib/forensics/audit.ts");
const {
  LOCAL_DOSSIER_EXTENSIONS,
  scanAdvancedAndLogicText,
  runLocalDossierAudit,
} = require("../src/lib/local-dossier.ts");
const { inspect: inspectNotebook } = require("../src/app/notebook/check.ts");
const { auditMlCodeFiles } = require("../src/lib/forensics/code-audit.ts");
const {
  scanGenomicsAccessions,
  isLikelySeqspecYaml,
  isLikelyBarcodeWhitelistFile,
} = require("../src/lib/forensics/genomics-qc.ts");
const { analyzeCsvText } = require("../src/lib/forensics/xray-sheet.ts");

const repoRoot = path.resolve(import.meta.dirname, "..");

const EXPECTED_CORE_IDS = [
  "ml_metrics",
  "anova_eta",
  "anova_omega",
  "regression_ci",
  "symmetric_ci_midpoint",
  "inline_stats",
  "carlisle_rct",
  "sem_fit",
  "sem_advanced",
  "closure_feasibility",
];

const EXPECTED_PSYCH_IDS = [
  "psychometrics",
  "psychometrics_wave2",
  "psychometrics_wave3",
  "psychometrics_wave4",
  "psychometrics_wave5",
  "psychometrics_wave6",
  "psychometrics_wave7_revelle",
  "psychometrics_wave8_preacher",
  "psychometrics_wave9_reise",
  "psychometrics_wave10_borsboom",
  "psychometrics_wave11_thissen",
  "psychometrics_wave12_enders",
  "psychometrics_wave13_icc",
  "psychometrics_wave14_effects",
  "psychometrics_wave15_mixture",
  "psychometrics_wave16_corr",
];

const EXPECTED_FIELD_IDS = [
  "field_industrial_eng",
  "field_sociology",
  "field_personality_psych",
  "field_psychometrics_capstone",
  "field_org_psych",
  "field_clinical_epi",
  "field_ml_benchmarks",
  "field_ecology_genetics",
  "field_earth_env",
  "earth_bounds",
  "field_chemistry_materials",
  "field_eng_omics",
  "field_econometrics",
  "field_pharma_id",
  "field_neuroscience",
  "field_molbio_struct",
  "field_physics_astro",
  "field_ee_cheme_sys",
  "field_bayesian_trials",
];

test("scanner-registry: single source of truth contains all 10 core + 16 psych + 19 field + genomics_accessions + peer_closures scanners and is browser-clean", () => {
  const ids = TEXT_ADVANCED_SCANNERS.map((s) => s.id);
  const idSet = new Set(ids);
  assert.equal(idSet.size, ids.length, "Duplicate scanner IDs in TEXT_ADVANCED_SCANNERS");
  assert.equal(
    ids.length,
    EXPECTED_CORE_IDS.length + EXPECTED_PSYCH_IDS.length + EXPECTED_FIELD_IDS.length + 2,
    `Expected 47 registered scanners, got ${ids.length}`,
  );
  for (const id of [
    ...EXPECTED_CORE_IDS,
    ...EXPECTED_PSYCH_IDS,
    ...EXPECTED_FIELD_IDS,
    "genomics_accessions",
    "peer_closures",
  ]) {
    assert.ok(idSet.has(id), `Missing scanner '${id}' in TEXT_ADVANCED_SCANNERS`);
  }

  const registrySrc = fs.readFileSync(
    path.join(repoRoot, "src/lib/forensics/scanner-registry.ts"),
    "utf8",
  );
  assert.ok(!/from\s+["']node:/.test(registrySrc), "scanner-registry.ts must not import Node-only modules");

  const entryPoints = [
    "src/lib/forensics/audit.ts",
    "src/lib/local-dossier.ts",
    "src/app/notebook/check.ts",
    "src/components/ForensicLab.tsx",
  ];
  for (const rel of entryPoints) {
    const src = fs.readFileSync(path.join(repoRoot, rel), "utf8");
    assert.ok(
      src.includes("runRegisteredAdvancedScanners"),
      `${rel} must use runRegisteredAdvancedScanners from scanner-registry`,
    );
    assert.ok(
      !src.includes("field-industrial-eng"),
      `${rel} must not hardcode individual field-* scanner imports`,
    );
    assert.ok(
      !src.includes("psychometrics-wave16-corr"),
      `${rel} must not hardcode individual psychometrics-wave* imports`,
    );
  }
});

test("unified entry points all catch field_neuroscience and genomics_accessions defects with 0 FPs on clean text", async () => {
  const plantedText = [
    "Table 2. White matter diffusion tensor imaging (DTI) metrics (×10⁻³ mm²/s)",
    "Tract\tFA\tMD\tAD\tRD",
    "Corpus callosum\t0.65 ± 0.04\t3.79 ± 0.11\t1.63 ± 0.03\t1.08 ± 0.04",
    "",
    "Data Availability: Raw RNA-seq reads are deposited under GEO accession GSEXXXXX and SRA runs SRR4340045-SRR4340020.",
  ].join("\n");

  const regHits = runRegisteredAdvancedScanners(plantedText);
  assert.ok(regHits.some((f) => f.detector === "neuro_dti_tensor"), "Registry must catch field_neuroscience DTI defect");
  assert.ok(regHits.some((f) => f.detector === "genomics_accessions"), "Registry must catch genomics_accessions defects");

  const auditReport = await runDeterministicAudit("", plantedText);
  assert.ok(auditReport.advancedChecks.some((f) => f.detector === "neuro_dti_tensor"));
  assert.ok(auditReport.advancedChecks.some((f) => f.detector === "genomics_accessions"));
  assert.equal(auditReport.coverage.detectorErrors.length, 0);

  const localScan = scanAdvancedAndLogicText(plantedText);
  assert.ok(localScan.advancedChecks.some((f) => f.detector === "neuro_dti_tensor"));
  assert.ok(localScan.advancedChecks.some((f) => f.detector === "genomics_accessions"));
  assert.equal(localScan.detectorErrors.length, 0);

  const notebookResult = inspectNotebook([plantedText], false);
  assert.ok(
    notebookResult.flags.some((f) => /diffusivity|DTI|MD/i.test(f.label + " " + f.reason)),
    "Notebook inspect() must catch field_neuroscience DTI defect via unified registry",
  );
  assert.ok(
    notebookResult.flags.some((f) => /genomics accession/i.test(f.label)),
    "Notebook inspect() must catch genomics_accessions defect via unified registry",
  );

  const cleanGenomicsText =
    "Data Availability: Raw sequencing reads are deposited in NCBI GEO under accession GSE179572 (samples GSM5420751-GSM5420754), SRA BioProject PRJNA744512 (runs SRR15064100-SRR15064102), and ENCODE ENCSR998WNE. Earlier samples were deposited in era2020 under ISO9001 guidelines.";
  assert.equal(scanGenomicsAccessions(cleanGenomicsText).length, 0);

  const typoText = "Sequencing files were deposited under SRA accession SRT44322 for replication.";
  const typoHits = scanGenomicsAccessions(typoText);
  assert.equal(typoHits.length, 1);
  assert.equal(typoHits[0].detector, "genomics_accessions");
  assert.equal(typoHits[0].reported, "SRT44322");
});

test("cif-audit is wired into auditMlCodeFiles and local-dossier with 0 FPs on clean/disordered CIF and no double-run in github-audit", async () => {
  assert.ok(LOCAL_DOSSIER_EXTENSIONS.has(".cif"), ".cif must be in LOCAL_DOSSIER_EXTENSIONS");

  const ghSrc = fs.readFileSync(
    path.join(repoRoot, "src/lib/forensics/github-audit.ts"),
    "utf8",
  );
  assert.ok(
    !ghSrc.includes("auditCifFile"),
    "github-audit.ts must not double-run auditCifFile separately from auditMlCodeFiles",
  );

  const cleanCif = [
    "data_clean_ch4",
    "_cell_length_a 10.000",
    "_cell_length_b 10.000",
    "_cell_length_c 10.000",
    "_cell_angle_alpha 90",
    "_cell_angle_beta 90",
    "_cell_angle_gamma 90",
    "loop_",
    "_atom_site_label",
    "_atom_site_type_symbol",
    "_atom_site_fract_x",
    "_atom_site_fract_y",
    "_atom_site_fract_z",
    "_atom_site_occupancy",
    "C1 C 0.5000 0.5000 0.5000 1.0",
    "H1 H 0.5629 0.5629 0.5629 1.0",
    "H2 H 0.4371 0.4371 0.5629 1.0",
    "H3 H 0.4371 0.5629 0.4371 1.0",
    "H4 H 0.5629 0.4371 0.4371 1.0",
  ].join("\n");

  const brokenCif = [
    "data_broken",
    "_cell_length_a 10.0",
    "_cell_length_b 10.0",
    "_cell_length_c 10.0",
    "_cell_angle_alpha 90",
    "_cell_angle_beta 90",
    "_cell_angle_gamma 90",
    "loop_",
    "_atom_site_label",
    "_atom_site_type_symbol",
    "_atom_site_fract_x",
    "_atom_site_fract_y",
    "_atom_site_fract_z",
    "C1 C 0.500 0.500 0.500",
    "C2 C 0.540 0.500 0.500",
    "H1 H 0.520 0.560 0.500",
    "H2 H 0.430 0.500 0.500",
    "H3 H 0.500 0.430 0.500",
    "H4 H 0.500 0.500 0.430",
    "H5 H 0.500 0.500 0.570",
    "O1 O 0.100 0.100 0.100",
  ].join("\n");

  const cleanCodeRep = auditMlCodeFiles([{ name: "clean.cif", content: cleanCif }], "test");
  assert.equal(cleanCodeRep.findings.length, 0);

  const brokenCodeRep = auditMlCodeFiles([{ name: "broken.cif", content: brokenCif }], "test");
  const codeRules = new Set(brokenCodeRep.findings.map((f) => f.rule));
  assert.ok(codeRules.has("cif_atomic_overlap"));
  assert.ok(codeRules.has("cif_overcoordinated_hydrogen"));
  assert.ok(codeRules.has("cif_overcoordinated_carbon"));
  assert.ok(codeRules.has("cif_floating_atom"));

  const enc = new TextEncoder();
  const dossierRes = await runLocalDossierAudit({
    files: [
      { filePath: "clean.cif", bytes: enc.encode(cleanCif) },
      { filePath: "broken.cif", bytes: enc.encode(brokenCif) },
    ],
  });
  assert.equal(dossierRes.summary.codeFilesAudited, 2);
  assert.equal(
    dossierRes.receipt.findings.filter((f) => f.file === "clean.cif").length,
    0,
  );
  const dossierRules = new Set(
    dossierRes.receipt.findings.filter((f) => f.file === "broken.cif").map((f) => f.ruleId),
  );
  assert.ok(dossierRules.has("code.cif_atomic_overlap"));
  assert.ok(dossierRules.has("code.cif_floating_atom"));
});

test("seqspec.yaml and qcbc barcode whitelists are wired into code-audit and local-dossier with 0 FPs on non-matching files", async () => {
  assert.ok(LOCAL_DOSSIER_EXTENSIONS.has(".yaml"));
  assert.ok(LOCAL_DOSSIER_EXTENSIONS.has(".yml"));

  const nonSeqspecYaml = [
    "name: CI",
    "on: [push, pull_request]",
    "jobs:",
    "  test:",
    "    runs-on: ubuntu-latest",
  ].join("\n");
  assert.equal(isLikelySeqspecYaml("ci.yml", nonSeqspecYaml), false);

  const validSeqspecYaml = [
    "seqspec_version: 0.4.0",
    "assay_id: clean-assay",
    "name: Clean Assay",
    "doi: https://doi.org/10.0000/clean",
    "date: 25 March 2026",
    "description: Non-overlapping valid assay.",
    "modalities:",
    "  - rna",
    'lib_struct: ""',
    "sequence_protocol:",
    "  - protocol_id: illumina",
    "    name: Illumina",
    "    modality: rna",
    "sequence_kit:",
    "  - kit_id: kit1",
    "    name: Kit1",
    "    modality: rna",
    "library_protocol:",
    "  - protocol_id: lib1",
    "    name: Lib1",
    "    modality: rna",
    "library_kit:",
    "  - kit_id: lkit1",
    "    name: LKit1",
    "    modality: rna",
    "sequence_spec:",
    "  - read_id: rna_R1",
    "    name: Read 1",
    "    modality: rna",
    "    primer_id: primer_r1",
    "    min_len: 4",
    "    max_len: 4",
    "    strand: pos",
    "    files:",
    "      - file_id: r1.fq",
    "        filename: r1.fq",
    "        filetype: fastq",
    "        filesize: 0",
    "        url: r1.fq",
    "        urltype: local",
    '        md5: "00000000000000000000000000000000"',
    "library_spec:",
    "  - region_id: rna",
    "    region_type: rna",
    "    name: RNA",
    "    sequence_type: joined",
    "    sequence: AAAACCCC",
    "    min_len: 8",
    "    max_len: 8",
    "    onlist: null",
    "    regions:",
    "      - region_id: primer_r1",
    "        region_type: truseq_read1",
    "        name: Primer R1",
    "        sequence_type: fixed",
    "        sequence: AAAA",
    "        min_len: 4",
    "        max_len: 4",
    "        onlist: null",
    "        regions: []",
    "      - region_id: barcode",
    "        region_type: barcode",
    "        name: Barcode",
    "        sequence_type: fixed",
    "        sequence: CCCC",
    "        min_len: 4",
    "        max_len: 4",
    "        onlist: null",
    "        regions: []",
  ].join("\n");

  const brokenSeqspecYaml = validSeqspecYaml.replace("max_len: 4", "max_len: 20");

  const cleanBarcodes = [
    "AGGACCATCCAA\tDonor_A",
    "ACATGTTACCGT\tDonor_B",
    "AGCTTACTATCC\tDonor_C",
    "TCGATAATGCGA\tDonor_D",
    "GAGGCTGAGCTA\tDonor_E",
    "GTGTGACGTATT\tDonor_F",
    "ACTGTCTAACGG\tDonor_G",
    "TATCACATCGGT\tDonor_H",
  ].join("\n");

  const brokenBarcodes = [
    "barcode\tname",
    "ACGTACGT\tBC1",
    "ACGTACGT\tBC2",
    "ACGTACGA\tBC3",
    "AAAAAACT\tBC4",
    "TCGATCGA\tBC5",
  ].join("\n");

  const ordinaryTxt = [
    "Introduction: We analyzed 120 patients across two centers.",
    "Methods: All procedures followed institutional guidelines.",
    "Results: Baseline age was comparable between groups.",
    "Discussion: Future trials should replicate these outcomes.",
  ].join("\n");

  assert.equal(isLikelyBarcodeWhitelistFile("notes.txt", ordinaryTxt), false);
  assert.equal(isLikelyBarcodeWhitelistFile("barcodes.tsv", cleanBarcodes), true);

  const codeRep = auditMlCodeFiles(
    [
      { name: "ci.yml", content: nonSeqspecYaml },
      { name: "valid_seqspec.yaml", content: validSeqspecYaml },
      { name: "broken_seqspec.yaml", content: brokenSeqspecYaml },
      { name: "clean_barcodes.tsv", content: cleanBarcodes },
      { name: "broken_barcodes.txt", content: brokenBarcodes },
      { name: "notes.txt", content: ordinaryTxt },
    ],
    "genomics-repo",
  );
  assert.equal(codeRep.findings.filter((f) => f.file === "ci.yml").length, 0);
  assert.equal(codeRep.findings.filter((f) => f.file === "valid_seqspec.yaml").length, 0);
  assert.equal(codeRep.findings.filter((f) => f.file === "clean_barcodes.tsv").length, 0);
  assert.equal(codeRep.findings.filter((f) => f.file === "notes.txt").length, 0);
  assert.ok(
    codeRep.findings.some(
      (f) => f.file === "broken_seqspec.yaml" && f.rule === "seqspec_validation",
    ),
  );
  assert.ok(
    codeRep.findings.some(
      (f) => f.file === "broken_barcodes.txt" && f.rule === "qcbc_barcode_qc",
    ),
  );

  const enc = new TextEncoder();
  const dossier = await runLocalDossierAudit({
    files: [
      { filePath: "ci.yml", bytes: enc.encode(nonSeqspecYaml) },
      { filePath: "valid_seqspec.yaml", bytes: enc.encode(validSeqspecYaml) },
      { filePath: "broken_seqspec.yaml", bytes: enc.encode(brokenSeqspecYaml) },
      { filePath: "clean_barcodes.tsv", bytes: enc.encode(cleanBarcodes) },
      { filePath: "broken_barcodes.tsv", bytes: enc.encode(brokenBarcodes) },
      { filePath: "broken_whitelist.txt", bytes: enc.encode(brokenBarcodes) },
      { filePath: "notes.txt", bytes: enc.encode(ordinaryTxt) },
    ],
  });
  assert.equal(dossier.receipt.findings.filter((f) => f.file === "ci.yml").length, 0);
  assert.equal(dossier.receipt.findings.filter((f) => f.file === "valid_seqspec.yaml").length, 0);
  assert.equal(dossier.receipt.findings.filter((f) => f.file === "clean_barcodes.tsv").length, 0);
  assert.ok(
    dossier.receipt.findings.some(
      (f) => f.file === "broken_seqspec.yaml" && f.ruleId === "code.seqspec_validation",
    ),
  );
  assert.ok(
    dossier.receipt.findings.some(
      (f) => f.file === "broken_barcodes.tsv" && f.ruleId === "code.qcbc_barcode_qc",
    ),
  );
  assert.ok(
    dossier.receipt.findings.some(
      (f) => f.file === "broken_whitelist.txt" && f.ruleId === "code.qcbc_barcode_qc",
    ),
  );
});

test("count-forensics in xray-sheet catches fabricated last digits and coarse fractions while staying 0 FPs on valid/narrow counts", () => {
  const heapedRows = ["unit,counts"];
  for (let i = 0; i < 120; i++) {
    const val = 100 + (((i * 37 + 13) % 100) * 5);
    heapedRows.push(`U${i + 1},${val}`);
  }
  const heapedRep = analyzeCsvText(heapedRows.join("\n"), "heaped_counts.csv");
  assert.ok(
    heapedRep.anomalies.some((a) => a.kind === "terminal_digit"),
    "Expected terminal_digit anomaly on heaped 0/5 wide count column",
  );

  const narrowRows = ["unit,counts"];
  for (let i = 0; i < 100; i++) {
    const val = 15 + ((i * 7) % 10) * 5;
    narrowRows.push(`U${i + 1},${val}`);
  }
  const narrowRep = analyzeCsvText(narrowRows.join("\n"), "narrow_counts.csv");
  assert.equal(
    narrowRep.anomalies.filter((a) => a.kind === "terminal_digit").length,
    0,
    "Narrow dispersion column (SD < 40) must not trigger terminal_digit",
  );

  const cleanCountRows = ["unit,counts"];
  for (let i = 0; i < 120; i++) {
    const val = 123 + ((i * 73 + 19) % 850);
    cleanCountRows.push(`U${i + 1},${val}`);
  }
  const cleanCountRep = analyzeCsvText(cleanCountRows.join("\n"), "clean_counts.csv");
  assert.equal(
    cleanCountRep.anomalies.filter((a) => a.kind === "terminal_digit").length,
    0,
    "Clean count column must not trigger terminal_digit",
  );

  // Long-format panel CSV where each subject's clean count is repeated 5x across estimators:
  const panelRows = ["cluster,estimator,N_pop"];
  for (let i = 0; i < 200; i++) {
    const val = i < 16 ? 200 + i * 10 : 123 + ((i * 73 + 19) % 850);
    for (let e = 1; e <= 5; e++) {
      panelRows.push(`C${i + 1},E${e},${val}`);
    }
  }
  const panelRep = analyzeCsvText(panelRows.join("\n"), "panel_repeated_counts.csv");
  assert.equal(
    panelRep.anomalies.filter((a) => a.kind === "terminal_digit").length,
    0,
    "Long-format panel repetition must not trigger terminal_digit after Rao-Scott DEFF adjustment",
  );

  // Monte Carlo replicate CSV with a hard boundary floor at 50:
  const mcRows = ["rep,U3_lower_nflag"];
  for (let i = 0; i < 1400; i++) {
    const val = i % 6 === 0 ? 50 : 51 + ((i * 53 + 7) % 620);
    mcRows.push(`${i + 1},${val}`);
  }
  const mcRep = analyzeCsvText(mcRows.join("\n"), "mc_floor_spiked.csv");
  assert.equal(
    mcRep.anomalies.filter((a) => a.kind === "terminal_digit").length,
    0,
    "Floor-spiked Monte Carlo count column must not trigger terminal_digit",
  );

  const rozenasBadRows = ["precinct,votes,turnout"];
  for (let i = 0; i < 120; i++) {
    const total = 200 + (((i * 5 + 1) % 6) * 60);
    const count =
      i % 3 === 0
        ? Math.round(total * 0.5)
        : i % 3 === 1
          ? Math.round((total * 3) / 4)
          : Math.round((total * 2) / 3);
    rozenasBadRows.push(`P${i + 1},${count},${total}`);
  }
  const rozenasBadRep = analyzeCsvText(rozenasBadRows.join("\n"), "coarse_fraud.csv");
  assert.ok(
    rozenasBadRep.anomalies.some((a) => a.kind === "coarse_fraction_spike"),
    "Expected coarse_fraction_spike anomaly on planted 1/2, 2/3, 3/4 fraud",
  );

  const rozenasCleanRows = ["precinct,votes,turnout"];
  for (let i = 0; i < 120; i++) {
    const total = 317 + ((i * 53 + 11) % 700);
    const count = Math.floor(total * (0.37 + 0.21 * Math.sin(i * 0.7)));
    rozenasCleanRows.push(`P${i + 1},${count},${total}`);
  }
  const rozenasCleanRep = analyzeCsvText(rozenasCleanRows.join("\n"), "clean_votes.csv");
  assert.equal(
    rozenasCleanRep.anomalies.filter((a) => a.kind === "coarse_fraction_spike").length,
    0,
    "Clean count/total table must not trigger coarse_fraction_spike",
  );
});
