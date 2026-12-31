import type { ReviewPriority } from "./domain/review-priority";
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { readFallbackDataText } from "./data-file";
import { mergeFeed } from "./observation-feed";
import { getProcessSingleton, getProcessSlot } from "./process-cache";

type SourceFile = { label: string; url: string; hash: string; filename?: string };

export type ObservationAudit = {
  headline: string;
  reading: string;
  limit: string;
  credit: string;
  rows: string[][];
  image: boolean;
  showCrops: boolean;
  other: string;
};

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
  | { audit: ObservationAudit }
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

function readWorkbookObservations(): ObservedPaper[] {
  let raw: string;
  try {
    raw = readFileSync(join(process.cwd(), "data", "workbook-observations.json"), "utf8");
  } catch (error) {
    raw = readFallbackDataText("workbook-observations.json", error);
  }
  return JSON.parse(raw) as ObservedPaper[];
}

function readCheckedObservations(): ObservedPaper[] {
  let raw: string;
  try {
    raw = readFileSync(join(process.cwd(), "data", "checked-observations.json"), "utf8");
  } catch (error) {
    raw = readFallbackDataText("checked-observations.json", error);
  }
  return JSON.parse(raw) as ObservedPaper[];
}

function readPaperObservations(): ObservedPaper[] {
  let raw: string;
  try {
    raw = readFileSync(join(process.cwd(), "data", "paper-observations.json"), "utf8");
  } catch (error) {
    raw = readFallbackDataText("paper-observations.json", error);
  }
  return JSON.parse(raw) as ObservedPaper[];
}

function ensureObservedPapers(): ObservedPaper[] {
  return getProcessSingleton("paper-observations:base", () => [
    ...readWorkbookObservations(),
    ...readCheckedObservations(),
    ...readPaperObservations(),
  ]);
}

export const observedPapers: ObservedPaper[] = new Proxy([] as ObservedPaper[], {
  get(_target, prop) {
    const arr = ensureObservedPapers();
    const val: unknown = Reflect.get(arr, prop, arr);
    return typeof val === "function" ? (val as (...args: unknown[]) => unknown).bind(arr) : val;
  },
  has(_target, prop) {
    return Reflect.has(ensureObservedPapers(), prop);
  },
  ownKeys() {
    return Reflect.ownKeys(ensureObservedPapers());
  },
  getOwnPropertyDescriptor(_target, prop) {
    return Reflect.getOwnPropertyDescriptor(ensureObservedPapers(), prop);
  },
});

function catalog(papers: ObservedPaper[]) {
  const index = new Map(papers.flatMap(paper =>
    [paper.doi, paper.pmcid, "PMID:" + paper.pmid].map(key => [key.toLowerCase(), paper] as const)
  ));
  return { papers, index };
}

const feedCacheSlot = getProcessSlot<{ key: string; value: ReturnType<typeof catalog> }>(
  "paper-observations:feed",
);

function getFallback(): ReturnType<typeof catalog> {
  return getProcessSingleton("paper-observations:fallback", () => catalog(ensureObservedPapers()));
}

export function observationCatalog() {
  const file = process.env.PUBBUG_OBSERVATIONS_FILE || "/srv/pubbug-observations/current.json";
  try {
    const stat = statSync(file, { throwIfNoEntry: false });
    if (!stat || stat.size > 32_000_000) return getFallback();
    const key = [file, stat.ino, stat.mtimeMs, stat.size].join(":");
    if (feedCacheSlot.value?.key === key) return feedCacheSlot.value.value;
    const feed: unknown = JSON.parse(readFileSync(file, "utf8"));
    const value = catalog(mergeFeed(ensureObservedPapers(), feed));
    feedCacheSlot.value = { key, value };
    return value;
  } catch {
    return getFallback();
  }
}

export function observationsFor(id: string) {
  return observationCatalog().index.get(id.toLowerCase());
}
