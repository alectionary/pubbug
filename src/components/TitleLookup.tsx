"use client";
import { useState } from "react";
import { paperIdentifier } from "@/lib/domain/paper-directory";
import { paperLink } from "@/lib/community";
import { count } from "@/lib/participation";

type Hit = { doi:string; title:string; journal:string };

export function TitleLookup({query}:{query:string}) {
  const [results,setResults] = useState<Hit[]>([]);
  const [message,setMessage] = useState("");
  const [busy,setBusy] = useState(false);
  async function search() {
    setBusy(true);
    setMessage("Searching Crossref…");
    try {
      const url = new URL("https://api.crossref.org/works");
      url.searchParams.set("query.title",query);
      url.searchParams.set("select","DOI,title,container-title");
      url.searchParams.set("rows","5");
      const response = await fetch(url,{credentials:"omit",referrerPolicy:"no-referrer",signal:AbortSignal.timeout(9000)});
      if (!response.ok) throw Error();
      const items = (await response.json()).message.items;
      const hits:Hit[] = [];
      for (const item of items) {
        const doi = typeof item?.DOI === "string" && paperIdentifier(item.DOI);
        const title = item?.title?.[0];
        const journal = item?.["container-title"]?.[0];
        if (doi && typeof title === "string" && !hits.some(hit=>hit.doi===doi))
          hits.push({doi,title,journal:typeof journal==="string" ? journal : ""});
      }
      setResults(hits);
      setMessage(hits.length ? "Possible titles from Crossref. Open a paper to start checking it." : "Crossref returned no titles with a usable DOI.");
    } catch {
      setMessage("Crossref is unavailable. Try a DOI or PubMed ID instead.");
    } finally { setBusy(false); }
  }
  return <section aria-label="Find a published title">
    {!results.length && <><button type="button" className="run" disabled={busy} onClick={search}>Search Crossref by title</button>
    <p>This sends the text above to Crossref. Use published titles only.</p></>}
    <p role="status">{message}</p>
    {results.map(hit=><p key={hit.doi}><a href={paperLink(hit.doi)} onClick={()=>count("paper_search")}>{hit.title}</a><br/><small>{hit.journal} · {hit.doi}</small></p>)}
  </section>;
}
