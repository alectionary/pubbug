import { cache } from "react";
import { ArrowLeft, ArrowRight, Network } from "lucide-react";
import { ReadingList } from "@/components/ReadingList";
import { publicationMap, sampleDoi, type PublicationMap } from "@/lib/publication-map";
import { manyCopiesSearchUrl } from "@/lib/mirror";
import { doiKey } from "@/lib/domain/map-sources";
import { buildMetadata, truncateText } from "@/lib/seo";
import "./map.css";

export const dynamic="force-dynamic";
type Params=Promise<Record<string,string|string[]|undefined>>;
type MapData={m:PublicationMap};
const map=(id:string)=>"/citations?id="+encodeURIComponent(id);
const doiUrl=(id:string)=>"https://doi.org/"+encodeURIComponent(id).replace("%2F","/");
const pmc=(id:string)=>"https://pmc.ncbi.nlm.nih.gov/articles/"+id+"/";
const xml=(id:string)=>"https://pmc-oa-opendata.s3.amazonaws.com/"+id+"/"+id+".xml";
const number=(n:number)=>n.toLocaleString("en");
const day=(stamp:number)=>new Date(stamp*1000).toISOString().slice(0,10);
const read=cache(async(params:Params)=>{
  const raw=await params;
  const args=Object.fromEntries(Object.entries(raw).filter((entry):entry is [string,string]=>typeof entry[1]==="string"));
  const id=args.id || sampleDoi;
  return {args,id,m:await publicationMap({...args,id})};
});

export async function generateMetadata({searchParams}:{searchParams:Params}){
  const {m}=await read(searchParams);
  return buildMetadata({title:m?"Citation map · "+truncateText(m.title,86):"Citation map",path:m?map(m.doi):"/citations",
    description:"Trace references, inspect citing tables and compare publication versions and source records.",robots:{index:false,follow:true}});
}

function ReferenceLinks({id,label}:{id:string;label:string}){
  return <div><small>{label} </small><a href={doiUrl(id)}>{id}</a> · <a href={map(id)}>Map →</a></div>;
}

function References({m}:MapData){
  const refs=m.refs.toSorted((a,b)=>Number(b.conflict)-Number(a.conflict));
  const conflicts=refs.filter(r=>r.conflict).length;
  return <>
    <h2>Which sources did the authors cite?</h2>
    <p>{m.version && <><a href={xml(m.version)}>{m.version}</a> lists {m.versions.find(v=>v.version===m.version)?.count} references. </>}{m.crossref && <>Crossref reports {m.crossref["reference-count"] ?? "an unknown number of"} references. </>}PubBug compares up to 2,000 entries per source. Unmatched entries stay separate. A missing DOI can still have a valid citation.</p>
    {!!conflicts && <p className="map-warning">{conflicts} {conflicts===1?"reference has":"references have"} conflicting DOIs. Check the titles and author names before following either link.</p>}
    {!refs.length && <p>No reference list available here. <a href={doiUrl(m.doi)}>Check the publisher</a>.</p>}
    <ReadingList label="references" terms={refs.map(r=>[r.number,r.title,r.author,r.year,r.doi,r.registry,r.pmid,...r.sections].join(" "))}>
    {refs.map(r=><article key={[r.number,r.anchor,r.registryKey,r.title].join("-")}>
      <small>{r.number} · {[r.author,r.year].filter(Boolean).join(" · ")} {r.conflict && <b> · DOI conflict</b>}</small>
      <h3>{r.title || r.doi || r.registry || "No indexed title"}</h3>
      {r.sections.length>0 && <p>Appears in {r.sections.join(", ")}</p>}
      {r.doi && <ReferenceLinks id={r.doi} label={r.registry===r.doi?"PMC and Crossref":"PMC"}/>}
      {r.registry && r.registry!==r.doi && <ReferenceLinks id={r.registry} label="Crossref"/>}
      {r.conflict && m.doi===sampleDoi && r.doi==="10.1136/bjsm.2003.005181" && r.registry==="10.1136/bjsm.2003.008391" && <p>The PMC DOI opens Feller’s ACL rehabilitation study. Gabbett’s title and PMID match the Crossref DOI. The <a href={doiUrl(m.doi)+"#pone.0201264.ref019"}>printed reference</a> gives pages 74–749. PubMed lists 743–749.</p>}
      <small>{m.version && r.anchor && <><a href={pmc(m.version.split(".")[0] || "")+"#"+encodeURIComponent(r.anchor)}>Original entry</a> · </>}{/^\d+$/.test(r.pmid) && <><a href={"https://pubmed.ncbi.nlm.nih.gov/"+r.pmid+"/"}>PMID {r.pmid}</a> · </>}{r.basis==="PMC" || r.basis==="Crossref"?r.basis:"Matched by "+r.basis}</small>
    </article>)}
    </ReadingList>
  </>;
}

function Citing({m}:MapData){
  const a=m.incoming,f=m.filters;
  if(!a) return <p>Citation index unavailable for this paper. <a href={doiUrl(m.doi)}>Check the original</a>.</p>;
  const base=map(m.doi)+"&view=citing";
  const paging=base+(f?"&q="+encodeURIComponent(f.query)+"&filter="+f.filter+(f.year?"&year="+f.year:""):"");
  const peak=Math.max(1,...a.years.map(r=>r.count));
  return <>
    <h2>Who cited this paper?</h2>
    <p>{a.provider!=="OpenAlex" && !f && "Alternate index · "}{a.provider} · {number(a.total)} {f?"indexed":"reported"} citing works{a.updated?" · "+day(a.updated):""}. {a.partial && (f?"Indexing is incomplete.":"Only the first 10,000 are browsable here.")}</p>
    {f && <>
      {a.years.length>0 && <div className="map-years">{a.years.map(r=><a key={r.year} aria-label={r.count+" citations in "+r.year} href={base+"&year="+r.year+"#explore"} aria-current={f.year===r.year?"true":undefined}><small>{number(r.count)}</small><i style={{height:Math.max(3,Math.round(76*r.count/peak))}}/>{r.year}</a>)}</div>}
      <p>PubBug checked {number(a.checked)} texts for passages and {number(a.inspected)} for table citations. <a href={base+"&filter=tables#explore"}>{number(a.tables)} works cite this paper in a table</a>. A number in the same row may describe another result.</p>
      <form className="map-search" action="/citations#explore">
        <input type="hidden" name="id" value={m.doi}/><input type="hidden" name="view" value="citing"/>
        <input type="search" name="q" maxLength={100} defaultValue={f.query} aria-label="Citing title or ID" placeholder="Citing title or ID"/>
        <select name="year" aria-label="Year" defaultValue={f.year || ""}><option value="">All years</option>{a.years.map(r=><option key={r.year}>{r.year}</option>)}</select>
        <select name="filter" aria-label="Available evidence" defaultValue={f.filter}><option value="">All citations</option><option value="tables">Table mentions</option><option value="context">Direct passages</option><option value="checked">Text checked</option></select>
        <button type="submit">Filter</button><a href={base+"#explore"}>Reset</a>
      </form>
    </>}
    <small>{a.rows.length?number((m.page-1)*25+1)+"–"+number((m.page-1)*25+a.rows.length)+" of "+number(a.filtered):"No matches on this page."}</small>
    {a.rows.map(r=><article key={r.wid}>
      <small>{r.year || "Date unknown"} · {r.state==="checked"?"Text checked":"Citation only"} {r.retracted && " · Retraction flagged by OpenAlex"}</small>
      <h3>{r.title}</h3>
      {r.tables.map(t=><p key={t.anchor+"-"+t.row}><a href={pmc(r.pmc)+"#"+encodeURIComponent(t.anchor)}>{t.label || "Table"} · row {t.row}</a> · {t.grouped?"Multiple citations":t.inferred?"Author and reference number match":"Direct reference"}{t.numbers.length>0 && <> · Values in row {t.numbers.join(", ")}</>}</p>)}
      <a href={a.provider==="Europe PMC"?"https://europepmc.org/article/"+r.wid.replace(/^PMID:/,"MED:").replace(":","/"):(r.wid.startsWith("W")?"https://openalex.org/":"https://w3id.org/oc/meta/")+r.wid}>Index record</a>
      {r.pmc && <> · <a href={pmc(r.pmc)}>Full text</a></>}
      {r.xml?.startsWith("https://pmc-oa-opendata.s3.amazonaws.com/") && <> · <a href={r.xml}>Checked XML</a></>}
      {(doiKey(r.citing) || /^(?:PMID:|W)\d+$/.test(r.wid) || r.pmc) && <> · <a href={map(doiKey(r.citing) || (r.wid.startsWith("br/")?r.pmc:r.wid))}>Follow citations →</a></>}
    </article>)}
    <div className="map-links">{m.page>1 && <a href={paging+"&page="+(m.page-1)+"#explore"}>← Previous</a>}{m.page*25<a.filtered && <a href={paging+"&page="+(m.page+1)+"#explore"}>Next 25 →</a>}</div>
  </>;
}

function Results({m}:MapData){
  return <><h2>Which findings travelled?</h2>
    <p>Compare the exact result with what later authors wrote. A citation alone cannot tell you whether their conclusion depends on it.</p>
    {m.copy ? (
      <p><a href={m.copy.url}>Read the archived paper</a>{m.copy.tables.map(t=><span key={t.id}> · <a href={m.copy?.url+"#"+t.id}>{t.label || t.id}</a></span>)}</p>
    ) : (
      <p>We don’t mirror this paper ourselves — you might find it on <a href={manyCopiesSearchUrl(m.doi)} target="_blank" rel="nofollow noopener noreferrer">Many Copies ↗</a>.</p>
    )}
    {m.rowMatches.length>0 && <section className="map-evidence">
      <h3>Numbers shared by two tables</h3>
      <p>These rows share at least two decimal or percentage values. Compare the column headings, units and model names. A match can be coincidental. PubBug checked up to 500 source rows against {m.comparedWorks} citing works with table links, skipping grouped citations. Up to 100 matches appear here.</p>
      <ReadingList label="row comparisons" terms={m.rowMatches.map(t=>[t.title,t.pmc,t.source.label,...t.common].join(" "))}>
      {m.rowMatches.map(t=><article key={[t.pmc,t.source.anchor,t.source.row,t.citing.anchor,t.citing.row].join("-")}>
        <strong>{t.title}</strong>
        <div className="map-pair">
          <div><a href={pmc(m.version?.split(".")[0] || "")+"#"+encodeURIComponent(t.source.anchor)}>Source · {t.source.label} · row {t.source.row}</a><p>{t.source.numbers.join(" · ")}</p></div>
          <div><a href={pmc(t.pmc)+"#"+encodeURIComponent(t.citing.anchor)}>Later study · {t.citing.inferred && "Author and number match · "}{t.citing.label} · row {t.citing.row}</a><p>{t.citing.numbers.join(" · ")}</p></div>
        </div>
        <strong>In both rows · {t.common.join(", ")}</strong> · <a href={t.xml}>Citing XML</a>
      </article>)}
      </ReadingList>
    </section>}
    {!m.results.length && <p>No result checks listed here yet. <a href={"/paper/"+encodeURIComponent(m.doi)}>Open the paper record</a>.</p>}
    {m.results.map(r=><article key={r.id}>
      <small>{r.location} · {r.status}</small><h3><a href={r.path}>{r.title}</a></h3>
      <p>{r.summary}</p>{r.assumption && <p>{r.assumption}</p>}
      {r.readings.length>0 && <section className="map-evidence">
        <strong>Three reviews, three different comparisons</strong>
        {r.readings.map(t=><article key={t.id}><a href={pmc(t.id.split(".")[0] || "")+"#"+t.anchor}>{t.title}</a><p>{t.detail}</p><small><a href={xml(t.id)}>Citing XML</a>{t.part && <> · <a href={"/library/PMC6059460.1#"+t.part}>Compare source row</a></>}</small></article>)}
        None of these rows establishes reuse of the disputed 0.65.
      </section>}
      {r.scan && <p>{number(r.scan.checked)} texts screened · {number(r.scan.candidates)} possible uses from prose. <a href={r.path+"#citing-papers"}>Inspect the scan</a></p>}
      {r.scan?.examples.filter(e=>e.kind!=="citation").map(e=><blockquote key={e.work}>{e.excerpt} <a href={e.xml}>Check passage</a></blockquote>)}
    </article>)}
  </>;
}

function History({m}:MapData){
  const c=m.crossref;
  const updates=[...(c?.["update-to"] || []).map(u=>({DOI:u.DOI,type:u.type,direction:"This paper updates"})),...(c?.["updated-by"] || []).map(u=>({DOI:u.DOI,type:u.type,direction:"Updated by"}))];
  return <><h2>Publication history</h2>
    {(["accepted","published-online","published-print","published"] as const).map(key=>{
      const date=c?.[key]?.["date-parts"][0]?.join("-");
      return date?<p key={key}><strong>{date}</strong> · {key.replace("-"," ")}</p>:null;
    })}
    {m.work?.is_retracted && <p className="map-warning">OpenAlex flags a retraction. Check the publisher’s notice.</p>}
    {updates.map(u=><p key={u.DOI+u.type}>{u.direction} · {u.type} · <a href={doiUrl(u.DOI)}>{u.DOI}</a></p>)}
    {m.results.flatMap(r=>(r.events || []).map(e=><p key={e.date+r.id+e.kind}>{e.date} · {e.detail} · <a href={r.path}>Case history</a></p>))}
    <p>Registries can miss corrections. <a href={doiUrl(m.doi)}>Check the current publisher record</a>.</p>
    {m.versions.map(v=><article key={v.version}>
      <h3>{v.version} · {v.count} references</h3>
      <a href={xml(v.version)}>Source XML</a> · <a href={map(m.doi)+"&view=references&version="+v.version+"#explore"}>Compare references with Crossref</a>
      <p><small>Checked {day(v.checked)} · SHA-256 {v.digest}</small></p>
    </article>)}
    {Object.entries(c?.relation || {}).map(([key,items])=><details key={key}><summary>{key} · {items.length}</summary>{items.map(r=><p key={r.id}>{doiKey(r.id)?<a href={doiUrl(doiKey(r.id))}>{r.id}</a>:r.id}</p>)}</details>)}
  </>;
}

function People({m}:MapData){
  const g=m.graph;
  return <><h2>People, funding and shared sources</h2>
    <p>These links describe published records. A shared author, award or accession does not establish that the same participants or data were used.</p>
    {!!m.accessions?.length && <article><h3>Identifiers in the text</h3>{m.accessions.map(code=><p key={code}>{code} {m.shared.filter(s=>s.code===code).map(s=><span key={s.doi}> · <a href={map(s.doi)}>{s.doi}</a></span>)}</p>)}</article>}
    {m.connections.map(s=><article key={s.doi}><a href={map(s.doi)}>{s.doi}</a><p>{s.authors.join(", ")} {s.grants.join(", ")}</p></article>)}
    <h3>Authors</h3>
    {g?.authorships.length?g.authorships.map(a=><p key={a.researcher.id}><a href={"https://openalex.org/"+a.researcher.id}>{a.researcher.name}</a> {a.researcher.orcid && <a href={"https://orcid.org/"+a.researcher.orcid}>ORCID</a>} <small>{a.institutions.map(i=>i.name).join(" · ")}</small></p>):m.crossref?.author?.map(a=><p key={[a.given,a.family,a.name,a.ORCID].join("-")}>{a.name || [a.given,a.family].join(" ")} <small>{a.affiliation?.map(i=>i.name).join(" · ")}</small></p>)}
    <h3>Funders and awards</h3>
    {g?.funders.length?g.funders.map(a=><p key={a.funder.id}>{a.funder.name} · {a.awardIds.join(", ")}</p>):m.crossref?.funder?.length?m.crossref.funder.map(a=><p key={a.name}>{a.name} · {a.award?.join(", ")}</p>):<p>No indexed award details here.</p>}
    {g && <small>Author and grant links use the PubBug graph from {m.graphDate}.</small>}
  </>;
}

function Branches({m}:MapData){
  const refs=m.refs.toSorted((a,b)=>Number(b.conflict)-Number(a.conflict)).filter(r=>r.title && (r.registry || r.doi)).slice(0,3);
  const recent=m.incoming?.rows.filter(r=>doiKey(r.citing) || /^(?:PMID:|W)\d+$/.test(r.wid)).slice(0,3) || [];
  const leads=m.results.flatMap(r=>r.readings);
  return <div className="map-branches">
    <div><a className="map-cap" href={map(m.doi)+"&view=references#explore"}>References · {m.refs.length || "—"}</a>
      {refs.map(r=><a className="map-node" key={r.number+r.title} href={r.conflict?map(m.doi)+"&view=references#explore":map(r.registry || r.doi)}>
        <small>{r.conflict?<b>DOI conflict</b>:r.year || "Reference"}</small>{truncateText(r.title,66)}</a>)}
      {!refs.length && <small>No linked references available</small>}
    </div>
    <div className="map-focus"><Network size={24} aria-hidden="true"/><small>{m.work?.publication_year || m.graph?.work.year} · Selected paper</small>
      <strong>{truncateText(m.title,82)}</strong>
      <a href={map(m.doi)+"&view=results#explore"}>{m.results.length?m.results.length+" result "+(m.results.length===1?"check":"checks"):"Check results"} →</a>
    </div>
    <div><a className="map-cap" href={map(m.doi)+"&view=citing#explore"}>Citing works · {m.incoming?number(m.incoming.total):"—"}</a>
      {leads.length?leads.map(r=><a className="map-node" key={r.id} href={map(m.doi)+"&view=results#explore"}><small>Table comparison</small>{r.title}</a>):recent.map(r=><a key={r.wid} className="map-node" href={map(doiKey(r.citing) || r.wid)}><small>{r.year} · Citation</small>{truncateText(r.title,66)}</a>)}
      {!recent.length && !leads.length && <small>No indexed examples on this page</small>}
    </div>
  </div>;
}

const views=[["overview","Map"],["references","References"],["citing","Citing papers"],["results","Results"],["history","History"],["people","People & funding"]] as const;
export default async function Page({searchParams}:{searchParams:Params}){
  const {args,id,m}=await read(searchParams);
  const view=views.find(([key])=>key===args.view)?.[0] || "overview";
  return <div className="citation-map">
    <div className="map-top"><strong><Network size={19} aria-hidden="true"/> Citation map</strong>
    <form action="/citations" className="map-search"><input type="search" name="id" required maxLength={256} aria-label="Public DOI, PMID, PMCID or OpenAlex ID" placeholder="DOI, PMID or PMCID" defaultValue={args.id || ""}/><button type="submit">Map paper</button></form></div>
    {!m?<><h1>We couldn’t resolve this paper</h1><p>Check the identifier or try again later. <a href={"/dependencies?id="+encodeURIComponent(id)}>Search the local index</a>. Some sources may be unavailable. <a href="/citations">Explore a worked example</a>.</p></>:<>
    <small>{[m.crossref?.["container-title"]?.[0] || m.graph?.venue?.name || m.catalog?.journal,m.work?.publication_year || m.graph?.work.year || m.catalog?.year,m.graph?.topic?.name].filter(Boolean).join("  ·  ")}</small>
    <h1>{m.title}</h1>
    <div className="map-links"><a href={doiUrl(m.doi)}>{m.doi}</a><a href={"/paper/"+encodeURIComponent(m.doi)}>Paper record</a>{m.copy ? <a href={m.copy.url}>Read full text</a> : <a href={manyCopiesSearchUrl(m.doi)} target="_blank" rel="nofollow noopener noreferrer">Many Copies ↗</a>}<a href={"/api/map?"+new URLSearchParams({...args,id}).toString()}>JSON ↗</a></div>
    {m.trace && <p><a href={m.trace.url}>See how the RECOVERY trial changed the pooled result →</a></p>}
    {m.citations && <p><a href={"/dependencies?id=PMID:"+m.citations.pmid}>NIH sample · {number(m.citations.incoming)} citing papers · {number(m.citations.outgoing)} references →</a> <small>Partial coverage. Sources overlap. <a href={m.citations.origin}>iCite</a></small></p>}
    {m.baseline && <p><a href={"/dependencies?id=PMID:"+m.baseline.pmid}>PubMed sample · {number(m.baseline.incoming)} incoming citations · {number(m.baseline.outgoing)} outgoing references →</a><br/><small>{m.baseline.attribution}</small></p>}
    <p><a href={"/dependencies?id="+encodeURIComponent(m.doi)}>Trace result dependencies →</a> {m.dependencies && (m.dependencies.supplied>0 || m.dependencies.collected>0) && <strong> · {m.dependencies.supplied} possible source rows · {m.dependencies.collected} collection rows</strong>} {m.catalog && <small> · PMC{m.catalog.pmc} {m.catalog.pmid && " · PMID "+m.catalog.pmid}</small>} · <a href="/dependencies">Try a recalculation</a></p>
    <div className="map-tabs" id="explore">{views.map(([key,label])=><a key={key} aria-current={key===view?"page":undefined} href={map(m.doi)+"&view="+key+"#explore"}>{label}</a>)}</div>
    {view==="overview" && <>
      <Branches m={m}/>
      <div className="map-directions"><a href={map(m.doi)+"&view=references#explore"}><ArrowLeft size={16}/> Trace sources</a><a href={map(m.doi)+"&view=citing#explore"}>Follow later papers <ArrowRight size={16}/></a></div>
      <p>Follow a branch to another paper or open the full lists above. A citation alone cannot establish reliance on a finding.</p>
      {m.refs.some(r=>r.conflict) && <p className="map-warning"><a href={map(m.doi)+"&view=references#explore"}>Compare conflicting DOI records →</a></p>}
      {(m.results.length>0 || m.rowMatches.length>0) && <Results m={m}/>}
    </>}
    {view==="references" && <References m={m}/>}
    {view==="citing" && <Citing m={m}/>}
    {view==="results" && <Results m={m}/>}
    {view==="history" && <History m={m}/>}
    {view==="people" && <People m={m}/>}
    <section className="map-sources"><h3>Sources and coverage</h3>
      <p><a href={"https://api.crossref.org/works/"+encodeURIComponent(m.doi)}>Crossref</a> · {m.crossref?"Cited by "+(m.crossref["is-referenced-by-count"] ?? "unknown"):"Unavailable"} · {m.work?<a href={"https://openalex.org/"+m.work.id.split("/").pop()}>OpenAlex · Cited by {m.work.cited_by_count}</a>:"OpenAlex unavailable"}</p>
      <p>Counts differ by source, version and refresh date. Registry lookups can be cached for a day. Missing evidence does not establish absence. {!m.communityAvailable && "Community records unavailable."}</p>
      <p>For public identifiers only. PubBug queries OpenAlex and Crossref, with Europe PMC and OpenCitations as fallbacks. <a href="/literature">Explore monitored papers</a> · <a href="/agents">MCP</a> <code>publication_map</code></p>
    </section>
    </>}
  </div>;
}
