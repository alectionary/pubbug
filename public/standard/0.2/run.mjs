import { spawnSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { fileURLToPath, pathToFileURL } from "node:url"
import { replay } from "./check.mjs"

export function extract(bytes, recipe) {
  const parser = fileURLToPath(new URL("./extract.py", import.meta.url))
  const result = spawnSync("python3", ["-I","-B",parser,JSON.stringify(recipe)], {input:bytes,encoding:"utf8",maxBuffer:24*1024*1024,timeout:30000})
  if (result.status !== 0) throw new Error(result.stderr?.trim() || "Python 3 could not read this workbook")
  return JSON.parse(result.stdout)
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    const [, , file, workbook] = process.argv
    if (!file) throw new Error("Usage: node run.mjs test.json [workbook.xlsx]")
    const result = await replay(readFileSync(file),workbook && readFileSync(workbook),extract)
    console.log(JSON.stringify(result,null,2))
    process.exitCode = ["blocked","uncertain"].includes(result.status) ? 2 : ["outside","mismatch"].includes(result.status) ? 1 : 0
  } catch (error) {
    console.error(error.message)
    process.exitCode = 2
  }
}
