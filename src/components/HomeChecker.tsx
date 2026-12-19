"use client";

import { useRef, useState } from "react";
import { CircleAlert, CircleCheck, Calculator, Play, RotateCcw } from "lucide-react";
import { Example } from "@/app/ci/Example";
import { checkPercentage, sampleResult } from "@/lib/domain/home-percentage";
import styles from "./HomeChecker.module.css";

export function HomeChecker() {
  const [text, setText] = useState(sampleResult);
  const [previous, setPrevious] = useState<string>();
  const [watch, setWatch] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const { calculation, message } = checkPercentage(text);
  const Icon = !calculation ? Calculator : calculation.mismatch ? CircleAlert : CircleCheck;
  function edit(value: string) {
    setText(value);
    setPrevious(undefined);
  }
  function replace(value: string) {
    edit(value);
    input.current?.focus();
  }
  return <div className={styles.checker} data-home-checker="">
    <div className={styles.top}>
      <strong>Percentage check</strong>
      <button type="button" aria-pressed={watch} onClick={() => setWatch(!watch)}>
        {watch ? "Back to my result" : <><Play size={14} aria-hidden="true"/>Watch example</>}
      </button>
    </div>
    {watch ? <Example/> : <>
      <div className={styles.editor}>
        <label htmlFor="reported-result">Edit the numbers or paste a result</label>
        <textarea id="reported-result" ref={input} rows={2} spellCheck={false} autoComplete="off" autoCorrect="off" value={text}
          placeholder="3 of 8 (75.0%) responded." onPaste={event => {
            if (text !== sampleResult) return;
            event.preventDefault();
            edit(event.clipboardData.getData("text/plain"));
          }}
          onChange={e => edit(e.target.value)}/>
      </div>
      <div className={styles.result} data-state={!calculation ? "empty" : calculation.mismatch ? "flag" : "match"}>
        <div role="status" aria-atomic="true">
          <div className={styles.status}><Icon size={20} aria-hidden="true"/>{message}</div>
          {calculation && <div className={styles.math}>{calculation.formula} {calculation.display}%{calculation.mismatch && <> · Reported {calculation.reported}%</>}</div>}
        </div>
        {calculation?.mismatch && <button type="button" onClick={() => {setPrevious(text); setText(calculation.corrected); input.current?.focus();}}>Use {calculation.suggestion}%</button>}
        {previous !== undefined && <button type="button" onClick={() => replace(previous)}>Undo change</button>}
      </div>
      <div className={styles.actions}>
        <span>Checked in this browser</span>
        {text && <button type="button" onClick={() => replace("")}>Clear</button>}
        <button type="button" onClick={() => replace(sampleResult)} disabled={text === sampleResult}><RotateCcw size={14} aria-hidden="true"/>Reset</button>
      </div>
    </>}
  </div>;
}
