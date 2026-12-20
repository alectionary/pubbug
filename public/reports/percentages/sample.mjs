import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { counts } from "../../standard/0.2/counts.mjs"

const hash = text => createHash("sha256").update(text).digest("hex")
const lines = readFileSync(process.argv[2] || "frame.jsonl", "utf8").trim().split("\n")
const eligible = []
for (const line of lines) {
  const [doi, pmid, abstract] = JSON.parse(line)
  const forward = counts(abstract)[0]
  const reversed = abstract.match(/(?<![\w.,/⇒\-])(\d+(?:\.\d+)?)\s*%\s*\(\s*([\d,]+)\s*\/\s*([\d,]+)\s*\)/)
  let first = forward
  if (reversed && (!forward || reversed.index < forward.position)) {
    const prefix = abstract.slice(0, reversed.index)
    const parsed = counts(prefix + reversed[2] + "/" + reversed[3] + " (" + reversed[1] + "%)").at(-1)
    if (parsed?.position === reversed.index) first = {...parsed, excerpt: reversed[0]}
  }
  if (!first) continue
  const qualifier = first.status === "context" ? abstract.slice(0, first.position).trim().split(/\s+/).slice(-1).join(" ") : undefined
  eligible.push({doi, pmid, digest: hash(abstract), ...first, qualifier})
}
eligible.sort((a,b) => hash(a.doi).localeCompare(hash(b.doi), "en"))
if (eligible.length < 100 || new Set(eligible.map(row => row.doi)).size !== eligible.length) throw Error("Incomplete frame")
console.log(JSON.stringify({scanned: lines.length, eligible: eligible.map(row => row.doi), sample: eligible.slice(0,100)}, null, 2))
