import {
  reportCitation,
  reportDirectory,
  reportSources,
} from "./external-reports";
import { replayFor } from "./rechecks";
import cohort from "../../data/external-reports.json";

const originals = new Map(cohort.papers.map((p) => [p.doi, p]));
function citation(p: (typeof reportDirectory)[number]) {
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
  return { sources: [...reportSources], papers: reportDirectory.map(citation) };
}
