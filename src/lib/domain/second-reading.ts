import prompts from "../../../data/reading-prompts.json";
import { source } from "../community";
import { STATIC_CASES, type CommunitySnapshot, type UnifiedCase } from "../ledger";
import { campaigns } from "./campaigns";
import { caseReading } from "./case-reading";
import { impactTarget } from "./disputes";
import { journalLabel, revisionLabel, sourceLinks } from "./finding-context";
import { scopeOfFinding } from "./scope";
import { appliesTo } from "../review-scope";

export const pilot = "BSN-P-20055E30";
const registered = campaigns.find(c => c.id === "second-reading-2026-12");
if (!registered) throw Error("Missing registered second reading sample");
export const sample = registered;

const companions: Record<string, [string, string]> = {
  "BSN-P-EE25C8D0": ["Guideline", "https://pmc.ncbi.nlm.nih.gov/articles/PMC11104284/"],
  "BSN-P-D5000A80": ["Guideline (PDF)", "https://kdigo.org/wp-content/uploads/2026/04/KDIGO-2026-Anemia-in-CKD-Guideline.pdf#page=52"],
  "BSN-P-02248D2B": ["University report (PDF)", "https://www.jikei.ac.jp/news/pdf/jhs.pdf#page=13"],
  "BSN-P-AB969723": ["Registry results", "https://clinicaltrials.gov/study/NCT01983293?tab=results"],
};

function sourceQuestion(c: UnifiedCase) {
  const match = c.location.match(/\b(?:supplementary\s+|extended data\s+)?(?:table|fig(?:ure)?\.?|page|appendix|section|panel|sheet)\s+(?:S?\d+(?:\.\d+)*[a-z]?|[A-Z])\b/i);
  const place = match?.[0] || c.location.match(/\b(abstract|methods|results|discussion|supplement)\b/i)?.[0] || "Results and methods";
  const method = c.proof?.method;
  const question = method === "percent" || method === "frequency"
    ? "Which observations enter the numerator and denominator, and what percentage do you get?"
    : method === "sum" || method === "sum4"
      ? "Which groups contribute to the total, and how would you combine them?"
      : method === "ratio" || method === "oddsRatio2x2"
        ? "Which groups are being compared, and what ratio do the source values give?"
        : method
          ? "How would you calculate the reported result from the source values and methods?"
          : "What does this part of the paper show, and how would you check it against the methods?";
  return { field: method ? "Statistics" : "Research methods", place, question };
}

export function readingFor(c: UnifiedCase) {
  const revision = c.claimRevisionHash ?? null;
  const prompt = prompts[c.caseId as keyof typeof prompts];
  const community = c.origin === "community";
  const current = !community && prompt?.revision === revision;
  const { field, place, question } = current ? prompt : sourceQuestion(c);
  const inSample = !community && sample.sample.some(s => s.caseId === c.caseId && s.revision === revision);
  return {
    id: c.caseId,
    alias: c.pbId,
    revision: revision || "original",
    field, place, question,
    paper: c.paperTitle,
    doi: c.doi,
    pmid: c.pmid,
    pmcid: c.pmcid,
    journal: c.journal,
    year: c.year,
    source: community ? source(c.doi) : current && c.caseId === pilot
      ? "https://pmc.ncbi.nlm.nih.gov/articles/PMC4282313/#tbl2" : sourceLinks(c).paper,
    companion: current ? companions[c.caseId] : undefined,
    path: "/second-reading/" + c.caseId,
    community,
    inSample,
    reviewed: inSample && sample.results.some(r => r.caseId === c.caseId && r.revision === revision),
  };
}

export const readings = STATIC_CASES.map(readingFor);
export type Reading = ReturnType<typeof readingFor>;

export function readingInvitation(item: Reading) {
  return [
    "Could you check " + item.place + " in this paper?",
    item.question,
    "Start with the source. We can compare notes afterwards, even if the answer is unclear.",
    "https://pubbug.org" + item.path + "?via=invite",
  ].join("\n");
}

export type PeerSplit = {
  matched: number;
  differed: number;
  unsure: number;
  total: number;
};

export type NextReading = {
  id: string;
  title: string;
  field: string;
  path: string;
};

function computePeerSplit(c: UnifiedCase, data?: CommunitySnapshot | null): PeerSplit {
  let matched = 0;
  let differed = 0;
  let unsure = 0;
  if (!data) return { matched, differed, unsure, total: 0 };
  const entries = [
    ...(data.reviews ?? []).filter(entry => appliesTo(c, entry)),
    ...(data.comments ?? []).filter(entry => {
      const comment = entry.comment;
      return !comment.replyTo && !comment.authorDeclared && comment.kind !== "author-response" && appliesTo(c, entry);
    }),
  ];
  for (const entry of entries) {
    if (entry.status !== "published") continue;
    const raw = entry.comment
      ? (entry.comment.positions?.observation ?? entry.comment.outcome)
      : (entry.positions?.observation ?? entry.action);
    if (raw === "Verify") matched += 1;
    else if (raw === "Challenge") differed += 1;
    else if (raw === "Unsure") unsure += 1;
  }
  return { matched, differed, unsure, total: matched + differed + unsure };
}

function nextReadingFor(c: UnifiedCase, current: Reading): NextReading | null {
  if (!readings.length) return null;
  const idx = STATIC_CASES.findIndex(item => item.caseId === c.caseId);
  const start = idx >= 0 ? (idx + 1) % readings.length : 0;
  const ordered = [...readings.slice(start), ...readings.slice(0, start)].filter(r => r.id !== c.caseId);
  if (!ordered.length) return null;
  const pick = (current.inSample ? ordered.find(r => r.inSample && r.field === current.field) || ordered.find(r => r.inSample) : undefined)
    || ordered.find(r => r.field === current.field)
    || ordered[0];
  return pick ? { id: pick.id, title: pick.question, field: pick.field, path: pick.path } : null;
}

export function comparison(c: UnifiedCase | undefined, revision: string, communityData?: CommunitySnapshot | null) {
  if (!c || (c.claimRevisionHash || "original") !== revision) return null;
  const { title, lead } = caseReading(c);
  const scope = scopeOfFinding(c);
  const canAssess = !scope.inactive && !scope.impactWithdrawn;
  const current = readingFor(c);
  return {
    title, lead: lead || scope.caution,
    caution: scope.caution,
    notice: [journalLabel(c), revisionLabel(c)].filter(Boolean).join(" · "),
    revisionNote: c.revisionNote,
    answer: canAssess ? c.answer?.answer : undefined,
    canAssess,
    target: canAssess ? impactTarget(c) : "",
    path: c.canonicalPath,
    location: c.location,
    update: sourceLinks(c).update,
    peerSplit: computePeerSplit(c, communityData),
    nextReading: nextReadingFor(c, current),
  };
}

export type Comparison = NonNullable<ReturnType<typeof comparison>>;
