import { readFileSync } from "node:fs"
import { zipSync } from "fflate"

export const dynamic = "force-static"

export function GET() {
  const files = ["0.1/check.mjs", "0.1/schema.json", "0.1/spec.md",
    "0.2/spec.md", "0.2/schema.json", "0.2/check.mjs", "0.2/extract.py", "0.2/run.mjs", "0.2/trial.mjs", "0.2/trial.json", "0.2/abstracts.json",
    "0.2/conformance.mjs", "0.2/statistics.mjs", "0.2/paths.py", "0.2/counts.mjs"]
  const entries = Object.fromEntries(files.map(name => [
    "open-result/" + name, readFileSync("public/standard/" + name),
  ]))
  entries["open-result/LICENSE"] = readFileSync("LICENSE")
  const rows = JSON.parse(readFileSync("public/standard/0.2/trial.json", "utf8"))
  for (const row of rows) {
    entries["open-result/0.2/papers/" + row.id + ".json"] = Buffer.from(JSON.stringify(row.test, null, 2) + "\n")
  }
  const bytes = zipSync(entries, { mtime: new Date(2026, 11, 19) })
  return new Response(new Uint8Array(bytes), {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": 'attachment; filename="open-result-trial-0.2.zip"',
    },
  })
}
