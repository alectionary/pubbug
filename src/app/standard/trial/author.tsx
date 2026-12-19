"use client"

import { useRef, useState } from "react"
import { counts } from "../../../../public/standard/0.2/counts.mjs"
import { replay } from "../../../../public/standard/0.2/check.mjs"
import { displayNumber } from "./numbers"
import s from "../standard.module.css"

const methods = {
  percent: ["Percentage", "%", "Count", "Total"],
  ratio: ["Ratio", "", "Numerator", "Denominator"],
  product: ["Product", "", "First factor", "Second factor"],
  frequency: ["Whole-person percentage", "%", "Group size"],
  ciBound: ["Interval contains the estimate", "", "Lower limit", "Upper limit"],
  oddsRatio2x2: ["Unadjusted odds ratio", "odds ratio", "Events in A", "Other outcomes in A", "Events in B", "Other outcomes in B"],
  fisher2x2: ["Two-sided Fisher exact test", "p", "Events in A", "Total in A", "Events in B", "Total in B"],
  F: ["Upper-tail F test", "p", "F statistic", "Numerator degrees of freedom", "Denominator degrees of freedom"],
  accuracyRange: ["Accuracy range", "rates", "Sensitivity", "Specificity", "Shared input decimal places"],
  f1Bound: ["Mean F1 upper bound", "rates", "Precision", "Recall", "Shared input decimal places"],
  ppv: ["Positive predictive value", "rates", "Sensitivity", "Specificity", "Prevalence"],
  npv: ["Negative predictive value", "rates", "Sensitivity", "Specificity", "Prevalence"],
} as const

type Operation = keyof typeof methods
type Report = { summary: string; receipt: string; test?: string }

const places = (value: string) => value.split(".")[1]?.length ?? 0
function draft(form: FormData, operation: Operation) {
  const get = (key: string) => String(form.get(key) ?? "").trim()
  const [name, scale, ...labels] = methods[operation]
  const unit = scale === "rates" || !scale ? get("unit") : scale
  const reported = get("reported")
  const inputs = labels.map((_, i) => get("input" + i))
  const entries = inputs.map((raw, i) => {
    if (!/^-?\d+(?:\.\d+)?$/.test(raw)) throw new Error("Write out each number in decimal form.")
    return { label: labels[i], value: Number(raw) }
  })
  const operator = operation === "F" ? get("operator") : "="
  const extra = operation === "F" ? { operator, places: places(inputs[0] ?? "") } :
    operation === "ppv" || operation === "npv" ? { places: inputs.map(places) } : {}
  const record = {
    format: "open-result/0.1", record: get("address"), revision: 1,
    contributors: [{name: get("author"), role: "Transcribed the comparison and specified its assumptions"}],
    question: get("question"), scope: get("scope"),
    omissions: "Printed values only. Source transcription, design and interpretation require independent review.",
    sources: [{
      id: "paper", url: get("url"), locator: get("locator"), credit: get("credit"), lineage: get("url"),
      access: get("access"), series: {unit: "inputs in listed order", entries},
    }],
    claims: [{
      id: "comparison", kind: "calculation", sources: ["paper"], requires: [],
      statement: get("statement"), method: name + " " + operator + " " + reported + " " + unit,
      assumptions: [get("assumption")], wouldChange: get("change"),
      uncertainty: "Assumes rounding to the displayed precision. Different definitions, weighting or transcription may change the result.",
    }],
  }
  if (record.record === get("url")) throw new Error("Give your record its own HTTPS address, separate from the paper.")
  return JSON.stringify({format:"open-result-test/0.2",record,claim:"comparison",source:"paper",recipe:{operation,reported,unit,...extra}},null,2)+"\n"
}

function data(value: string) {
  return "data:application/json;charset=utf-8," + encodeURIComponent(value)
}

export function Author() {
  const [text, setText] = useState("")
  const [picked, setPicked] = useState<ReturnType<typeof counts>[number]>()
  const form = useRef<HTMLDetailsElement>(null)
  const found = counts(text)
  const [op, setOp] = useState<Operation>("percent")
  const [report, setReport] = useState<Report>()
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const [, scale, ...labels] = methods[op]
  function clear() {
    setReport(undefined)
    setError("")
  }
  async function run(source: FormData | File) {
    clear()
    setBusy(true)
    try {
      if (source instanceof File && source.size > 500000) throw new Error("Choose a test file under 500 KB.")
      const test = source instanceof File ? undefined : draft(source, op)
      const bytes = source instanceof File ? new Uint8Array(await source.arrayBuffer()) : new TextEncoder().encode(test)
      const answer = await replay(bytes, undefined, undefined)
      if (!("low" in answer)) throw new Error("This check needs a source file. Run the test with its original file using the offline kit.")
      const value = displayNumber(answer.low) + (answer.low === answer.high ? "" : " to " + displayNumber(answer.high))
      const status = answer.status === "compatible" ? "Compatible under these assumptions." :
        answer.status === "uncertain" ? "Rounding could change the answer." : "Outside the stated limits."
      setReport({
        summary: status + " Calculated " + value + " " + answer.unit + ".",
        receipt: JSON.stringify(answer,null,2)+"\n",
        ...(test ? { test } : {}),
      })
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Could not read the comparison.")
    } finally {
      setBusy(false)
    }
  }
  return <div className={s.editor}>
    <label>Paste a sentence or abstract
      <textarea maxLength={24000} value={text} onChange={event => { clear(); setText(event.target.value) }} placeholder="For example, 13 of 21 (62%) or 5/14 (38%)." />
    </label>
    <div className={s.links}>
      <button type="button" className={s.secondary} onClick={() => setText("13 of 21 (62%) in one group and 5/14 (38%) in another.")}>Try a sample sentence</button>
      {text && <button type="button" className={s.secondary} onClick={() => setText("")}>Clear passage</button>}
    </div>
    <div aria-live="polite">
      {text && !found.length && <p>No count, total and percentage in this format. You can enter the numbers below.</p>}
      {found.map(row => <div key={row.position} className={s.receipt}>
        <strong>{row.excerpt}</strong>
        {row.calculated === null ? <p>This wording gives a bound or approximation. Find the exact counts before checking a percentage.</p> : <>
        <p>{displayNumber(row.calculated)}% by simple division. {row.status === "compatible" ? "Agrees after rounding." :
          row.truncated ? "The printed number fits if the extra digits were dropped. Check the rounding convention." : "Check the denominator or weighting."}</p>
        <button type="button" className={s.secondary} onClick={() => {
          clear()
          setOp("percent")
          setPicked(row)
          if (form.current) {
            form.current.open = true
            form.current.scrollIntoView({block:"start"})
          }
        }}>Use these counts</button>
        </>}
      </div>)}
    </div>
    <details ref={form} id="compose">
      <summary>Write a test from a paper</summary>
      <form onChange={clear} onSubmit={event => {
        event.preventDefault()
        void run(new FormData(event.currentTarget))
      }}>
        <fieldset disabled={busy} className={s.questions}>
          <label>Calculation<select value={op} onChange={e => { setPicked(undefined); setOp(e.target.value as Operation) }}>
            {Object.entries(methods).map(([id,[label]]) => <option key={id} value={id}>{label}</option>)}
          </select></label>
          {labels.map((label,i) => <label key={op+label+(picked?.excerpt ?? "")}>{label}<input required inputMode="decimal" maxLength={32} defaultValue={picked ? [picked.count,picked.total][i] : undefined} name={"input"+i}/></label>)}
          {scale === "rates" && <label>Scale for all rates<select name="unit"><option value="fraction">0 to 1</option><option value="%">0 to 100%</option></select></label>}
          {!scale && <label>Result unit<input required name="unit" placeholder="e.g. seconds" /></label>}
          {op === "F" && <label>Reported operator<select name="operator"><option value="=">Equals</option><option value="<">Less than</option></select></label>}
          <label key={op+(picked?.excerpt ?? "")}>Published result{scale && scale !== "rates" ? " (" + scale + ")" : ""}<input required name="reported" defaultValue={picked?.reported} inputMode="decimal" maxLength={32}/></label>
          <label>Paper URL<input required type="url" name="url" placeholder="https://doi.org/…" /></label>
          <label>Authors and year<input required name="credit" /></label>
          <label>Exact location<input required name="locator" placeholder="Table, row and column" /></label>
          <label>Access to this source<select name="access"><option value="open">Open</option><option value="restricted">Restricted</option><option value="unavailable">Unavailable</option></select></label>
          <label>What did the paper report?<input required name="statement" /></label>
          <label>What are you testing?<input required name="question" /></label>
          <label>Which people, materials or conditions?<input required name="scope" /></label>
          <label>What assumption matters most?<input required name="assumption" /></label>
          <label>What would change your conclusion?<input required name="change" /></label>
          <label>Your name or pseudonym<input required name="author" /></label>
          <label>Intended URL for this record<input required type="url" name="address" placeholder="https://example.org/my-check" /></label>
        </fieldset>
        <p className={s.note}>Keep all printed decimal places, including zeros. State input units in the scope. You can reserve an address for later. Nothing is published here.</p>
        <button disabled={busy}>Check and prepare files</button>
      </form>
    </details>
    <details>
      <summary>Recheck a saved 0.2 calculation</summary>
      <label>Printed comparison JSON<input type="file" accept=".json" disabled={busy} onChange={event => {
        const file = event.target.files?.[0]
        if (file) void run(file)
        event.target.value = ""
      }} /></label>
    </details>
    {error && <p className={s.error} role="alert">{error}</p>}
    {report && <div role="status" className={s.receipt}>
      <strong>{report.summary}</strong>
      <p>These are transcribed numbers. Read the original passage before drawing a conclusion.</p>
      <div className={s.links}>
        {report.test && <a download="comparison.json" href={data(report.test)}>Save comparison</a>}
        <a download="receipt.json" href={data(report.receipt)}>Save receipt</a>
      </div>
      <details><summary>Inspect the receipt</summary><pre>{report.receipt}</pre></details>
    </div>}
  </div>
}
