"use client";

import { useState } from "react";
import s from "../standard.module.css";

export type SourceCheck = {
  source: string;
  locator: string;
  statement: string;
  assumptions: string[];
  change: string;
  sha256: string;
  claim: string;
};

export function SourceReview({check}: {check: SourceCheck}) {
  const [file, save] = useState("");
  return <details>
    <summary>Review the source yourself</summary>
    <p>These details came from the file. Confirm the paper’s identity before using them.</p>
    <p><strong>{check.statement}</strong><br/>{check.source} · {check.locator}</p>
    <p>Assumptions · {check.assumptions.join(" ")}<br/>What would change the result · {check.change}</p>
    <form className={s.questions} onChange={()=>save("")} onSubmit={event=>{
      event.preventDefault();
      const fields = new FormData(event.currentTarget);
      const lines = Array.from(fields, ([name,value])=>name + "\n" + String(value).trim());
      const text = ["Source review · self-reported", check.statement, check.source, check.locator,
        ...lines, "Claim · " + check.claim, "Comparison file SHA-256 · " + check.sha256].join("\n\n");
      save("data:text/plain;charset=utf-8," + encodeURIComponent(text));
    }}>
      <label>Your assessment<select name="Assessment" required defaultValue="">
        <option value="" disabled>Choose one</option>
        <option>Supports the claim</option><option>Challenges the claim</option>
        <option>Inconclusive</option><option>Source unavailable</option>
      </select></label>
      <label>What did you check or what was missing?<textarea name="Evidence and method" required maxLength={3000}/></label>
      <label>Which assumptions or limits matter?<textarea name="Limits" required maxLength={1600}/></label>
      <label>Prior involvement, relevant interests and tools used<input name="Disclosures" required maxLength={600}/></label>
      <label>Name or pseudonym (optional)<input name="Credit" maxLength={120}/></label>
      <button className="run" type="submit">Prepare review</button>
      {file && <a href={file} download="source-review.txt">Download my review</a>}
      <small>This stays on your device. Save before closing. A rerun alone can’t establish independence.</small>
    </form>
  </details>;
}
