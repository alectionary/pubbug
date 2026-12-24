/**
 * Pure-TypeScript clinical evidence-synthesis, trial-reporting compliance, and retraction-citation engine.
 *
 * Ports deterministic verification logic from six verified MIT-licensed peer projects:
 * - 871922384/medical-systematic-review-prisma-cli (commit faf178c; MIT, "Copyright (c) 2026 JiYan Research"):
 *   PRISMA 2020 flow-diagram arithmetic conservation identities and Cochrane RoB 2 CSV ingestion.
 * - mcguinlu/robvis (commit 0c59cf1; MIT + file LICENSE, "COPYRIGHT HOLDER: Luke A McGuinness (YEAR: 2019)"):
 *   Cochrane RoB 2, ROBINS-I, and QUADAS-2 structured risk-of-bias domain schemas and monotonicity rules.
 * - Aperivue/medsci-skills (commit 433c4b6; first-party MIT, "Copyright (c) 2026 Aperivue"):
 *   clinical reporting-guideline audit workflows (no third-party CC BY-NC / CC BY-SA checklists bundled).
 * - ebmdatalab/clinicaltrials-act-tracker (commit 0cde3cf; MIT, "Copyright 2022 Bennett Institute for Applied Data Science,
 *   Nuffield Department of Primary Care Health Sciences, University of Oxford") and
 *   bennettoxford/trialstracker (commit 143c83a; MIT, "Copyright (c) 2016 Anna Powell-Smith."):
 *   FDAAA 2017 Applicable Clinical Trial (ACT/pACT) eligibility, 12-month / 3-year statutory due dates,
 *   30-day grace-period finable days late, and impossible pre-completion reporting checks.
 * - ebmdatalab/retractobot (commit 7da1f5b; MIT, "Copyright (c) University of Oxford"):
 *   post-retraction vs. pre-retraction citation timing and unacknowledged-retraction screening.
 */

export type ClinicalSynthesisSeverity = "error" | "warning" | "info";
export type ClinicalSynthesisPeerSource =
  | "prisma-cli"
  | "robvis"
  | "clinicaltrials-act-tracker"
  | "retractobot";

export interface ClinicalSynthesisDiagnostic {
  source: ClinicalSynthesisPeerSource;
  severity: ClinicalSynthesisSeverity;
  checkType: string;
  target: string;
  message: string;
  details?: Record<string, string | number | boolean>;
}

// ============================================================================
// 1. PRISMA 2020 Flow-Diagram Arithmetic Conservation Auditor
//    Credit: 871922384/medical-systematic-review-prisma-cli@faf178c (MIT)
// ============================================================================

export interface Prisma2020FlowInput {
  identified: number;
  databases?: number;
  registers?: number;
  duplicates: number;
  automationIneligible?: number;
  otherRemovedBeforeScreening?: number;
  screened: number;
  excludedTitleAbstract: number;
  sought: number;
  notRetrieved: number;
  assessed: number;
  excludedFullTextReasons?: Array<{ reason: string; count: number }>;
  reportedExcludedFullTextTotal?: number;
  included: number;
}

export interface PrismaIdentityCheck {
  stage: string;
  formula: string;
  expected: number;
  reported: number;
  delta: number;
  holds: boolean;
}

export interface Prisma2020AuditReport {
  valid: boolean;
  identities: PrismaIdentityCheck[];
  diagnostics: ClinicalSynthesisDiagnostic[];
}

export function auditPrisma2020Flow(input: Prisma2020FlowInput): Prisma2020AuditReport {
  const diagnostics: ClinicalSynthesisDiagnostic[] = [];
  const identities: PrismaIdentityCheck[] = [];

  const nonNegFields: Array<[string, number | undefined]> = [
    ["identified", input.identified],
    ["databases", input.databases],
    ["registers", input.registers],
    ["duplicates", input.duplicates],
    ["automationIneligible", input.automationIneligible],
    ["otherRemovedBeforeScreening", input.otherRemovedBeforeScreening],
    ["screened", input.screened],
    ["excludedTitleAbstract", input.excludedTitleAbstract],
    ["sought", input.sought],
    ["notRetrieved", input.notRetrieved],
    ["assessed", input.assessed],
    ["reportedExcludedFullTextTotal", input.reportedExcludedFullTextTotal],
    ["included", input.included],
  ];

  for (const [name, val] of nonNegFields) {
    if (val !== undefined && (!Number.isInteger(val) || val < 0)) {
      diagnostics.push({
        source: "prisma-cli",
        severity: "error",
        checkType: "prisma_negative_or_noninteger_count",
        target: name,
        message: `PRISMA flow count '${name}' must be a non-negative integer, got ${val}`,
      });
    }
  }

  for (const item of input.excludedFullTextReasons ?? []) {
    if (!Number.isInteger(item.count) || item.count < 0) {
      diagnostics.push({
        source: "prisma-cli",
        severity: "error",
        checkType: "prisma_negative_or_noninteger_count",
        target: item.reason,
        message: `PRISMA full-text exclusion reason '${item.reason}' count must be a non-negative integer, got ${item.count}`,
      });
    }
  }

  if (input.databases !== undefined && input.registers !== undefined) {
    const sum = input.databases + input.registers;
    const holds = sum === input.identified;
    identities.push({
      stage: "identification_sources",
      formula: "databases + registers = identified",
      expected: sum,
      reported: input.identified,
      delta: input.identified - sum,
      holds,
    });
    if (!holds) {
      diagnostics.push({
        source: "prisma-cli",
        severity: "error",
        checkType: "prisma_conservation_violation",
        target: "identification_sources",
        message: `PRISMA identification sources mismatch: databases (${input.databases}) + registers (${input.registers}) = ${sum} != identified (${input.identified})`,
        details: { expected: sum, reported: input.identified, delta: input.identified - sum },
      });
    }
  }

  const removedBefore =
    input.duplicates +
    (input.automationIneligible ?? 0) +
    (input.otherRemovedBeforeScreening ?? 0);

  const reasons = input.excludedFullTextReasons ?? [];
  const reasonsSum = reasons.reduce((acc, r) => acc + r.count, 0);
  const excludedFtTotal =
    reasons.length > 0 ? reasonsSum : (input.reportedExcludedFullTextTotal ?? 0);

  if (
    reasons.length > 0 &&
    input.reportedExcludedFullTextTotal !== undefined &&
    reasonsSum !== input.reportedExcludedFullTextTotal
  ) {
    diagnostics.push({
      source: "prisma-cli",
      severity: "error",
      checkType: "prisma_exclusion_reasons_sum_mismatch",
      target: "excluded_full_text",
      message: `PRISMA full-text exclusion reasons sum to ${reasonsSum}, which disagrees with reported full-text excluded total (${input.reportedExcludedFullTextTotal})`,
      details: { reasonsSum, reportedTotal: input.reportedExcludedFullTextTotal },
    });
  }

  const coreChecks: Array<[string, string, number, number]> = [
    ["identification", "identified - removed_before_screening = screened", input.identified - removedBefore, input.screened],
    ["title_abstract_screening", "screened - excluded_ta = sought", input.screened - input.excludedTitleAbstract, input.sought],
    ["retrieval", "sought - not_retrieved = assessed", input.sought - input.notRetrieved, input.assessed],
    ["full_text_assessment", "assessed - excluded_ft = included", input.assessed - excludedFtTotal, input.included],
  ];

  for (const [stage, formula, expected, reported] of coreChecks) {
    const holds = expected === reported;
    identities.push({
      stage,
      formula,
      expected,
      reported,
      delta: reported - expected,
      holds,
    });
    if (!holds) {
      diagnostics.push({
        source: "prisma-cli",
        severity: "error",
        checkType: "prisma_conservation_violation",
        target: stage,
        message: `PRISMA 2020 conservation failure at ${stage}: ${formula} gives ${expected}, but reported ${reported} (delta=${reported - expected})`,
        details: { expected, reported, delta: reported - expected },
      });
    }
  }

  return {
    valid: diagnostics.length === 0,
    identities,
    diagnostics,
  };
}

// ============================================================================
// 2. Cochrane RoB 2 / ROBINS-I / QUADAS-2 Consistency Validator
//    Credit: mcguinlu/robvis@0c59cf1 (MIT) & prisma-cli@faf178c (MIT)
// ============================================================================

export type Rob2Level = "Low" | "Some concerns" | "High";
export type RobinsILevel = "Low" | "Moderate" | "Serious" | "Critical" | "No information";
export type Quadas2Level = "Low" | "Unclear" | "High";

export interface Rob2StudyRecord {
  study: string;
  d1: Rob2Level;
  d2: Rob2Level;
  d3: Rob2Level;
  d4: Rob2Level;
  d5: Rob2Level;
  overall: Rob2Level;
}

export interface Rob2AuditReport {
  studyCount: number;
  inconsistentStudyCount: number;
  domainCounts: Record<"D1" | "D2" | "D3" | "D4" | "D5" | "Overall", Record<Rob2Level, number>>;
  diagnostics: ClinicalSynthesisDiagnostic[];
}

const ROB2_LEVEL_MAP: Record<string, Rob2Level> = {
  low: "Low",
  someconcerns: "Some concerns",
  someconcern: "Some concerns",
  concerns: "Some concerns",
  high: "High",
};

function normalizeKey(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]/g, "");
}

export function parseRob2Csv(csvText: string): {
  studies: Rob2StudyRecord[];
  parseErrors: ClinicalSynthesisDiagnostic[];
} {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  const parseErrors: ClinicalSynthesisDiagnostic[] = [];
  if (lines.length < 2) {
    parseErrors.push({
      source: "robvis",
      severity: "error",
      checkType: "rob2_parse_error",
      target: "csv",
      message: "RoB 2 CSV requires a header row and at least one study row",
    });
    return { studies: [], parseErrors };
  }

  const headers = (lines[0] ?? "").split(",").map((h) => h.trim().replace(/^"|"$/g, ""));
  const colIndex: Record<string, number> = {};
  for (let i = 0; i < headers.length; i += 1) {
    const k = normalizeKey(headers[i] ?? "");
    if (k === "study" || k === "studies" || k === "studyid" || k === "record") colIndex.study = i;
    else if (k === "d1") colIndex.d1 = i;
    else if (k === "d2") colIndex.d2 = i;
    else if (k === "d3") colIndex.d3 = i;
    else if (k === "d4") colIndex.d4 = i;
    else if (k === "d5") colIndex.d5 = i;
    else if (k === "overall" || k === "overallrisk" || k === "overallriskofbias") colIndex.overall = i;
  }

  const requiredCols = ["study", "d1", "d2", "d3", "d4", "d5", "overall"] as const;
  const missingCols = requiredCols.filter((c) => colIndex[c] === undefined);
  if (missingCols.length > 0) {
    parseErrors.push({
      source: "robvis",
      severity: "error",
      checkType: "rob2_missing_columns",
      target: "csv",
      message: `RoB 2 CSV missing required column(s): ${missingCols.join(", ")}`,
    });
    return { studies: [], parseErrors };
  }

  const studies: Rob2StudyRecord[] = [];
  for (let r = 1; r < lines.length; r += 1) {
    const cols = (lines[r] ?? "").split(",").map((c) => c.trim().replace(/^"|"$/g, ""));
    const study = cols[colIndex.study ?? 0] ?? "";
    if (!study) continue;
    const parseLevel = (colName: "d1" | "d2" | "d3" | "d4" | "d5" | "overall"): Rob2Level | null => {
      const raw = cols[colIndex[colName] ?? 0] ?? "";
      const mapped = ROB2_LEVEL_MAP[normalizeKey(raw)];
      if (!mapped) {
        parseErrors.push({
          source: "robvis",
          severity: "error",
          checkType: "rob2_invalid_level",
          target: `${study}:${colName.toUpperCase()}`,
          message: `Invalid RoB 2 judgement '${raw}' for ${study} ${colName.toUpperCase()} (expected Low, Some concerns, or High)`,
        });
        return null;
      }
      return mapped;
    };
    const d1 = parseLevel("d1");
    const d2 = parseLevel("d2");
    const d3 = parseLevel("d3");
    const d4 = parseLevel("d4");
    const d5 = parseLevel("d5");
    const overall = parseLevel("overall");
    if (d1 && d2 && d3 && d4 && d5 && overall) {
      studies.push({ study, d1, d2, d3, d4, d5, overall });
    }
  }
  return { studies, parseErrors };
}

function emptyRob2Counts(): Record<Rob2Level, number> {
  return {
    Low: 0,
    "Some concerns": 0,
    High: 0,
  };
}

export function auditRob2Table(studies: Rob2StudyRecord[]): Rob2AuditReport {
  const domainCounts = {
    D1: emptyRob2Counts(),
    D2: emptyRob2Counts(),
    D3: emptyRob2Counts(),
    D4: emptyRob2Counts(),
    D5: emptyRob2Counts(),
    Overall: emptyRob2Counts(),
  };

  const diagnostics: ClinicalSynthesisDiagnostic[] = [];
  let inconsistentStudyCount = 0;

  for (const s of studies) {
    domainCounts.D1[s.d1] += 1;
    domainCounts.D2[s.d2] += 1;
    domainCounts.D3[s.d3] += 1;
    domainCounts.D4[s.d4] += 1;
    domainCounts.D5[s.d5] += 1;
    domainCounts.Overall[s.overall] += 1;

    const domains: Rob2Level[] = [s.d1, s.d2, s.d3, s.d4, s.d5];
    const highCount = domains.filter((d) => d === "High").length;
    const concernsCount = domains.filter((d) => d === "Some concerns").length;

    // Cochrane RoB 2 mandatory overall-judgment logic (Sterne et al. 2019 BMJ):
    // 1. Any High domain => Overall MUST be High.
    // 2. No High, >= 1 Some concerns => Overall CANNOT be Low (must be Some concerns or High).
    // 3. All 5 domains Low => Overall MUST be Low.
    if (highCount > 0 && s.overall !== "High") {
      inconsistentStudyCount += 1;
      diagnostics.push({
        source: "robvis",
        severity: "error",
        checkType: "rob2_overall_understated_high",
        target: s.study,
        message: `Study '${s.study}' has ${highCount} High-risk domain(s) but reports Overall = '${s.overall}' (Cochrane RoB 2 requires Overall = 'High')`,
        details: { highCount, reportedOverall: s.overall },
      });
    } else if (highCount === 0 && concernsCount > 0 && s.overall === "Low") {
      inconsistentStudyCount += 1;
      diagnostics.push({
        source: "robvis",
        severity: "error",
        checkType: "rob2_overall_understated_concerns",
        target: s.study,
        message: `Study '${s.study}' has ${concernsCount} 'Some concerns' domain(s) but reports Overall = 'Low' (Cochrane RoB 2 requires at least 'Some concerns')`,
        details: { concernsCount, reportedOverall: s.overall },
      });
    } else if (highCount === 0 && concernsCount === 0 && s.overall !== "Low") {
      inconsistentStudyCount += 1;
      diagnostics.push({
        source: "robvis",
        severity: "warning",
        checkType: "rob2_overall_overstated",
        target: s.study,
        message: `Study '${s.study}' is rated 'Low' in all 5 domains D1-D5 but reports Overall = '${s.overall}'`,
        details: { reportedOverall: s.overall },
      });
    }
  }

  return {
    studyCount: studies.length,
    inconsistentStudyCount,
    domainCounts,
    diagnostics,
  };
}

export interface RobinsIStudyRecord {
  study: string;
  domains: RobinsILevel[];
  overall: RobinsILevel;
}

const ROBINS_RANK: Record<RobinsILevel, number> = {
  Low: 1,
  Moderate: 2,
  Serious: 3,
  Critical: 4,
  "No information": 0,
};

export function auditRobinsITable(studies: RobinsIStudyRecord[]): ClinicalSynthesisDiagnostic[] {
  const diagnostics: ClinicalSynthesisDiagnostic[] = [];
  for (const s of studies) {
    const maxDomainRank = Math.max(0, ...s.domains.map((d) => ROBINS_RANK[d]));
    const overallRank = ROBINS_RANK[s.overall];
    if (maxDomainRank > 0 && overallRank > 0 && overallRank < maxDomainRank) {
      diagnostics.push({
        source: "robvis",
        severity: "error",
        checkType: "robins_i_overall_understated",
        target: s.study,
        message: `ROBINS-I study '${s.study}' has overall judgement '${s.overall}' less severe than its worst domain judgement`,
      });
    }
  }
  return diagnostics;
}

// ============================================================================
// 3. FDAAA 2017 Applicable Clinical Trial (ACT/pACT) Compliance Auditor
//    Credit: ebmdatalab/clinicaltrials-act-tracker@0cde3cf & bennettoxford/trialstracker@143c83a (MIT)
// ============================================================================

export type TrialComplianceStatus =
  | "not_applicable"
  | "ongoing"
  | "not_yet_due"
  | "reported_on_time"
  | "reported_late"
  | "reported_before_completion"
  | "overdue_unreported";

export interface ClinicalTrialRecordInput {
  nctId: string;
  studyType?: string;
  overallStatus?: string;
  phases?: string[];
  isFdaRegulatedDrug?: boolean;
  isFdaRegulatedDevice?: boolean;
  hasUsLocation?: boolean;
  hasCertificationOfDelay?: boolean;
  startDate?: string;
  primaryCompletionDate?: string;
  completionDate?: string;
  resultsFirstSubmitDate?: string;
  hasResults?: boolean;
}

export interface TrialComplianceAuditResult {
  nctId: string;
  isApplicableClinicalTrial: boolean;
  isProbableAct: boolean;
  effectiveCompletionDate: string | null;
  dueDate: string | null;
  status: TrialComplianceStatus;
  daysLate: number | null;
  finableDaysLate: number | null;
  diagnostics: ClinicalSynthesisDiagnostic[];
}

const FDAAA_FINAL_RULE_DATE = "2017-01-18";
const FDAAA_FINES_GRACE_DAYS = 30;
const MS_PER_DAY = 86_400_000;

function parseIsoDateUtc(raw?: string): Date | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const d = new Date(`${trimmed}T00:00:00Z`);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  // ClinicalTrials.gov sometimes reports YYYY-MM; conservatively use end of month per FDAAA tracker.
  if (/^\d{4}-\d{2}$/.test(trimmed)) {
    const [yStr, mStr] = trimmed.split("-");
    const y = Number(yStr);
    const m = Number(mStr);
    if (Number.isInteger(y) && Number.isInteger(m) && m >= 1 && m <= 12) {
      return new Date(Date.UTC(y, m, 0));
    }
  }
  return null;
}

function formatIsoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function addDaysUtc(d: Date, days: number): Date {
  return new Date(d.getTime() + days * MS_PER_DAY);
}

function addYearsUtc(d: Date, years: number): Date {
  return new Date(Date.UTC(d.getUTCFullYear() + years, d.getUTCMonth(), d.getUTCDate()));
}

function diffDaysUtc(later: Date, earlier: Date): number {
  return Math.round((later.getTime() - earlier.getTime()) / MS_PER_DAY);
}

export function auditClinicalTrialCompliance(
  trial: ClinicalTrialRecordInput,
  asOfDate = "2026-12-24",
): TrialComplianceAuditResult {
  const diagnostics: ClinicalSynthesisDiagnostic[] = [];
  const asOf = parseIsoDateUtc(asOfDate) ?? new Date();
  const fdaaaStart = parseIsoDateUtc(FDAAA_FINAL_RULE_DATE) ?? new Date("2017-01-18T00:00:00Z");

  const studyType = (trial.studyType ?? "").toUpperCase();
  const overallStatus = (trial.overallStatus ?? "").toUpperCase();
  const phases = (trial.phases ?? []).map((p) => p.toUpperCase());
  const isOnlyPhase1 =
    phases.length > 0 &&
    phases.every((p) => p === "PHASE1" || p === "EARLY_PHASE1" || p === "PHASE 1");

  const completionRaw = trial.primaryCompletionDate ?? trial.completionDate;
  const completionDate = parseIsoDateUtc(completionRaw);
  const reportedDate = parseIsoDateUtc(trial.resultsFirstSubmitDate);
  const hasResults = Boolean(trial.hasResults || reportedDate !== null);

  const isInterventional = studyType === "INTERVENTIONAL";
  const isWithdrawn = overallStatus === "WITHDRAWN";
  const isFdaProduct = Boolean(trial.isFdaRegulatedDrug || trial.isFdaRegulatedDevice);
  const meetsPostRuleDate = completionDate !== null && completionDate.getTime() >= fdaaaStart.getTime();

  // ACT under 42 CFR 11.22(b) / FDAAA Final Rule vs. probable ACT (pACT) when FDA-regulated flag omitted
  const isApplicableClinicalTrial =
    isInterventional &&
    !isWithdrawn &&
    !isOnlyPhase1 &&
    isFdaProduct &&
    meetsPostRuleDate &&
    trial.hasUsLocation !== false;

  const isProbableAct =
    !isApplicableClinicalTrial &&
    isInterventional &&
    !isWithdrawn &&
    !isOnlyPhase1 &&
    Boolean(trial.hasUsLocation) &&
    trial.isFdaRegulatedDrug === undefined &&
    trial.isFdaRegulatedDevice === undefined &&
    meetsPostRuleDate;

  if (!isApplicableClinicalTrial && !isProbableAct) {
    return {
      nctId: trial.nctId,
      isApplicableClinicalTrial: false,
      isProbableAct: false,
      effectiveCompletionDate: completionDate ? formatIsoDate(completionDate) : null,
      dueDate: null,
      status: "not_applicable",
      daysLate: null,
      finableDaysLate: null,
      diagnostics,
    };
  }

  if (!completionDate) {
    diagnostics.push({
      source: "clinicaltrials-act-tracker",
      severity: "warning",
      checkType: "fdaaa_missing_completion_date",
      target: trial.nctId,
      message: `Trial ${trial.nctId} lacks a parseable primary completion date`,
    });
    return {
      nctId: trial.nctId,
      isApplicableClinicalTrial,
      isProbableAct,
      effectiveCompletionDate: null,
      dueDate: null,
      status: "ongoing",
      daysLate: null,
      finableDaysLate: null,
      diagnostics,
    };
  }

  const dueDate = trial.hasCertificationOfDelay
    ? addYearsUtc(completionDate, 3)
    : addDaysUtc(completionDate, 365);

  if (reportedDate && reportedDate.getTime() < completionDate.getTime()) {
    diagnostics.push({
      source: "clinicaltrials-act-tracker",
      severity: "warning",
      checkType: "fdaaa_results_before_completion",
      target: trial.nctId,
      message: `Trial ${trial.nctId} reports resultsFirstSubmitDate (${formatIsoDate(reportedDate)}) earlier than primary completion date (${formatIsoDate(completionDate)})`,
    });
    return {
      nctId: trial.nctId,
      isApplicableClinicalTrial,
      isProbableAct,
      effectiveCompletionDate: formatIsoDate(completionDate),
      dueDate: formatIsoDate(dueDate),
      status: "reported_before_completion",
      daysLate: 0,
      finableDaysLate: null,
      diagnostics,
    };
  }

  if (hasResults) {
    const effectiveReport = reportedDate ?? asOf;
    const rawDaysLate = Math.max(0, diffDaysUtc(effectiveReport, dueDate));
    if (rawDaysLate > 0) {
      const finable = Math.max(0, rawDaysLate - FDAAA_FINES_GRACE_DAYS);
      diagnostics.push({
        source: "clinicaltrials-act-tracker",
        severity: "warning",
        checkType: "fdaaa_reported_late",
        target: trial.nctId,
        message: `Trial ${trial.nctId} reported results ${rawDaysLate} day(s) after FDAAA statutory due date ${formatIsoDate(dueDate)}`,
        details: { daysLate: rawDaysLate, finableDaysLate: finable },
      });
      return {
        nctId: trial.nctId,
        isApplicableClinicalTrial,
        isProbableAct,
        effectiveCompletionDate: formatIsoDate(completionDate),
        dueDate: formatIsoDate(dueDate),
        status: "reported_late",
        daysLate: rawDaysLate,
        finableDaysLate: finable > 0 ? finable : null,
        diagnostics,
      };
    }
    return {
      nctId: trial.nctId,
      isApplicableClinicalTrial,
      isProbableAct,
      effectiveCompletionDate: formatIsoDate(completionDate),
      dueDate: formatIsoDate(dueDate),
      status: "reported_on_time",
      daysLate: 0,
      finableDaysLate: null,
      diagnostics,
    };
  }

  if (completionDate.getTime() > asOf.getTime()) {
    return {
      nctId: trial.nctId,
      isApplicableClinicalTrial,
      isProbableAct,
      effectiveCompletionDate: formatIsoDate(completionDate),
      dueDate: formatIsoDate(dueDate),
      status: "ongoing",
      daysLate: null,
      finableDaysLate: null,
      diagnostics,
    };
  }

  if (asOf.getTime() <= dueDate.getTime()) {
    return {
      nctId: trial.nctId,
      isApplicableClinicalTrial,
      isProbableAct,
      effectiveCompletionDate: formatIsoDate(completionDate),
      dueDate: formatIsoDate(dueDate),
      status: "not_yet_due",
      daysLate: 0,
      finableDaysLate: null,
      diagnostics,
    };
  }

  const overdueDays = diffDaysUtc(asOf, dueDate);
  const finable = Math.max(0, overdueDays - FDAAA_FINES_GRACE_DAYS);
  diagnostics.push({
    source: "clinicaltrials-act-tracker",
    severity: finable > 0 ? "error" : "warning",
    checkType: "fdaaa_overdue_unreported_results",
    target: trial.nctId,
    message: `FDAAA ${isApplicableClinicalTrial ? "ACT" : "pACT"} trial ${trial.nctId} has no posted results ${overdueDays} day(s) past statutory due date ${formatIsoDate(dueDate)} (${finable} finable days past 30-day grace period)`,
    details: { daysLate: overdueDays, finableDaysLate: finable },
  });

  return {
    nctId: trial.nctId,
    isApplicableClinicalTrial,
    isProbableAct,
    effectiveCompletionDate: formatIsoDate(completionDate),
    dueDate: formatIsoDate(dueDate),
    status: "overdue_unreported",
    daysLate: overdueDays,
    finableDaysLate: finable > 0 ? finable : null,
    diagnostics,
  };
}

// ============================================================================
// 4. RetractoBot: Post-Retraction Citation Timing & Acknowledgment Auditor
//    Credit: ebmdatalab/retractobot@7da1f5b (MIT, University of Oxford)
// ============================================================================

export interface CitedRetractedPaper {
  citedId: string;
  retractionDate: string;
  citingContext?: string;
}

export interface RetractedCitationAuditReport {
  totalRetractedCitations: number;
  postRetractionUnacknowledged: number;
  postRetractionAcknowledged: number;
  preRetractionCitations: number;
  diagnostics: ClinicalSynthesisDiagnostic[];
}

const RETRACTION_ACK_RE =
  /\b(retract(?:ed|ion)|withdrawn|expression\s+of\s+concern|corrigendum|erratum|fraud(?:ulent)?|fabricat(?:ed|ion))\b/i;

export function auditRetractedCitations(
  citingPaperPubDate: string,
  retractedCitations: CitedRetractedPaper[],
): RetractedCitationAuditReport {
  const pubDate = parseIsoDateUtc(citingPaperPubDate);
  const diagnostics: ClinicalSynthesisDiagnostic[] = [];
  let postRetractionUnacknowledged = 0;
  let postRetractionAcknowledged = 0;
  let preRetractionCitations = 0;

  for (const item of retractedCitations) {
    const retDate = parseIsoDateUtc(item.retractionDate);
    if (!pubDate || !retDate) continue;
    const lagDays = diffDaysUtc(pubDate, retDate);
    const acknowledged = Boolean(item.citingContext && RETRACTION_ACK_RE.test(item.citingContext));

    if (lagDays > 0) {
      if (acknowledged) {
        postRetractionAcknowledged += 1;
      } else {
        postRetractionUnacknowledged += 1;
        diagnostics.push({
          source: "retractobot",
          severity: "error",
          checkType: "retractobot_unacknowledged_post_retraction_citation",
          target: item.citedId,
          message: `Cited retracted work '${item.citedId}' ${lagDays} day(s) after retraction notice (${item.retractionDate}) without acknowledging retraction in citing context`,
          details: { lagDays, retractionDate: item.retractionDate },
        });
      }
    } else {
      preRetractionCitations += 1;
      diagnostics.push({
        source: "retractobot",
        severity: "info",
        checkType: "retractobot_cited_prior_to_retraction",
        target: item.citedId,
        message: `Cited work '${item.citedId}' was retracted ${Math.abs(lagDays)} day(s) after this paper's publication (${item.retractionDate})`,
        details: { daysAfterPub: Math.abs(lagDays) },
      });
    }
  }

  return {
    totalRetractedCitations: retractedCitations.length,
    postRetractionUnacknowledged,
    postRetractionAcknowledged,
    preRetractionCitations,
    diagnostics,
  };
}
