"use client";

import { useState } from "react";
import { resultTrace, pool } from "@/lib/domain/result-trace";

const {who}=resultTrace;
const baseline=pool(who);
const position=(x:number)=>100*Math.log(x/0.4)/Math.log(3);

function Estimate({label,values}:{label:string;values:ReturnType<typeof pool>}){
  const {ratio,low,high}=values;
  return <div className="tr-estimate">
    <div>{label}</div><div><strong>{ratio.toFixed(2)}</strong> ({low.toFixed(2)}–{high.toFixed(2)})</div>
    <div className="tr-line" aria-hidden="true">
      <span style={{left:position(low)+"%",width:position(high)-position(low)+"%"}}/>
      <i style={{left:position(ratio)+"%"}}/>
    </div>
  </div>;
}

export default function Omission(){
  const [index,select]=useState(0);
  const selected=who[index];
  if(!selected) return null;
  const {name,cells:[a,n,c,m]}=selected;
  const value=pool(who.filter((_,k)=>k!==index));
  const weight=100*(1-value.precision/baseline.precision);
  return <section className="tr-model">
    <label>Leave out <select value={index} onChange={e=>select(Number(e.target.value))}>
      {who.map((row,k)=><option key={row.name} value={k}>{row.name}</option>)}
    </select></label>
    <div aria-live="polite" aria-atomic="true">
      <p>{name} contributed {weight.toFixed(1)}% of the weight. The analysis used {a} deaths among {n} people assigned steroids and {c} among {m} controls.</p>
      <small>Odds ratio for death (95% confidence interval)</small>
      <div className="tr-plot">
        <Estimate label="All seven trials" values={baseline}/>
        <Estimate label={"Without "+name} values={value}/>
        <small style={{left:position(1)+"%"}}>1 · Equal odds</small>
      </div>
      <p>The estimate {value.ratio>baseline.ratio?"moves toward":"moves away from"} equal odds. The interval {value.high>=1?"now includes":"still excludes"} 1.</p>
      <small>{index===0?"Both estimates and intervals match those reported by WHO REACT to two decimal places.":"PubBug recalculated this comparison using the six remaining trials."}</small>
    </div>
  </section>;
}
