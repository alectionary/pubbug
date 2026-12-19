import { strFromU8, unzipSync } from "fflate"

type Recipe = { sheet: string; pairs: string[]; start: number; end: number }

function one<T>(values: T[]): T {
  if (values.length !== 1 || !values[0]) throw new Error("Missing or ambiguous spreadsheet entry")
  return values[0]
}

export function extract(bytes: Uint8Array, recipe: Recipe) {
  function read(path: string) {
    const data = unzipSync(bytes, { filter: entry => entry.name === path && entry.originalSize <= 67108864 })[path]
    if (!data) throw new Error("Missing worksheet or part too large")
    const doc = new DOMParser().parseFromString(strFromU8(data), "application/xml")
    if (doc.doctype || doc.getElementsByTagName("parsererror").length) throw new Error("Unsupported worksheet XML")
    return doc
  }
  const sheets = read("xl/workbook.xml").getElementsByTagNameNS("*", "sheet")
  const sheet = one(Array.from(sheets).filter(s => s.getAttribute("name") === recipe.sheet))
  const id = one(Array.from(sheet.attributes).filter(a => a.localName === "id")).value
  const rels = read("xl/_rels/workbook.xml.rels").getElementsByTagNameNS("*", "Relationship")
  const rel = one(Array.from(rels).filter(r => r.getAttribute("Id") === id))
  const target = rel.getAttribute("Target")
  if (!target || !rel.getAttribute("Type")?.endsWith("/worksheet") || rel.getAttribute("TargetMode") === "External") {
    throw new Error("Expected a local worksheet")
  }
  const path = new URL(target, "https://example.org/xl/").pathname.slice(1)
  const wanted = new Set<string>()
  for (const col of recipe.pairs.flatMap(pair => pair.split("/"))) {
    for (let i = recipe.start; i <= recipe.end; i++) wanted.add(col + i)
  }
  const cells: Record<string, string> = {}
  for (const cell of read(path).getElementsByTagNameNS("*", "c")) {
    const address = cell.getAttribute("r")
    if (!address || !wanted.has(address)) continue
    if (Object.hasOwn(cells, address) || (cell.getAttribute("t") ?? "n") !== "n" || cell.getElementsByTagNameNS("*", "f").length) {
      throw new Error("Ambiguous, formula or nonnumeric cell " + address)
    }
    cells[address] = one(Array.from(cell.getElementsByTagNameNS("*", "v"))).textContent ?? ""
  }
  if (Object.keys(cells).length !== wanted.size) throw new Error("Incomplete range")
  return cells
}
