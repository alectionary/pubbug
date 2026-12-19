"use client"

import { Steps } from "./steps"
import { useState } from "react"
import { check, fingerprint, read } from "../../../public/standard/0.1/check.mjs"
import { project } from "../../../public/standard/0.1/mira.mjs"
import sample from "../../../public/standard/0.1/example.json"
import s from "./standard.module.css"

export function Experiment() {
  const [changed, setChanged] = useState(false)
  const record = structuredClone(sample)
  const lab = record.sources[1]?.series.entries.find(entry => entry.label === "Lynott")
  if (changed && lab) lab.value = 0.9
  const results = check(record)
  const first = results.find(item => item.id === "first-gap")?.actual
  const largest = results.find(item => item.id === "largest")
  const conclusion = results.find(item => item.id === "weighting")
  return (
    <div className={s.experiment}>
      <div className={s.links}>
        <button type="button" onClick={() => setChanged(false)} aria-pressed={!changed}>Published estimates</button>
        <button type="button" onClick={() => setChanged(true)} aria-pressed={changed}>Try a larger result</button>
      </div>
      <div aria-live="polite">
        <p className={s.note}>{changed ? "We changed 0.37 to 0.90 for this example. No lab reported 0.90." : "We used the two printed means and all 17 replication estimates."}</p>
        <div className={s.measure}>Original difference <strong>{first.toFixed(2)} points</strong></div>
        <div className={s.track}><div style={{ width: first * 100 + "%" }} /></div>
        <div className={s.measure}>Largest replication estimate <strong>{largest.actual.toFixed(2)} points</strong></div>
        <div className={s.track} data-change={changed}><div style={{ width: largest.actual * 100 + "%" }} /></div>
        <strong className={s.answer}>{conclusion.reconsider ? "Now the average could reach 0.82." : "Even the largest difference falls short."}</strong>
        <p>{conclusion.reconsider
          ? "With one result above 0.82 and others below it, you could choose weights that give 0.82. The original subtraction stays the same."
          : "If you counted only the lab with the biggest difference, you’d get 0.37 points. Giving any other lab a share of the average can only bring that down."}</p>
      </div>
      <details>
        <summary>Inspect all 17 published estimates</summary>
        <p className={s.note}>Differences in rating points from <a href="https://www.ejwagenmakers.com/2016/WagenmakersEtAl2016Strack.pdf#page=7">Wagenmakers et al., Figure 4</a> (<a href="https://creativecommons.org/licenses/by/2.0/">CC BY 2.0</a>). We used the difference column, since the printed group means are rounded.</p>
        <dl className={s.labs}>{sample.sources[1]?.series.entries.map(entry =>
          <div key={entry.label}><dt>{entry.label}</dt><dd>{entry.value.toFixed(2)}</dd></div>)}</dl>
      </details>
    </div>
  )
}

const questions = [
  ["question", "What did you want to find out?"],
  ["statement", "What did you observe?"],
  ["scope", "Where and to whom does it apply?"],
  ["method", "How could someone repeat the check?"],
  ["uncertainty", "How uncertain is this result?"],
  ["assumption", "What assumption matters most?"],
  ["wouldChange", "What finding would change your mind?"],
  ["omissions", "What did you leave unchecked?"],
  ["url", "Link to the source (https://…)"],
  ["locator", "Which table, figure, cells or passage?"],
  ["credit", "Who produced the source?"],
  ["lineage", "Which dataset or sample did they use?"],
  ["name", "Your name, alias or “Anonymous”"],
  ["record", "Permanent HTTPS address for this record"],
] as const

function save(text: string, name: string) {
  const link = document.createElement("a")
  link.href = URL.createObjectURL(new Blob([text], { type: "application/json" }))
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 5000)
}

type Receipt = { data: string; hash: string; graph: string; rows: {id: string; status: string; actual: number | null; reconsider: boolean; replay: {expected: number; tolerance: number; unit: string} | null}[] }

export function Editor({ example }: { example: string }) {
  const [draft, setDraft] = useState(example)
  const [simple, setSimple] = useState(true)
  const [message, setMessage] = useState("")
  const [receipt, setReceipt] = useState<Receipt>()
  const [busy, setBusy] = useState(false)

  function clear() {
    setReceipt(undefined)
    setMessage("")
  }

  async function inspect(data: string) {
    clear()
    setBusy(true)
    try {
      const bytes = new TextEncoder().encode(data)
      const rows = check(read(bytes))
      const hash = await fingerprint(bytes)
      const graph = JSON.stringify(await project(bytes), null, 2) + "\n"
      setReceipt({ data, hash, graph, rows })
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not read the record.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className={s.editor}>
      <div className={s.links}>
        <button type="button" disabled={busy} aria-pressed={simple} onClick={() => { clear(); setSimple(true) }}>New observation</button>
        <button type="button" disabled={busy} aria-pressed={!simple} onClick={() => { clear(); setSimple(false) }}>Check JSON</button>
      </div>
      <p className={s.note}>Your draft stays in this tab. Download your file before leaving.</p>
      <div hidden={!simple}>
        <Steps busy={busy} clear={clear} finish="Check my record" steps={([
          ["What did you find?", 0, 4], ["What are the limits?", 4, 8],
          ["Where is the evidence?", 8, 12], ["Who should get credit?", 12, 14],
        ] as const).map(([title, from, to]) => ({
          title,
          fields: <>
            {questions.slice(from, to).map(([name, label]) => <label key={name}>{label}
              <input name={name} type={name === "record" || name === "url" ? "url" : "text"} required />
            </label>)}
            {from === 8 && <label>Source access<select name="access"><option value="open">Open</option><option value="restricted">Restricted</option><option value="unavailable">Unavailable</option></select></label>}
          </>,
        }))} submit={form => {
          const f = Object.fromEntries(form)
          const data = JSON.stringify({
            format: "open-result/0.1", record: f.record, revision: 1,
            question: f.question, scope: f.scope, omissions: f.omissions,
            contributors: [{ name: f.name, role: "Observer" }],
            sources: [{ id: "source", url: f.url, locator: f.locator, credit: f.credit, lineage: f.lineage, access: f.access }],
            claims: [{ id: "finding", kind: "observation", statement: f.statement, sources: ["source"], requires: [],
              method: f.method, uncertainty: f.uncertainty, assumptions: [f.assumption], wouldChange: f.wouldChange }],
          }, null, 2) + "\n"
          void inspect(data)
        }} />
      </div>
      {!simple && <div>
        <label>Open Result JSON
          <textarea spellCheck={false} rows={11} value={draft} disabled={busy} onChange={e => { clear(); setDraft(e.target.value) }} />
        </label>
        <div className={s.links}>
          <button type="button" disabled={busy} onClick={() => void inspect(draft)}>Run checks</button>
          <button type="button" disabled={busy} className={s.secondary} onClick={() => { clear(); setDraft(example) }}>Restore example</button>
        </div>
      </div>}
      <div role="status">
        {message && <p className={s.error}>{message}</p>}
        {receipt && <div className={s.receipt}>
          <strong>Record structure passed.</strong>
          <ul>{receipt.rows.map(row => <li key={row.id}>{row.id} · {row.status === "manual" ? "Needs human review" : (row.status === "match" ? "Calculation matches" : "Calculation differs") + " (" + row.actual + " " + row.replay?.unit + ", expected " + row.replay?.expected + " ± " + row.replay?.tolerance + ")"}{row.reconsider && " · Revisit the premises"}</li>)}</ul>
          <p>These checks use the values in this file. We have not verified the sources, reasoning or revision history.</p>
          <small>File SHA-256 · {receipt.hash}</small>
          <div className={s.links}>
            <button type="button" onClick={() => save(receipt.data, "result.json")}>Download record</button>
            <button type="button" className={s.secondary} onClick={() => save(receipt.graph, "result.jsonld")}>Download MIRA graph</button>
          </div>
        </div>}
      </div>
    </div>
  )
}
