"use client";

import { useState } from "react";
import type { Input } from "@/lib/dependency-index";
import { replay,fromMeans,type Means } from "@/lib/domain/dependency-replay";

type Summary=ReturnType<typeof replay>;
const number=(n:number)=>n.toFixed(4);
function SummaryLine({label,result}:{label:string;result:Summary}){
  if(!result) return <p>{label} · No estimate</p>;
  const mean=result.kind==="mean";
  const x=(value:number)=>Math.min(100,Math.max(0,value*(mean?250:100)));
  return <div className="dep-line">
    <div><strong>{label}</strong> <span>{mean?number(result.value):(result.value*100).toFixed(2)+"%"}</span></div>
    {mean?<small>95% CI [{number(result.low)}, {number(result.high)}] · τ² {number(result.tau2)}</small>:<small>{result.count} of {result.total} estimates at |z| ≥ 1.96</small>}
    {(!mean || result.low>=0 && result.high<=0.4) && <div className="dep-track" aria-hidden="true">
      <i style={{left:mean?x(result.low)+"%":0,width:(mean?x(result.high)-x(result.low):x(result.value))+"%"}}/>
      <b style={{left:x(result.value)+"%"}}/>
    </div>}
  </div>;
}

function MeansPanel({means,apply}:{means:Means;apply:(b:number,se:number)=>void}){
  const [first,update]=useState(String(means.first));
  const changed=fromMeans({...means,first:first.trim()?Number(first):NaN});
  return <div className="dep-means">
    <p>n = {means.n} · SD = {means.sd}{means.pairedSD!==null && <> and {means.pairedSD} · r = {means.correlation??"unknown"}{means.imputed?" (imputed)":""}</>}</p>
    <div className="map-search"><label>First mean<input type="number" step="any" value={first} onChange={e=>update(e.target.value)}/></label>
    <span>Second value · {means.second}</span></div>
    {changed && <p>Standardized difference {number(changed.d)} × correction {number(changed.correction)} = <strong>{number(changed.b)}</strong>{changed.se!==null?" · SE "+number(changed.se):" · Missing correlation prevents an SE replay."}</p>}
    <div className="dep-actions">
      {changed && changed.se!==null && changed.se>=1e-8 && changed.se<1e6 && Math.abs(changed.b)<1e6 && <button onClick={()=>apply(changed.b,Number(changed.se))}>Apply to group</button>}
      <button onClick={()=>update(String(means.first))}>Reset mean</button>
    </div>
    <small>Reconstruction for this dataset. Divide the difference by {means.pairedSD===null?"the first SD":"the root mean square of the two SDs"} and multiply by 1 − 3 / [4(n − 2)]. Keep sample size, dispersion and any correlation fixed when changing the mean.</small>
  </div>;
}

export default function Experiment({inputs,requested,writing}:{inputs:Input[];requested:string;writing:boolean}){
  const [picked,setPicked]=useState(requested);
  const [edit,setEdit]=useState(false);
  const [estimate,setEstimate]=useState("");
  const [error,setError]=useState("");
  const [query,setQuery]=useState("");
  const [limit,setLimit]=useState(100);
  const [whole,setWhole]=useState(false);
  const item=inputs.find(r=>r.id===picked) ?? inputs[0];
  if(!item) return null;
  const choose=(row:Input)=>{
    setPicked(row.id);
    setEdit(false);
    setWhole(false);
    setEstimate("");
    setError("");
  };
  const b=Number(estimate),se=Number(error);
  const valid=estimate.trim()!=="" && Number.isFinite(b) && Math.abs(b)<1e6 && se>=1e-8 && se<1e6;
  const rows=edit?inputs.map(r=>r.id===item.id?{b,se}:r):inputs.filter(r=>whole?r.doi!==item.doi:r.id!==item.id);
  const baseline=replay(inputs,writing);
  const after=edit && !valid?null:replay(rows,writing);
  const delta=baseline && after?after.value-baseline.value:null;
  const matches=inputs.filter(r=>[r.id,r.locator,r.study,r.detail,r.doi].join(" ").toLowerCase().includes(query.toLowerCase().trim()));
  const count=item.doi?inputs.filter(r=>r.doi===item.doi).length:0;
  return <section className="dep-experiment">
    <div className="dep-box">
      <small>Input {item.locator} · <a href={"/dependencies?row="+item.id}>Link to this row</a></small>
      <h3>{item.study} · {item.detail}</h3>
      <p>Estimate {item.b.toPrecision(6)} · Standard error {item.se.toPrecision(6)} · z = {number(item.b/item.se)}</p>
      {item.doi?<p>Source match · <a href={"/dependencies?id="+encodeURIComponent(item.doi)}>{item.doi}</a></p>:<small>No primary DOI assigned to this row.</small>}
      {item.means && <details open={!!item.blocks} key={item.id}>
        <summary>Recalculate from means</summary>
        {item.blocks && <div>
          <p><a href={item.blocks.url}>Mulak et al. · S1 Table</a> · {item.blocks.condition}</p>
          <p>Vowel change · ({item.blocks.vowel.join(" + ")}) / 2 = {item.means.first} ms<br/>No change · ({item.blocks.control.join(" + ")}) / 2 = {item.means.second} ms</p>
          <small>Both block averages match the dataset. The SDs and correlation below come from the dataset. This does not establish inclusion in a particular published pooled result.</small>
        </div>}
        <MeansPanel means={item.means} apply={(value,standardError)=>{setEdit(true);setWhole(false);setEstimate(String(value));setError(String(standardError));}}/>
      </details>}
      <div className="dep-actions">
        <button aria-pressed={!edit && !whole} onClick={()=>choose(item)}>Remove one row</button>
        {count>1 && <button aria-pressed={whole} onClick={()=>{setEdit(false);setWhole(true);}}>Remove all {count} rows for this DOI</button>}
        <button aria-pressed={edit} onClick={()=>{setEdit(true);setWhole(false);setEstimate(String(item.b));setError(String(item.se));}}>Change values</button>
      </div>
      {edit && <div className="map-search"><label>Estimate<input type="number" step="any" value={estimate} onChange={e=>setEstimate(e.target.value)}/></label>
        <label>Standard error<input type="number" step="any" value={error} onChange={e=>setError(e.target.value)}/></label>
        {!valid && <p>Enter a finite estimate and a positive standard error within the supported range.</p>}</div>}
      <div aria-live="polite">
        <SummaryLine label="Baseline" result={baseline}/>
        <SummaryLine label={edit?"Hypothetical change":"After removal"} result={after}/>
        {delta!==null && <p><strong>Change · {delta>0?"+":""}{writing?number(delta):number(100*delta)+" percentage points"}</strong></p>}
      </div>
      <small>{writing?"Pooled standardized mean difference · Plot range 0 to 0.4. Intervals outside this range appear as numbers only.":"Share of rows over the threshold · 0 to 100%."} Hypothetical changes stay in this tab.</small>
    </div>
    <div><h3>Choose an input</h3>
      <label className="dep-filter">Filter {inputs.length.toLocaleString("en-US")} rows<input type="search" value={query} placeholder="Author, DOI or row" onChange={e=>{setQuery(e.target.value);setLimit(100);}}/></label>
      <div className="dep-list">
      {matches.slice(0,limit).map(row=><button key={row.id} aria-pressed={item.id===row.id} onClick={()=>choose(row)}>
        <strong>{row.study}</strong><small>{row.locator} · {row.detail} · {Number(row.b.toPrecision(5))}</small>
      </button>)}
      {!matches.length && <p>No matching inputs.</p>}
      {matches.length>limit && <button onClick={()=>setLimit(limit+100)}>Show more · {matches.length-limit} remaining</button>}

      </div>
    </div>
  </section>;
}
