"use client";

import { ExternalLink, FileSearch } from "lucide-react";
import {displayReading, workbookLink, type WorkbookComparison} from "@/lib/studio-workbook";
import {Trace} from "../Trace";
import styles from "./CalculationChecks.module.css";

export function WorkbookCheck({comparison, locate, index, setIndex}: {
  comparison: WorkbookComparison;
  locate: (quote:string)=>void;
  index: number;
  setIndex: (value:number) => void;
}) {
  const {rows,summary,limitation,energyCount,intensityCount} = comparison;
  const values = rows[index];
  if (!values) return null;
  const [c,d,e,f] = values;
  return <div className={styles.checks}>
    <h3>{energyCount === rows.length && intensityCount === rows.length
      ? "The same two offsets appear in every row"
      : "Compare the two traces by row"}</h3>
    <p>{summary}</p>
    <Trace rows={rows} index={index}/>
    <label className={styles.slider}>Inspect spreadsheet row {index+2}
      <input type="range" min={2} max={rows.length+1} value={index+2}
        onChange={event => setIndex(Number(event.target.value)-2)}/>
    </label>
    <div className={styles.arithmetic} aria-live="polite">
      <strong>Energy · C − E</strong><span>{displayReading(c)} − {displayReading(e)} = {displayReading(c-e)} eV</span>
      <strong>Intensity · D − F</strong><span>{displayReading(d)} − {displayReading(f)} = {displayReading(d-f)} counts</span>
    </div>
    <p>{limitation}</p>
    <div className={styles.actions}>
      <button type="button" className="run" onClick={()=>locate([index+2,c,d,e,f].join("\t"))}><FileSearch size={15}/> Locate row</button>
      <a href={workbookLink} target="_blank" rel="noreferrer">Source workbook <ExternalLink size={13}/></a>
    </div>
  </div>;
}
