import { checkRemainders } from "@/lib/remainder";
import { methods } from "@/lib/proof";
import { reviewCalculations } from "@/lib/domain/calculation-review";
import { runPhraseScan } from "@/lib/forensics/phrases";
import { scanMlMetrics, scanAnovaEta, scanRegressionCi, scanContextGuardrails } from "@/lib/forensics/advanced";
import { scanClinicalAndMatrixTables } from "@/lib/forensics/clinical-tables";
import { runLogicChecks } from "@/lib/forensics/logic-checks";
import { loadPdfReader } from "@/lib/pdf-reader";

export const limit = 500000;

export async function readPages(file: File, progress: (message: string) => void) {
  if (file.size > 30 * 1024 * 1024) throw Error("Choose a PDF under 30 MB or paste the relevant passages.");
  const pdf = await loadPdfReader();
  const task = pdf.getDocument({ data: await file.arrayBuffer(), isEvalSupported: false });
  try {
    const doc = await task.promise;
    const pages = [];
    let length = 0;
    for (let i = 1; i <= doc.numPages; i++) {
      progress(`Reading page ${i} of ${doc.numPages}…`);
      const page = await doc.getPage(i);
      const content = await page.getTextContent();
      const text = content.items.map(item => "str" in item ? item.str : "").join(" ").replace(/\s+/g, " ").trim();
      length += text.length;
      if (length > limit) throw Error("This PDF has too much text. Paste one section at a time.");
      pages.push(text);
      page.cleanup();
    }
    if (!length) throw Error("No readable text. Paste the text from an OCR copy or your original document.");
    return pages;
  } finally {
    await task.destroy();
  }
}

export function inspect(pages: string[], pdf: boolean) {
  type Finding = { label: string; quote: string; reason: string; advice: string; where: string };
  const flags: Finding[] = [];
  const matches: Finding[] = [];
  let inconclusive = 0;
  const empty = [];
  for (const [index, text] of pages.entries()) {
    if (!text.trim()) {
      empty.push(index + 1);
      continue;
    }
    function item(label: string, quote: string, reason: string, advice: string) {
      const offset = text.indexOf(quote);
      const where = pdf ? `Page ${index + 1}` : offset < 0 ? "Text" : `Line ${text.slice(0, offset).split("\n").length}`;
      return { label, quote, reason, advice, where };
    }
    const { numberChecks, statChecks, grimChecks, calculationReview } = reviewCalculations(text);
    inconclusive += calculationReview.inconclusive;
    for (const row of calculationReview.matches) {
      matches.push(item(row.label, row.quote, row.reason, row.advice));
    }
    for (const n of numberChecks) {
      flags.push(item(methods[n.proof.method][0], n.excerpt, n.result, n.assumption));
    }
    for (const r of checkRemainders(text)) {
      flags.push(item("Remaining count", r.excerpt, r.explanation, r.assumption));
    }
    for (const t of statChecks) {
      flags.push(item("Reported p-value", t.rawMatch, t.explanation, "Compare with your original test output. Check the number of tails, degrees of freedom and any adjustment for multiple tests."));
    }
    for (const g of grimChecks) {
      flags.push(item("Mean and sample size", g.rawMatch, g.explanation, "Applies only to unweighted whole-number scores. Check the sample size and whether scores were averaged across items."));
    }
    for (const scan of [scanMlMetrics, scanAnovaEta, scanRegressionCi]) {
      for (const f of scan(text)) flags.push(item(f.label, f.excerpt, f.explanation, f.assumption));
    }
    for (const f of scanClinicalAndMatrixTables(text).findings) {
      flags.push(item(f.label, f.excerpt, f.explanation, f.assumption));
    }
    for (const f of runLogicChecks(text)) {
      flags.push(item(f.label, f.excerpt, f.explanation, f.assumption));
    }
    for (const f of runPhraseScan(text)) {
      flags.push(item("Wording", f.snippet, f.kind === "LLM_ARTIFACT" ? `Check whether "${f.phrase}" belongs in the final draft.` : `Did you mean "${f.canonicalTerm}"?`, "Read the surrounding passage to rule out a direct quote or intentional technical term."));
    }
  }
  const context = scanContextGuardrails(pages.join("\n"));
  const coverage = pdf ? `${pages.length - empty.length} of ${pages.length} pages contained text.${empty.length ? " No text on pages " + empty.join(", ") + "." : ""}` : `${(pages[0] ?? "").length.toLocaleString()} characters scanned.`;
  return { flags, matches, context, coverage, inconclusive, missingPages: empty.length };
}
