import { useRef, useState } from "react";
import { ArrowRight, Check, LockKeyhole, Upload } from "lucide-react";
import type { Start } from "@/app/author-review/quick";
import s from "./ManuscriptStart.module.css";

export function ManuscriptStart({ launch }: { launch: (input: Start) => void }) {
  const picker = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false);
  const [error, warn] = useState(false);
  return <div className={s.start} data-drag={drag}
    onDragOver={event => {event.preventDefault(); setDrag(true);}}
    onDragLeave={event => {if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDrag(false);}}
    onDrop={event => {
      event.preventDefault();
      setDrag(false);
      const files = event.dataTransfer.files;
      if (files.length === 1 && files[0]) launch(files[0]);
      else warn(true);
    }}>
    <div>
      <span className={s.private}><LockKeyhole size={15}/> On this device · No account needed</span>
      <h1>Check your manuscript</h1>
      <p>Catch numerical discrepancies before submission. See the calculation beside your text, then check what changed in your next draft.</p>
      <div className={s.actions}>
        <input hidden ref={picker} type="file" aria-label="Choose manuscript" accept=".docx,.pdf,.txt,.md,.tex,.rmd,.qmd"
          onChange={event => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) launch(file);
          }}/>
        <button onClick={() => picker.current?.click()}><Upload size={17}/> Check my manuscript</button>
        <button className={s.paste} onClick={() => launch("paste")}>Paste text</button>
      </div>
      <small>Drop a Word (.docx), PDF or text file here. <a href="/author-review">Add supplements or resume a review</a></small>
      {error && <p role="alert">Choose one manuscript or use the supplements link for multiple files.</p>}
    </div>
    <button className={s.example} onClick={() => launch("example")} aria-label="Try a sample manuscript">
      <span>Example · Results</span>
      <span>In the first group, <mark>3 of 8 (75.0%)</mark> pupils returned.</span>
      <span>3 ÷ 8 × 100 = <b>37.5%</b></span>
      <span><Check size={16}/> 2 of 8 (25.0%) agrees</span>
      <span>Try this manuscript <ArrowRight size={16}/></span>
    </button>
  </div>;
}
