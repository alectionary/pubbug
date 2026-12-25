import { checkPercentage } from "@/lib/domain/home-percentage";
import { contextLimit } from "@/lib/studio-evidence";
import { compareFlags } from "@/lib/domain/revision-check";
import type { Source } from "@/lib/author-review";
import type { inspectScripts, projectChecks } from "@/lib/project-review";
import type { inspectLocalSources, LocalSourceFinding } from "./connection";

export type Checks = ReturnType<typeof inspectLocalSources> & {
  scripts: ReturnType<typeof inspectScripts>;
  specialist: ReturnType<typeof projectChecks>;
};

export function concerns(checks: Checks, files: Source[]): LocalSourceFinding[] {
  return [
    ...checks.flags.map(item => {
      if (item.label !== "Percentage" || !/^\d+(?:\.\d+)?$/.test(item.reason)) return item;
      const counts = item.quote.match(/^(\d+)\s*(?:of|out of|\/)\s*(\d+)/);
      return {
        ...item,
        reason: counts ? counts[1] + " ÷ " + counts[2] + " × 100 ≈ " + item.reason + "%" : item.reason + "% from the counts",
      };
    }),
    ...checks.specialist.findings.map(f => ({
      label: f.title, fileIndex: f.file, where: files[f.file]?.name ?? "Manuscript",
      reason: f.detail, advice: f.action, quote: f.evidence,
    })),
    ...checks.scripts.issues.map(i => {
      const fileIndex = i.evidence[0]?.file ?? 0;
      return {
        label: i.title, fileIndex, where: files[fileIndex]?.name ?? "Code",
        reason: i.impact, advice: i.action, quote: i.evidence[0]?.quote ?? "",
      };
    }),
  ];
}

const key = (item: LocalSourceFinding) => JSON.stringify([item.fileIndex, item.label, item.quote, item.reason]);

export function changes(before: LocalSourceFinding[], after: LocalSourceFinding[]) {
  const old = before.map(key);
  const current = after.map(key);
  const removed = compareFlags(current, old).added;
  return { ...compareFlags(old, current), absent: before.filter((_, n) => removed[n]) };
}

export function coverageNotes(checks: Checks, files: Source[]) {
  return [
    checks.coverage,
    ...files.map(f => f.name + " · " + f.coverage),
    ...checks.context.map(c => c.advice),
    ...checks.specialist.skippedTables.map(name => "Table checks unavailable for " + name),
    ...(checks.scripts.skipped ? [checks.scripts.skipped + " code leads lacked a unique quotation."] : []),
    "Only recognised patterns in extracted text are counted. Review figures, source data and study design separately.",
  ];
}

export function percentageEdit(text: string, item: LocalSourceFinding) {
  if (item.label !== "Percentage" || item.fileIndex !== 0 || !item.quote) return;
  const start = text.indexOf(item.quote);
  if (start < 0 || start !== text.lastIndexOf(item.quote) || contextLimit(text, start, item.quote.length, "percent")) return;
  const { calculation } = checkPercentage(item.quote, text.slice(Math.max(0, start - 100), start));
  if (!calculation?.mismatch || checkPercentage(calculation.corrected).calculation?.mismatch !== false) return;
  return calculation.corrected;
}
