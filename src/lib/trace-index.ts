import { readFileSync } from "node:fs";
import { join } from "node:path";
import { readFallbackDataText } from "./data-file";
import type { UnifiedCase } from "./ledger";
import { getProcessSingleton } from "./process-cache";
import type { Trace } from "./traces";

function getExcerpts(): Record<string, Trace> {
  return getProcessSingleton("trace-index:excerpts", () => {
    let raw: string;
    try {
      raw = readFileSync(join(process.cwd(), "data", "trace-excerpts.json"), "utf8");
    } catch (error) {
      raw = readFallbackDataText("trace-excerpts.json", error);
    }
    return JSON.parse(raw) as Record<string, Trace>;
  });
}

export function traceFor(c: UnifiedCase) {
  const trace = getExcerpts()[c.caseId];
  return trace && trace.doi.toLowerCase() === c.doi.toLowerCase() && trace.revision === c.claimRevisionHash ? trace : undefined;
}
