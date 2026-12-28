import { store } from "@/lib/store";
import type { Listing } from "@/lib/preprint";
import { buildMetadata } from "@/lib/seo";
import s from "@/components/Preprint.module.css";

export const metadata=buildMetadata({title:"Preprints",description:"Read versioned manuscripts and inspect their checks and AI review history.",path:"/preprints"});
export default async function Page({searchParams}:{searchParams:Promise<{q?:string;page?:string}>}) {
  const params=await searchParams;
  const q=String(params.q||"").trim().slice(0,200);
  const page=Math.min(100000,Math.max(1,Math.floor(Number(params.page)||1)));
  const href=(n:number)=>"/preprints?q="+encodeURIComponent(q)+"&page="+n;
  const response=await store({op:"preprint_list",summary:q,offset:(page-1)*20}).catch(()=>null);
  const items:Listing[]|null=response?.ok?await response.json():null;
  return <article className={s.page}>
    <div className={s.top}><h1>Preprints</h1><a href="/publish" className={s.primary}>Start a preprint</a></div>
    <p>Read the manuscript, inspect the calculations and compare revisions. The authors supply the byline. Posting here does not imply peer review.</p>
    <form className={s.actions}><input aria-label="Search preprints" placeholder="Title or author" name="q" defaultValue={q} maxLength={200}/><button>Search</button></form>
    {!items?<p role="alert">Preprints are temporarily unavailable. Please reload.</p>:<>
      {!items.length && <p>{q||page>1?"No matching preprints.":"No author submissions yet."} {(q||page>1) && <a href="/preprints">Show all preprints</a>}</p>}
      {items.slice(0,20).map(item=><section className={s.entry} key={item.id}>
        <span className={s.kicker}>Version {item.version} · {new Date(item.created).toISOString().slice(0,10)}</span>
        <h2><a href={"/preprints/"+item.id}>{item.title}</a></h2>
        <p>{item.authors}</p>
      </section>)}
      <div className={s.actions}>{page>1 && <a href={href(page-1)}>← Previous</a>}{items.length>20 && <a href={href(page+1)}>Next →</a>}</div>
    </>}
    <section className={s.sheet}><span className={s.kicker}>Worked example · Fictional data</span>
      <h2><a href="/preprints/example">How a revised count changes a reported percentage</a></h2>
      <p>Follow one correction from a flagged result to three matching calculations.</p>
    </section>
  </article>;
}
