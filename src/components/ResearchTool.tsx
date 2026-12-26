"use client";
import { useState } from "react";
import dynamic from "next/dynamic";
import type { LabImageAsset } from "./lenses/ImageLens";
import { researchCheck } from "@/lib/research-check";
import { count } from "@/lib/participation";
import { Copy } from "./Submit";

const ImageLens = dynamic(()=>import("./lenses/ImageLens").then(m=>m.ImageLens),{ssr:false,loading:()=> <p role="status">Loading image controls…</p>});

export function ResearchTool({slug,example}:{slug:string;example:string}) {
  const [images,add]=useState<LabImageAsset[]>([]);
  const [text,set]=useState("");
  const [result,display]=useState<string[]>([]);
  const [error,warn]=useState("");
  function edit(value:string) { set(value); display([]); warn(""); }
  return <section className="card">
    {slug==="western-blot-duplication-checker" ?
      <ImageLens images={images} pdfPages={[]} onAddImages={items=>{add(old=>old.concat(items));count("start");display([]);}} onPackageProof={bundle=>{display([bundle.summary,...bundle.observations,...bundle.caveats]);count("finish");}}/>
      : <form onSubmit={e=>{ e.preventDefault();count("start");try{display(researchCheck(slug,text));count("finish");}catch(err){warn((err as Error).message);} }}>
        <label>Data to check<textarea value={text} onChange={e=>edit(e.target.value)} maxLength={200000} rows={5} style={{width:"100%",fontFamily:"var(--mono)",fontSize:16}} placeholder="Paste your data here or load the example below"/></label>
        <div className="actions">
          <button className="cta" type="submit" disabled={!text.trim()}>Run check</button>
          <button className="run" type="button" disabled={Boolean(text) && text !== example} onClick={()=>edit(example)}>Load example</button>
          {text && <button className="run" type="button" onClick={()=>edit("")}>Clear</button>}
        </div>
      </form>}
    {error && <p role="alert" className="notice">{error}</p>}
    <div aria-live="polite" style={{overflowWrap:"anywhere"}}>
    {!!result.length && <><h2>Results</h2><div style={{maxHeight:360,overflow:"auto",whiteSpace:"pre-wrap"}}>{result.join("\n")}</div>
      <Copy label="Copy results" value={result.join("\n")}/>
      <p>Save the original source, exact location and assumptions with your calculation. <a href="/contribute">Report a calculation</a> or <a href="/">find the paper</a>.</p></>}
    </div>
  </section>;
}
