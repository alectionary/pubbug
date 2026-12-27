import { readFileSync } from "node:fs";
import { doiToPaperSlug } from "./domain/paper-id";
import { normalizeIdentifier } from "./proof";
import { replayFor } from "./rechecks";
import cohort from "../../data/external-reports.json";
import aliases from "../../data/audit-aliases.json";
import screening from "../../data/external-coverage.json";

type Link = { source: string; detail: string; url: string };
type Entry = {
  doi: string;
  pmid: string;
  pmcid: string;
  title: string;
  links: Link[];
};
type Coverage = { article: boolean; workbooks: number; pairs: number };
const coverage: Record<string, Coverage> = screening.coverage;
const mappings: Record<string, string> = aliases;
const registry = JSON.parse(readFileSync("data/audit-links.json", "utf8")) as {
  release: string;
  links: [string, string, string, string, string][];
};
export const snapshot =
  "https://github.com/Dawes-Institute/paper-checks/releases/tag/" +
  registry.release;
export const scanTotals = {
  papers: cohort.papers.length,
  xml: Object.values(coverage).filter((r) => r.article).length,
  tested: Object.values(coverage).filter((r) => r.workbooks).length,
  matched: screening.matches,
  pairs: Object.values(coverage).reduce((n, r) => n + r.pairs, 0),
};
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
  )
    paper.links.push(link);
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
const topics: Record<string, string> = {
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
const metadata = new Map(cohort.papers.map((p) => [p.doi, p]));
for (const [doi, pmid, source, url, kind] of registry.links) {
  const key = doi || mappings[pmid] || "";
  const p = metadata.get(key);
  const number = url.match(/\/finding\/(\d+)/)?.[1];
  const detail = [topics[kind], number && "#" + number]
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
export const reportDirectory = Array.from(papers.values());
type Citation = [string, string, number, string, string, string];
let citations: Record<string, Citation> | undefined;
export function reportCitation(paper: Entry) {
  citations ??= JSON.parse(
    readFileSync("data/report-citations.json", "utf8"),
  ) as Record<string, Citation>;
  return citations[paper.doi] ?? citations["pmid:" + paper.pmid];
}

const slugs = new Map<string, Entry | null>();
for (const p of reportDirectory) {
  const slug = doiToPaperSlug(p.doi);
  if (slug) slugs.set(slug, slugs.has(slug) ? null : p);
}
export const reportSources = Array.from(
  new Set(reportDirectory.flatMap((p) => p.links.map((l) => l.source))),
).toSorted();

export function externalReports(id: string) {
  const key = normalizeIdentifier(id)
    .toLowerCase()
    .replace(/^pmid-/, "pmid:")
    .replace(/^pmcid-/, "");
  const entry =
    slugs.get(key) ?? byId.get(/^\d{5,9}$/.test(key) ? "pmid:" + key : key);
  if (!entry) return null;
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
