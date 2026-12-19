import { readFileSync, existsSync } from "node:fs"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { isDeepStrictEqual } from "node:util"
import { check, fingerprint } from "../0.1/check.mjs"
import { inspect, replay } from "./check.mjs"
import { extract } from "./run.mjs"

export function serialize(value) {
  return JSON.stringify(value,null,2)+"\n"
}

export async function measure(test, file) {
  const extended = test.format === "open-result-test/0.2"
  const record = extended ? test.record : test
  const before = check(record)[0]
  const bytes = Buffer.from(serialize(test))
  if (!extended) return {before:before.status,after:{status:before.status,sha256:await fingerprint(bytes),actual:before.actual}}
  let cells
  const after = await replay(bytes,file,(workbook,recipe) => {
    cells = extract(workbook,recipe)
    return cells
  })
  const result = {before:before.status,after}
  if (!cells || after.status === "blocked") return result
  const altered = await replay(bytes,file.subarray(0,file.length-1),extract)
  const missing = await replay(bytes)
  if(test.recipe.operation==="drawing") return {...result,controls:{altered:altered.status,missing:missing.status}}
  let shiftedMatches=0, detectedChanges=0
  for (const pair of test.recipe.pairs) {
    const variant=structuredClone(test)
    variant.recipe.pairs=[pair]
    variant.recipe.end--
    const {start,end}=variant.recipe
    const [left,right]=pair.split("/")
    const shifted={...cells}
    for (let i=start;i<=end;i++) shifted[left+i]=cells[left+(i+1)]
    if (inspect(variant)(shifted).status === "match") shiftedMatches++
    const changed={...cells,[right+start]:"1e50"}
    if (inspect(variant)(changed).firstDifference?.row===start) detectedChanges++
  }
  return {...result,controls:{altered:altered.status,missing:missing.status,shiftedMatches,detectedChanges}}
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const rows=JSON.parse(readFileSync(new URL("./trial.json",import.meta.url),"utf8"))
  let reproduced=0, blocked=0, different=0
  for (const row of rows) {
    const path=join(process.argv[2] ?? ".",row.id+"."+row.kind)
    const file=["xlsx","pdf"].includes(row.kind) && existsSync(path) ? readFileSync(path) : undefined
    const result=await measure(row.test,file)
    if (result.after.status==="blocked") blocked++
    else if (isDeepStrictEqual(result,row.result)) reproduced++
    else different++
    console.log(row.id,result.before,result.after.status,result.after.reason ?? (isDeepStrictEqual(result,row.result) ? "same receipt" : "different receipt"))
  }
  console.log({reproduced,blocked,different})
  process.exitCode = different ? 1 : blocked ? 2 : 0
}
