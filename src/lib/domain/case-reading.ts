import openings from "../../../data/article-openings.json";
import type { UnifiedCase } from "../ledger";

const readings: Record<string, { revision: string | null; title: string; lead: string }> = openings;

export function caseReading(c: UnifiedCase) {
  if (c.baseStatus === "withdrawn" || c.baseStatus === "overturned" || c.impactWithdrawn)
    return { title: c.paperTitle, lead: c.revisionNote || "" };
  const reading = c.origin === "community" ? undefined : readings[c.caseId];
  if (reading && reading.revision === (c.claimRevisionHash ?? null))
    return { title: reading.title, lead: reading.lead, articleId: c.caseId };
  return { title: c.title || c.question, lead: c.summary || c.excerpt };
}
