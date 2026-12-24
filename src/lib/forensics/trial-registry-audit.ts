// Pure-TypeScript clinical trial registration extractor and FDAAA/TrialsTracker
// reporting-status auditor adapted from bennettoxford/trialstracker @ 143c83a
// (MIT, "Copyright (c) 2016 Anna Powell-Smith."):
//   - Extracts NCT / ISRCTN / EudraCT identifiers from manuscript text and flags
//     malformed or placeholder trial IDs (e.g. NCT00000000).
//   - Evaluates ClinicalTrials.gov API v2 JSON study objects for retrospective
//     registration (>21 days after start), FDAAA overdue unreported results
//     (>12 months after primary completion), and planned-vs-published N mismatch.
//   - All registry findings are strictly rung-1 informational flags requiring
//     primary-record verification (never alleging misconduct).

export interface TrialRegistryDiagnostic {
  readonly id: string;
  readonly checkType:
    | "malformed_trial_id"
    | "retrospective_registration"
    | "overdue_unreported_results"
    | "enrollment_n_discrepancy";
  readonly severity: "HIGH" | "MEDIUM";
  readonly trialId: string;
  readonly title: string;
  readonly explanation: string;
  readonly evidenceRung: "rung-1-documentation-gap";
}

export interface ExtractedTrialIds {
  readonly nctIds: string[];
  readonly isrctnIds: string[];
  readonly eudractIds: string[];
  readonly diagnostics: TrialRegistryDiagnostic[];
}

export interface CtGovV2Study {
  protocolSection?: {
    identificationModule?: {
      nctId?: string;
      briefTitle?: string;
    };
    statusModule?: {
      overallStatus?: string;
      startDateStruct?: { date?: string };
      primaryCompletionDateStruct?: { date?: string };
      studyFirstSubmitDate?: string;
    };
    designModule?: {
      enrollmentInfo?: {
        count?: number;
        type?: string;
      };
    };
  };
  hasResults?: boolean;
}

const PLACEHOLDER_NCT_RE = /^NCT(?:0{8}|12345678|9{8})$/i;

export function extractTrialRegistryIds(text: string): ExtractedTrialIds {
  const nctSet = new Set<string>();
  const isrctnSet = new Set<string>();
  const eudractSet = new Set<string>();
  const diagnostics: TrialRegistryDiagnostic[] = [];
  const seenBad = new Set<string>();

  for (const m of text.matchAll(/\b(NCT\s*[0-9Xx]{5,12})\b/g)) {
    const raw = (m[1] ?? "").replace(/\s+/g, "").toUpperCase();
    if (/^NCT\d{8}$/.test(raw)) {
      if (PLACEHOLDER_NCT_RE.test(raw)) {
        if (!seenBad.has(raw)) {
          seenBad.add(raw);
          diagnostics.push({
            id: `trial-placeholder-${raw}`,
            checkType: "malformed_trial_id",
            severity: "HIGH",
            trialId: raw,
            title: `Placeholder ClinicalTrials.gov identifier (${raw})`,
            explanation: `Identifier "${raw}" matches a placeholder sequence rather than a valid ClinicalTrials.gov NCT registration.`,
            evidenceRung: "rung-1-documentation-gap",
          });
        }
      } else {
        nctSet.add(raw);
      }
    } else if (!seenBad.has(raw)) {
      seenBad.add(raw);
      diagnostics.push({
        id: `trial-malformed-${raw}`,
        checkType: "malformed_trial_id",
        severity: "MEDIUM",
        trialId: raw,
        title: `Malformed ClinicalTrials.gov NCT identifier (${raw})`,
        explanation: `ClinicalTrials.gov identifiers require exactly 8 digits ("NCT" + 8 digits); found "${raw}".`,
        evidenceRung: "rung-1-documentation-gap",
      });
    }
  }

  for (const m of text.matchAll(/\b(ISRCTN\d{8})\b/gi)) {
    if (m[1]) isrctnSet.add(m[1].toUpperCase());
  }

  for (const m of text.matchAll(/\b(\d{4}-\d{6}-\d{2})\b/g)) {
    const idx = m.index ?? 0;
    const ctx = text.slice(Math.max(0, idx - 30), idx + 25);
    if (/eudract/i.test(ctx) && m[1]) {
      eudractSet.add(m[1]);
    }
  }

  return {
    nctIds: [...nctSet],
    isrctnIds: [...isrctnSet],
    eudractIds: [...eudractSet],
    diagnostics,
  };
}

function parseIsoDateMs(raw: string | undefined): number | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  const norm = /^\d{4}-\d{2}$/.test(trimmed)
    ? `${trimmed}-01`
    : /^\d{4}-\d{2}-\d{2}$/.test(trimmed)
      ? trimmed
      : null;
  if (!norm) return null;
  const ms = Date.parse(`${norm}T00:00:00Z`);
  return Number.isFinite(ms) ? ms : null;
}

const DAY_MS = 86_400_000;

export function auditTrialRegistryRecord(
  study: CtGovV2Study,
  options?: {
    referenceDateIso?: string;
    reportedSampleSize?: number;
  },
): TrialRegistryDiagnostic[] {
  const diagnostics: TrialRegistryDiagnostic[] = [];
  const nctId = study.protocolSection?.identificationModule?.nctId ?? "NCT-UNKNOWN";
  const status = study.protocolSection?.statusModule;
  const startMs = parseIsoDateMs(status?.startDateStruct?.date);
  const submitMs = parseIsoDateMs(status?.studyFirstSubmitDate);
  const compMs = parseIsoDateMs(status?.primaryCompletionDateStruct?.date);
  const refMs =
    parseIsoDateMs(options?.referenceDateIso) ?? Date.now();

  // 1. Retrospective registration (>21 days after start per FDAAA 801 / ICMJE)
  if (startMs !== null && submitMs !== null) {
    const lagDays = Math.round((submitMs - startMs) / DAY_MS);
    if (lagDays > 21) {
      diagnostics.push({
        id: `trial-retro-${nctId}`,
        checkType: "retrospective_registration",
        severity: lagDays > 180 ? "HIGH" : "MEDIUM",
        trialId: nctId,
        title: `Retrospective trial registration (${nctId}: submitted ${lagDays} days after start)`,
        explanation: `Registry record ${nctId} lists start date ${status?.startDateStruct?.date} and first submission date ${status?.studyFirstSubmitDate} (${lagDays} days later, exceeding the 21-day prospective registration window). Verify whether the trial was prospectively registered in another registry.`,
        evidenceRung: "rung-1-documentation-gap",
      });
    }
  }

  // 2. Overdue unreported results (>12 months past primary completion on COMPLETED trial)
  const overall = (status?.overallStatus ?? "").toUpperCase();
  if (
    overall === "COMPLETED" &&
    study.hasResults === false &&
    compMs !== null
  ) {
    const overdueDays = Math.round((refMs - compMs) / DAY_MS) - 365;
    if (overdueDays > 30) {
      diagnostics.push({
        id: `trial-unreported-${nctId}`,
        checkType: "overdue_unreported_results",
        severity: "MEDIUM",
        trialId: nctId,
        title: `Completed trial without posted ClinicalTrials.gov results (${nctId}, ${overdueDays} days past 12-month window)`,
        explanation: `Per TrialsTracker/FDAAA 12-month reporting benchmarks, completed study ${nctId} (primary completion ${status?.primaryCompletionDateStruct?.date}) has hasResults=false as of ${options?.referenceDateIso ?? new Date(refMs).toISOString().slice(0, 10)}. Check for lawful extensions or results published in peer-reviewed journals.`,
        evidenceRung: "rung-1-documentation-gap",
      });
    }
  }

  // 3. Registered ACTUAL enrollment vs manuscript reported N discrepancy (>20%)
  const enroll = study.protocolSection?.designModule?.enrollmentInfo;
  if (
    options?.reportedSampleSize !== undefined &&
    Number.isFinite(options.reportedSampleSize) &&
    options.reportedSampleSize > 0 &&
    enroll &&
    typeof enroll.count === "number" &&
    enroll.count > 0 &&
    (enroll.type ?? "").toUpperCase() === "ACTUAL"
  ) {
    const diffRatio =
      Math.abs(options.reportedSampleSize - enroll.count) /
      Math.max(options.reportedSampleSize, enroll.count);
    if (diffRatio > 0.2 && Math.abs(options.reportedSampleSize - enroll.count) >= 10) {
      diagnostics.push({
        id: `trial-enroll-${nctId}`,
        checkType: "enrollment_n_discrepancy",
        severity: "MEDIUM",
        trialId: nctId,
        title: `Manuscript N (${options.reportedSampleSize}) differs from registered ACTUAL enrollment (${enroll.count}) for ${nctId}`,
        explanation: `Registry record ${nctId} reports ACTUAL enrollment of ${enroll.count} while the manuscript passage cites N = ${options.reportedSampleSize} (${(diffRatio * 100).toFixed(1)}% difference). Check whether the manuscript reports a subgroup, per-protocol subset, or interim analysis.`,
        evidenceRung: "rung-1-documentation-gap",
      });
    }
  }

  return diagnostics;
}
