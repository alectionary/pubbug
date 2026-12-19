import { readFile } from "node:fs/promises"
import { check, checkReview, compare, dependencies, fingerprint, read } from "./check.mjs"

try {
  const [file, option, other] = process.argv.slice(2)
  if (!file || (option && (!other || !["--previous", "--review", "--upstream"].includes(option))) || process.argv.length > 5)
    throw new Error("Usage: node run.mjs result.json [--previous earlier.json | --review review.json | --upstream source.json]")
  const bytes = await readFile(file)
  const record = read(bytes)
  const results = check(record)
  const report = {
    record: record.record, revision: record.revision, sha256: await fingerprint(bytes), results,
    scope: "Embedded numbers only. Source accuracy, independence and scientific conclusions need review.",
    history: option === "--previous" ? await compare(await readFile(other), record) : "not checked",
    dependency: option === "--upstream" ? await dependencies(record, await readFile(other)) : undefined,
    review: option === "--review" ? await checkReview(bytes, JSON.parse(await readFile(other, "utf8"))) : undefined,
  }
  console.log(JSON.stringify(report, null, 2))
  if (results.some(r => r.status === "mismatch")) process.exitCode = 1
} catch (error) {
  console.error(error.message)
  process.exitCode = 2
}
