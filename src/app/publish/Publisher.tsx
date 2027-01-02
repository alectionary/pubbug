"use client";
import { useState,useEffect,useRef } from "react";
import { subjects, kinds } from "@/lib/maths";
import { api } from "@/lib/account-api";
import { exampleReplay, maxReplay, protocol, referenceIDs, reproduce } from "@/lib/preprint-validation";
import { inspectPreprint, maxPDF,maxText,preprintSource,type Paper } from "@/lib/preprint";
import { PreprintChecks } from "@/components/PreprintChecks";
import s from "@/components/Preprint.module.css";

const empty={title:"",authors:"",abstract:"",text:"",source:"",replay:"",changes:""};
const limits={title:300,authors:1500,abstract:5000,text:maxText,source:240,replay:maxReplay,changes:2000};
const labels={title:"Title",authors:"Authors",abstract:"Abstract",text:"Manuscript text",changes:"What changed?"};
type Draft=typeof empty;

function restoredDraft(raw:string):Draft {
  const values={replay:"",...JSON.parse(raw)};
  const draft={...empty};
  for (const key of Object.keys(empty) as (keyof Draft)[]) {
    if (typeof values[key]!=="string" || values[key].length>limits[key]) throw Error();
    draft[key]=values[key];
  }
  if (draft.source && preprintSource(draft.source)?.link!==draft.source) throw Error();
  return draft;
}

async function encode(file:File) {
  return new Promise<string>((resolve,reject)=>{
    const reader=new FileReader();
    reader.addEventListener("load",()=>resolve(String(reader.result).split(",")[1]||""));
    reader.addEventListener("error",()=>reject(Error("Could not read the PDF.")));
    reader.readAsDataURL(file);
  });
}

export default function Publisher({previous,maths}:{previous:Paper|null;maths:boolean}) {
  const [subject,setSubject]=useState<string>(previous?.manuscript.maths?.subject||"Other");
  const [kind,setKind]=useState<string>(previous?.manuscript.maths?.kind||"Research paper");
  const initial={...empty,...previous?.manuscript,changes:""};
  const [draft,setDraft]=useState<Draft>(initial);
  const key="pubbug:draft:"+(previous?previous.id+":"+previous.version:maths?"maths":"new");
  const [saved,setSaved]=useState<"initial"|"stored"|"restored"|"unavailable">("initial");
  const [area,setArea]=useState("");
  const focus=useRef("");
  const [notice,setNotice]=useState("");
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
  useEffect(()=>{
    let active=true;
    queueMicrotask(()=>{
      if (!active) return;
      try {
        const raw=sessionStorage.getItem(key);
        if (!raw) return;
        const recovered=restoredDraft(raw);
        if (maths) {
          const savedMaths=JSON.parse(raw).maths;
          if (subjects.includes(savedMaths?.subject)) setSubject(savedMaths.subject);
          if (kinds.includes(savedMaths?.kind)) setKind(savedMaths.kind);
        }
        setDraft(recovered);
        setSource(recovered.source);
        setSaved("restored");
      } catch { setSaved("unavailable"); }
    });
    return ()=>{active=false;};
  },[key,maths]);
  useEffect(()=>{
    if (focus.current) {
      document.getElementById(preview?"preview":focus.current)?.focus();
      focus.current="";
    }
  },[preview]);
  function update(value:Draft,classification={subject,kind}) {
    setDraft(value);
    try {
      sessionStorage.setItem(key,JSON.stringify(maths?{...value,maths:classification}:value));
      setSaved("stored");
    } catch { setSaved("unavailable"); }
  }
  function forget() {
    try { sessionStorage.removeItem(key); }
    catch { setSaved("unavailable"); }
  }
  function discard() {
    if (!window.confirm("Discard your edits and remove the saved text from this tab?")) return;
    setSaved("initial");
    forget();
    setDraft(initial);
    setSource(initial.source);
    setFile(undefined);
    include(false);
    allow(false);
    setNotice("");
    warn("");
  }
  async function run(label:string,fn:()=>Promise<void>,location="publish") {
    setArea(location);
    setNotice("");
    wait(label);
    warn("");
    try { await fn(); }
    catch (e) { warn(e instanceof Error?e.message:"Please try again."); }
    finally { wait(""); }
  }
  async function load(copy:File,record?:Draft) {
    const {read}=await import("../author-review/connection-async");
    const result=await read(copy,wait);
    if (!result.text.replace(/\[Page \d+\]/g,"").trim() || result.text.length>maxText) throw Error("Paste readable manuscript text up to 180,000 characters.");
    update({...record||draft,source:record?.source||"",replay:"",text:result.text});
    if (!record) setSource("");
    setFile(/\.pdf$/i.test(copy.name) && copy.size<=maxPDF?copy:undefined);
    include(false);
    setNotice("Manuscript loaded. Check the extracted text before publishing.");
  }
  async function importPaper() {
    const entry=preprintSource(source);
    if (!entry) throw Error("Use an arXiv ID or a bioRxiv DOI or URL.");
    const occupied=Object.values(draft).some(Boolean);
    if (occupied && !window.confirm("Replace this draft, its publication details and any file with the imported preprint?")) return;
    const url="/api/preprints/import?source="+encodeURIComponent(entry.link);
    const [meta,pdf]=await Promise.allSettled([fetch(url),fetch(url+"&format=pdf")]);
    const data=meta.status==="fulfilled" && meta.value.ok?await meta.value.json():null;
    const record={...empty,source:entry.link,title:data?.title||"",authors:data?.authors||"",abstract:data?.abstract||""};
    if (pdf.status!=="fulfilled" || !pdf.value.ok) {
      if (!occupied && data) {
        update(record);
        throw Error("Only the publication details loaded. Paste the manuscript or choose a file.");
      }
      throw Error("The PDF could not load. Your draft is unchanged. Retry or choose a local file.");
    }
    if (occupied && !data) throw Error("The publication details could not load. Your draft is unchanged. Try again.");
    try {
      await load(new File([await pdf.value.blob()],"preprint.pdf",{type:"application/pdf"}),record);
    } catch {
      throw Error("The PDF text could not be read. Your draft is unchanged. Paste the text or try another file.");
    }
  }
  const metadata=previous?["title","authors","abstract","changes"] as const:["title","authors","abstract"] as const;
  const missing=metadata.find(name=>!draft[name].trim() || draft[name].length>limits[name]);
  const short=draft.text.trim().length<60;
  const replay=preview?reproduce(draft.replay,inspectPreprint(draft.abstract.trim(),draft.text.trim()).rows):null;
  const refs=preview?referenceIDs(draft.abstract+"\n"+draft.text):[];
  function stage(next:boolean,target="text") {
    if (next && !draft.text.trim()) {
      setArea("draft"); warn("Paste some manuscript text or load a file first.");
      document.getElementById("text")?.focus();
      return;
    }
    focus.current=target;
    warn(""); setNotice(""); agree(false); show(next); window.scrollTo(0,0);
  }
  function feedback(location:string) {
    return area===location && <>
      {busy && <p role="status">{busy}</p>}
      {notice && <p role="status">{notice}</p>}
      {error && <p className={s.warn} role="alert">{error}</p>}
    </>;
  }
  async function publish() {
    const {title,authors,abstract,text,changes,source:link}=draft;
    const body={maths:maths?{subject,kind}:undefined,title,authors,abstract,text,changes,source:link,ai,validation:ai?protocol:undefined,replay:draft.replay.trim()||undefined,pdf:attach && file?await encode(file):undefined};
    const retry="We couldn’t confirm publication. Retry with the same details to open your version without creating a duplicate.";
    const res=await fetch("/api/preprints",{method:"POST",headers:{"Content-Type":"application/json"},
      body:JSON.stringify({op:"preprint_publish",id:previous?.id,number:version-1,as:user,body,consent})}).catch(()=>{throw Error(retry);});
    const result=await res.json().catch(()=>{throw Error(retry);});
    if (!res.ok) {
      if (res.status===401) login("");
      throw Error(res.status>=500?retry:result.error);
    }
    forget();
    window.location.assign("/preprints/"+result.id+"?v="+result.version);
  }
  return <article className={s.page + " preprint-page"}>
    <a href={previous?"/preprints/"+previous.id:maths?"/maths":"/preprints"}>← {previous?"Back to preprint":maths?"Maths":"Preprints"}</a>
    <div className={s.kicker}>Version {version} · Private draft</div>
    <h1 tabIndex={-1} id="preview">{preview?"Private check":previous?"Prepare a revision":maths?"Start a maths paper":"Start a preprint"}</h1>
    {!preview ? <fieldset disabled={!!busy} className={s.fields}>
      <div className={s.draft}>
        {maths && <>
          <label>Subject<select aria-label="Subject" value={subject} onChange={e=>{setSubject(e.target.value);update(draft,{subject:e.target.value,kind});}}>{subjects.map(x=><option key={x}>{x}</option>)}</select></label>
          <label>Kind of work<select aria-label="Kind of work" value={kind} onChange={e=>{setKind(e.target.value);update(draft,{subject,kind:e.target.value});}}>{kinds.map(x=><option key={x}>{x}</option>)}</select></label>
          <small>State the problem, assumptions and argument. Credit prior work and describe any AI contribution. Use $inline$ or $$display$$ for TeX.</small>
        </>}
        <label>{labels.text}<textarea id="text" rows={6} value={draft.text} maxLength={maxText} placeholder="Paste a result or the full manuscript." onChange={e=>update({...draft,text:e.target.value})}/></label>
        <button className={s.primary} onClick={()=>stage(true)}>Check draft privately</button>
        {feedback("draft")}
        <small aria-live="polite">{saved==="unavailable"?"This tab can’t save changes. Keep a copy before leaving.":saved==="restored"?"Draft text restored in this tab. Reattach any PDF.":"Text stays in this tab across reloads. Files need to be reattached."}</small>
        {(saved!=="initial" || file) && <div><button onClick={discard}>Discard edits</button></div>}
      </div>
      <label>Load manuscript text from a file<input type="file" accept=".pdf,.docx,.txt,.md,.tex,.qmd,.rmd" onChange={e=>{
        const chosen=e.target.files?.[0]; e.target.value="";
        if(chosen && (!draft.text && !draft.source || window.confirm("Replace the manuscript text and remove any linked source, observations and attachment?"))) void run("Reading…",()=>load(chosen),"file");
      }}/></label>
      <small>PDF, Word, Markdown, LaTeX or text. You can also attach a PDF up to 8 MB. {previous?.pdf?"Attach a fresh PDF for this revision.":""}</small>
      {feedback("file")}
      <details className={s.sheet}><summary>Import from arXiv or bioRxiv</summary>
        <p>PubBug requests the public record and PDF. Check the version and your right to republish.</p>
        <form onSubmit={e=>{e.preventDefault();void run("Importing…",importPaper,"import");}}>
          <label>Public link or ID<input value={source} onChange={e=>{setSource(e.target.value);warn("");setNotice("");}}/></label>
          <button>Import preprint</button>
          {feedback("import")}
        </form>
      </details>
      {draft.source && <div>Linked source · <a href={draft.source}>{draft.source}</a> <button onClick={()=>{update({...draft,source:""});setSource("");}}>Remove link</button></div>}
      {file && <label className={s.option}><input type="checkbox" checked={attach} onChange={e=>include(e.target.checked)}/>Include the original PDF and its metadata for download · {file.name}</label>}
      <div className={s.draft}>
        <h2>Publication details</h2>
        <small>You only need these to publish. The private check includes any abstract you add.</small>
        {metadata.map(name=>{
          const props={id:name,value:draft[name],maxLength:limits[name],onChange:(e:React.ChangeEvent<HTMLInputElement|HTMLTextAreaElement>)=>update({...draft,[name]:e.target.value})};
          return <label key={name}>{labels[name]}
            {name==="title"||name==="authors"?<input {...props}/>:<textarea {...props} rows={4}/>}
          </label>;
        })}
        <details className={s.sheet} open={!!draft.replay}>
          <summary>Observations for data replay</summary>
          <p>For each unweighted count, copy the exact result, then enter one 1 for each event and one 0 for each non-event, in observation order. Use a new line per result.</p>
          <pre>{exampleReplay}</pre>
          <label>Public observations<textarea id="replay" rows={4} maxLength={maxReplay} value={draft.replay} onChange={e=>update({...draft,replay:e.target.value})}/></label>
          <small>Only include data you can publish safely. PubBug counts the ones and totals the observations. It never runs uploaded code.</small>
        </details>
        <small>For validation, put each cited title and DOI together on one line. PubBug checks up to 12 references after publication.</small>
        <button className={s.primary} onClick={()=>stage(true)}>Review before publishing</button>
      </div>
    </fieldset>:<>
      {maths && <p>Maths · {subject} · {kind}. Arithmetic checks cannot verify a proof.</p>}
      <PreprintChecks abstract={draft.abstract.trim()} text={draft.text.trim()}/>
      <button id="edit-draft" disabled={!!busy} onClick={()=>stage(false)}>Edit draft</button>
      <section className={s.sheet}>
        {draft.title && <h2>{draft.title}</h2>}
        {draft.authors && <p>{draft.authors}</p>}
        {draft.abstract && <p>{draft.abstract}</p>}
        {draft.changes && <p>Revision · {draft.changes}</p>}
        {draft.source && <a href={draft.source}>{draft.source}</a>}
        <details><summary>Read manuscript · {draft.text.length.toLocaleString("en")} characters</summary><div className={s.copy}>{draft.text}</div></details>
        <p>{attach?"PDF included · "+file?.name:"Text only · no file attached"}</p>
      </section>
      <section className={s.validation}>
        <h2>Before you publish</h2>
        <p>You can publish without a checkmark. To earn one, every applicable check must pass, including two independent AI reviews.</p>
        <p><strong>Data replay</strong> · {replay?.detail}</p>
        {draft.replay && <><p>These observations will be public.</p><pre>{draft.replay}</pre></>}
        <p><strong>References</strong> · {refs.length?refs.length+" distinct DOIs found. PubBug checks up to 12 against public records and abstracts.":"Add the DOI and registered title of each source on the same line."}</p>
        {draft.text.length>96000 && <p className={s.warn}>Only the first 96,000 manuscript characters can be reviewed. This version will stay incomplete.</p>}
        <p className={s.small}>Validation currently supports unweighted count studies. Unresolved results, inaccessible sources, unsupported analyses or missing figures keep a version from passing.</p>
      </section>
      <h2>Publish version {version}</h2>
      {short || missing?<><p>Publishing requires at least 60 characters of manuscript text, a title, authors and an abstract{previous?" and a revision note":""}.</p>
        <button onClick={()=>stage(false,short?"text":missing)}>Complete publication details</button></>:
      !user?<form className={s.fields} onSubmit={e=>{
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
      </form>:previous && previous.owner!==user?<p>Sign in as @{previous.owner} to revise this preprint.</p>:<fieldset disabled={!!busy} className={s.fields}>
        <label className={s.option}><input type="checkbox" checked={ai} onChange={e=>allow(e.target.checked)}/><span><strong>Request a public AI review</strong>After publication, two OpenAI models independently review the abstract, up to 96,000 manuscript characters, observations, source abstracts and PDF image screen results. PubBug looks up DOIs with Crossref and Europe PMC. Reports are public.</span></label>
        <label className={s.option}><input type="checkbox" checked={consent} onChange={e=>agree(e.target.checked)}/>I have permission from all authors to make this version public on PubBug under @{user}, including the text, observations and any attachment. It contains no confidential information. Earlier versions remain accessible.</label>
        <a href="/privacy#preprints" target="_blank" rel="noreferrer">Publication and withdrawal policy</a>
        <button className={s.primary} disabled={!!busy||!consent} onClick={()=>run("Publishing…",publish)}>Publish version {version} publicly</button>
      </fieldset>}
      {feedback("publish")}
    </>}
  </article>;
}
