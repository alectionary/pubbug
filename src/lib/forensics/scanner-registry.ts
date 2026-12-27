
import {
  scanAnovaEta,
  scanAnovaOmega,
  scanCarlisleBaseline,
  scanMlMetrics,
  scanRegressionCi,
  scanSymmetricCiMidpoint,
  type AdvancedFinding,
} from "./advanced";
import { scanInlineStats } from "./inline-stats";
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
import { scanFieldMolbioStruct } from "./field-molbio-struct";
import { scanFieldPhysicsAstro } from "./field-physics-astro";
import { scanFieldEeChemeSys } from "./field-ee-cheme-sys";
import { scanFieldBayesianTrials } from "./field-bayesian-trials";
import { scanGenomicsAccessions } from "./genomics-qc";

export interface RegisteredAdvancedScanner {
  readonly id: string;
  readonly scan: (text: string) => AdvancedFinding[];
  readonly cue?: RegExp;
}

export type IsolatedScannerRunner = <T>(
  name: string,
  fn: () => T,
  fallback: T,
) => T;

const ANY_DIGIT_RE = /\d/;

export const TEXT_ADVANCED_SCANNERS: readonly RegisteredAdvancedScanner[] = [
  {
    id: "ml_metrics",
    scan: scanMlMetrics,
    cue: /\b(?:sensitivity|specificity|recall|precision|accuracy|acc|f1(?:-score|\s*score)?|f-measure|tpr|tnr|ppv)\b/i,
  },
  { id: "anova_eta", scan: scanAnovaEta, cue: /(?:η|eta)/i },
  { id: "anova_omega", scan: scanAnovaOmega, cue: /(?:ω|omega)/i },
  {
    id: "regression_ci",
    scan: scanRegressionCi,
    cue: /\b(?:relative\s+risk|odds\s+ratio|hazard\s+ratio|risk\s+ratio|rate\s+ratio|a?or|a?hr|a?rr|irr)\b/i,
  },
  {
    id: "symmetric_ci_midpoint",
    scan: scanSymmetricCiMidpoint,
    cue: /(?:se\b|\bwald\b|\bnormal\b|\bsymmetric\b|\bci\b|\bconfidence\b)/i,
  },
  { id: "inline_stats", scan: scanInlineStats },
  {
    id: "carlisle_rct",
    scan: scanCarlisleBaseline,
    cue: /\bn\s*=/i,
  },
  { id: "sem_fit", scan: scanSemFitIndices },
  { id: "sem_advanced", scan: scanSemAdvanced },
  { id: "closure_feasibility", scan: scanClosureFeasibility },
  { id: "psychometrics", scan: scanPsychometrics },
  { id: "psychometrics_wave2", scan: scanPsychometricsWave2 },
  { id: "psychometrics_wave3", scan: scanPsychometricsWave3 },
  { id: "psychometrics_wave4", scan: scanPsychometricsWave4 },
  { id: "psychometrics_wave5", scan: scanPsychometricsWave5 },
  { id: "psychometrics_wave6", scan: scanPsychometricsWave6 },
  { id: "psychometrics_wave7_revelle", scan: scanPsychometricsWave7Revelle },
  { id: "psychometrics_wave8_preacher", scan: scanPsychometricsWave8Preacher },
  { id: "psychometrics_wave9_reise", scan: scanPsychometricsWave9Reise },
  { id: "psychometrics_wave10_borsboom", scan: scanPsychometricsWave10Borsboom },
  { id: "psychometrics_wave11_thissen", scan: scanPsychometricsWave11Thissen },
  { id: "psychometrics_wave12_enders", scan: scanPsychometricsWave12Enders },
  { id: "psychometrics_wave13_icc", scan: scanPsychometricsWave13Icc },
  { id: "psychometrics_wave14_effects", scan: scanPsychometricsWave14Effects },
  { id: "psychometrics_wave15_mixture", scan: scanPsychometricsWave15Mixture },
  { id: "psychometrics_wave16_corr", scan: scanPsychometricsWave16Corr },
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
  { id: "genomics_accessions", scan: scanGenomicsAccessions },
];

export function runRegisteredAdvancedScanners(
  text: string,
  runIsolated?: IsolatedScannerRunner,
): AdvancedFinding[] {
  if (!text || !ANY_DIGIT_RE.test(text)) return [];
  const findings: AdvancedFinding[] = [];
  for (const scanner of TEXT_ADVANCED_SCANNERS) {
    if (scanner.cue && !scanner.cue.test(text)) continue;
    const hits = runIsolated
      ? runIsolated(scanner.id, () => scanner.scan(text), [])
      : (() => {
          try {
            return scanner.scan(text);
          } catch {
            return [];
          }
        })();
    for (const h of hits) {
      findings.push(h);
    }
  }
  return findings;
}
