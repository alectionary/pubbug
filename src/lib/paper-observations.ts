import type { ReviewPriority } from "./domain/review-priority";
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { readFallbackDataText } from "./data-file";
import { mergeFeed } from "./observation-feed";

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

const observedTarget: ObservedPaper[] = [];
let observedLoaded = false;

function ensureObservedPapers(): ObservedPaper[] {
  if (!observedLoaded) {
    observedTarget.push(
      ...readWorkbookObservations(),
      ...readCheckedObservations(),
      ...readPaperObservations(),
    );
    observedLoaded = true;
  }
  return observedTarget;
}

export const observedPapers: ObservedPaper[] = new Proxy(observedTarget, {
  get(target, prop, receiver) {
    ensureObservedPapers();
    return Reflect.get(target, prop, receiver);
  },
  has(target, prop) {
    ensureObservedPapers();
    return Reflect.has(target, prop);
  },
  ownKeys(target) {
    ensureObservedPapers();
    return Reflect.ownKeys(target);
  },
  getOwnPropertyDescriptor(target, prop) {
    ensureObservedPapers();
    return Reflect.getOwnPropertyDescriptor(target, prop);
  },
});

function catalog(papers: ObservedPaper[]) {
  const index = new Map(papers.flatMap(paper =>
    [paper.doi, paper.pmcid, "PMID:" + paper.pmid].map(key => [key.toLowerCase(), paper] as const)
  ));
  return { papers, index };
}

let fallbackCache: ReturnType<typeof catalog> | undefined;
let cache: { key: string; value: ReturnType<typeof catalog> } | undefined;

function getFallback(): ReturnType<typeof catalog> {
  if (!fallbackCache) fallbackCache = catalog(ensureObservedPapers());
  return fallbackCache;
}

export function observationCatalog() {
  const file = process.env.PUBBUG_OBSERVATIONS_FILE || "/srv/pubbug-observations/current.json";
  try {
    const stat = statSync(file, { throwIfNoEntry: false });
    if (!stat || stat.size > 32_000_000) return getFallback();
    const key = [file, stat.ino, stat.mtimeMs, stat.size].join(":");
    if (cache?.key === key) return cache.value;
    const feed: unknown = JSON.parse(readFileSync(file, "utf8"));
    const value = catalog(mergeFeed(ensureObservedPapers(), feed));
    cache = { key, value };
    return value;
  } catch {
    return getFallback();
  }
}

export function observationsFor(id: string) {
  return observationCatalog().index.get(id.toLowerCase());
}
