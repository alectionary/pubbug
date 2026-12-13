import { byDoi } from "../registry";
import { scanNumbers } from "./numbers";
import { task } from "../task";
import { resolvePaperInput, type ResolvedPaper } from "./paper-fetch";
import { runStatCheck, type StatCheckFinding } from "./statcheck";
import { runGrimScan, type GrimFinding } from "./grim";
import { runPhraseScan, type PhraseFinding } from "./phrases";

import type { Draft } from "../proof";
export interface PaperAuditReport {
  paper: ResolvedPaper;
  existingFindings: ReturnType<typeof byDoi>;
  numberChecks: ReturnType<typeof scanNumbers>;
  statChecks: StatCheckFinding[];
  grimChecks: GrimFinding[];
  phraseChecks: PhraseFinding[];
  aiFindings: Draft[];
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
): Promise<PaperAuditReport> {
  const paper = await resolvePaperInput(input, extraText);
  const scanBody = [paper.fullTextExcerpt].filter(Boolean).join("\n\n");
  const numberChecks = scanNumbers(scanBody);
  const statChecks = runStatCheck(scanBody);
  const grimChecks = runGrimScan(scanBody);
  const phraseChecks = runPhraseScan(scanBody);
  const retractedCount =
    (paper.isRetracted ? 1 : 0) + paper.retractedReferences.length;

  return {
    paper,
    existingFindings: byDoi(paper.doi),
    numberChecks,
    statChecks,
    grimChecks,
    phraseChecks,
    aiFindings: [],
    totalFlags:
      numberChecks.length +
      statChecks.length +
      grimChecks.length +
      phraseChecks.length +
      retractedCount,
    adversarialPrompt: buildAdversarialPrompt(paper),
    scannedCharCount: scanBody.length,
    auditedAt: new Date().toISOString(),
  };
}
