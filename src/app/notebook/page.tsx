"use client";
import { useState } from "react";
import { checkNumbers } from "@/lib/forensics/numbers";
import { runStatCheck } from "@/lib/forensics/statcheck";
import { count } from "@/lib/participation";
const fields = ["Claim and source location","Methods, controls and exclusions","Alternative explanations and uncertainty","Questions for the authors"];
export default function Page() {
  const [text, edit] = useState("");
  const [notes, write] = useState(fields.map(()=>""));
  const [result, set] = useState<Array<{ id: string; text: string }>>();
  const report = ["# Private paper review", ...fields.map((f,i)=>"## "+f+"\n"+notes[i]), "## Arithmetic checks",...(result ? result.map((r) => r.text) : ["Not run"])].join("\n\n");
  return <div className="narrow">
    <h1>Review a manuscript</h1>
    <p className="page-lead">Check percentages, arithmetic and reported test statistics before submission or during peer review. Text and notes stay in memory in this tab. Download your review before leaving.</p>
    <article className="card">
      <label>Results excerpt<textarea spellCheck={false} autoComplete="off" maxLength={40000} value={text} placeholder="For example, 3 of 8 (75.0%)" onChange={e=>{edit(e.target.value); set(undefined);}} /></label>
      <button disabled={!text.trim()} onClick={()=>{
        count("start");
        const numbers = checkNumbers(text).map((n, idx) => ({ id: "num-" + idx + "-" + n.excerpt, text: n.excerpt+" → "+n.result+" · "+n.assumption }));
        const tests = runStatCheck(text).map((t) => ({ id: t.id, text: t.rawMatch+" · "+t.explanation }));
        set([...numbers,...tests]);
        count("finish");
      }}>Check locally</button>
      {result && <div role="status"><p>{result.length} calculations or statistical leads. Check the original methods before drawing conclusions. Unrecognised expressions are skipped.</p>{result.map((v)=><p key={v.id}>{v.text}</p>)}</div>}
    </article>
    <h2>Review notes</h2>
    {fields.map((f,i)=><label key={f}>{f}<textarea spellCheck={false} value={notes[i]} onChange={e=>write(notes.map((v,j)=>j===i?e.target.value:v))}/></label>)}
    <div className="actions">
      <a className="cta" download="private-review.md" href={"data:text/markdown;charset=utf-8,"+encodeURIComponent(report)}>Download review</a>
      <button className="run" onClick={()=>{if(confirm("Clear this manuscript and all notes?")){edit(""); write(fields.map(()=>""));set(undefined);}}}>Clear all</button>
    </div>
    <p>For public papers you can also <a href="/screen">screen references online</a>, <a href="/studio">work with a PDF or agent</a> or <a href="/contribute">draft a public finding</a>. Keep confidential material out of public reports.</p>
  </div>;
}
