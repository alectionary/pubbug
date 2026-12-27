import type { Pairs } from "@/lib/open-citations";

const format=(n:number)=>n.toLocaleString("en-US");
const record=(n:number)=>"https://pubmed.ncbi.nlm.nih.gov/"+n+"/";

export function CitationLinks({index,page}:{index:Pairs;page:number}){
  if(!index.pmid || !(index.incoming.count || index.outgoing.count)) return null;
  return <section className="dep-pubmed">
    <h2>Citations</h2>
    <p>A reference tells you which paper the authors cited. To see which result they used, check their calculation.</p>
    <div className="dep-columns">
      {(["incoming","outgoing"] as const).map(direction=>{
        const {count,links}=index[direction];
        if(!count) return null;
        return <details key={direction} open={page>1 || count<=6}>
          <summary>{direction==="incoming"?"Papers citing this one":"Papers it cites"} · {format(count)}</summary>
          {links.map(row=><article key={row.pmid}>
            <a href={"/dependencies?id=PMID:"+row.pmid}>{row.title || row.doi || "Explore PMID "+row.pmid}</a>
            <div><small>{[row.journal,row.year].filter(Boolean).join(" · ")} <a href={record(row.pmid)}>PMID {row.pmid}</a></small></div>
          </article>)}
          <small>{links.length?<>Showing {format((page-1)*25+1)}–{format((page-1)*25+links.length)} of {format(count)}</>:"No further entries."}</small>
        </details>;
      })}
    </div>
    <small>Partial <a href={index.origin}>NIH iCite</a> index · {format(index.coverage.sources)} citing papers · {format(index.coverage.pairs)} distinct links. Titles from PubMed and Europe PMC. Sources can overlap.</small>
  </section>;
}
