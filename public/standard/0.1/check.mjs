const text = { type: "string", pattern: "\\S" }
const key = { type: "string", pattern: "^[a-z][a-z0-9-]{0,63}$" }
const digest = { type: "string", pattern: "^[0-9a-f]{64}$" }
const uri = { type: "string", pattern: "^https://[^\\s/?#]+[^\\s]*$" }
const choice = (...values) => ({ type: "string", enum: values })
const list = (items, minItems = 0) => ({ type: "array", items, minItems })
const fields = (required, optional = {}) => ({
  type: "object", properties: { ...required, ...optional },
  required: Object.keys(required), additionalProperties: false,
})
const number = { type: "number" }
const source = fields({
  id: key, url: uri, locator: text, credit: text, lineage: text,
  access: choice("open", "restricted", "unavailable"),
}, {
  sha256: digest,
  upstream: fields({ record: uri, claim: key, sha256: digest }),
  series: fields({ unit: text, entries: list(fields({ label: text, value: number }), 1) }),
})
const claim = fields({
  id: key, kind: choice("observation", "calculation", "interpretation"),
  statement: text, sources: list(key), requires: list(key),
  method: text, uncertainty: text, assumptions: list(text), wouldChange: text,
}, {
  replay: fields({
    source: key, operation: choice("difference", "maximum", "minimum", "mean", "sum"),
    expected: number, tolerance: { ...number, minimum: 0 }, unit: text,
  }),
})
const credit = fields({ name: text, role: text })
export const schema = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "https://pubbug.org/standard/0.1/schema.json",
  title: "Open Result 0.1",
  ...fields({
    format: choice("open-result/0.1"), record: uri, revision: { type: "integer", minimum: 1 },
    question: text, scope: text, omissions: text, contributors: list(credit, 1),
    sources: list(source, 1), claims: list(claim, 1),
  }, { previous: digest, change: text }),
}
export const reviewSchema = {
  $schema: schema.$schema,
  $id: "https://pubbug.org/standard/0.1/review.schema.json",
  title: "Open Result review 0.1",
  ...fields({
    format: choice("open-result-review/0.1"), record: uri, sha256: digest, claim: key,
    contributor: credit, kind: choice("reanalysis", "replication", "critique", "reassessment"),
    outcome: choice("supports", "challenges", "inconclusive", "blocked"),
    evidence: text, method: text, limits: text, lineage: list(text),
  }),
}

function requireThat(condition, message) {
  if (!condition) throw new Error(message)
}

function validate(rule, value, path) {
  const expect = (ok, reason) => requireThat(ok, path + " " + reason)
  if (rule.type === "object") {
    expect(value && typeof value === "object" && !Array.isArray(value), "must be an object")
    for (const name of rule.required) expect(Object.hasOwn(value, name), "needs " + name)
    for (const [name, field] of Object.entries(value)) {
      expect(Object.hasOwn(rule.properties, name), "has an unknown field " + name)
      validate(rule.properties[name], field, path + "." + name)
    }
  } else if (rule.type === "array") {
    expect(Array.isArray(value) && value.length >= rule.minItems, "needs a list with at least " + rule.minItems + " entries")
    value.forEach((v, i) => validate(rule.items, v, path + "[" + i + "]"))
  } else if (rule.type === "string") {
    expect(typeof value === "string", "must be text")
    if (rule.pattern) expect(new RegExp(rule.pattern, "u").test(value), "has a missing or invalid value")
    if (rule === uri) {
      const url = new URL(value)
      expect(url.protocol === "https:" && !url.username && !url.password, "must be an HTTPS address without credentials")
    }
    if (rule.enum) expect(rule.enum.includes(value), "must be one of " + rule.enum.join(", "))
  } else {
    expect(Number.isFinite(value), "must be finite")
    if (rule.type === "integer") expect(Number.isSafeInteger(value), "must be a safe integer")
    if (rule.minimum !== undefined) expect(value >= rule.minimum, "must be at least " + rule.minimum)
  }
}

function distinct(values, field) {
  requireThat(new Set(values).size === values.length, "Duplicate " + field)
}

function calculate(replay, series) {
  requireThat(series && series.unit === replay.unit, "Replay needs a series with matching units")
  const xs = series.entries.map(entry => entry.value)
  let result
  switch (replay.operation) {
    case "difference":
      requireThat(xs.length === 2, "Difference needs exactly two values")
      result = xs[0] - xs[1]
      break
    case "maximum": result = xs.reduce((a, b) => Math.max(a, b)); break
    case "minimum": result = xs.reduce((a, b) => Math.min(a, b)); break
    case "mean": result = xs.reduce((a, b) => a + b, 0) / xs.length; break
    case "sum": result = xs.reduce((a, b) => a + b, 0); break
    default: throw new Error("Unknown operation")
  }
  requireThat(Number.isFinite(result), "Calculation overflow")
  return result
}

export function check(record) {
  validate(schema, record, "record")
  requireThat(record.revision === 1 ? !record.previous && !record.change : record.previous && record.change,
    "Only revisions after the first need previous and change")
  const sources = new Map(record.sources.map(s => [s.id, s]))
  const claims = new Map(record.claims.map(c => [c.id, c]))
  distinct([...record.sources, ...record.claims].map(entry => entry.id), "identifier")
  for (const s of record.sources) {
    if (s.upstream) requireThat(s.upstream.record !== record.record, "Use a local premise for this record")
    if (s.series) distinct(s.series.entries.map(entry => entry.label), "series label in " + s.id)
  }
  const waiting = new Map()
  const dependents = new Map()
  const ready = []
  for (const c of record.claims) {
    distinct(c.sources, "source in " + c.id)
    distinct(c.requires, "premise in " + c.id)
    requireThat(c.sources.length || c.requires.length, c.id + " has no evidence path")
    for (const id of c.sources) requireThat(sources.has(id), c.id + " has unknown source " + id)
    requireThat(!c.replay || (c.kind === "calculation" && c.sources.includes(c.replay.source)),
      c.id + " needs a calculation with a declared source for replay")
    if (!c.requires.length) ready.push(c)
    waiting.set(c.id, c.requires.length)
    for (const id of c.requires) {
      requireThat(claims.has(id), c.id + " has unknown premise " + id)
      if (!dependents.has(id)) dependents.set(id, [])
      dependents.get(id).push(c)
    }
  }
  const results = new Map()
  for (const c of ready) {
    const replay = c.replay
    const actual = replay ? calculate(replay, sources.get(replay.source).series) : null
    const status = !replay ? "manual" : Math.abs(actual - replay.expected) <= replay.tolerance ? "match" : "mismatch"
    const reconsider = c.requires.some(id => {
      const prior = results.get(id)
      return prior.status === "mismatch" || prior.reconsider
    })
    results.set(c.id, { id: c.id, status, actual, reconsider, replay: replay ?? null })
    for (const next of dependents.get(c.id) ?? []) {
      waiting.set(next.id, waiting.get(next.id) - 1)
      if (!waiting.get(next.id)) ready.push(next)
    }
  }
  requireThat(results.size === claims.size, "Circular premises")
  return Array.from(results.values())
}

export async function fingerprint(bytes) {
  const hash = await globalThis.crypto.subtle.digest("SHA-256", bytes)
  return Array.from(new Uint8Array(hash), x => x.toString(16).padStart(2, "0")).join("")
}

export function read(bytes) {
  const data = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes))
  check(data)
  return data
}

export async function checkReview(bytes, review) {
  validate(reviewSchema, review, "review")
  const record = read(bytes)
  requireThat(review.record === record.record && review.sha256 === await fingerprint(bytes)
    && record.claims.some(c => c.id === review.claim), "Review targets another record, revision or claim")
  if (review.kind === "replication") {
    const lineage = new Set(review.lineage.map(value => value.trim().toLowerCase()))
    requireThat(lineage.size && !record.sources.some(s => lineage.has(s.lineage.trim().toLowerCase())),
      "Replication needs new data. Declare its lineage or use reanalysis")
  }
  return { claim: review.claim, target: "matched", independence: "unverified" }
}

function canonical(item) {
  if (Array.isArray(item)) return item.map(canonical)
  if (item && typeof item === "object") return Object.fromEntries(Object.keys(item).sort().map(k => [k, canonical(item[k])]))
  return item
}

export async function compare(beforeBytes, after) {
  const before = read(beforeBytes)
  const order = check(after)
  requireThat(before.record === after.record && before.revision + 1 === after.revision
    && after.previous === await fingerprint(beforeBytes), "Broken revision link")
  const changed = new Set()
  const old = new Map([...before.sources, ...before.claims].map(x => [x.id, JSON.stringify(canonical(x))]))
  for (const x of [...after.sources, ...after.claims]) {
    if (old.get(x.id) !== JSON.stringify(canonical(x))) changed.add(x.id)
    old.delete(x.id)
  }
  const scopeChanged = ["scope", "question", "omissions"].some(k => before[k] !== after[k])
  const claims = new Map(after.claims.map(c => [c.id, c]))
  const revisit = []
  for (const { id } of order) {
    const c = claims.get(id)
    if (scopeChanged || changed.has(id) || [...c.sources, ...c.requires].some(k => changed.has(k))) {
      changed.add(id)
      revisit.push(id)
    }
  }
  return { revisit, removed: [...old.keys()] }
}

export async function dependencies(record, upstreamBytes) {
  const order = check(record)
  const upstream = read(upstreamBytes)
  const hash = await fingerprint(upstreamBytes)
  const refs = record.sources.filter(s => s.upstream?.record === upstream.record)
  requireThat(refs.length, "No dependency on this record")
  const stale = new Set()
  for (const s of refs) {
    if (s.upstream.sha256 !== hash) stale.add(s.id)
    else requireThat(upstream.claims.some(c => c.id === s.upstream.claim), "Missing upstream claim " + s.upstream.claim)
  }
  const claims = new Map(record.claims.map(c => [c.id, c]))
  const revisit = []
  for (const { id } of order) {
    const c = claims.get(id)
    if ([...c.sources, ...c.requires].some(k => stale.has(k))) {
      stale.add(id)
      revisit.push(id)
    }
  }
  return { compared: upstream.record, sha256: hash, revisit }
}
