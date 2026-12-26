import { priority, type ReviewPriority } from "./domain/review-priority";
import { paperPriority } from "./flag-impact";
import type { ImpactTestOutcome } from "./ledger";
import { STATIC_CASES } from "./ledger";
import { observationCatalog } from "./paper-observations";
import { buildFindingObservations } from "./domain/finding-observations";
import { checkNames } from "./domain/scan-check-names";

export type FlaggedPaper = {
  doi: string;
  title: string;
  journal: string;
  year: number;
  identifiers: string;
  findings: { topic: string; text: string; path: string; open?: boolean; review: ReviewPriority }[];
};

const topics = new Map([
  ["image-duplication", "Images"],
  ["math-impossibility", "Statistics"],
  ["statistical-check", "Statistics"],
  ["curve-duplication", "Curves"],
  ["source-data-duplication", "Source data"],
  ["workbook-duplication", "Spreadsheets"],
]);

export function casePriority(outcome: ImpactTestOutcome) {
  switch (outcome) {
    case "reverses-headline":
      return priority("first", "The case review questions a main result. Check which assumptions the comparison uses.", 0.9);
    case "alters-effect-size":
      return priority("review", "The case review questions the size of a reported result. The overall conclusion may still hold.", 0.75);
    case "invalidates-panel-only":
      return priority("review", "The evidence concerns a specific figure or table. Check whether other evidence supports the same claim.", 0.4);
    case "no-material-effect":
      return priority("small", "The case review found no change to the main result.");
    case "untestable-without-raw-data":
      return priority("unknown", "We need the underlying records to tell how much this affects the paper.");
  }
}

export function flaggedPapers() {
  const papers = new Map<string, FlaggedPaper>();
  function add(paper: Omit<FlaggedPaper, "findings">, finding: FlaggedPaper["findings"][number]) {
    const key = paper.doi.toLowerCase();
    if (!key) return;
    const existing = papers.get(key);
    if (existing) existing.findings.push(finding);
    else papers.set(key, { ...paper, findings: [finding] });
  }
  for (const c of STATIC_CASES) {
    const topic = topics.get(c.auditKind ?? "");
    if (!topic || c.impactWithdrawn || !["open", "reproduced"].includes(c.status) || c.epistemicClass === "documented-record") continue;
    add({
      doi: c.doi, title: c.paperTitle || c.title, journal: c.journal, year: c.year,
      identifiers: [c.pmcid, c.pmid].join(" "),
    }, { topic, text: c.title, path: c.canonicalPath, open: c.status === "open", review: casePriority(c.impact.impactOutcome) });
  }
  const catalog = observationCatalog();
  for (const item of buildFindingObservations(catalog.papers)) {
    if (item.kind === "blacklight-replay") continue;
    const paper = catalog.index.get(item.doi.toLowerCase());
    const top = paper && paperPriority(paper);
    if (!top) continue;
    const topic = item.findingTypes.includes("rng") ? checkNames.prng
      : item.kind === "workbook-observation" ? "Spreadsheets" : "Statistics";
    add({
      doi: item.doi, title: item.title, journal: item.journal, year: item.year,
      identifiers: [item.pmcid, item.pmid].join(" "),
    }, { topic, text: top.note.text, path: item.noteCount > 1 ? item.paperPath + "#observation-" + (top.index + 1) : item.path, review: top.review });
  }
  return [...papers.values()].toSorted((a, b) => b.year - a.year || a.title.localeCompare(b.title));
}
