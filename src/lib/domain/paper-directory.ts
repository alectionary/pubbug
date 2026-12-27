import type { ObservedPaper } from "../paper-observations";
import { caseReading } from "./case-reading";
import { normalizeIdentifier } from "../proof";
import type { CommunitySnapshot, UnifiedCase } from "../ledger";
export {
  directPaper,
  paperIdentifier,
  sameTitle,
  searchIdentifier,
  type PaperLookupRow,
} from "./paper-id-search";

export type PaperRow = {
  id: string;
  title: string;
  journal: string;
  year: number;
  identifiers: string[];
  citations?: string[];
  authors?: string[];
  authorSource?: string;
  questions: string[];
  titles: string[];
  caseIds: string[];
  observations?: string[];
  comments: number;
  open: number;
  disputed: number;
};

export function paperDirectory(cases: UnifiedCase[], data: CommunitySnapshot | null, observed: ObservedPaper[] = []) {
  const rows = new Map<string, PaperRow>();
  const aliases = new Map<string, string>();
  function add(id: string, title: string, journal: string, year: number, pmid?: string | null, pmcid?: string | null) {
    const key = normalizeIdentifier(id).toLowerCase();
    const row: PaperRow = rows.get(key) ?? { id, title, journal, year, identifiers: [], questions: [], titles: [], caseIds: [], comments: 0, open: 0, disputed: 0 };
    for (const token of [key, pmid && "pmid:" + pmid, pmcid?.toLowerCase()]) {
      if (!token || row.identifiers.includes(token)) continue;
      row.identifiers.push(token);
      aliases.set(token, key);
    }
    rows.set(key, row);
    return row;
  }
  for (const c of cases) {
    const primary = c.works.find(w => w.doi?.toLowerCase() === c.doi.toLowerCase());
    add(c.doi, primary?.title || c.paperTitle, primary?.journal || c.journal, primary?.year || c.year, c.pmid || primary?.pmid, c.pmcid || primary?.pmcid);
    for (const w of c.works) {
      if (!w.doi) continue;
      const row = add(w.doi, w.title || w.doi, w.journal || "", w.year || 0, w.pmid, w.pmcid);
      if (w.shortCitation && !row.citations?.includes(w.shortCitation)) (row.citations ??= []).push(w.shortCitation);
    }
  }
  for (const c of cases) {
    const seen = new Set<PaperRow>();
    for (const id of [c.doi, ...c.works.map(w => w.doi)]) {
      if (!id) continue;
      const row = rows.get(normalizeIdentifier(id).toLowerCase());
      if (!row || seen.has(row)) continue;
      seen.add(row);
      row.titles.push(caseReading(c).title);
      row.questions.push(c.question || c.title);
      row.caseIds.push(c.caseId, c.slug, c.pbId || "");
      if (c.status === "open") row.open++;
      if (c.status === "disputed") row.disputed++;
    }
  }
  for (const paper of observed) {
    const row = add(paper.doi, paper.title, paper.journal, paper.year, paper.pmid, paper.pmcid);
    row.observations = paper.notes.map(note => note.location + " · " + note.text);
  }
  for (const { comment, status } of data?.comments ?? []) {
    if (status && status !== "published") continue;
    const id = normalizeIdentifier(comment.doi);
    const key = aliases.get(id.toLowerCase());
    const row = (key && rows.get(key)) || add(id, comment.meta?.paperTitle || id, comment.meta?.journal || "", comment.meta?.year || 0, comment.meta?.pmid, comment.meta?.pmcid);
    row.comments++;
  }
  return [...rows.values()].filter(r => r.id).toSorted((a,b) =>
    b.questions.length - a.questions.length || b.year - a.year || a.title.localeCompare(b.title));
}
