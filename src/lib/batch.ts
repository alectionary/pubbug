type Work = {
  doi?: string;
  title?: string;
  publication_year?: number;
  cited_by_count?: number;
  is_retracted?: boolean;
  primary_location?: { source?: { display_name?: string } };
  ids?: { pmid?: string; pmcid?: string };
};

export async function fetchOpenAlexBatch(identifiers: string[], timeoutMs = 7000) {
  const map = new Map<string, Work>();
  const filters: string[] = [];
  for (const kind of ["doi", "pmid"]) {
    const ids = identifiers.flatMap(id => {
      if (kind === "doi" && /^10\.\d{4,9}\//i.test(id)) return ["https://doi.org/" + id];
      if (kind === "pmid" && /^PMID:\d{5,9}$/i.test(id)) return [id.slice(5)];
      return [];
    });
    for (let i = 0; i < ids.length; i += 40) {
      filters.push(kind + ":" + ids.slice(i, i + 40).join("|"));
    }
  }
  await Promise.all(filters.map(async filter => {
    try {
      const params = new URLSearchParams({
        filter, select: "doi,title,publication_year,cited_by_count,is_retracted,primary_location,ids", "per-page": "50",
      });
      const response = await fetch("https://api.openalex.org/works?" + params, {
        headers: { "User-Agent": "PubBug/1 (https://pubbug.org)" },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!response.ok) {
        await response.body?.cancel();
        return;
      }
      const data: {results?: Work[]} = await response.json();
      for (const work of data.results || []) {
        const pmid = work.ids?.pmid?.match(/(\d{5,9})\/?$/)?.[1];
        const doi = work.doi?.replace(/^https?:\/\/doi\.org\//i, "").toLowerCase();
        if (pmid) map.set("pmid:" + pmid, work);
        if (doi) map.set(doi, work);
      }
    } catch {}
  }));
  return map;
}
