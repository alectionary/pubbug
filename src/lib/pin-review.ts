import { STATIC_CASES } from "./ledger";

type Target = { caseId?: string | undefined; claimRevisionHash?: string | undefined; doi?: string; location?: string; finding?: string; outcome?: string | undefined };

export function pinReview(input: Target, candidates = STATIC_CASES) {
  if (input.finding?.startsWith("C-")) return { caseId: input.finding };
  if (!input.finding && !input.caseId && !input.outcome && !input.claimRevisionHash) return {};
  const matches = candidates.filter(c =>
    (!input.caseId || input.caseId === c.caseId) &&
    (input.finding ? [c.caseId, c.pbId, c.slug].includes(input.finding) :
      c.doi.toLowerCase() === input.doi?.toLowerCase() &&
      (!input.outcome || input.location === c.location)));
  const c = matches[0];
  if (!c || matches.length !== 1 || (input.claimRevisionHash && input.claimRevisionHash !== c.claimRevisionHash)) return null;
  return { caseId: c.caseId, claimRevisionHash: c.claimRevisionHash };
}
