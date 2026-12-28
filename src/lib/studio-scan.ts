import { calculate, methods, type Proof, type ProofResult } from "./proof";
import { runStatCheckSummary, type StatisticReading } from "./forensics/statcheck";
import { runGrimSummary } from "./forensics/grim";
import {
  scanAnovaEta,
  scanAnovaOmega,
  scanRegressionCi,
  type AdvancedFinding,
} from "./forensics/advanced";
import { scanClosureFeasibility } from "./forensics/closure";
import { scanInlineStats } from "./forensics/inline-stats";
import { scanPsychometrics } from "./forensics/psychometrics";
import { scanSemFitIndices } from "./forensics/sem-fit";
import { scanRegressionTables } from "./forensics/stat-table";
import { runPhraseScan } from "./forensics/phrases";
import { tableF1, tablePercentages, type SourceTable } from "./studio-tables";
import { inspectWorkbook } from "./studio-workbook";
import {
  calculationLabels,
  contextLimit,
  percentageReadings,
  proofProblem,
  sourceNumbers,
  statisticProof,
  tableLimit,
  type CalculationReading,
} from "./studio-evidence";
import type { ForensicHit, Paper } from "./studio";

export type { CalculationReading };

function locateAdvancedExcerpt(
  text: string,
  excerpt: string,
): { position: number; matched: string } {
  const exact = text.indexOf(excerpt);
  if (exact >= 0) return { position: exact, matched: excerpt };
  const tokens = excerpt.trim().split(/\s+/).filter(Boolean);
  if (!tokens.length) return { position: -1, matched: excerpt };
  try {
    const pattern = new RegExp(
      tokens
        .map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
        .join("\\s+"),
    );
    const hit = pattern.exec(text);
    if (hit && hit.index !== undefined) {
      return { position: hit.index, matched: hit[0] };
    }
  } catch {}
  return { position: -1, matched: excerpt };
}

function runDetector(scan: () => AdvancedFinding[]): AdvancedFinding[] {
  try {
    return scan();
  } catch {
    return [];
  }
}

export function readCalculations(paper: Pick<Paper, "text" | "doi">) {
  const { text, doi } = paper;
  const readings: CalculationReading[] = [];
  const seen = new Set<string>();
  function record(
    kind: CalculationReading["kind"],
    position: number,
    excerpt: string,
    proof: Proof,
    assumption: string,
    limit = "",
    stat?: StatisticReading,
    table?: SourceTable,
  ) {
    const key = JSON.stringify([kind, position, excerpt, proof]);
    if (seen.has(key)) return;
    seen.add(key);
    const id = `${kind}-${readings.length}`;
    const label = kind === "statcheck" ? methods[proof.method][0] + " · p-value" :
      kind === "grim" ? "Mean on an integer scale" : methods[proof.method][0];
    const tableLine = table?.rows[table.active]?.line;
    const location = tableLine ? `Table row · line ${tableLine}` : kind === "statcheck" ? "In-text test statistic" :
      kind === "grim" ? "In-text mean (GRIM)" : "In-text calculation";
    const agent = kind === "arithmetic" ? "pubbug-deterministic" : "pubbug-" + kind;
    limit ||= position < 0 ? "Read the source to confirm which numbers belong together." :
      contextLimit(text, position, excerpt.length, proof.method);
    let result: ProofResult;
    try {
      result = calculate(proof);
    } catch {
      readings.push({
        id, kind, position, table, label, excerpt, outcome: "inconclusive", severity: "medium",
        detail: limit || "This format or precision is outside the calculator’s range.",
      });
      return;
    }
    const mismatch = stat ? stat.isError : result.mismatch;
    if (result.inconclusive) limit ||= result.formula;
    if (stat && stat.reportedOperator === "=" && !stat.isError && Math.abs(stat.computedP - stat.reportedP) > 0.5 * 10 ** -stat.reportedPlaces && stat.reportedPlaces >= 7) {
      limit ||= "Rounding or numerical tolerance could change this comparison. Check the unrounded statistic.";
    }
    if (mismatch && !result.mismatch) limit ||= "The independent calculation does not confirm the difference.";
    if (mismatch && !limit && !tableLine) limit = proofProblem(excerpt, proof, text, position);
    const outcome = limit ? "inconclusive" : mismatch ? "flagged" : "consistent";
    const draft = outcome === "flagged" ? { doi, location, excerpt, assumption, agent, proof } : undefined;
    readings.push({
      id, kind, position, table, label, excerpt, outcome, draft, ...calculationLabels(proof, result),
      severity: outcome === "flagged" ? "high" : "medium",
      detail: limit || (stat && !stat.isError && result.mismatch
        ? "The printed statistic could have been rounded. Its rounding interval includes a value compatible with this p-value."
        : assumption),
    });
  }
  for (const { position, excerpt, proof, limit } of percentageReadings(text)) {
    record("arithmetic", position, excerpt, proof, "Check that the count and total refer to the same group, with no weighting or exclusions.", limit);
  }
  for (const row of tablePercentages(text)) {
    const [count, total] = row.proof.inputs;
    record("arithmetic", row.position, row.excerpt, row.proof,
      `The table gives ${count} events out of ${total}. Confirm the column definitions and any exclusions in the footnotes.`,
      row.limit || tableLimit(row.proof), undefined, row.table);
  }
  for (const row of tableF1(text)) {
    const [precision, recall] = row.proof.inputs;
    const above = row.table.rows[row.table.active]?.above;
    record("arithmetic", row.position, row.excerpt, row.proof,
      (above ? `The row above says “${above}”. Confirm that the label carries over. ` : "") +
      `Precision ${precision} and recall ${recall} bound mean F1 only for the same class, runs and weights. Check how the scores were averaged.`,
      row.limit, undefined, row.table);
  }
  for (const { excerpt, proof, assumption } of sourceNumbers(text)) {
    if (proof.method === "percent") continue;
    const position = text.indexOf(excerpt);
    if (position >= 0 && /[−–-]\s*$/.test(text.slice(Math.max(0, position - 4), position))) continue;
    record("arithmetic", position, excerpt, proof, assumption);
  }
  runStatCheckSummary(text, (s, position) => {
    const proof = statisticProof(s);
    if (!proof) {
      readings.push({
        id: "p-" + position, kind: "statcheck", position, label: "Reported p-value", excerpt: s.rawMatch,
        severity: "medium", outcome: "inconclusive",
        detail: "This p-value exceeds the calculator’s decimal precision. Check the exponent and printed precision against the original.",
      });
      return;
    }
    const assumption = s.testType === "F" || s.testType === "chi2"
      ? "Assumes an upper-tail test with the printed degrees of freedom and no adjustment."
      : "Assumes a two-sided test with no adjustment. Confirm the test and any correction in the methods.";
    record("statcheck", position, s.rawMatch, proof, assumption, "", s);
  });
  runGrimSummary(text, (excerpt, reported, n, position) => {
    const proof: Proof = { method: "grim", inputs: [n], reported, operator: "=" };
    record("grim", position, excerpt, proof, "This check only applies if each participant contributed one whole-number score and nobody was excluded.");
  });
  const advanced = [
    ...runDetector(() => scanSemFitIndices(text)),
    ...runDetector(() => scanClosureFeasibility(text)),
    ...runDetector(() => scanRegressionTables(text).findings),
    ...runDetector(() => scanPsychometrics(text)),
    ...runDetector(() => scanAnovaEta(text)),
    ...runDetector(() => scanAnovaOmega(text)),
    ...runDetector(() => scanRegressionCi(text)),
    ...runDetector(() => scanInlineStats(text)),
  ];
  const coveredExcerpts = new Set(readings.map((row) => row.excerpt.trim()));
  for (const finding of advanced) {
    const rawExcerpt = finding.excerpt.trim();
    if (!rawExcerpt) continue;
    const { position, matched } = locateAdvancedExcerpt(text, rawExcerpt);
    const excerpt = matched.trim();
    if (!excerpt || coveredExcerpts.has(excerpt)) continue;
    if (
      finding.detector !== "closure_feasibility" &&
      position >= 0 &&
      readings.some(
        (row) =>
          row.position >= 0 &&
          Math.abs(row.position - position) <= 4 &&
          (row.excerpt.includes(excerpt) || excerpt.includes(row.excerpt)),
      )
    ) {
      continue;
    }
    coveredExcerpts.add(excerpt);
    if (finding.proof) {
      record(
        "arithmetic",
        position,
        excerpt,
        finding.proof,
        finding.assumption,
      );
      continue;
    }
    readings.push({
      id: "adv-" + readings.length,
      kind: "arithmetic",
      position: position >= 0 ? position : 0,
      label: finding.label,
      excerpt,
      outcome: position >= 0 ? "flagged" : "inconclusive",
      severity:
        finding.severity === "CRITICAL"
          ? "critical"
          : finding.severity === "HIGH"
            ? "high"
            : "medium",
      reported: finding.reported,
      computed: finding.computed,
      formula: finding.detector,
      detail: [finding.explanation, finding.assumption]
        .filter(Boolean)
        .join(" "),
    });
  }
  return readings.toSorted((a, b) => a.position - b.position);
}

export function scanStudioSource(paper: Pick<Paper, "doi" | "text" | "title" | "updates" | "retractedReferences" | "isRetracted">) {
  const hits: ForensicHit[] = [];

  if (paper.isRetracted) {
    hits.push({
      id: "meta-retracted",
      kind: "metadata",
      severity: "critical",
      label: "Retracted paper",
      excerpt: paper.title,
      detail: "OpenAlex or Crossref marks this paper as retracted.",
    });
  }

  if (paper.updates?.length) {
    for (const u of paper.updates) {
      hits.push({
        id: "meta-update-" + u.doi,
        kind: "metadata",
        severity: /retract|concern/i.test(u.label + " " + u.type)
          ? "critical"
          : "medium",
        label: u.label || "Publisher update",
        excerpt: `${u.label}: ${u.doi}${u.date ? " (" + u.date + ")" : ""}`,
        detail: "Crossref records a post-publication update or correction for this DOI.",
      });
    }
  }

  if (paper.retractedReferences?.length) {
    hits.push({
      id: "meta-retracted-refs",
      kind: "metadata",
      severity: "high",
      label: `${paper.retractedReferences.length} retracted reference${paper.retractedReferences.length > 1 ? "s" : ""}`,
      excerpt: paper.retractedReferences
        .slice(0, 3)
        .map((r) => r.title)
        .join(" · "),
      detail: "This paper cites works currently flagged as retracted in OpenAlex.",
    });
  }

  for (const p of runPhraseScan(paper.text)) {
    hits.push({
      id: p.id,
      kind: "phrase",
      severity: "medium",
      label: "Wording to inspect",
      excerpt: p.snippet,
      detail: p.kind === "LLM_ARTIFACT"
        ? "Read this phrase in context. Wording alone cannot establish who wrote a passage."
        : `Check whether “${p.canonicalTerm}” is the intended term.`,
    });
  }
  const calculations = readCalculations(paper);
  const flagged = calculations.filter(row => row.outcome === "flagged");
  return { calculations, notices: hits, hits: [...flagged, ...hits], workbook: inspectWorkbook(paper) };
}

export type StudioScan = ReturnType<typeof scanStudioSource>;

export function runAllForensics(paper: Paper): ForensicHit[] {
  return scanStudioSource(paper).hits;
}
