import { resolvePaperInput, type ResolvedPaper } from "./paper-fetch";
import { runStatCheck, type StatCheckFinding } from "./statcheck";
import { runGrimScan, type GrimFinding } from "./grim";
import { runPhraseScan, type PhraseFinding } from "./phrases";

export interface AiAuditFinding {
  id: string;
  title: string;
  category:
    | "ARITHMETIC"
    | "STATISTICAL_NHST"
    | "STATISTICAL_GRIM"
    | "SPREADSHEET_CODE"
    | "DATA_IMPOSSIBILITY"
    | "CITATION_MISMATCH"
    | "AI_FABRICATION";
  severity: "CRITICAL" | "HIGH" | "MEDIUM" | "LOW";
  locationInPaper: string;
  quotedPassage: string;
  paperClaimed: string;
  recomputed: string;
  discrepancy: string;
  explanation: string;
  reproCode: string;
}

export interface PaperAuditReport {
  paper: ResolvedPaper;
  statChecks: StatCheckFinding[];
  grimChecks: GrimFinding[];
  phraseChecks: PhraseFinding[];
  aiFindings: AiAuditFinding[];
  totalFlags: number;
  adversarialPrompt: string;
  scannedCharCount: number;
  auditedAt: string;
}

export function buildAdversarialPrompt(paper: ResolvedPaper): string {
  const excerpt = paper.fullTextExcerpt.slice(0, 14000);
  return [
    "You are an adversarial scientific forensics auditor for PaperCVE (https://papercve.org).",
    "Your goal is to find ONLY objective, mathematically or factually verifiable errors — NEVER stylistic nitpicks or speculative opinions.",
    "",
    "Target paper:",
    `- Title: ${paper.title}`,
    `- Authors: ${paper.authors.slice(0, 8).join(", ")}`,
    `- Journal / Year: ${paper.journal} (${paper.publishedYear})`,
    `- DOI: ${paper.doi}`,
    "",
    "Hunt specifically for:",
    "1. Arithmetic / multiplication / unit-conversion errors (e.g. ng/kg * kg miscalculated by 10x, percentages not summing to 100%, ratios contradicting counts).",
    "2. Statistical impossibilities (reported p-values contradicting t/F/chi2/r/z + df, GRIM-impossible integer means, subgroup Ns exceeding total N).",
    "3. Internal contradictions between Abstract, Results prose, and Tables.",
    "4. Citation / claim drift or fabricated/retracted references.",
    "5. AI-slop artifacts or tortured phrases.",
    "",
    "Output strict JSON matching this schema (empty array if no objective verifiable error exists):",
    "```json",
    JSON.stringify(
      {
        findings: [
          {
            title: "Short CVE-style headline describing the concrete discrepancy",
            category: "ARITHMETIC",
            severity: "CRITICAL",
            locationInPaper: "Section / Table / Equation",
            quotedPassage: "Exact verbatim quote from paper",
            paperClaimed: "Exact value claimed by paper",
            recomputed: "Exact recomputed value",
            discrepancy: "Concrete magnitude (e.g. 10x error)",
            explanation: "Concise factual explanation without speculating on intent",
            reproCode:
              "const a = 7000, b = 60; const actual = a * b; return { claimed: 42000, actual, discrepancyConfirmed: actual !== 42000 };",
          },
        ],
      },
      null,
      2
    ),
    "```",
    "",
    "Paper text / excerpt:",
    excerpt || "[Paste the paper Results / Tables / Methods text here]",
  ].join("\n");
}

export async function runDeterministicAudit(
  input: string,
  extraText?: string
): Promise<PaperAuditReport> {
  const paper = await resolvePaperInput(input, extraText);
  const scanBody = [paper.title, paper.abstract, paper.fullTextExcerpt].filter(Boolean).join("\n\n");
  const statChecks = runStatCheck(scanBody);
  const grimChecks = runGrimScan(scanBody);
  const phraseChecks = runPhraseScan(scanBody);
  const retractedCount = (paper.isRetracted ? 1 : 0) + paper.retractedReferences.length;

  return {
    paper,
    statChecks,
    grimChecks,
    phraseChecks,
    aiFindings: [],
    totalFlags: statChecks.length + grimChecks.length + phraseChecks.length + retractedCount,
    adversarialPrompt: buildAdversarialPrompt(paper),
    scannedCharCount: scanBody.length,
    auditedAt: new Date().toISOString(),
  };
}
