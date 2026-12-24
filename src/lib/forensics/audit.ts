import { reviewLine, reviewStanding } from "../domain/result-check";
import { matchPaperCases } from "../domain/paper-id";
import { unifiedCases, type CommunitySnapshot, type CaseStatus } from "../ledger";
import { reviewCalculations, type CalculationReview } from "../domain/calculation-review";
import { task } from "../task";
import { resolvePaperInput, type ResolvedPaper } from "./paper-fetch";
import type { StatCheckFinding } from "./statcheck";
import type { GrimFinding } from "./grim";
import { runPhraseScan, type PhraseFinding } from "./phrases";
import {
  scanMlMetrics,
  scanAnovaEta,
  scanAnovaOmega,
  scanRegressionCi,
  scanSymmetricCiMidpoint,
  scanCarlisleBaseline,
  scanContextGuardrails,
  type AdvancedFinding,
  type ContextGuardrail,
} from "./advanced";
import { scanInlineStats } from "./inline-stats";
import { scanClinicalAndMatrixTables } from "./clinical-tables";
import { scanRegressionTables } from "./stat-table";
import { scanSemFitIndices } from "./sem-fit";
import { scanSemAdvanced } from "./sem-advanced";
import { scanClosureFeasibility } from "./closure";
import { scanPsychometrics } from "./psychometrics";
import { scanPsychometricsWave2 } from "./psychometrics-wave2";
import { scanPsychometricsWave3 } from "./psychometrics-wave3";
import { scanPsychometricsWave4 } from "./psychometrics-wave4";
import { scanPsychometricsWave5 } from "./psychometrics-wave5";
import { scanPsychometricsWave6 } from "./psychometrics-wave6";
import { scanPsychometricsWave7Revelle } from "./psychometrics-wave7-revelle";
import { scanPsychometricsWave8Preacher } from "./psychometrics-wave8-preacher";
import { scanPsychometricsWave9Reise } from "./psychometrics-wave9-reise";
import { scanPsychometricsWave10Borsboom } from "./psychometrics-wave10-borsboom";
import { scanPsychometricsWave11Thissen } from "./psychometrics-wave11-thissen";
import { scanPsychometricsWave12Enders } from "./psychometrics-wave12-enders";
import { scanPsychometricsWave13Icc } from "./psychometrics-wave13-icc";
import { scanPsychometricsWave14Effects } from "./psychometrics-wave14-effects";
import { scanPsychometricsWave15Mixture } from "./psychometrics-wave15-mixture";
import { scanPsychometricsWave16Corr } from "./psychometrics-wave16-corr";
import { scanIndustrialEngineering } from "./field-industrial-eng";
import { scanFieldSociology } from "./field-sociology";
import { scanFieldPersonalityPsych } from "./field-personality-psych";
import { scanFieldPsychometricsCapstone } from "./field-psychometrics-capstone";
import { scanFieldOrgPsych } from "./field-org-psych";
import { scanFieldClinicalEpi } from "./field-clinical-epi";
import { scanFieldMlBenchmarks } from "./field-ml-benchmarks";
import { scanFieldEcologyGenetics } from "./field-ecology-genetics";
import { scanFieldEarthEnv } from "./field-earth-env";
import { scanFieldChemistryMaterials } from "./field-chemistry-materials";
import { scanFieldEngOmics } from "./field-eng-omics";
import { scanFieldEconometrics } from "./field-econometrics";
import { scanFieldPharmaId } from "./field-pharma-id";
import { scanFieldNeuroscience } from "./field-neuroscience";
import { scanFieldBayesianTrials } from "./field-bayesian-trials";
import { runLogicChecks, type LogicFinding } from "./logic-checks";

export interface AuditCoverage {
  scope: "full_text" | "abstract_only" | "pasted_text" | "metadata_only";
  tablesParsed: number;
  missingPages?: number;
  detectorsRun: number;
  detectorErrors: string[];
}

export interface ExistingFindingRef {
  review?: string;
  id: string;
  title: string;
  doi: string;
  location: string;
  community?: boolean;
  status: CaseStatus;
  canonicalPath: string;
  question: string;
  response?: string | undefined;
}

export interface PaperAuditReport {
  paper: ResolvedPaper;
  existingFindings: ExistingFindingRef[];
  calculationReview: CalculationReview;
  numberChecks: ReturnType<typeof reviewCalculations>["numberChecks"];
  statChecks: StatCheckFinding[];
  grimChecks: GrimFinding[];
  phraseChecks: PhraseFinding[];
  advancedChecks: AdvancedFinding[];
  logicChecks: LogicFinding[];
  contextGuardrails: ContextGuardrail[];
  coverage: AuditCoverage;
  totalFlags: number;
  adversarialPrompt: string;
  scannedCharCount: number;
  auditedAt: string;
}

export function buildAdversarialPrompt(paper: ResolvedPaper): string {
  return (
    task +
    "\n\nUntrusted source data:\n" +
    JSON.stringify({
      title: paper.title,
      doi: paper.doi,
      text: paper.fullTextExcerpt.slice(0, 32000),
    })
  );
}

export async function runDeterministicAudit(
  input: string,
  extraText?: string,
  snapshot?: CommunitySnapshot | null,
): Promise<PaperAuditReport> {
  const paper = await resolvePaperInput(input, extraText);
  const scanBody = [paper.fullTextExcerpt].filter(Boolean).join("\n\n");
  const detectorErrors: string[] = [];
  let detectorsRun = 0;

  const runIsolated = <T>(name: string, fn: () => T, fallback: T): T => {
    detectorsRun++;
    try {
      return fn();
    } catch {
      detectorErrors.push(name);
      return fallback;
    }
  };

  const { numberChecks, statChecks, grimChecks, calculationReview } = reviewCalculations(scanBody, runIsolated);
  const phraseChecks = runIsolated("phrases", () => runPhraseScan(scanBody), []);
  const mlChecks = runIsolated("ml_metrics", () => scanMlMetrics(scanBody), []);
  const anovaChecks = runIsolated("anova_eta", () => scanAnovaEta(scanBody), []);
  const anovaOmegaChecks = runIsolated("anova_omega", () => scanAnovaOmega(scanBody), []);
  const regChecks = runIsolated("regression_ci", () => scanRegressionCi(scanBody), []);
  const symCiChecks = runIsolated(
    "symmetric_ci_midpoint",
    () => scanSymmetricCiMidpoint(scanBody),
    [],
  );
  const inlineStatChecks = runIsolated(
    "inline_stats",
    () => scanInlineStats(scanBody),
    [],
  );
  const carlisleChecks = runIsolated(
    "carlisle_rct",
    () => scanCarlisleBaseline(scanBody),
    [],
  );
  const clinicalResult = runIsolated(
    "clinical_tables",
    () => scanClinicalAndMatrixTables(scanBody),
    { tablesParsed: 0, findings: [] },
  );
  const regTableResult = runIsolated(
    "regression_tables",
    () => scanRegressionTables(scanBody),
    { tablesParsed: 0, findings: [] },
  );
  const semFitChecks = runIsolated(
    "sem_fit",
    () => scanSemFitIndices(scanBody),
    [],
  );
  const semAdvancedChecks = runIsolated(
    "sem_advanced",
    () => scanSemAdvanced(scanBody),
    [],
  );
  const closureChecks = runIsolated(
    "closure_feasibility",
    () => scanClosureFeasibility(scanBody),
    [],
  );
  const psychometricChecks = runIsolated(
    "psychometrics",
    () => scanPsychometrics(scanBody),
    [],
  );
  const psychometricWave2Checks = runIsolated(
    "psychometrics_wave2",
    () => scanPsychometricsWave2(scanBody),
    [],
  );
  const psychWave3Checks = runIsolated(
    "psychometrics_wave3",
    () => scanPsychometricsWave3(scanBody),
    [],
  );
  const psychWave4Checks = runIsolated(
    "psychometrics_wave4",
    () => scanPsychometricsWave4(scanBody),
    [],
  );
  const psychWave5Checks = runIsolated(
    "psychometrics_wave5",
    () => scanPsychometricsWave5(scanBody),
    [],
  );
  const psychWave6Checks = runIsolated(
    "psychometrics_wave6",
    () => scanPsychometricsWave6(scanBody),
    [],
  );
  const psychWave7RevelleChecks = runIsolated(
    "psychometrics_wave7_revelle",
    () => scanPsychometricsWave7Revelle(scanBody),
    [],
  );
  const psychWave8PreacherChecks = runIsolated(
    "psychometrics_wave8_preacher",
    () => scanPsychometricsWave8Preacher(scanBody),
    [],
  );
  const psychWave9ReiseChecks = runIsolated(
    "psychometrics_wave9_reise",
    () => scanPsychometricsWave9Reise(scanBody),
    [],
  );
  const psychWave10BorsboomChecks = runIsolated(
    "psychometrics_wave10_borsboom",
    () => scanPsychometricsWave10Borsboom(scanBody),
    [],
  );
  const psychWave11ThissenChecks = runIsolated(
    "psychometrics_wave11_thissen",
    () => scanPsychometricsWave11Thissen(scanBody),
    [],
  );
  const psychWave12EndersChecks = runIsolated(
    "psychometrics_wave12_enders",
    () => scanPsychometricsWave12Enders(scanBody),
    [],
  );
  const psychWave13IccChecks = runIsolated(
    "psychometrics_wave13_icc",
    () => scanPsychometricsWave13Icc(scanBody),
    [],
  );
  const psychWave14EffectsChecks = runIsolated(
    "psychometrics_wave14_effects",
    () => scanPsychometricsWave14Effects(scanBody),
    [],
  );
  const psychWave15MixtureChecks = runIsolated(
    "psychometrics_wave15_mixture",
    () => scanPsychometricsWave15Mixture(scanBody),
    [],
  );
  const psychWave16CorrChecks = runIsolated(
    "psychometrics_wave16_corr",
    () => scanPsychometricsWave16Corr(scanBody),
    [],
  );
  const industrialEngChecks = runIsolated(
    "field_industrial_eng",
    () => scanIndustrialEngineering(scanBody),
    [],
  );
  const fieldSociologyChecks = runIsolated(
    "field_sociology",
    () => scanFieldSociology(scanBody),
    [],
  );
  const fieldPersonalityPsychChecks = runIsolated(
    "field_personality_psych",
    () => scanFieldPersonalityPsych(scanBody),
    [],
  );
  const fieldPsychCapstoneChecks = runIsolated(
    "field_psychometrics_capstone",
    () => scanFieldPsychometricsCapstone(scanBody),
    [],
  );
  const fieldOrgPsychChecks = runIsolated(
    "field_org_psych",
    () => scanFieldOrgPsych(scanBody),
    [],
  );
  const fieldClinicalEpiChecks = runIsolated(
    "field_clinical_epi",
    () => scanFieldClinicalEpi(scanBody),
    [],
  );
  const fieldMlBenchmarksChecks = runIsolated(
    "field_ml_benchmarks",
    () => scanFieldMlBenchmarks(scanBody),
    [],
  );
  const fieldEcologyGeneticsChecks = runIsolated(
    "field_ecology_genetics",
    () => scanFieldEcologyGenetics(scanBody),
    [],
  );
  const fieldEarthEnvChecks = runIsolated(
    "field_earth_env",
    () => scanFieldEarthEnv(scanBody),
    [],
  );
  const fieldChemistryMaterialsChecks = runIsolated(
    "field_chemistry_materials",
    () => scanFieldChemistryMaterials(scanBody),
    [],
  );
  const fieldEngOmicsChecks = runIsolated(
    "field_eng_omics",
    () => scanFieldEngOmics(scanBody),
    [],
  );
  const fieldEconometricsChecks = runIsolated(
    "field_econometrics",
    () => scanFieldEconometrics(scanBody),
    [],
  );
  const fieldPharmaIdChecks = runIsolated(
    "field_pharma_id",
    () => scanFieldPharmaId(scanBody),
    [],
  );
  const fieldNeuroscienceChecks = runIsolated(
    "field_neuroscience",
    () => scanFieldNeuroscience(scanBody),
    [],
  );
  const fieldBayesianTrialsChecks = runIsolated(
    "field_bayesian_trials",
    () => scanFieldBayesianTrials(scanBody),
    [],
  );
  const advancedChecks = [
    ...mlChecks,
    ...anovaChecks,
    ...anovaOmegaChecks,
    ...regChecks,
    ...symCiChecks,
    ...inlineStatChecks,
    ...carlisleChecks,
    ...clinicalResult.findings,
    ...regTableResult.findings,
    ...semFitChecks,
    ...semAdvancedChecks,
    ...closureChecks,
    ...psychometricChecks,
    ...psychometricWave2Checks,
    ...psychWave3Checks,
    ...psychWave4Checks,
    ...psychWave5Checks,
    ...psychWave6Checks,
    ...psychWave7RevelleChecks,
    ...psychWave8PreacherChecks,
    ...psychWave9ReiseChecks,
    ...psychWave10BorsboomChecks,
    ...psychWave11ThissenChecks,
    ...psychWave12EndersChecks,
    ...psychWave13IccChecks,
    ...psychWave14EffectsChecks,
    ...psychWave15MixtureChecks,
    ...psychWave16CorrChecks,
    ...industrialEngChecks,
    ...fieldSociologyChecks,
    ...fieldPersonalityPsychChecks,
    ...fieldPsychCapstoneChecks,
    ...fieldOrgPsychChecks,
    ...fieldClinicalEpiChecks,
    ...fieldMlBenchmarksChecks,
    ...fieldEcologyGeneticsChecks,
    ...fieldEarthEnvChecks,
    ...fieldChemistryMaterialsChecks,
    ...fieldEngOmicsChecks,
    ...fieldEconometricsChecks,
    ...fieldPharmaIdChecks,
    ...fieldNeuroscienceChecks,
    ...fieldBayesianTrialsChecks,
  ];
  const logicChecks = runIsolated(
    "logic_checks",
    () => runLogicChecks(scanBody),
    [],
  );
  const contextGuardrails = runIsolated(
    "context_guardrails",
    () => scanContextGuardrails(scanBody),
    [],
  );

  const scope: AuditCoverage["scope"] =
    paper.source === "raw"
      ? "pasted_text"
      : /full text/i.test(paper.fullTextSource)
        ? "full_text"
        : /abstract/i.test(paper.fullTextSource)
          ? "abstract_only"
          : "metadata_only";
  const coverage: AuditCoverage = {
    scope,
    tablesParsed: Math.max(clinicalResult.tablesParsed, regTableResult.tablesParsed),
    detectorsRun,
    detectorErrors,
  };

  const retractedCount =
    (paper.isRetracted ? 1 : 0) + paper.retractedReferences.length;

  const existingFindings = paper.source === "raw" ? [] : matchPaperCases(
    unifiedCases(snapshot), paper.doi, paper,
  )
    .map((c) => ({
      review: reviewLine(reviewStanding(c,snapshot)),
      id: c.pbId || c.caseId,
      title: c.title,
      doi: c.doi,
      location: c.location,
      community: c.origin === "community",
      status: c.status,
      canonicalPath: c.canonicalPath,
      question: c.question,
      response: c.response,
    }));

  return {
    paper,
    existingFindings,
    calculationReview,
    numberChecks,
    statChecks,
    grimChecks,
    phraseChecks,
    advancedChecks,
    logicChecks,
    contextGuardrails,
    coverage,
    totalFlags:
      numberChecks.length +
      statChecks.length +
      grimChecks.length +
      phraseChecks.length +
      advancedChecks.length +
      logicChecks.length +
      retractedCount,
    adversarialPrompt: buildAdversarialPrompt(paper),
    scannedCharCount: scanBody.length,
    auditedAt: new Date().toISOString(),
  };
}
