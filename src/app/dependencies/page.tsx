import { PubmedLinks } from "./PubmedLinks";
import { dependencies } from "@/lib/dependency-index";
import Experiment from "./Experiment";
import "../citations/map.css";
import "./dependencies.css";

export const dynamic="force-dynamic";
export const metadata={title:"Result dependencies",robots:{index:false,follow:true}};
const trace=(id:string)=>"/dependencies?id="+encodeURIComponent(id);
const number=(n=0)=>n.toLocaleString("en-US");
const map=(id:string)=>"/citations?id="+encodeURIComponent(id);
type Edge={pmc:number;version:number;ordinal:number;pmid:number;digest:string};

function Edges({list,incoming}:{list:Edge[];incoming:boolean}){
  if(!list.length) return null;
  return <section><h3>{incoming?"Versions citing this PMID":"References with PubMed identifiers"}</h3>
    {list.slice(0,25).map(r=>{
      const v="PMC"+r.pmc+"."+r.version;
      return <div key={v+"-"+r.ordinal} className="dep-edge">
        <a href={trace("PMC"+r.pmc)}>{v}</a> → <a href={trace("PMID:"+r.pmid)}>PMID {r.pmid}</a> · <a href={"https://pmc-oa-opendata.s3.amazonaws.com/"+v+"/"+v+".xml"}>XML reference position {r.ordinal}</a>
      </div>;
    })}
  </section>;
}

export default async function Page({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}){
  const args=Object.fromEntries(Object.entries(await searchParams).filter((kv):kv is [string,string]=>typeof kv[1]==="string"));
  const {id,doi,search,page,local,data,graph,pubmed,sources}=dependencies(args);
  const selected=data?.selected;
  const more=id?Math.max(pubmed?.incoming.count || 0,pubmed?.outgoing.count || 0)>page*25 || Math.max(data?.rows.length || 0,graph?.incoming.length || 0,graph?.outgoing.length || 0)>25:(data?.found || 0)>page*25;
  const url=(p:number)=>"/dependencies?"+new URLSearchParams({...args,page:String(p)});
  return <div className="citation-map">
    <div className="map-top"><strong>Result dependencies</strong><a href="/citations">Citation map →</a></div>
    <h1>What changes if one result changes?</h1>
    <p>Trace a paper to a dataset, inspect the exact row and rerun a calculation. A matching DOI is a lead. Check the original table before attributing an estimate to a paper.</p>
    <form className="map-search" action="/dependencies"><input name="id" type="search" defaultValue={id} aria-label="Public identifier" placeholder="DOI, PMID or PMCID" maxLength={256} required/><button>Trace paper</button></form>
    <div className="dep-examples"><a href="/dependencies?row=writing-46">Writing and learning</a><a href={trace("10.1177/02750740122064992")}>One paper, several outcomes</a><a href="/dependencies?row=language-326">Vowel discrimination</a><a href="/dependencies#browse">Browse below ↓</a></div>
    {pubmed && !id && <div className="dep-snapshot"><strong>{number(pubmed.coverage.papers)} papers with reference lists</strong> · {number(pubmed.coverage.positions)} citation positions in the 2026 PubMed sample. <a href={trace("PMID:39652367")}>Explore New York’s climate assessment →</a><br/><small>{pubmed.attribution} <a href="/api/dependencies?manifest=1&amp;id=39652367">Source files and checksums</a></small></div>}
    {id && <section><h2>{pubmed?.paper?.title || doi || id}</h2>
      {pubmed?.paper && doi && <p>{doi}</p>}
      {local?.papers.map(p=><p key={p.pmc}>{p.journal} · {p.year} · <a href={"https://pmc.ncbi.nlm.nih.gov/articles/PMC"+p.pmc+"/"}>PMC{p.pmc}</a> {p.pmid && <a href={"https://pubmed.ncbi.nlm.nih.gov/"+p.pmid+"/"}>PMID {p.pmid}</a>} {local.papers.length>1 && <a href={trace("PMC"+p.pmc)}>Inspect separately</a>}</p>)}
      {(local?.papers.length || 0)>1 && <p>Multiple records found. Showing up to six without combining their identifiers.</p>}
      <p><a href={map(doi || id)}>Open citation map</a></p>
      <h3>Dataset links</h3>
      {!data?.rows.length && <p>{page>1?"No further input rows.":"No assigned input or collection DOI found here. This leaves reliance unresolved."}</p>}
      {data?.rows.slice(0,25).map(r=><article key={r.id}><small>{r.doi===doi?"Possible source":"Collection publication"} · {r.id} · {r.locator}</small>
        <h3><a href={"/dependencies?row="+r.id}>{r.study} · {r.detail || r.series}</a></h3>
        Estimate {r.b} · Standard error {r.se} · <a href={"/dependencies?row="+r.id}>Test this input →</a></article>)}
      {pubmed && <PubmedLinks index={pubmed} page={page}/>}
      <h3>References from full-text PMC articles</h3>
      <p>Partial coverage. These are identifiers printed in reference lists. They may contain errors and do not establish numerical reuse.</p>
      {!graph?.incoming.length && !graph?.outgoing.length && <p>No indexed PMC references on this page.</p>}
      {graph && <><Edges list={graph.incoming} incoming/><Edges list={graph.outgoing} incoming={false}/></>}
    </section>}
    {!data && <p className="map-warning">Dataset calculations are temporarily unavailable.</p>}
    {data && selected && <>
      <h2>{selected.title}</h2>
      <p>{selected.groupName} · {number(selected.size)} inputs {selected.collection && <> · <a href={trace(selected.collection)}>Collection DOI</a> · <a href={map(selected.collection)}>Citation map</a></>}</p>
      {selected.source==="writing"?<p>PubBug refits the <a href="https://wviechtb.github.io/metadat/reference/dat.bangertdrowns2004.html">metadat example</a> with random effects (REML). It uses bias-corrected effects, equal group sizes for variance estimates and a normal interval. The 2004 paper used different inputs.</p>:<p>PubBug divides each estimate by its standard error and counts how many absolute z scores reach 1.96. This describes the dataset. Rows may share participants or papers. This calculation cannot establish a pooled effect or a change to the authors’ conclusion.</p>}
      <Experiment key={data.requested+selected.series} inputs={data.inputs} requested={data.requested} writing={selected.source==="writing"}/>
      <p><a href={"/api/dependencies?"+new URLSearchParams({series:selected.series})}>Download inputs and baseline (JSON)</a> · <a href={selected.source==="writing"?sources.writing:sources.bear}>Pinned source data</a></p>
    </>}
    {data && !selected && (args.row || args.series) && <p>That dataset row or group could not be found.</p>}
    {!id && data && <section id="browse">
      <h2>Explore {number(data.coverage.series)} analysis groups</h2>
      <form className="map-search" action="/dependencies#browse"><input type="search" name="q" aria-label="Search analysis groups" placeholder="Topic, dataset or collection DOI" defaultValue={search}/><button>Search groups</button></form>
      {search && <p>{data.found} groups · <a href="/dependencies#browse">Clear search</a></p>}
      {data.groups.map(g=><article key={g.series}><small>{g.source} · {number(g.size)} rows</small><h3><a href={"/dependencies?series="+g.series}>{g.title}</a></h3>{g.groupName}</article>)}
    </section>}
    <div className="map-directions">{page>1 && <a href={url(page-1)+(id?"":"#browse")}>← Previous</a>}{more && <a href={url(page+1)+(id?"":"#browse")}>Next 25 →</a>}</div>
    <section className="map-sources"><h3>Coverage and provenance</h3>
      {data && <p>{number(data.coverage.inputs)} inputs · {number(data.coverage.linked)} with possible source DOIs · {number(data.coverage.studies)} distinct source DOIs. Study matches come from BEAR. A dataset can change after the associated review appeared.</p>}
      {local && <p><a href="https://pmc.ncbi.nlm.nih.gov/tools/ftp/">{number(local.catalog.rows)} PMC identifier records</a> · {local.catalog.modified}.</p>}
      {graph && <p>{number(graph.stats.edges)} reference positions from {number(graph.stats.versions)} XML versions. Up to 2,000 bibliography entries per version. <a href={"/api/dependencies?"+new URLSearchParams(args)}>Inspect JSON and source hashes</a></p>}
      <p>Adapted from <a href="https://osf.io/fgdet/">Arel-Bundock et al.</a> and <a href="https://metalab.stanford.edu/datasets.html">MetaLab contributors, 2026.1</a> (<a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>) via <a href="https://github.com/wwiecek/BEAR">BEAR</a>, and the <a href="https://wviechtb.github.io/metadat/reference/dat.bangertdrowns2004.html">Bangert-Drowns et al. dataset prepared by Wolfgang Viechtbauer</a>. PubBug selects fields, numbers rows and recalculates statistics.</p>
    </section>
  </div>;
}
