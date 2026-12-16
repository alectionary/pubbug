import { byDoi } from "../registry";
import { scanNumbers } from "./numbers";
import { task } from "../task";
import { resolvePaperInput, type ResolvedPaper } from "./paper-fetch";
import { runStatCheck, type StatCheckFinding } from "./statcheck";
import { runGrimScan, type GrimFinding } from "./grim";
import { runPhraseScan, type PhraseFinding } from "./phrases";
import {
  scanMlMetrics,
  scanAnovaEta,
  scanRegressionCi,
  scanCarlisleBaseline,
  scanContextGuardrails,
  type AdvancedFinding,
  type ContextGuardrail,
} from "./advanced";
import { scanClinicalAndMatrixTables } from "./clinical-tables";
import { scanRegressionTables } from "./stat-table";
import { methods, normalizeIdentifier } from "../proof";
import type { publicData } from "../community";

export interface AuditCoverage {
  scope: "full_text" | "abstract_only" | "pasted_text" | "metadata_only";
  tablesParsed: number;
  detectorsRun: number;
  detectorErrors: string[];
}

export interface ExistingFindingRef {
  id: string;
  title: string;
  doi: string;
  location: string;
  community?: boolean;
}

export interface PaperAuditReport {
  paper: ResolvedPaper;
  existingFindings: ExistingFindingRef[];
  numberChecks: ReturnType<typeof scanNumbers>;
  statChecks: StatCheckFinding[];
  grimChecks: GrimFinding[];
  phraseChecks: PhraseFinding[];
  advancedChecks: AdvancedFinding[];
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
  communityQueue: ReturnType<typeof publicData>["queue"] = [],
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

  const numberChecks = runIsolated("numbers", () => scanNumbers(scanBody), []);
  const statChecks = runIsolated("statcheck", () => runStatCheck(scanBody), []);
  const grimChecks = runIsolated("grim", () => runGrimScan(scanBody), []);
  const phraseChecks = runIsolated("phrases", () => runPhraseScan(scanBody), []);
  const mlChecks = runIsolated("ml_metrics", () => scanMlMetrics(scanBody), []);
  const anovaChecks = runIsolated("anova_eta", () => scanAnovaEta(scanBody), []);
  const regChecks = runIsolated("regression_ci", () => scanRegressionCi(scanBody), []);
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
  const advancedChecks = [
    ...mlChecks,
    ...anovaChecks,
    ...regChecks,
    ...carlisleChecks,
    ...clinicalResult.findings,
    ...regTableResult.findings,
  ];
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

  const curated: ExistingFindingRef[] = byDoi(paper.doi).map((c) => ({
    id: c.id,
    title: c.title,
    doi: c.doi,
    location: c.location,
  }));
  const norm = normalizeIdentifier(paper.doi).toLowerCase();
  const fromCommunity: ExistingFindingRef[] = communityQueue
    .filter((entry) => {
      const d = normalizeIdentifier(entry.draft.doi).toLowerCase();
      if (d === norm) return true;
      if (paper.pmid && entry.draft.meta?.pmid === paper.pmid) return true;
      if (paper.pmcid && entry.draft.meta?.pmcid?.toLowerCase() === paper.pmcid.toLowerCase())
        return true;
      return false;
    })
    .map((entry) => ({
      id: "C-" + entry.number,
      title:
        entry.draft.meta?.paperTitle ||
        methods[entry.draft.proof.method][0] +
          " · " +
          entry.draft.location,
      doi: entry.draft.doi,
      location: entry.draft.location,
      community: true,
    }));

  return {
    paper,
    existingFindings: [...curated, ...fromCommunity],
    numberChecks,
    statChecks,
    grimChecks,
    phraseChecks,
    advancedChecks,
    contextGuardrails,
    coverage,
    totalFlags:
      numberChecks.length +
      statChecks.length +
      grimChecks.length +
      phraseChecks.length +
      advancedChecks.length +
      retractedCount,
    adversarialPrompt: buildAdversarialPrompt(paper),
    scannedCharCount: scanBody.length,
    auditedAt: new Date().toISOString(),
  };
}
