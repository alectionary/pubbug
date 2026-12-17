"use client";
import { useState } from "react";
import { count } from "@/lib/participation";
import specs from "../../data/replays.json";
import { Account } from "./Account";

type Figure = keyof typeof specs;

async function reproduce(file: File, id: Figure) {
  if (file.size > 5000000) throw Error();
  const bytes = await file.arrayBuffer();
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  if (Array.from(hash, b => b.toString(16).padStart(2, "0")).join("") !== specs[id].sha256) throw Error();
  const { parseXlsx } = await import("@/lib/forensics/spreadsheet");
  const sheets = await parseXlsx(new Uint8Array(bytes));
  const spectra = id === "figure7a";
  const sheet = sheets.find(s => s.name === (spectra ? "Figure 7A" : "Figure 1G"));
  const n = spectra ? 51 : 501;
  const rows = sheet?.rows.slice(1,n+1);
  if (!rows || rows.length !== n) throw Error();
  const [a,b] = specs[id].answers;
  if (a === undefined || b === undefined) throw Error();
  if (spectra) {
    if (rows.some(r => ![r[21],r[22],r[23]].every(Number.isFinite))) throw Error();
    return rows.filter(r => r[22] === r[23]).length === a &&
      rows.filter(r => r[21] === r[22]).length === b;
  }
  return rows.every(r => [r[2],r[3],r[4],r[5]].every(Number.isFinite) &&
    Math.abs(Number(r[2])-Number(r[4])-a) <= 0.000001 &&
    Math.abs(Number(r[3])-Number(r[5])-b) <= 0.000001);
}

export function NumericCheck({id}:{id:Figure}) {
  const [state,set]=useState<"idle"|"checking"|"verified"|"error">("idle");
  const [checked,confirm]=useState(false);
  const {doi,location,evidenceUrl,excerpt,body}=specs[id];
  const figure = id==="figure7a" ? "Figure 7A" : "Figure 1G";
  return (
    <details className="disclosure-clean" id="numerical">
      <summary>Reproduce the calculation from the {figure} workbook</summary>
      <div className="disclosure-clean-body" style={{ paddingTop: 12 }}>
        <p><a href={evidenceUrl}>Download the original workbook</a> and select the unedited file below. Your browser checks the file hash and {id==="figure7a"?"compares W with X and V with W across all 51 wavelengths":"calculates C − E and D − F for all 501 rows"}. The file stays on this device.</p>
        <label>Source workbook (.xlsx)
          <input type="file" accept=".xlsx" disabled={state==="checking"} onChange={async event=>{
            const file=event.target.files?.[0];
            confirm(false);
            if(!file) return set("idle");
            count("start");
            set("checking");
            try {
              const verified=await reproduce(file,id);
              if(verified) count("finish");
              set(verified ? "verified":"error");
            }
            catch { set("error"); }
          }}/>
        </label>
        {state==="checking" && <p role="status">Reading {figure}…</p>}
        {state==="error" && <p role="alert">Couldn't verify this workbook. Check the file version. If the published data changed, describe the difference in your evidence.</p>}
        {state==="verified" && <>
          <h3>Calculation reproduced locally</h3>
          <p>{excerpt}</p><p>{body}</p>
          <label className="attest"><input type="checkbox" checked={checked} onChange={e=>confirm(e.target.checked)}/>I reviewed the source and want to submit this numerical statement under my name.</label>
          {checked && <Account numeric body={{comment:{doi,location,evidenceUrl,excerpt,body,kind:"data",outcome:"Verify",agent:""}}}/>}
        </>}
      </div>
    </details>
  );
}
