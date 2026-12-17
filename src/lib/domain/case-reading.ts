import openings from "../../../data/article-openings.json";
import type { UnifiedCase } from "../ledger";

const readings: Record<string, { revision: string | null; title: string; lead: string }> = openings;

export function caseReading(c: UnifiedCase) {
  const reading = c.origin === "community" ? undefined : readings[c.caseId];
  if (reading && reading.revision === (c.claimRevisionHash ?? null))
    return { title: reading.title, lead: reading.lead, articleId: c.caseId };
  return { title: c.title || c.question, lead: c.summary || c.excerpt };
}
