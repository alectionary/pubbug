import excerpts from "../../data/trace-excerpts.json";
import type { UnifiedCase } from "./ledger";
import type { Trace } from "./traces";

export function traceFor(c: UnifiedCase) {
  const data = excerpts as Record<string,Trace>;
  const trace = data[c.slug] ?? data[c.publicSlug];
  return trace && trace.doi.toLowerCase() === c.doi.toLowerCase() && trace.revision === c.claimRevisionHash ? trace : undefined;
}
