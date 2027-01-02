"use client"

import { useState } from "react"
import { check, compare, dependencies, fingerprint, read } from "../../../public/standard/0.1/check.mjs"
import { save } from "./workshop"
import s from "./standard.module.css"

type Claim = { id: string; statement: string; requires: string[]; sources: string[] }
type Finding = { id: string; status: string; actual: number | null; reconsider: boolean }

async function assess(bytes: Uint8Array, revisit: string[]) {
  const record = read(bytes)
  const claims = new Map<string, Claim>(record.claims.map((claim: Claim) => [claim.id, claim]))
  return {
    record: record.record,
    revision: record.revision,
    sha256: await fingerprint(bytes),
    change: record.change,
    claims: check(record).map((row: Finding) => {
      const claim = claims.get(row.id)
      if (!claim) throw new Error("Missing claim " + row.id)
      return Object.assign({}, row, { statement: claim.statement, sources: claim.sources, requires: claim.requires, revisit: revisit.includes(row.id) })
    }) as (Finding & Claim & { revisit: boolean })[],
  }
}

async function trace(before: Uint8Array, after: Uint8Array, later?: Uint8Array) {
  const revision = await compare(before, read(after))
  const downstream = later && read(later)
  const impact = downstream && await dependencies(downstream, after)
  const pins = downstream?.sources.flatMap(({ id, upstream }: { id: string; upstream?: { record: string; claim: string; sha256: string } }) =>
    upstream?.record === impact.compared ? [{ id, ...upstream }] : [])
  return {
    format: "pubbug-revision-report/1",
    previous: await assess(before, []),
    revised: await assess(after, revision.revisit),
    removed: revision.removed,
    dependent: later ? { ...await assess(later, impact.revisit), pins } : undefined,
    limits: "Flags identify claims to revisit. Calculations use local values. Source accuracy, authorship and conclusions remain unchecked.",
  }
}

type Report = Awaited<ReturnType<typeof trace>>

function Findings({ result, title }: { result: Report["revised"]; title: string }) {
  return <div className={s.receipt}>
    <h3>{title}</h3>
    {result.claims.map(claim => <div key={claim.id}>
      <p><strong>{claim.revisit ? "Revisit" : "No revision flag"} · {claim.id}</strong><br />{claim.statement}</p>
      <small>{claim.status === "manual" ? "Needs human review" : claim.status === "match" ? "Local calculation matches" : "Local calculation differs"}{claim.reconsider && " · Check the premises"}</small>
      <small>Uses {[...claim.sources, ...claim.requires].join(", ")}</small>
    </div>)}
    <details><summary>Record and fingerprint</summary><small>{result.record} · Revision {result.revision}</small><small>SHA-256 · {result.sha256}</small></details>
  </div>
}

async function example(name: string) {
  const response = await fetch("/standard/0.1/" + name + ".json")
  if (!response.ok) throw new Error("Could not load the example. Please try again.")
  return new Uint8Array(await response.arrayBuffer())
}

export function Revisions() {
  const [report, setReport] = useState<Report>()
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)

  function clear() {
    setReport(undefined)
    setError("")
  }

  async function run(form?: HTMLFormElement) {
    clear()
    setBusy(true)
    try {
      if (!form) {
        const [before, after, later] = await Promise.all([example("example"), example("simulation"), example("derivative")])
        setReport(await trace(before, after, later))
      } else {
        const file = (name: string) => (form.elements.namedItem(name) as HTMLInputElement).files?.[0]
        const before = file("before")
        const after = file("after")
        const later = file("later")
        if (!before || !after) throw new Error("Choose both versions.")
        setReport(await trace(new Uint8Array(await before.arrayBuffer()), new Uint8Array(await after.arrayBuffer()), later && new Uint8Array(await later.arrayBuffer())))
      }
    } catch (reason) {
      setError(reason instanceof Error && reason.message === "Broken revision link"
        ? "Broken revision link. Choose consecutive versions of the same record. Even a change in spacing alters the earlier file’s fingerprint."
        : reason instanceof Error ? reason.message : "Could not compare these records.")
    } finally {
      setBusy(false)
    }
  }

  return <section id="revisions" className={s.experiment}>
    <h2>Which claims need another look?</h2>
    <p>Imagine one lab’s estimate changed from 0.37 to 0.90. A second analysis used the old maximum. Its arithmetic still works on its saved copy. Does its conclusion hold up?</p>
    <p className={s.note}>This is a simulation. The published paper has not changed.</p>
    <button type="button" disabled={busy} onClick={() => void run()}>Trace the example</button>
    <details>
      <summary>Compare your own revisions</summary>
      <p>Choose consecutive Open Result 0.1 files. You can also check a second record that cites the first through an upstream link. Files stay in this tab.</p>
      <form onChange={clear} onSubmit={event => { event.preventDefault(); void run(event.currentTarget) }}>
        <label>Earlier version<input name="before" type="file" required disabled={busy} /></label>
        <label>Revised version<input name="after" type="file" required disabled={busy} /></label>
        <label>Dependent record (optional)<input name="later" type="file" disabled={busy} /></label>
        <button disabled={busy}>Compare files</button>
      </form>
    </details>
    <div role="status">{busy && "Comparing records…"}{error && <p className={s.error}>{error}</p>}
      {report && <p>Revision {report.revised.revision} links to the exact bytes of revision {report.previous.revision}.</p>}
    </div>
    {report && <>
      <p>{report.revised.change}</p>
      <Findings title="Revised record" result={report.revised} />
      {report.removed.length > 0 && <p>Removed sources or claims · {report.removed.join(", ")}</p>}
      {report.dependent && <>
        <p>Any link to a different copy of the source record flags the claims that rely on it, even if the cited value stayed the same.</p>
        <Findings title="Dependent record" result={report.dependent} />
      </>}
      <p>{report.limits}</p>
      <button type="button" onClick={() => save(JSON.stringify(report, null, 2), "revision-report.json")}>Save revision report</button>
      <p className={s.note}>The report includes claim text and record addresses, local calculations and revision notes. Check it before sharing.</p>
    </>}
  </section>
}
