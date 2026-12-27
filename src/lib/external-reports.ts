import { readFileSync } from "node:fs";
import { readFallbackDataText, readHeadFromDataFile } from "./data-file";
import { doiToPaperSlug } from "./domain/paper-id";
import { normalizeIdentifier } from "./proof";
import { replayFor } from "./rechecks";

type Link = { source: string; detail: string; url: string };
type Entry = {
  doi: string;
  pmid: string;
  pmcid: string;
  title: string;
  links: Link[];
};
type Coverage = { article: boolean; workbooks: number; pairs: number };
type CohortReport = {
  kind: string;
  row?: number;
  review?: string;
  minor?: boolean;
  url: string;
};
type CohortPaper = {
  doi: string;
  pmid: string;
  pmcid: string;
  title: string;
  reports: CohortReport[];
};
type CohortData = { papers: CohortPaper[] };
type CoverageData = { coverage: Record<string, Coverage>; matches: number };
type AuditLinksData = {
  release: string;
  links: [string, string, string, string, string][];
};
type Citation = [string, string, number, string, string, string];
type ScanTotals = {
  papers: number;
  xml: number;
  tested: number;
  matched: number;
  pairs: number;
};
type ReportIndex = {
  byId: Map<string, Entry>;
  slugs: Map<string, Entry | null>;
  directory: Entry[];
  sources: string[];
};

const TOPICS: Record<string, string> = {
  synthetic_or_prng_data: "Synthetic data or RNG",
  numbers_from_a_random_number_generator: "RNG",
  miscalculation_or_reporting: "Calculation or reporting",
  reused_pictures: "Image reuse",
  copied_table_values: "Repeated table values",
  vector_or_data_duplication: "Repeated data",
  copied_spreadsheet_values: "Repeated spreadsheet values",
  unexplained_image_duplication: "Image overlap",
  impossible_statistics: "Statistical consistency",
  wrong_target_reagent: "Reagent identity",
  copied_values_in_pdf_tables: "Repeated table values",
  legacy_cell_line: "Cell line identity",
  sequencing_and_data_deposits: "Data deposits",
  deposited_files_and_metadata: "Files and metadata",
  numbers_computed_from_other_numbers: "Calculated values",
  cross_paper_image_reuse: "Image reuse across papers",
  duplicated_lines_and_edited_figures: "Figure details",
  edited_copies_of_lab_readings: "Similar lab readings",
  retracted_source_dependency: "Retracted reference",
};

let auditLinksCache: AuditLinksData | undefined;
let cohortCache: CohortData | undefined;
let coverageCache: CoverageData | undefined;
let aliasesCache: Record<string, string> | undefined;
let citationsCache: Record<string, Citation> | undefined;
let indexCache: ReportIndex | undefined;
let totalsCache: ScanTotals | undefined;

export function getAuditLinks(): AuditLinksData {
  if (!auditLinksCache) {
    let raw: string;
    try {
      raw = readFileSync("data/audit-links.json", "utf8");
    } catch (error) {
      raw = readFallbackDataText("audit-links.json", error);
    }
    auditLinksCache = JSON.parse(raw) as AuditLinksData;
  }
  return auditLinksCache;
}

export function getExternalReportsData(): CohortData {
  if (!cohortCache) {
    let raw: string;
    try {
      raw = readFileSync("data/external-reports.json", "utf8");
    } catch (error) {
      raw = readFallbackDataText("external-reports.json", error);
    }
    cohortCache = JSON.parse(raw) as CohortData;
  }
  return cohortCache;
}

export function getCoverage(): CoverageData {
  if (!coverageCache) {
    let raw: string;
    try {
      raw = readFileSync("data/external-coverage.json", "utf8");
    } catch (error) {
      raw = readFallbackDataText("external-coverage.json", error);
    }
    coverageCache = JSON.parse(raw) as CoverageData;
  }
  return coverageCache;
}

function getAliases(): Record<string, string> {
  if (!aliasesCache) {
    let raw: string;
    try {
      raw = readFileSync("data/audit-aliases.json", "utf8");
    } catch (error) {
      raw = readFallbackDataText("audit-aliases.json", error);
    }
    aliasesCache = JSON.parse(raw) as Record<string, string>;
  }
  return aliasesCache;
}

export function getReportCitations(): Record<string, Citation> {
  if (!citationsCache) {
    let raw: string;
    try {
      raw = readFileSync("data/report-citations.json", "utf8");
    } catch (error) {
      raw = readFallbackDataText("report-citations.json", error);
    }
    citationsCache = JSON.parse(raw) as Record<string, Citation>;
  }
  return citationsCache;
}

function readReleaseHeader(): string {
  const head = readHeadFromDataFile("data/audit-links.json", "audit-links.json", 256);
  if (head) {
    const match = /"release"\s*:\s*"([^"]+)"/.exec(head);
    if (match?.[1]) return match[1];
  }
  return getAuditLinks().release;
}

export const snapshot =
  "https://github.com/Dawes-Institute/paper-checks/releases/tag/" +
  readReleaseHeader();

function getScanTotals(): ScanTotals {
  if (totalsCache) return totalsCache;
  const cohort = getExternalReportsData();
  const screening = getCoverage();
  const values = Object.values(screening.coverage);
  totalsCache = {
    papers: cohort.papers.length,
    xml: values.filter((r) => r.article).length,
    tested: values.filter((r) => r.workbooks).length,
    matched: screening.matches,
    pairs: values.reduce((n, r) => n + r.pairs, 0),
  };
  return totalsCache;
}

function getIndex(): ReportIndex {
  if (indexCache) return indexCache;
  const cohort = getExternalReportsData();
  const mappings = getAliases();
  const registry = getAuditLinks();
  const byId = new Map<string, Entry>();
  const papers = new Map<string, Entry>();

  function add(
    doi: string,
    pmid: string,
    pmcid: string,
    title: string,
    link: Link,
  ) {
    const id = doi || "pmid:" + pmid;
    let paper = papers.get(id);
    if (!paper) {
      paper = { doi, pmid, pmcid, title, links: [] };
      papers.set(id, paper);
      byId.set(id, paper);
    }
    if (pmid) {
      paper.pmid ||= pmid;
      byId.set("pmid:" + pmid, paper);
    }
    if (pmcid) {
      paper.pmcid ||= pmcid;
      byId.set(pmcid.toLowerCase(), paper);
    }
    if (
      !paper.links.some(
        (item) =>
          item.source === link.source &&
          item.url === link.url &&
          item.detail === link.detail,
      )
    ) {
      paper.links.push(link);
    }
  }

  for (const p of cohort.papers) {
    for (const r of p.reports) {
      const source =
        r.kind === "Blacklight" ? "Blacklight" : "Metascience Observatory";
      const detail =
        r.kind === "Blacklight"
          ? "RNG · row " + r.row
          : r.kind +
            " · " +
            (r.review === "human" ? "human reviewed" : "AI only") +
            (r.minor ? " · minor" : "");
      add(p.doi, p.pmid, p.pmcid, p.title, { source, detail, url: r.url });
    }
  }

  const metadata = new Map(cohort.papers.map((p) => [p.doi, p]));
  for (const [doi, pmid, source, url, kind] of registry.links) {
    const key = doi || mappings[pmid] || "";
    const p = metadata.get(key);
    const number = url.match(/\/finding\/(\d+)/)?.[1];
    const detail = [TOPICS[kind], number && "#" + number]
      .filter(Boolean)
      .join(" · ");
    add(key, pmid || p?.pmid || "", p?.pmcid || "", p?.title || "", {
      source,
      detail,
      url,
    });
  }

  for (const link of [
    {
      source: "Audit Science",
      detail: "Synthetic data or RNG · #12455",
      url: "https://audit.science/finding/12455",
    },
    {
      source: "X discussion",
      detail: "@academia_ethic · GPA column",
      url: "https://x.com/academia_ethic/status/2136824365043847488",
    },
  ]) {
    add(
      "10.1038/s41598-026-56297-9",
      "42249026",
      "PMC13385652",
      "A longitudinal evaluation of a four-level practical engineering education framework based on OBE-CDIO principles",
      link,
    );
  }

  for (const post of [
    "bruce_kris56597/status/2131199767761785186",
    "carlsmythe/status/2131214749694034238",
  ]) {
    add("10.18632/oncotarget.2890", "25587031", "PMC4350349", "", {
      source: "X discussion",
      detail: "@" + post.split("/")[0] + " · Figure 5D",
      url: "https://x.com/" + post,
    });
  }

  const directory = Array.from(papers.values());
  const slugs = new Map<string, Entry | null>();
  for (const p of directory) {
    const slug = doiToPaperSlug(p.doi);
    if (slug) slugs.set(slug, slugs.has(slug) ? null : p);
  }
  const sources = Array.from(
    new Set(directory.flatMap((p) => p.links.map((l) => l.source))),
  ).toSorted();

  indexCache = { byId, slugs, directory, sources };
  return indexCache;
}

function lazyArrayProxy<T>(load: () => T[]): T[] {
  const target: T[] = [];
  let loaded = false;
  function ensure() {
    if (!loaded) {
      loaded = true;
      target.push(...load());
    }
    return target;
  }
  return new Proxy(target, {
    get(_target, prop) {
      const arr = ensure();
      const val: unknown = Reflect.get(arr, prop, arr);
      return typeof val === "function" ? val.bind(arr) : val;
    },
    has(_target, prop) {
      return Reflect.has(ensure(), prop);
    },
    ownKeys() {
      return Reflect.ownKeys(ensure());
    },
    getOwnPropertyDescriptor(_target, prop) {
      return Reflect.getOwnPropertyDescriptor(ensure(), prop);
    },
  });
}

function lazyObjectProxy<T extends object>(load: () => T): T {
  const target = {} as T;
  let loaded = false;
  function ensure() {
    if (!loaded) {
      loaded = true;
      Object.assign(target, load());
    }
    return target;
  }
  return new Proxy(target, {
    get(_target, prop) {
      const obj = ensure();
      const val: unknown = Reflect.get(obj, prop, obj);
      return typeof val === "function" ? val.bind(obj) : val;
    },
    has(_target, prop) {
      return Reflect.has(ensure(), prop);
    },
    ownKeys() {
      return Reflect.ownKeys(ensure());
    },
    getOwnPropertyDescriptor(_target, prop) {
      return Reflect.getOwnPropertyDescriptor(ensure(), prop);
    },
  });
}

export const scanTotals: ScanTotals = lazyObjectProxy(getScanTotals);
export const reportDirectory: Entry[] = lazyArrayProxy(() => getIndex().directory);
export const reportSources: string[] = lazyArrayProxy(() => getIndex().sources);

export function reportCitation(paper: Entry) {
  const citations = getReportCitations();
  return citations[paper.doi] ?? citations["pmid:" + paper.pmid];
}

export function externalReports(id: string) {
  const { byId, slugs } = getIndex();
  const key = normalizeIdentifier(id)
    .toLowerCase()
    .replace(/^pmid-/, "pmid:")
    .replace(/^pmcid-/, "");
  const entry =
    slugs.get(key) ?? byId.get(/^\d{5,9}$/.test(key) ? "pmid:" + key : key);
  if (!entry) return null;
  const coverage = getCoverage().coverage;
  return {
    ...entry,
    title: entry.title || reportCitation(entry)?.[0] || "",
    asOf: "2026-12-27",
    recheck: replayFor(entry.doi),
    screening: coverage[entry.doi] ?? null,
    scope:
      "External reports are attributed leads. Only the linked PubBug recheck describes a reviewed calculation. Check the original source for updates.",
  };
}

export function externalBrief(result: ReturnType<typeof externalReports>) {
  if (!result) return "";
  return (
    "\nEXTERNAL REPORTS\n" +
    result.scope +
    "\n" +
    result.links
      .map((l) => [l.source, l.detail, l.url].filter(Boolean).join(" · "))
      .join("\n") +
    "\n" +
    (result.recheck
      ? "PubBug recheck · " +
        result.recheck.title +
        " " +
        result.recheck.url +
        "\n"
      : "")
  );
}
