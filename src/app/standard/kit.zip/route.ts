import { readFileSync } from "node:fs"
import { zipSync } from "fflate"

export const dynamic = "force-static"

export function GET() {
  const files = [
    "README.md", "spec.md", "schema.json", "review.schema.json",
    "example.json", "review.json", "example.jsonld", "simulation.json", "derivative.json",
    "check.mjs", "mira.mjs", "run.mjs", "conformance.mjs",
  ]
  const entries = Object.fromEntries(files.map(name => [
    "open-result-0.1/" + name, readFileSync("public/standard/0.1/" + name),
  ]))
  entries["open-result-0.1/LICENSE"] = readFileSync("LICENSE")
  const data = zipSync(entries, { mtime: new Date(2026, 11, 19) })
  return new Response(new Uint8Array(data), {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": 'attachment; filename="open-result-0.1.zip"',
    },
  })
}
