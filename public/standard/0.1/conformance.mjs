import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { check, checkReview, compare, dependencies, fingerprint, read } from "./check.mjs"

const bytes = readFileSync(new URL("example.json", import.meta.url))
const review = JSON.parse(readFileSync(new URL("review.json", import.meta.url)))
const example = () => read(bytes)

test("The worked example separates arithmetic and interpretation", () => {
  const result = example()
  const values = result.sources[1].series.entries.map(row => Math.round(row.value * 100))
  assert.equal(values.length, 17)
  assert.equal(values.filter(n => n > 0).length, 9)
  assert.equal(Math.max(...values), 37)
  assert.equal(values.filter(n => n >= 82).length, 0)
  assert.deepEqual(check(result).map(x => x.status), ["match", "match", "manual"])
  result.claims.reverse()
  result.sources[1].series.entries[0].value = 0.9
  const rows = new Map(check(result).map(x => [x.id, x]))
  assert.equal(rows.get("largest").status, "mismatch")
  assert.equal(rows.get("weighting").reconsider, true)
  assert.equal(rows.get("first-gap").reconsider, false)
  assert.equal(rows.get("weighting").status, "manual")
})

test("A restricted source can support a manual record without embedded data", () => {
  const r = example()
  r.sources[0].access = "restricted"
  delete r.sources[0].series
  delete r.claims[0].replay
  assert.equal(check(r)[0].status, "manual")
})

test("Replay uses explicit units and finite numbers", () => {
  const r = example()
  const replay = r.claims[0].replay
  for (const [operation, expected] of [["maximum", 5.14], ["minimum", 4.32], ["mean", 4.73], ["sum", 9.46], ["difference", 0.82]]) {
    Object.assign(replay, { operation, expected })
    assert.equal(check(r)[0].status, "match")
  }
  replay.tolerance = 0
  replay.expected = 0.81
  assert.equal(check(r)[0].status, "mismatch")
  r.sources[0].series.entries[0].value = Infinity
  assert.throws(() => check(r), /finite/)
})

test("Malformed or ambiguous graphs fail before replay", () => {
  for (const mutate of [
    r => { r.claims[1].id = "original" },
    r => { r.claims[0].requires = ["weighting"] },
    r => { r.claims[1].requires = ["unknown"] },
    r => { r.claims[2].requires = [] },
    r => { r.claims[2].requires = ["largest", "largest"] },
    r => { r.claims[0].wouldChange = " " },
    r => { r.claims[0].replay.source = "repeat" },
    r => { r.claims[0].replay.unit = "percent" },
    r => { r.claims[0].replay.tolerance = -5 },
    r => { r.claims[1].kind = "interpretation" },
    r => { r.sources[0].series.entries.pop() },
    r => { r.sources[0].url = "file:///example" },
    r => { r.claims[0].replay.operation = "script" },
    r => { r.verdict = "verified" },
    r => { r.revision = 2 },
  ]) {
    const record = example()
    mutate(record)
    assert.throws(() => check(record))
  }
})

test("A review cannot move to other bytes or turn shared data into a replication", async () => {
  assert.equal((await checkReview(bytes, review)).independence, "unverified")
  await assert.rejects(checkReview(Buffer.concat([bytes, Buffer.from(" ")]), review), /another/)
  await assert.rejects(checkReview(bytes, { ...review, claim: "missing" }), /another/)
  const replication = { ...review, kind: "replication" }
  await assert.rejects(checkReview(bytes, { ...replication, lineage: [] }), /new data/)
  await assert.rejects(checkReview(bytes, { ...replication, lineage: [" STRACK-1988-STUDY-1 "] }), /new data/)
  assert.equal((await checkReview(bytes, { ...replication, lineage: ["different"] })).independence, "unverified")
})

test("A source edit reopens only its dependents, even when their answers still match", async () => {
  const r = example()
  r.revision++
  r.previous = await fingerprint(bytes)
  r.change = "Simulated correction of a smaller estimate"
  r.sources[1].series.entries[0].value = 0.13
  assert.equal(check(r)[1].status, "match")
  assert.deepEqual((await compare(bytes, r)).revisit, ["largest", "weighting"])
  r.scope += " Changed."
  assert.equal((await compare(bytes, r)).revisit.length, 3)
  r.previous = "0".repeat(64)
  await assert.rejects(compare(bytes, r), /revision link/)
})

test("A changed external premise triggers review, a mere citation does not", async () => {
  const r = example()
  const upstream = r.record
  r.record = "https://example.org/a-second-result"
  await assert.rejects(dependencies(r, bytes), /No dependency/)
  const link = { record: upstream, claim: "first-gap", sha256: await fingerprint(bytes) }
  r.sources[0].upstream = link
  assert.deepEqual((await dependencies(r, bytes)).revisit, [])
  link.claim = "missing"
  await assert.rejects(dependencies(r, bytes), /Missing upstream/)
  link.claim = "first-gap"
  link.sha256 = "0".repeat(64)
  assert.deepEqual((await dependencies(r, bytes)).revisit, ["first-gap", "weighting"])
})
