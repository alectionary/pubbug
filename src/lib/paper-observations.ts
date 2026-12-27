import type { ReviewPriority } from "./domain/review-priority";
import { readFileSync, statSync } from "node:fs";
import { mergeFeed } from "./observation-feed";
import checked from "../../data/checked-observations.json";
import records from "../../data/paper-observations.json";
import workbooks from "../../data/workbook-observations.json";

type SourceFile = { label: string; url: string; hash: string; filename?: string };

export type Observation = {
  review?: ReviewPriority;
  location: string;
  anchor: string;
  page: number;
  text: string;
  calculation: string;
  date: string;
  pdfHash: string;
} & (
  | { audit: (typeof checked)[number]["notes"][number]["audit"] }
  | { reported: string }
  | {
      reports?: { label: string; url: string }[];
      detail: string;
      context: string;
      workbook: SourceFile & { packages: string; code: string[]; comparison?: SourceFile };
    }
);

export type ObservedPaper = {
  doi: string;
  pmid: string;
  pmcid: string;
  title: string;
  journal: string;
  year: number;
  notes: Observation[];
  update?: { doi: string; text: string };
};

export const observedPapers: ObservedPaper[] = [...workbooks, ...checked, ...records];

function catalog(papers: ObservedPaper[]) {
  const index = new Map(papers.flatMap(paper =>
    [paper.doi, paper.pmcid, "PMID:" + paper.pmid].map(key => [key.toLowerCase(), paper] as const)
  ));
  return { papers, index };
}

const fallback = catalog(observedPapers);
let cache: { key: string, value: typeof fallback } | undefined;

export function observationCatalog() {
  const file = process.env.PUBBUG_OBSERVATIONS_FILE || "/srv/pubbug-observations/current.json";
  try {
    const stat = statSync(file, { throwIfNoEntry: false });
    if (!stat || stat.size > 32_000_000) return fallback;
    const key = [file, stat.ino, stat.mtimeMs, stat.size].join(":");
    if (cache?.key === key) return cache.value;
    const feed: unknown = JSON.parse(readFileSync(file, "utf8"));
    const value = catalog(mergeFeed(observedPapers, feed));
    cache = { key, value };
    return value;
  } catch {
    return fallback;
  }
}

export function observationsFor(id: string) {
  return observationCatalog().index.get(id.toLowerCase());
}
