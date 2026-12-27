import { checkRemainders } from "@/lib/remainder";
import { methods } from "@/lib/proof";
import { reviewCalculations } from "@/lib/domain/calculation-review";
import { runPhraseScan } from "@/lib/forensics/phrases";
import { scanContextGuardrails } from "@/lib/forensics/advanced";
import { scanClinicalAndMatrixTables } from "@/lib/forensics/clinical-tables";
import { scanRegressionTables } from "@/lib/forensics/stat-table";
import { runRegisteredAdvancedScanners } from "@/lib/forensics/scanner-registry";
import { runLogicChecks } from "@/lib/forensics/logic-checks";
export { limit, readPages, reconstructPdfPageText } from "./read-pages";

function safeRun<T>(fn: () => T, fallback: T): T {
  try {
    return fn();
  } catch {
    return fallback;
  }
}

function isRadicalProductInText(text: string, excerpt: string): boolean {
  let pos = text.indexOf(excerpt);
  if (pos < 0) return false;
  while (pos >= 0) {
    const before = text.slice(Math.max(0, pos - 6), pos);
    if (!/(?:[√∛∜]|sqrt\s*\()\s*$/i.test(before)) {
      return false;
    }
    pos = text.indexOf(excerpt, pos + excerpt.length);
  }
  return true;
}

export function inspect(pages: string[], pdf: boolean) {
  type Finding = { label: string; quote: string; reason: string; advice: string; where: string };
  const flags: Finding[] = [];
  const matches: Finding[] = [];
  const unresolved: Finding[] = [];
  const empty: number[] = [];
  const seenLogicKeys = new Set<string>();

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
    const { numberChecks, statChecks, grimChecks, calculationReview, unresolved: limited } = reviewCalculations(text);
    for (const row of limited) unresolved.push(item(row.label, row.quote, row.reason, row.advice));
    for (const row of calculationReview.matches) {
      matches.push(item(row.label, row.quote, row.reason, row.advice));
    }
    for (const n of numberChecks) {
      if (
        n.proof.method === "product" &&
        isRadicalProductInText(text, n.excerpt)
      ) {
        continue;
      }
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
    for (const f of runRegisteredAdvancedScanners(text)) {
      flags.push(item(f.label, f.excerpt, f.explanation, f.assumption));
    }
    for (const f of safeRun(() => scanClinicalAndMatrixTables(text).findings, [])) {
      flags.push(item(f.label, f.excerpt, f.explanation, f.assumption));
    }
    for (const f of safeRun(() => scanRegressionTables(text).findings, [])) {
      flags.push(item(f.label, f.excerpt, f.explanation, f.assumption));
    }
    for (const f of safeRun(() => runLogicChecks(text), [])) {
      if (pages.length > 1 && f.detector === "sample_size_drift") continue;
      seenLogicKeys.add(`${f.detector}|${f.label}|${f.reported}`);
      flags.push(item(f.label, f.excerpt, f.explanation, f.assumption));
    }
    for (const f of runPhraseScan(text)) {
      flags.push(item("Wording", f.snippet, f.kind === "LLM_ARTIFACT" ? `Check whether "${f.phrase}" belongs in the final draft.` : `Did you mean "${f.canonicalTerm}"?`, "Read the surrounding passage to rule out a direct quote or intentional technical term."));
    }
  }

  const joined = pages.join("\n\n");
  if (pages.length > 1) {
    for (const f of safeRun(() => runLogicChecks(joined), [])) {
      const key = `${f.detector}|${f.label}|${f.reported}`;
      if (seenLogicKeys.has(key)) continue;
      seenLogicKeys.add(key);
      let where = "Document";
      if (pdf) {
        let hitPage = pages.findIndex((p) => p.includes(f.excerpt));
        if (hitPage < 0 && f.detector === "sample_size_drift") {
          const dfMatch = /^df\s*=\s*(\d+(?:\.\d+)?)$/.exec(f.reported);
          if (dfMatch?.[1]) {
            const escapedDf = dfMatch[1].replace(/\./g, "\\.");
            const dfRe = new RegExp(
              `\\b(?:[tr]\\s*\\(\\s*${escapedDf}\\s*\\)|F\\s*\\([^,)]*,\\s*${escapedDf}\\s*\\))`,
            );
            hitPage = pages.findIndex((p) => dfRe.test(p));
          }
        }
        if (hitPage < 0 && f.reported.length >= 4) {
          hitPage = pages.findIndex((p) => p.includes(f.reported));
        }
        if (hitPage < 0 && f.excerpt.length >= 16) {
          const tail = f.excerpt.slice(Math.floor(f.excerpt.length * 0.45)).trim();
          if (tail.length >= 8) {
            hitPage = pages.findIndex((p) => p.includes(tail));
          }
        }
        where = hitPage >= 0 ? `Page ${hitPage + 1}` : "Document";
      } else {
        const offset = joined.indexOf(f.excerpt);
        where = offset < 0 ? "Document" : `Line ${joined.slice(0, offset).split("\n").length}`;
      }
      flags.push({
        label: f.label,
        quote: f.excerpt,
        reason: f.explanation,
        advice: f.assumption,
        where,
      });
    }
  }

  const context = scanContextGuardrails(joined);
  const coverage = pdf ? `${pages.length - empty.length} of ${pages.length} pages contained text.${empty.length ? " No text on pages " + empty.join(", ") + "." : ""}` : `${(pages[0] ?? "").length.toLocaleString()} characters scanned.`;
  return { flags, matches, context, coverage, unresolved, inconclusive: unresolved.length, missingPages: empty.length };
}
