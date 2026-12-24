"use client"

import { useState, useSyncExternalStore } from "react"
import { replay, inspect } from "../../../../public/standard/0.2/check.mjs"
import s from "../standard.module.css"
import { displayNumber } from "./numbers"

export type Paper = {
  id: string
  title: string
  kind: string
  doi: string
  cohort: string
  test: {
    format: string
    record: {
      sources: [{ url: string; locator: string; series?: { entries: { value: number; label: string }[] } }]
      claims: [{ statement: string; method: string; assumptions: string[] }]
    }
    recipe: { operation: string; reported: string; unit: string; operator?: string }
  }
}
type Printed = { status: string; low: number; high: number; reported: string; unit: string }

const subscribeToHydration = () => () => undefined

export function Example({ paper }: { paper: Paper }) {
  const ready = useSyncExternalStore(subscribeToHydration, () => true, () => false)
  const [changed, setChanged] = useState(false)
  const test = structuredClone(paper.test)
  const [count, total] = test.record.sources[0].series?.entries ?? []
  if (!count || !total) throw new Error("Missing experiment counts")
  const published = count.value
  if (changed) count.value -= 1
  const result = inspect(test)
  if (typeof result === "function") throw new Error("Expected a percentage")
  const rounded = Math.round(result.low)
  return <div className={s.example} data-changed={changed}>
    <div className={s.figures} aria-hidden="true">
      {Array.from({ length: total.value }, (_, i) => <span key={i} data-counted={i < count.value} />)}
    </div>
    <div>
      <div aria-live="polite" aria-atomic="true">
        <strong className={s.caption}>{changed ? "What if one fewer qualified?" : "The published count"}</strong>
        <div className={s.calculation}>{count.value} out of {total.value} ≈ {result.low.toFixed(1)}%</div>
        <p>{result.status === "compatible"
          ? <>That rounds to <strong>{rounded}%</strong>, just as the paper says.</>
          : <>That would round to <strong>{rounded}%</strong>. The paper still says {result.reported}%.</>}</p>
      </div>
      <button type="button" className={s.secondary} disabled={!ready} onClick={() => setChanged(!changed)}>
        {changed ? "Restore the published count" : "Try " + (published - 1) + " instead of " + published}
      </button>
    </div>
  </div>
}

function PrintCheck({ paper }: { paper: Paper }) {
  const test = structuredClone(paper.test)
  const [reported, setReported] = useState(test.recipe.reported)
  const changed = reported !== test.recipe.reported
  test.recipe.reported = reported
  let result: Printed | undefined
  try {
    const receipt = inspect(test)
    if (typeof receipt !== "function") result = receipt
  } catch {
    result = undefined
  }
  return <>
    <p>{test.record.claims[0].statement}</p>
    <dl className={s.labs}>{test.record.sources[0].series?.entries.map(e =>
      <div key={e.label}><dt>{e.label}</dt><dd>{e.value}</dd></div>)}</dl>
    <label>Reported value ({test.recipe.unit}{test.recipe.operator === "<" ? " less than" : ""})
      <input inputMode="decimal" maxLength={32} value={reported} onChange={e => setReported(e.target.value)} />
    </label>
    <div className={s.receipt} aria-live="polite">
      {changed && <strong>Your edit. </strong>}
      {result ? <>
        {result.low === result.high ? (test.recipe.operation === "frequency" ? "Nearest possible percentage " : "Calculated ") + displayNumber(result.low) : "Allowed range " + displayNumber(result.low) + " to " + displayNumber(result.high)} {result.unit}.
        {result.status === "compatible" ? " The numbers agree after rounding." : result.status === "uncertain" ? " Input rounding could change the answer." : " The numbers differ even after rounding."}
      </> : "Enter a number using the printed decimal places."}
    </div>
    {changed && <button className={s.secondary} onClick={() => setReported(paper.test.recipe.reported)}>Restore published value</button>}
    <p className={s.note}>We copied these numbers from the paper. {test.record.claims[0].assumptions[0]}</p>
  </>
}

function WorkbookCheck({ paper }: { paper: Paper }) {
  const [message, setMessage] = useState("Waiting for the original workbook.")
  const [busy, setBusy] = useState(false)
  const source = paper.test.record.sources[0]
  async function checkFile(file: File) {
    setBusy(true)
    setMessage("Checking the file fingerprint and the selected cells…")
    try {
      if (file.size > 45000000) throw new Error("Choose an unmodified workbook under 45 MB.")
      const { extract } = await import("./workbook")
      const data = new TextEncoder().encode(JSON.stringify(paper.test, null, 2) + "\n")
      const receipt = await replay(data, new Uint8Array(await file.arrayBuffer()), extract)
      if ("reason" in receipt) setMessage("Blocked. " + receipt.reason)
      else if ("matched" in receipt) {
        setMessage("File fingerprint matches. " + receipt.matched + " of " + receipt.total +
          " comparisons meet the limit. " + receipt.exact + " match exactly after the calculation.")
      } else setMessage("This test needs a workbook comparison.")
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not read the file.")
    } finally {
      setBusy(false)
    }
  }
  return <>
    <p>{source.locator}<br />{paper.test.record.claims[0].method}</p>
    <p><a href={source.url}>Download the publisher’s workbook</a> and choose that file below without saving any changes. The check runs on this device.</p>
    <label>Original workbook
      <input type="file" accept=".xlsx" disabled={busy} onChange={e => {
        const file = e.target.files?.[0]
        if (file) void checkFile(file)
        else setMessage("Waiting for the original workbook.")
      }} />
    </label>
    <div className={s.receipt} role="status">{message}</div>
  </>
}

export function Reader({ papers }: { papers: Paper[] }) {
  const [id, setId] = useState("SOCIAL")
  const current = papers.find(p => p.id === id)
  if (!current) return null
  return <div className={s.experiment}>
    <label>Choose a calculation
      <select value={id} onChange={e => setId(e.target.value)}>
        {["control","xlsx","print"].map(kind => <optgroup key={kind} label={
          kind === "control" ? "Published percentages" : kind === "xlsx" ? "Publisher workbooks" : "Printed comparisons"
        }>
          {papers.filter(p => p.kind === kind).map(p => <option key={p.id} value={p.id}>{p.title}</option>)}
        </optgroup>)}
      </select>
    </label>
    <p><strong><a href={"https://doi.org/" + current.doi}>{current.title}</a></strong></p>
    {current.kind === "xlsx" ? <WorkbookCheck key={id} paper={current} /> : <PrintCheck key={id} paper={current} />}
    <a download={id + ".json"} href={"data:application/json;charset=utf-8," + encodeURIComponent(JSON.stringify(current.test, null, 2) + "\n")}>Save the original test</a>
  </div>
}
