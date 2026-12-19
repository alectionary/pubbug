"use client";
import {useState} from "react";
import {commentDraftKeys} from "@/lib/domain/comment-drafts";
import type { MonitorJob } from "@/lib/domain/monitoring";

export function FollowUp({task,doi,id,revision,path,range}:{task:MonitorJob;range:{same:string;different:string;unknown:string}|null;doi:string;id:string;revision:string;path:string}) {
  const [outcome,setOutcome]=useState("");
  const [text,setText]=useState("");
  const [error,setError]=useState("");
  const later=task.kind==="later";
  const choices=later ? ["Background only","Used a different result","Result used, impact unknown","Conclusion changed","Conclusion unchanged","Unclear"] : ["Rule applies","Rule does not apply","Unclear"];
  function open() {
    try {
      const [key] = /^C-\d+$/.test(id) ? commentDraftKeys(doi,undefined,undefined,Number(id.slice(2))) : commentDraftKeys(doi,id,revision);
      if (sessionStorage.getItem(key)) {
        setError("A draft is already open. Finish it on the case page before starting another.");
        return;
      }
      sessionStorage.setItem(key,JSON.stringify({
        kind:later?"citation":"methodology",
        contribution:later ? (outcome.startsWith("Conclusion") || outcome.startsWith("Result used")?"depends":"cites") : "explanation",
        location:"Follow-up "+task.key+" · "+outcome,evidenceUrl:task.evidence,
        body:outcome+". "+text.trim()
      }));
      window.location.assign(path+"#compose-comment");
    } catch { setError("Browser storage is unavailable. Copy your notes into the case discussion."); }
  }
  return <details>
    <summary>Report what you found</summary>
    <label>What does the source show?
      <select value={outcome} onChange={event=>setOutcome(event.target.value)}>
        <option value="">Choose an outcome</option>
        {choices.map(choice=><option key={choice}>{choice}</option>)}
      </select>
    </label>
    {range && !later && <p role="status">Accuracy comparison · {outcome==="Rule applies"?range.same:outcome==="Rule does not apply"?range.different:range.unknown}. The range applies only to the same evaluation.</p>}
    <label>{later?"Identify the passage and input. For a recalculation, include both estimates, uncertainty and the conclusion.":"Identify the source rows, assumptions and any alternative explanation."}
      <textarea rows={4} maxLength={1900} value={text} onChange={event=>setText(event.target.value)}/>
    </label>
    <p>Review your draft on the case page before posting. Anyone can challenge a report.</p>
    <button className="run" type="button" disabled={!outcome || text.trim().length<30} onClick={open}>Draft a comment</button>
    {text.length>0 && text.trim().length<30 && <p>Include at least 30 characters of reasoning.</p>}
    {error && <p role="alert">{error}</p>}
  </details>;
}
