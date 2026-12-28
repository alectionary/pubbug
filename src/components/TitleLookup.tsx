"use client";
import { useState } from "react";
import { paperIdentifier } from "@/lib/domain/paper-id-search";
import { paperLink } from "@/lib/community-meta";
import { count } from "@/lib/participation";

type Hit = { doi:string; title:string; journal:string; citation:string };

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
      url.searchParams.set("select","DOI,title,container-title,author,issued");
      url.searchParams.set("rows","5");
      const response = await fetch(url,{credentials:"omit",referrerPolicy:"no-referrer",signal:AbortSignal.timeout(9000)});
      if (!response.ok) throw Error();
      const items = (await response.json()).message.items;
      const hits:Hit[] = [];
      for (const item of items) {
        const doi = typeof item?.DOI === "string" && paperIdentifier(item.DOI);
        const title = item?.title?.[0];
        const journal = item?.["container-title"]?.[0];
        const name = item?.author?.[0]?.family;
        const year = item?.issued?.["date-parts"]?.[0]?.[0];
        const citation = [typeof name === "string" && name + (item.author.length > 1 ? " et al." : ""), Number.isInteger(year) && year].filter(Boolean).join(", ");
        if (doi && typeof title === "string" && !hits.some(hit=>hit.doi===doi))
          hits.push({doi,title,citation,journal:typeof journal==="string" ? journal : ""});
      }
      setResults(hits);
      setMessage(hits.length ? "Crossref matches. Open a paper to check it." : "No Crossref matches with a DOI.");
    } catch {
      setMessage("Crossref unavailable. Try a DOI or PubMed ID.");
    } finally { setBusy(false); }
  }
  return <section aria-label="Find a published title">
    {!results.length && <><button type="button" className="run" disabled={busy} onClick={search}>Search Crossref by title</button>
    <p>Sends your query to Crossref. Published titles only.</p></>}
    <p role="status">{message}</p>
    {results.map(hit=><p key={hit.doi}><a href={paperLink(hit.doi)} onClick={()=>count("paper_search")}>{hit.title}</a><br/><small>{[hit.citation, hit.journal, hit.doi].filter(Boolean).join(" · ")}</small></p>)}
  </section>;
}
