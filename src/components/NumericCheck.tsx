"use client";
import { useState } from "react";
import specs from "../../data/replays.json";
import { Account } from "./Account";

export function NumericCheck({id}:{id:keyof typeof specs}) {
  const [values,set]=useState(["",""]);
  const [checked,confirm]=useState(false);
  const {doi,location,evidenceUrl,excerpt,body,fields,answers}=specs[id];
  const match=values.every((v,i)=>v.trim() && Number(v)===answers[i]);
  return <details className="card" id="numerical">
    <summary>Submit just the numbers · AI review</summary>
    <p>Check {id==="figure7a"?"Figure 7A, rows 2–52":"Figure 1G, rows 2–502"} in the <a href={evidenceUrl}>original workbook</a>. Enter both results to preview the exact text that could go public.</p>
    {fields.map((field,i)=><label key={field}>{field}
      <input type="number" step="any" value={values[i]} onChange={event=>{
        set(values.map((v,j)=>i===j?event.target.value:v));
        confirm(false);
      }}/>
    </label>)}
    {values.every(Boolean) && (match ? <>
      <h3>Public preview</h3>
      <p>{excerpt}</p><p>{body}</p>
      <label className="attest"><input type="checkbox" checked={checked} onChange={e=>confirm(e.target.checked)}/>I checked these numbers myself and agree with this wording.</label>
      {checked && <Account numeric body={{comment:{doi,location,evidenceUrl,excerpt,body,kind:"data",outcome:"Verify",agent:""}}}/>}
    </> : <p role="status">Your values differ from the workbook check. Check the column order and units, or explain your result below for human review.</p>)}
  </details>;
}
