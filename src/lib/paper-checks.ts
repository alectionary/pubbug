import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { CalculationMatch } from "./domain/calculation-review";
import { searchIdentifier } from "./domain/paper-directory";
import type { UnifiedCase } from "./ledger";
import { getProcessSingleton } from "./process-cache";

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

export function loadPaperChecks(): CheckedPaper[] {
  return getProcessSingleton("paper-checks:rows", () =>
    readFileSync(join(process.cwd(), "data/paper-checks.jsonl"), "utf8")
      .trim()
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line) as CheckedPaper),
  );
}

function loadPaperCheckIndex(): Map<string, CheckedPaper> {
  return getProcessSingleton(
    "paper-checks:index",
    () =>
      new Map(
        loadPaperChecks().flatMap((row) => keys(row).map((id) => [id, row] as const)),
      ),
  );
}

export const paperChecks: CheckedPaper[] = new Proxy([] as CheckedPaper[], {
  get(_target, prop) {
    const arr = loadPaperChecks();
    const value: unknown = Reflect.get(arr, prop, arr);
    return typeof value === "function"
      ? (value as (...args: unknown[]) => unknown).bind(arr)
      : value;
  },
  has(_target, prop) {
    return Reflect.has(loadPaperChecks(), prop);
  },
  ownKeys() {
    return Reflect.ownKeys(loadPaperChecks());
  },
  getOwnPropertyDescriptor(_target, prop) {
    return Reflect.getOwnPropertyDescriptor(loadPaperChecks(), prop);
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
