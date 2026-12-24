import "../public/standard/0.2/conformance.mjs"
import { test } from "node:test"
import assert from "node:assert/strict"
import { zipSync, strToU8 } from "fflate"
import { extract } from "../public/standard/0.2/run.mjs"

test("Only complete literal numeric workbook ranges count as source evidence", () => {
  const recipe = { operation: "columns", sheet: "Panel 1", pairs: ["A/B"], start: 5, end: 5 }
  const parse = xml => extract(zipSync({
    "xl/workbook.xml": strToU8('<workbook xmlns:r="urn:id"><sheets><sheet name="Panel 1" r:id="r1"/></sheets></workbook>'),
    "xl/_rels/workbook.xml.rels": strToU8('<Relationships><Relationship Id="r1" Type="urn:office/worksheet" Target="/xl/worksheets/sheet2.xml"/></Relationships>'),
    "xl/worksheets/sheet2.xml": strToU8('<worksheet xmlns="urn:sheet"><row><c r="A5"><v>0.010</v></c>' + xml + '</row></worksheet>'),
  }), recipe)
  const value = '<c r="B5" t="n"><v>1e-2</v></c>'
  assert.deepEqual(parse(value), { A5:"0.010", B5:"1e-2" })
  for (const bad of ["", value+value, '<c r="B5" t="s"><v>1</v></c>', '<c r="B5"><f>A5</f><v>0.010</v></c>']) {
    assert.throws(() => parse(bad))
  }
})
