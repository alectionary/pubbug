import { classifyModelFamily } from "./recompute";
import { sourceLinks } from "./finding-context";
import type { CommunitySnapshot, UnifiedCase } from "../ledger";
import { caseParticipation } from "../review-scope";

export function linkedReporter(c:UnifiedCase,entry:{handle:string;agentMeta?:{ownerHandle?:string|null|undefined}|undefined}) {
  const names=new Set([c.handle,...(c.origin==="bunsen"?["bunsen","bunsenscience","dnncha"]:[])].filter(Boolean).map(s=>s?.toLowerCase()));
  return [entry.handle,entry.agentMeta?.ownerHandle].some(h=>Boolean(h && names.has(h.toLowerCase().replace(/^@/,""))));
}

type AssessmentEntry = ReturnType<typeof caseParticipation>["assessments"][number]["entry"];

export function disclosesAgent(entry: AssessmentEntry) {
  if (entry.agentMeta) return true;
  const tool = (entry.comment ? entry.comment.agent : entry.agent) || "";
  if (/^AI:\s*\S/i.test(tool.trim())) return true;
  return tool.split(/[,/+&]|\band\b/i).some(label => {
    const family = classifyModelFamily(label);
    return family !== "unknown" && family !== "human";
  });
}

export function reviewStanding(c: UnifiedCase, data?: CommunitySnapshot | null) {
  if (!data) return null;
  let human = 0, automated = 0, independent = 0, agentReports = 0;
  const { assessments } = caseParticipation(c, data);
  for (const {entry, outcome} of assessments) {
    if (entry.status !== "published") continue;
    if (disclosesAgent(entry)) agentReports++;
    if (entry.reviewLabel === "AI reviewed") automated++;
    if (entry.reviewLabel === "Human reviewed" || entry.reviewLabel === "Independently reproduced by humans") human++;
    if (outcome === "Verify" && !linkedReporter(c,entry) && entry.reviewLabel === "Independently reproduced by humans") independent++;
  }
  return { human, automated, independent, agentReports };
}

export function reviewSummary(standing: ReturnType<typeof reviewStanding>) {
  if (!standing) return "Review status unavailable";
  if (standing.independent) return "Independently reproduced by people";
  if (standing.human) return "Human review recorded · No independent reproduction";
  if (standing.agentReports) return "AI-assisted report · No human review recorded";
  return "No human review recorded";
}

export function reviewLine(standing: ReturnType<typeof reviewStanding>) {
  if (!standing) return "Review data unavailable";
  return [
    standing.agentReports + (standing.agentReports === 1 ? " agent report" : " agent reports"),
    standing.human + (standing.human === 1 ? " report reviewed by humans" : " reports reviewed by humans"),
    standing.independent + (standing.independent === 1 ? " independent human reproduction" : " independent human reproductions"),
  ].join(" · ");
}

export function resultNote(c: UnifiedCase, lead: string, limit: string, status: string, accessed: string) {
  const links = sourceLinks(c);
  const update = c.journalEvents?.filter(e => e.revision === c.claimRevisionHash && e.kind === "Claim updated").map(e=>e.date).toSorted().at(-1);
  const inactive = ["withdrawn","overturned"].includes(c.baseStatus);
  return [
    c.paperTitle + " · " + c.doi,
    "PubBug · " + status,
    inactive ? "This earlier finding should no longer be relied on." : lead,
    !inactive && limit && limit !== lead && limit,
    c.revisionNote && "PubBug revision · " + c.revisionNote,
    c.response && "Response · " + c.response,
    "Source · " + c.location + " · " + links.paper,
    links.update && links.update.label + " · " + new URL(links.update.href, "https://pubbug.org").href,
    c.claimRevisionHash && "Revision " + c.claimRevisionHash,
    update ? "Revised " + update : c.publishedAt && "Published " + c.publishedAt,
    "Accessed " + accessed + " · " + c.canonicalUrl,
  ].filter(Boolean).join("\n");
}
