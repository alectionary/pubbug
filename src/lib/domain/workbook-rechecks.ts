import report from "../../../public/workbook-rechecks.json";
import type { UnifiedCase } from "../ledger";
import { traceFor } from "../trace-index";

export const checkedOn = report.checked;

export function workbookRecheck(c: UnifiedCase) {
  const trace = traceFor(c);
  if (!trace || trace.pdf || c.impactWithdrawn || ["withdrawn", "overturned"].includes(c.baseStatus)) return;
  return report.checks.find(row => row.caseId === c.caseId && row.revision === trace.revision &&
    row.doi === trace.doi && row.sha256 === trace.sha256 && row.sheet === trace.sheet &&
    row.start === trace.start && row.url === trace.url && row.scale === trace.scale &&
    row.offset === trace.offset && row.limit === trace.limit &&
    row.comparisons.length === trace.pairs.length &&
    row.comparisons.every((pair,i) => pair.columns === trace.pairs[i] &&
      pair.rows === trace.values[pair.columns.split("/")[0] ?? ""]?.length));
}
