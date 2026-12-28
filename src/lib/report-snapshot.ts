import {
  getExternalReportsData,
  reportCitation,
  reportDirectory,
  reportSources,
} from "./external-reports";
import { replayFor } from "./rechecks";

type OriginalPaper = { doi: string; journal?: string; year?: number | string };
let originalsCache: Map<string, OriginalPaper> | undefined;

function getOriginals(): Map<string, OriginalPaper> {
  if (originalsCache) return originalsCache;
  const papers = getExternalReportsData().papers as OriginalPaper[];
  originalsCache = new Map(papers.map((p) => [p.doi, p]));
  return originalsCache;
}

function citation(
  p: (typeof reportDirectory)[number],
  originals: Map<string, OriginalPaper>,
) {
  const original = originals.get(p.doi);
  const [name, publication, date, authors, pubmed, pmc] =
    reportCitation(p) ?? (["", "", 0, "", "", ""] as const);
  const title = p.title || name || "";
  const journal = original?.journal || publication || "";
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

export function reportSnapshot() {
  const originals = getOriginals();
  return {
    sources: [...reportSources],
    papers: reportDirectory.map((p) => citation(p, originals)),
  };
}
