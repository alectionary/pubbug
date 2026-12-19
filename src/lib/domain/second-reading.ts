import prompts from "../../../data/reading-prompts.json";
import { source } from "../community";
import { STATIC_CASES, type UnifiedCase } from "../ledger";
import { campaigns } from "./campaigns";
import { caseReading } from "./case-reading";
import { impactTarget } from "./disputes";
import { journalLabel, revisionLabel, sourceLinks } from "./finding-context";
import { scopeOfFinding } from "./scope";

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

export function comparison(c: UnifiedCase | undefined, revision: string) {
  if (!c || (c.claimRevisionHash || "original") !== revision) return null;
  const { title, lead } = caseReading(c);
  const scope = scopeOfFinding(c);
  const canAssess = !scope.inactive && !scope.impactWithdrawn;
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
  };
}

export type Comparison = NonNullable<ReturnType<typeof comparison>>;
