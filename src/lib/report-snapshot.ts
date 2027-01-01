import {
  getExternalReportsData,
  reportCitation,
  reportDirectory,
  reportSources,
} from "./external-reports";
import { getProcessSingleton } from "./process-cache";
import { replayFor } from "./rechecks";

type OriginalPaper = { doi: string; journal?: string; year?: number | string };

const JOURNAL_ALIASES: Record<string, string> = {
  "nat commun": "Nature Communications",
  "plos one": "PLOS ONE",
  "sci rep": "Scientific Reports",
  elife: "eLife",
  "commun biol": "Communications Biology",
  "cell death dis": "Cell Death & Disease",
  "plos biol": "PLOS Biology",
  "front oncol": "Frontiers in Oncology",
  "sci adv": "Science Advances",
  "proc natl acad sci u s a": "PNAS",
  "int j mol sci": "International Journal of Molecular Sciences",
  "nat med": "Nature Medicine",
  "nat genet": "Nature Genetics",
  "nat cell biol": "Nature Cell Biology",
  "nat methods": "Nature Methods",
  "nat biotech": "Nature Biotechnology",
  "nat biotechnol": "Nature Biotechnology",
  "nat neurosci": "Nature Neuroscience",
  "nat immunol": "Nature Immunology",
  "nat struct mol biol": "Nature Structural & Molecular Biology",
};

function normalizeJournalName(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  return JOURNAL_ALIASES[trimmed.toLowerCase()] ?? trimmed;
}

function getOriginals(): Map<string, OriginalPaper> {
  return getProcessSingleton("report-snapshot:originals", () => {
    const papers = getExternalReportsData().papers as OriginalPaper[];
    return new Map(papers.map((p) => [p.doi, p]));
  });
}

function citation(
  p: (typeof reportDirectory)[number],
  originals: Map<string, OriginalPaper>,
) {
  const original = originals.get(p.doi);
  const [name, publication, date, authors, pubmed, pmc] =
    reportCitation(p) ?? (["", "", 0, "", "", ""] as const);
  const title = p.title || name || "";
  const journal = normalizeJournalName(original?.journal || publication || "");
  const year = Number(original?.year || date || 0);
  const pmid = p.pmid || pubmed || "";
  const pmcid = p.pmcid || pmc || "";
  const recheck = replayFor(p.doi);
  const id = p.doi && !p.doi.includes("<") ? p.doi : "PMID:" + pmid;
  return {
    id,
    title,
    journal,
    year,
    authors,
    pmid,
    pmcid,
    recheck,
    doi: p.doi,
    links: p.links,
  };
}

type SnapshotData = {
  sources: string[];
  papers: ReturnType<typeof citation>[];
};

function getSnapshotData(): SnapshotData {
  return getProcessSingleton("report-snapshot:data", () => {
    const originals = getOriginals();
    return {
      sources: [...reportSources],
      papers: reportDirectory.map((p) => citation(p, originals)),
    };
  });
}

export function reportSnapshot() {
  const cached = getSnapshotData();
  return {
    sources: [...cached.sources],
    papers: cached.papers,
  };
}
