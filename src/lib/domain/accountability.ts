import type { UnifiedCase, CommunitySnapshot } from "../ledger";
import { caseParticipation } from "../review-scope";
import { reviewStanding, linkedReporter } from "./result-check";
import { scopeOfFinding } from "./scope";
import { discussion } from "./disputes";
export { scopeOfFinding } from "./scope";

export function evidenceRecord(c: UnifiedCase, data: CommunitySnapshot | null) {
  const participation = caseParticipation(c, data);
  const authors = participation.comments.filter(
    (r) => r.status === "published" && (r.comment.authorDeclared || r.comment.kind === "author-response"),
  );
  const debate = data ? discussion(c, participation) : null;
  const reports = participation.assessments.filter(
    (r) => r.entry.status === "published" && r.outcome === "Verify",
  );
  const sameInvestigator = reports.filter(({ entry }) => !entry.anonymous && linkedReporter(c, entry)).length;
  return {
    ...scopeOfFinding(c),
    originatingAccountMatches: data ? sameInvestigator : null,
    standing: reviewStanding(c, data),
    matches: data ? reports.length : null,
    agentMatches: data
      ? reports.filter((r) => r.entry.agentMeta || (r.entry.comment ? r.entry.comment.agent : r.entry.agent))
          .length
      : null,
    challenges: data ? c.challenges : null,
    challengesBySubject: debate?.questions ?? null,
    authorResponses: data
      ? authors.map((r) => ({
          number: r.number,
          body: r.comment.body,
          declared: true,
          anonymous: r.anonymous,
        }))
      : null,
    next: debate?.summary?.next || c.investigationPacket.question || c.question,
  };
}

export function hasAuthorReply(c: UnifiedCase, data: CommunitySnapshot | null) {
  return caseParticipation(c, data).comments.some(
    (r) => r.status === "published" && (r.comment.authorDeclared || r.comment.kind === "author-response"),
  );
}
