import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { CalculationMatch } from "./domain/calculation-review";
import { searchIdentifier } from "./domain/paper-directory";
import type { UnifiedCase } from "./ledger";

export type CheckedPaper = {
  doi: string;
  pmid: string;
  pmcid: string;
  title: string;
  journal: string;
  year: string;
  source: "sample" | "panel" | "observatory";
  date: string;
  tables: number;
  digest?: string;
  notice?: boolean;
  matches: Pick<CalculationMatch, "label" | "quote" | "reason">[];
};

function keys(row: {
  doi?: string | null | undefined;
  pmid?: string | null | undefined;
  pmcid?: string | null | undefined;
}) {
  return [row.doi?.toLowerCase(), row.pmid && "pmid:" + row.pmid, row.pmcid?.toLowerCase()].filter(
    (id): id is string => Boolean(id),
  );
}

const lazyChecks: CheckedPaper[] = [];
let checksLoaded = false;
let cachedIndex: Map<string, CheckedPaper> | undefined;

export function loadPaperChecks(): CheckedPaper[] {
  if (!checksLoaded) {
    const rows = readFileSync(join(process.cwd(), "data/paper-checks.jsonl"), "utf8")
      .trim()
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line) as CheckedPaper);
    lazyChecks.push(...rows);
    checksLoaded = true;
  }
  return lazyChecks;
}

function loadPaperCheckIndex(): Map<string, CheckedPaper> {
  if (!cachedIndex) {
    cachedIndex = new Map(
      loadPaperChecks().flatMap((row) => keys(row).map((id) => [id, row] as const)),
    );
  }
  return cachedIndex;
}

export const paperChecks: CheckedPaper[] = new Proxy(lazyChecks, {
  get(target, prop) {
    loadPaperChecks();
    const value: unknown = Reflect.get(target, prop, target);
    return typeof value === "function"
      ? (value as (...args: unknown[]) => unknown).bind(target)
      : value;
  },
  has(target, prop) {
    loadPaperChecks();
    return Reflect.has(target, prop);
  },
  ownKeys(target) {
    loadPaperChecks();
    return Reflect.ownKeys(target);
  },
  getOwnPropertyDescriptor(target, prop) {
    loadPaperChecks();
    return Reflect.getOwnPropertyDescriptor(target, prop);
  },
});

export function savedChecks(identifier: string) {
  return loadPaperCheckIndex().get((searchIdentifier(identifier) || identifier).toLowerCase());
}

export function visibleChecks(cases: UnifiedCase[]) {
  const exclude = new Set(cases.flatMap((item) => [item, ...item.works].flatMap(keys)));
  return loadPaperChecks().filter((row) => !keys(row).some((id) => exclude.has(id)));
}

export function paperKey(row: CheckedPaper) {
  return row.doi || (row.pmid ? "PMID:" + row.pmid : row.pmcid);
}

export function original(row: CheckedPaper) {
  return row.pmid
    ? "https://pubmed.ncbi.nlm.nih.gov/" + row.pmid + "/"
    : "https://pmc.ncbi.nlm.nih.gov/articles/" + row.pmcid + "/";
}

export function screened(row: CheckedPaper) {
  if (row.source === "sample") return [];
  return [
    "Reported statistics in the text",
    ...(row.tables
      ? [
          "Clinical comparisons",
          "Subgroup totals",
          "Model performance",
          "Correlation matrices",
          "Regression estimates",
          "Repeated rows and table arithmetic",
        ]
      : []),
  ];
}

export const tasks = {
  notice: "Read the publisher’s correction and check whether it affects this number.",
  groups: "Confirm the group sizes and whether the authors used weights.",
  intervals: "Recalculate the interval from the original model.",
  tests: "Confirm the test, its assumptions and any adjustments.",
  numbers: "Find a calculation that can be repeated from the paper.",
  full: "Read the full paper and check the remaining results.",
  tables: "Check the tables in the PDF.",
  figures: "Inspect figures and supplementary files where available.",
  data: "Reproduce the analysis using the original data.",
};

export function outstanding(row: CheckedPaper) {
  const result: (keyof typeof tasks)[] = [];
  if (row.notice) result.push("notice");
  const labels = row.matches.map((m) => m.label);
  if (!labels.length) result.push("numbers");
  if (labels.some((label) => /percentage/i.test(label))) result.push("groups");
  if (labels.includes("Confidence interval bound")) result.push("intervals");
  if (labels.some((label) => /test|mean|correlation/i.test(label))) result.push("tests");
  if (row.source === "sample") result.push("full");
  else if (!row.tables) result.push("tables");
  result.push("figures", "data");
  return result;
}

export function selectChecks(rows: CheckedPaper[], query: string, task: string) {
  const id = searchIdentifier(query)?.toLowerCase();
  const terms = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  return rows.filter((row) => {
    if (task && !outstanding(row).some((key) => key === task)) return false;
    if (id) return keys(row).includes(id);
    const text = [row.title, row.journal, row.year, ...keys(row), ...row.matches.map((m) => m.label)]
      .join(" ")
      .toLowerCase();
    return terms.every((term) => text.includes(term));
  });
}
