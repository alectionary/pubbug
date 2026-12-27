import type { PubmedSnapshot } from "@/lib/pubmed-snapshot";

const format=(n:number)=>n.toLocaleString("en-US");
const pubmed=(pmid:number)=>"https://pubmed.ncbi.nlm.nih.gov/"+pmid+"/";

export function PubmedLinks({index,page}:{index:PubmedSnapshot;page:number}){
  if(index.conflict) return <p>These identifiers point to different PubMed records. Search by PMID to inspect one paper at a time.</p>;
  if(!index.pmid) return null;
  const {paper,pmid}=index;
  return <section className="dep-pubmed">
    <h3>PubMed reference lists</h3>
    {paper && <p>{paper.journal} · {paper.year} · <a href={pubmed(pmid)}>PMID {pmid}</a> · <a href={index.source+paper.file}>Source XML (.gz)</a></p>}
    <p>{index.attribution}</p>
    <p>Each number marks a reference position in the citing record. PubMed may omit references. A citation alone cannot show that one result depends on another.</p>
    {!paper && !index.incoming.count && <p>No links in this sample.</p>}
    <div className="dep-columns">
      {(["incoming","outgoing"] as const).map(direction=>{
        const inbound=direction==="incoming";
        const {count,links}=index[direction];
        if(!count) return null;
        return <details key={direction} open={page>1 || count<=8}>
          <summary>{inbound?"Citations to this paper":"References from this paper"} · {format(count)}</summary>
          {links.map(({pmid:key,ordinal,paper:other})=><article key={ordinal+"-"+key}>
            <small><a href={pubmed(inbound?key:pmid)}>Reference {ordinal}</a> · {inbound?"from":"to"} PMID {key}</small>
            <div><a href={"/dependencies?id=PMID:"+key}>{other?.title || "Explore PMID "+key}</a></div>
            {other && <small>{other.journal} · {other.year}</small>}
          </article>)}
          <small>{links.length?<>Showing {format((page-1)*25+1)}–{format((page-1)*25+links.length)} of {format(count)}</>:"No further entries."}</small>
        </details>;
      })}
    </div>
  </section>;
}
