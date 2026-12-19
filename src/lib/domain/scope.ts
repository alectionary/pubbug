import contexts from "../../../data/claim-context.json";
import { specialists } from "./specialist";
import type { UnifiedCase } from "../ledger";
import { caseReading } from "./case-reading";
import { articleBody } from "./article-body";
export function scopeOfFinding(c: UnifiedCase) {
  const reading = caseReading(c);
  const inactive = ["withdrawn", "overturned"].includes(c.baseStatus);
  const candidate = contexts[c.caseId as keyof typeof contexts];
  const context = c.origin === "bunsen" && !inactive && !c.impactWithdrawn &&
    ![c.baseStatus, c.sourceStatus].includes("retracted") && candidate?.revision &&
    candidate.revision === c.claimRevisionHash ? candidate : null;
  const medical =
    ["clinical-guideline", "drug-or-diagnostics", "public-health-policy"].includes(
      c.impact?.domainRisk || "other",
    ) ||
    /\b(vaccin\w*|patients?|mortality|clinical|treatment|cancer|diagnos\w*|therap\w*|medication|covid|randomi[sz]ed|nutrition|safety)\b/i.test(
      [c.paperTitle, c.summary, reading.lead].join(" "),
    );
  const caution = inactive
    ? "PubBug no longer stands behind this finding."
    : c.impactWithdrawn
      ? "PubBug has withdrawn the interpretation of this observation."
      : medical
        ? "This check alone cannot establish safety, effectiveness or a change in care."
        : "This check alone cannot establish intent or invalidate the whole paper.";
  const limit =
    inactive || c.impactWithdrawn
      ? c.revisionNote || caution
      : c.investigationPacket.whatStillStands ||
        c.proofStandard?.impactTest.whatStillStands ||
        articleBody(reading.articleId, c.claimRevisionHash).at(-1) ||
        c.assumption ||
        caution;
  const assessments = inactive
    ? []
    : specialists.filter((r) => r.caseId === c.caseId && r.revision === (c.claimRevisionHash || "original"));
  return {
    context,
    assessments,
    impactWithdrawn: Boolean(c.impactWithdrawn),
    sourceStatus: c.sourceStatus || c.baseStatus,
    clinicalInterpretation: medical && !assessments.length ? "unassessed" : null,
    inactive,
    medical,
    caution,
    limit,
    observation: inactive ? caution : reading.lead || reading.title,
    paper: c.paperTitle,
    source: c.source,
    location: c.location,
    revision: c.claimRevisionHash ?? null,
    origin: c.origin,
    revisionNote: c.revisionNote ?? null,
    prior: c.history ?? [],
    response: c.response ?? null,
    current: "https://pubbug.org" + c.canonicalPath,
  };
}
