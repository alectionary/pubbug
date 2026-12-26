import { paperLink } from "../community";
import type { ObservedPaper } from "../paper-observations";
import { replays } from "./blacklight";
import {
  classifyObservationFindingTypes,
  type FindingObservation,
} from "./finding-types";

const observationListCache = new WeakMap<readonly ObservedPaper[], FindingObservation[]>();

export function buildFindingObservations(
  papers: readonly ObservedPaper[],
): FindingObservation[] {
  const cached = observationListCache.get(papers);
  if (cached) return cached;
  const items: FindingObservation[] = [];

  for (const paper of papers) {
    const first = paper.notes[0];
    const isWorkbook = Boolean(first && "workbook" in first);
    const findingTypes = classifyObservationFindingTypes({
      title: paper.title,
      isWorkbook,
      notes: paper.notes.map((note) => ({
        text: note.text,
        calculation: note.calculation,
        detail: "detail" in note ? note.detail : undefined,
      })),
    });
    const priorWork =
      first && "workbook" in first && first.reports?.length
        ? first.reports.map((r) => r.label)
        : undefined;
    const targetPaper = paperLink(paper.doi);
    const searchText = [
      paper.title,
      paper.journal,
      paper.year,
      paper.doi,
      paper.pmcid,
      paper.pmid ? "PMID:" + paper.pmid : "",
      ...(priorWork ?? []),
      ...paper.notes.map((n) => [n.text, n.location, n.calculation].join(" ")),
    ]
      .filter(Boolean)
      .join(" ");

    items.push({
      id: "obs:" + paper.doi.toLowerCase(),
      kind: isWorkbook ? "workbook-observation" : "table-observation",
      kindLabel: isWorkbook ? "Workbook observation" : "Table observation",
      path: targetPaper + "#observations",
      paperPath: targetPaper,
      doi: paper.doi,
      pmcid: paper.pmcid || undefined,
      pmid: paper.pmid || undefined,
      title: paper.title,
      lead: first?.text || "",
      journal: paper.journal,
      year: paper.year,
      date: first?.date || "",
      noteCount: paper.notes.length,
      priorWork,
      findingTypes,
      searchText,
    });
  }

  for (const replay of replays) {
    const targetPaper = paperLink(replay.doi);
    const searchText = [
      replay.name,
      replay.id,
      replay.doi,
      replay.result,
      replay.question,
      ...replay.paragraphs,
      "Blacklight PRNG RNG random seed replay",
    ].join(" ");
    items.push({
      id: "blacklight:" + replay.id.toLowerCase(),
      kind: "blacklight-replay",
      kindLabel: "Blacklight replay",
      path: "/investigations/blacklight#results",
      paperPath: targetPaper,
      doi: replay.doi,
      pmcid: replay.id,
      title: `${replay.name}: ${replay.result}`,
      lead: replay.paragraphs[0] || replay.question,
      journal: "Blacklight PRNG replay",
      year: 2026,
      date: "2026-12-01",
      noteCount: 1,
      priorWork: ["Blacklight"],
      findingTypes: ["rng", "spreadsheets"],
      searchText,
    });
  }

  const sorted = items.toSorted(
    (a, b) => b.date.localeCompare(a.date) || b.year - a.year || a.title.localeCompare(b.title),
  );
  observationListCache.set(papers, sorted);
  return sorted;
}
