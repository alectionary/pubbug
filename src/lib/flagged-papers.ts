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
  findings: { topic: string; text: string; path: string; open?: boolean }[];
};

const topics = new Map([
  ["image-duplication", "Images"],
  ["math-impossibility", "Statistics"],
  ["statistical-check", "Statistics"],
  ["curve-duplication", "Curves"],
  ["source-data-duplication", "Source data"],
  ["workbook-duplication", "Spreadsheets"],
]);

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
    }, { topic, text: c.title, path: c.canonicalPath, open: c.status === "open" });
  }
  for (const item of buildFindingObservations(observationCatalog().papers)) {
    if (item.kind === "blacklight-replay") continue;
    const topic = item.findingTypes.includes("rng") ? checkNames.prng
      : item.kind === "workbook-observation" ? "Spreadsheets" : "Statistics";
    add({
      doi: item.doi, title: item.title, journal: item.journal, year: item.year,
      identifiers: [item.pmcid, item.pmid].join(" "),
    }, { topic, text: item.lead, path: item.path });
  }
  return [...papers.values()].toSorted((a, b) => b.year - a.year || a.title.localeCompare(b.title));
}
