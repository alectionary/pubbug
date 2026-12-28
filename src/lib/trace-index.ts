import { readFileSync } from "node:fs";
import { join } from "node:path";
import { readFallbackDataText } from "./data-file";
import type { UnifiedCase } from "./ledger";
import type { Trace } from "./traces";

let excerptsCache: Record<string, Trace> | undefined;

function getExcerpts(): Record<string, Trace> {
  if (!excerptsCache) {
    let raw: string;
    try {
      raw = readFileSync(join(process.cwd(), "data", "trace-excerpts.json"), "utf8");
    } catch (error) {
      raw = readFallbackDataText("trace-excerpts.json", error);
    }
    excerptsCache = JSON.parse(raw) as Record<string, Trace>;
  }
  return excerptsCache;
}

export function traceFor(c: UnifiedCase) {
  const trace = getExcerpts()[c.caseId];
  return trace && trace.doi.toLowerCase() === c.doi.toLowerCase() && trace.revision === c.claimRevisionHash ? trace : undefined;
}
