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
import { methods, normalizeIdentifier } from "../proof";
import type { publicData } from "../community";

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
  const numberChecks = scanNumbers(scanBody);
  const statChecks = runStatCheck(scanBody);
  const grimChecks = runGrimScan(scanBody);
  const phraseChecks = runPhraseScan(scanBody);
  const advancedChecks = [
    ...scanMlMetrics(scanBody),
    ...scanAnovaEta(scanBody),
    ...scanRegressionCi(scanBody),
    ...scanCarlisleBaseline(scanBody),
  ];
  const contextGuardrails = scanContextGuardrails(scanBody);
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
        methods[entry.draft.proof.method as keyof typeof methods][0] +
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
