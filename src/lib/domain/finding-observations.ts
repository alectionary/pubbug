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
    const isImage = first && "audit" in first && first.audit.image;
    const findingTypes = isImage ? ["images" as const] : classifyObservationFindingTypes({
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

    const extraParts: string[] = [];
    for (let i = 0; i < paper.notes.length; i += 1) {
      const note = paper.notes[i];
      if (!note) continue;
      if ("audit" in note) extraParts.push(note.audit.headline, note.audit.reading);
      if (note.location) extraParts.push(note.location);
      if (i > 0 && note.text) extraParts.push(note.text);
      if (note.calculation) extraParts.push(note.calculation);
      if ("detail" in note && note.detail) extraParts.push(note.detail);
    }

    items.push({
      id: "obs:" + paper.doi.toLowerCase(),
      kind: isImage ? "image-observation" : isWorkbook ? "workbook-observation" : "table-observation",
      kindLabel: isImage ? "Image audit" : isWorkbook ? "Workbook observation" : "Table observation",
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
      searchText: extraParts.join(" "),
    });
  }

  for (const replay of replays) {
    const targetPaper = paperLink(replay.doi);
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
      searchText: [replay.id, replay.question, ...replay.paragraphs.slice(1)]
        .filter(Boolean)
        .join(" "),
    });
  }

  const sorted = items.toSorted(
    (a, b) => b.date.localeCompare(a.date) || b.year - a.year || a.title.localeCompare(b.title),
  );
  observationListCache.set(papers, sorted);
  return sorted;
}
