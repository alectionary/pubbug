import { readFileSync } from "node:fs";
import { join } from "node:path";
import type contextsData from "../../../data/claim-context.json";
import { readFallbackDataText } from "../data-file";
import { getProcessSingleton } from "../process-cache";
import { specialists } from "./specialist";

type ContextsMap = typeof contextsData;

function getContexts(): ContextsMap {
  return getProcessSingleton("scope:contexts", () => {
    let raw: string;
    try {
      raw = readFileSync(join(process.cwd(), "data", "claim-context.json"), "utf8");
    } catch (error) {
      raw = readFallbackDataText("claim-context.json", error);
    }
    return JSON.parse(raw) as ContextsMap;
  });
}
import type { UnifiedCase } from "../ledger";
import { caseReading } from "./case-reading";
import { articleBody } from "./article-body";
export function scopeOfFinding(c: UnifiedCase) {
  const reading = caseReading(c);
  const inactive = ["withdrawn", "overturned"].includes(c.baseStatus);
  const contexts = getContexts();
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
      ? "PubBug withdrew its interpretation of this observation."
      : medical
        ? "This check alone cannot establish safety, effectiveness, or a change in care."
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
