"use client";
import { useState,useEffect } from "react";
import { api } from "@/lib/account-api";
import { maxPDF,maxText,preprintSource,type Paper } from "@/lib/preprint";
import { PreprintChecks } from "@/components/PreprintChecks";
import s from "@/components/Preprint.module.css";

const empty={title:"",authors:"",abstract:"",text:"",source:"",changes:""};
async function encode(file:File) {
  return new Promise<string>((resolve,reject)=>{
    const reader=new FileReader();
    reader.addEventListener("load",()=>resolve(String(reader.result).split(",")[1]||""));
    reader.addEventListener("error",()=>reject(Error("Could not read the PDF.")));
    reader.readAsDataURL(file);
  });
}

export default function Publisher({previous}:{previous:Paper|null}) {
  const [draft,setDraft]=useState({...empty,...previous?.manuscript,changes:""});
  const [file,setFile]=useState<File>();
  const [source,setSource]=useState(draft.source);
  const [busy,wait]=useState("");
  const [error,warn]=useState("");
  const [user,login]=useState("");
  const [register,toggle]=useState(false);
  const [preview,show]=useState(false);
  const [ai,allow]=useState(false);
  const [consent,agree]=useState(false);
  const [attach,include]=useState(false);
  const version=(previous?.version||0)+1;
  useEffect(()=>{void api().then(data=>login(String(data.handle||""))).catch(()=>{});},[]);
  async function run(label:string,fn:()=>Promise<void>) {
    wait(label);
    warn("");
    try { await fn(); }
    catch (e) { warn(e instanceof Error?e.message:"Please try again."); }
    finally { wait(""); }
  }
  async function load(copy:File) {
    const {read}=await import("../author-review/connection-async");
    const result=await read(copy,wait);
    if (result.text.replace(/\[Page \d+\]/g,"").trim().length<60 || result.text.length>maxText) throw Error("Paste readable manuscript text up to 180,000 characters.");
    setDraft(current=>({...current,text:result.text}));
    const pdf=/\.pdf$/i.test(copy.name) && copy.size<=maxPDF;
    setFile(pdf?copy:undefined);
    include(false);
  }
  async function importPaper() {
    const entry=preprintSource(source);
    if (!entry) throw Error("Use an arXiv ID or a bioRxiv DOI or URL.");
    if ((draft.text || draft.title || draft.authors || draft.abstract) && !window.confirm("Replace the current manuscript and byline with this import?")) return;
    const url="/api/preprints/import?source="+encodeURIComponent(entry.link);
    const [meta,pdf]=await Promise.allSettled([fetch(url),fetch(url+"&format=pdf")]);
    const data=meta.status==="fulfilled" && meta.value.ok?await meta.value.json():{};
    setFile(undefined);
    include(false);
    setDraft(current=>({...current,text:"",source:entry.link,title:data.title||"",authors:data.authors||"",abstract:data.abstract||""}));
    if (pdf.status!=="fulfilled" || !pdf.value.ok) throw Error("Source linked. The PDF was unavailable. Choose a local copy or paste the manuscript below.");
    await load(new File([await pdf.value.blob()],"preprint.pdf",{type:"application/pdf"}));
  }
  function stage(next:boolean) {
    if (next && (!draft.title.trim() || !draft.authors.trim() || !draft.abstract.trim() || draft.text.trim().length<60 || (previous && !draft.changes.trim()))) {
      warn("Complete each field and include at least 60 characters of manuscript text.");
      return;
    }
    warn(""); agree(false); show(next); window.scrollTo(0,0);
  }
  async function publish() {
    const {title,authors,abstract,text,changes,source:link}=draft;
    const body={title,authors,abstract,text,changes,source:link,ai,pdf:attach && file?await encode(file):undefined};
    const res=await fetch("/api/preprints",{method:"POST",headers:{"Content-Type":"application/json"},
      body:JSON.stringify({op:"preprint_publish",id:previous?.id,number:version-1,as:user,body,consent})});
    const result=await res.json();
    if (!res.ok) throw Error(result.error);
    window.location.assign("/preprints/"+result.id+"?v="+result.version);
  }
  return <article className={s.page}>
    <a href={previous?"/preprints/"+previous.id:"/preprints"}>← {previous?"Back to preprint":"Preprints"}</a>
    <div className={s.kicker}>Version {version} · Private draft</div>
    <h1>{preview?"Review before publishing":previous?"Prepare a revision":"Start a preprint"}</h1>
    {!preview ? <form onSubmit={e=>{e.preventDefault();stage(true);}}>
      <p>Work in this tab. The draft stays here until you publish. Closing or refreshing discards your edits.</p>
      <fieldset disabled={!!busy} className={s.fields}>
        <details className={s.sheet}><summary>Import from arXiv or bioRxiv</summary>
          <p>We’ll request the public record and PDF. Import replaces available fields. Check the version and your right to republish.</p>
          <label>Public link or ID<input value={source} onChange={e=>setSource(e.target.value)}/></label>
          <button type="button" onClick={()=>run("Importing…",importPaper)}>Import preprint</button>
        </details>
        {draft.source && <div>Linked source · <a href={draft.source}>{draft.source}</a> <button type="button" onClick={()=>setDraft({...draft,source:""})}>Remove link</button></div>}
        <label>Load manuscript text from a file<input type="file" accept=".pdf,.docx,.txt,.md,.tex,.qmd,.rmd" onChange={e=>{
          const chosen=e.target.files?.[0]; e.target.value="";
          if(chosen) void run("Reading…",()=>load(chosen));
        }}/></label>
        <small>PDF, Word, Markdown, LaTeX or text. Check the extracted text. Only PDFs up to 8 MB can also be attached. {previous?.pdf?"Attach a fresh PDF for this revision.":""}</small>
        {file && <label className={s.option}><input type="checkbox" checked={attach} onChange={e=>include(e.target.checked)}/>Include the original PDF and its metadata for download · {file.name}</label>}
        {(["title","authors","abstract","text","changes"] as const).map(key=> {
          if (key==="changes" && !previous) return null;
          const props={required:true,value:draft[key],maxLength:{title:300,authors:1500,abstract:5000,text:maxText,changes:2000}[key],
            onChange:(e:React.ChangeEvent<HTMLInputElement|HTMLTextAreaElement>)=>setDraft({...draft,[key]:e.target.value})};
          return <label key={key}>{{title:"Title",authors:"Authors",abstract:"Abstract",text:"Manuscript text",changes:"What changed?"}[key]}
            {key==="title"||key==="authors"?<input {...props}/>:<textarea {...props} minLength={key==="text"?60:1} rows={key==="text"?14:4} placeholder={key==="text"?"Paste the paper here or load a file above. At least 60 characters.":""}/>}
          </label>;
        })}
        <button className={s.primary}>Check draft privately →</button>
      </fieldset>
    </form>:<>
      <section className={s.sheet}><h2>{draft.title}</h2><p>{draft.authors}</p><p>{draft.abstract}</p>
        {draft.changes && <p>Revision · {draft.changes}</p>}
        {draft.source && <a href={draft.source}>{draft.source}</a>}
        <details><summary>Read manuscript · {draft.text.length.toLocaleString("en")} characters</summary><div className={s.copy}>{draft.text}</div></details>
        <p>{attach?"PDF included · "+file?.name:"Text only · no file attached"}</p>
      </section>
      <PreprintChecks abstract={draft.abstract.trim()} text={draft.text.trim()}/>
      <button disabled={!!busy} onClick={()=>stage(false)}>Edit draft</button>
      <h2>Publish version {version}</h2>
      {!user?<form className={s.fields} onSubmit={e=>{
        e.preventDefault();
        const values=new FormData(e.currentTarget);
        void run("Signing in…",async()=>{
          const data=await api({op:register?"register":"login",handle:values.get("handle"),password:values.get("password")});
          login(String(data.handle||""));
        });
      }}>
        <label>Public handle<input name="handle" required autoComplete="username" pattern="[a-zA-Z][a-zA-Z0-9\-]{2,23}"/></label>
        <label>Password · at least 12 characters<input name="password" type="password" required minLength={12} maxLength={128} autoComplete={register?"new-password":"current-password"}/></label>
        {register && <small>Save your login to revise or withdraw. There is no email reset.</small>}
        <div className={s.actions}><button disabled={!!busy}>{register?"Create account":"Sign in"}</button><button type="button" onClick={()=>toggle(!register)}>{register?"Already registered?":"Create an account"}</button></div>
      </form>:previous && previous.owner!==user?<p>Sign in as @{previous.owner} to revise this preprint.</p>:<div className={s.fields}>
        <label className={s.option}><input type="checkbox" checked={ai} onChange={e=>allow(e.target.checked)}/>Request a public AI review. After publication PubBug sends the abstract and first 32,000 manuscript characters to OpenAI for consistency questions.</label>
        <label className={s.option}><input type="checkbox" checked={consent} onChange={e=>agree(e.target.checked)}/>I have permission from all authors to make this version public on PubBug under @{user}, including the text and any attachment. It contains no confidential information. Earlier versions remain accessible.</label>
        <a href="/privacy#preprints" target="_blank" rel="noreferrer">Publication and withdrawal policy</a>
        <button className={s.primary} disabled={!!busy||!consent} onClick={()=>run("Publishing…",publish)}>Publish version {version} publicly</button>
      </div>}
    </>}
    {busy && <p role="status">{busy}</p>}
    {error && <p className={s.warn} role="alert">{error}</p>}
  </article>;
}
