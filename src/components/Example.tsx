"use client";
import { useState } from "react";

export function Example(){
  const [count,set] = useState(51);
  return <section className="example" aria-label="Interactive example">
    <div className="example-top"><a href="/pcve/PB-003">PB-003</a><span>Reported 99.7%</span></div>
    <h2>Can 99.7% be a whole number of patients out of 52?</h2>
    <div className="patients" aria-hidden="true">
      {Array.from({length:52},(_,i)=><i key={i} className={i<count?"filled":""}/>)}
    </div>
    <div className="example-row">
      <div role="group" aria-label="Choose a patient count">
        {[51,52].map(n=><button type="button" key={n} aria-pressed={count===n} onClick={()=>set(n)}>{n} / 52</button>)}
      </div>
      <output aria-live="polite">{(100*count/52).toFixed(1)}%</output>
    </div>
    <p>Neither count rounds to 99.7%. <a href="/workbench#PB-003">Try a different denominator</a> or <a href="/pcve/PB-003#review">check the source</a>.</p>
  </section>;
}
