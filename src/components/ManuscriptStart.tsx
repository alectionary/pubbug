import { useRef, useState } from "react";
import { LockKeyhole, Upload } from "lucide-react";
import type { Start } from "@/app/author-review/quick";
import s from "./ManuscriptStart.module.css";

export function ManuscriptStart({ launch, openParagraph }: { launch: (input: Start) => void; openParagraph: () => void }) {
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
      <h2>Check your draft privately</h2>
      <p className={s.private}><LockKeyhole size={15} aria-hidden="true"/> Catch percentage, p-value, spreadsheet, and wording errors before you submit. Your file stays on this device.</p>
      <div className={s.actions}>
        <input hidden ref={picker} type="file" aria-label="Choose manuscript" accept=".docx,.pdf,.txt,.md,.tex,.rmd,.qmd"
          onChange={event => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) launch(file);
          }}/>
        <button type="button" onClick={() => picker.current?.click()}><Upload size={17} aria-hidden="true"/> Choose file</button>
        <button type="button" className={s.paste} onClick={() => launch("paste")}>Paste text</button>
      </div>
      <small>Drop a Word, PDF, LaTeX, or text file.</small>
      <div className={s.links}>
        <button type="button" onClick={() => launch("example")} aria-label="Try a sample manuscript">Try an example</button>
        <button type="button" onClick={openParagraph}>Check a results section</button>
      </div>
      {error && <p role="alert">Drop one file at a time.</p>}
    </div>
  </div>;
}
