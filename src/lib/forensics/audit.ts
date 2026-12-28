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
  scanContextGuardrails,
  type AdvancedFinding,
  type ContextGuardrail,
} from "./advanced";
import { scanClinicalAndMatrixTables } from "./clinical-tables";
import { scanRegressionTables } from "./stat-table";
import { runRegisteredAdvancedScanners } from "./scanner-registry";
import { buildCrossDomainGuardrails } from "./science-map";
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
  options?: { skipLogicChecks?: boolean },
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
  const registeredAdvancedChecks = runRegisteredAdvancedScanners(
    scanBody,
    runIsolated,
  );
  const statCheckChi2Keys = statChecks
    .filter((s) => s.testType === "chi2" && Number.isFinite(s.df1) && Number.isFinite(s.statistic))
    .map((s) => ({ df: s.df1, stat: s.statistic }));
  const dedupedRegisteredAdvanced = registeredAdvancedChecks.filter((finding) => {
    if (finding.detector !== "psych_little_mcar_replay" || statCheckChi2Keys.length === 0) {
      return true;
    }
    const m = /χ²\((\d+(?:\.\d+)?)\)\s*=\s*(\d+(?:\.\d+)?)/.exec(finding.reported);
    if (!m?.[1] || !m[2]) return true;
    const df = Number(m[1]);
    const stat = Number(m[2]);
    const alreadyInStatcheck = statCheckChi2Keys.some(
      (sc) => Math.abs(sc.df - df) < 1e-6 && Math.abs(sc.stat - stat) < 1e-3,
    );
    return !alreadyInStatcheck;
  });
  const advancedChecks = [
    ...dedupedRegisteredAdvanced,
    ...clinicalResult.findings,
    ...regTableResult.findings,
  ];
  const logicChecks = options?.skipLogicChecks
    ? []
    : runIsolated("logic_checks", () => runLogicChecks(scanBody), []);
  const contextGuardrails = [
    ...runIsolated("context_guardrails", () => scanContextGuardrails(scanBody), []),
    ...runIsolated("cross_domain_guardrails", () => buildCrossDomainGuardrails(scanBody, advancedChecks), []),
  ];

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
