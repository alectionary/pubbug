"use client";

import { useState } from "react";
import s from "./report.module.css";

export function Compare({ invasion = false }) {
  const [view, setView] = useState(0);
  const title = invasion ? "Invasion" : "Migration";
  const labels = invasion ? ["pCDNA-NC", "pCDNA-BANCR"] : ["pCDNA-HOTAIR", "Empty vector"];
  return <section className={s.compare} aria-label={title+" image comparison"}>
    <div className={s.bar}>
      <h2>{title}</h2>
      <div role="group" aria-label={title+" view"}>
        {["Both", "Liu", "Sun"].map((name, i) => <button key={name} type="button" aria-pressed={i===view} onClick={()=>setView(i)}>{name}</button>)}
      </div>
    </div>
    <div className={s.pair} data-single={view!==0} data-small={invasion} aria-live="polite">
      {["liu", "sun"].map((name, i) => <figure key={name} hidden={view!==0 && view!==i+1}>
        <img src={"/image-audits/a549/"+name+(invasion?"-invasion":"")+".png"} width={invasion?110:274} height={invasion?98:217} alt={title+" crop from "+(i===0?"Liu Figure 4B":"Sun Figure 4D")+", "+labels[i]}/>
        <figcaption><span>{i===0?"Liu · Fig. 4B":"Sun · Fig. 4D"}</span><strong>{labels[i]}</strong></figcaption>
      </figure>)}
    </div>
    <p>Switch between Liu and Sun to compare the aligned {invasion?"corners":"fields"} in place.</p>
  </section>;
}
