import type { UnifiedCase } from "../ledger";
import { z } from "zod";
import publishedLog from "../../../data/decisions.json";

const text = z.string().trim().min(1);
const url = z.string().url().startsWith("https://");
const reviewer = z.object({
  name: text,
  affiliation: text,
  disclosure: text,
  conflictFree: z.literal(true),
  statement: url,
});
export const decisionSchema = z
  .object({
    caseId: text,
    revision: text,
    subject: z.enum(["observation", "impact"]),
    target: text,
    records: z.array(z.number().int().positive()).min(1),
    date: z.string().date(),
    editor: text,
    reason: text,
    sources: z.array(url).min(1),
    disposition: z.enum(["retained", "amended", "withdrawn", "reopened"]),
    investigator: text,
    reviewers: z.array(reviewer).min(2),
  })
  .refine((d) => {
    const names = [d.investigator, d.editor, ...d.reviewers.map((r) => r.name)].map((n) =>
      n.toLowerCase().replace(/^@/, ""),
    );
    return (
      new Set(names).size === names.length &&
      new Set(d.reviewers.map((r) => r.statement)).size === d.reviewers.length &&
      !names.slice(1).some((n) => ["dnncha", "donncha o’toole", "donncha o'toole", "bunsen"].includes(n))
    );
  }, "A decision needs separate investigators, editors and two disclosed reviewers");
export const decisions = z
  .array(decisionSchema)
  .parse(publishedLog)
  .toSorted((a, b) => a.date.localeCompare(b.date));

export function applyDecisions(c: UnifiedCase, log = decisions): UnifiedCase {
  const relevant = log.filter(
    (r) => r.caseId === c.caseId && r.revision === (c.claimRevisionHash || "original"),
  );
  const observation = relevant.findLast((r) => r.subject === "observation" && r.target === c.question);
  const targets = new Set([c.impact.impactNote, c.proofStandard?.impactTest.counterfactualSummary]);
  const impact = relevant.findLast((r) => r.subject === "impact" && targets.has(r.target));
  const withdrawn = observation?.disposition === "withdrawn";
  const limited = impact?.disposition === "withdrawn";
  if (!withdrawn && !limited) return c;
  const revisionNote = [
    c.revisionNote,
    withdrawn && "Observation withdrawn. " + observation.reason,
    limited && "Impact statement withdrawn. " + impact.reason,
  ]
    .filter(Boolean)
    .join(" ");
  return {
    ...c,
    revised: true,
    revisionNote,
    impactWithdrawn: limited,
    sourceStatus: c.baseStatus,
    baseStatus: withdrawn ? "withdrawn" : c.baseStatus,
    status: withdrawn ? "withdrawn" : c.status,
    impact: {
      ...c.impact,
      impactOutcome: "untestable-without-raw-data",
      coreOverturn: false,
      impactTier: "bounded",
      impactRank: 0,
    },
    triage: undefined,
    proofStandard: undefined,
    ...(withdrawn ? {
      proof: undefined,
      evidenceBlocks: (c.evidenceBlocks ?? []).filter(b=>!b.proof),
    } : {}),
  };
}
