import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { sample, bundle } from "./open-result-sample.mjs"
import { measure, serialize } from "../public/standard/0.2/trial.mjs"

if (!process.argv[2]) throw new Error("Supply the directory containing the published workbooks named by case ID")
const rows=[]
for (const row of sample()) {
  const {id,doi,kind,cohort,title}=row
  const test=row.recipe ? bundle(row) : row.record
  const file=["xlsx","pdf"].includes(kind) ? readFileSync(join(process.argv[2],id+"."+kind)) : undefined
  const result=await measure(test,file)
  if (result.after.status==="blocked") throw new Error(id+" "+result.after.reason)
  rows.push({id,doi,kind,cohort,title,test,result})
}
writeFileSync(new URL("../public/standard/0.2/trial.json",import.meta.url),serialize(rows))
