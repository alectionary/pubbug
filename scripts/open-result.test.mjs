import "../public/standard/0.1/conformance.mjs"
import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { artifacts } from "./open-result-artifacts.mjs"
import { read, check, compare, dependencies } from "../public/standard/0.1/check.mjs"

const bytes = file => readFileSync(new URL("../public/standard/0.1/" + file, import.meta.url))

test("Downloadable schemas, review and MIRA export match the reference implementation", async () => {
  for (const [file, value] of Object.entries(await artifacts())) {
    assert.deepEqual(JSON.parse(bytes(file)), value)
  }
})

test("The starter kit distinguishes a hypothetical source update from a changed local calculation", async () => {
  const original = bytes("example.json")
  const simulation = bytes("simulation.json")
  const derivative = read(bytes("derivative.json"))
  assert.deepEqual((await compare(original, read(simulation))).revisit, ["largest", "weighting"])
  assert.deepEqual((await dependencies(derivative, original)).revisit, [])
  assert.deepEqual((await dependencies(derivative, simulation)).revisit, ["largest", "half"])
  assert.equal(check(derivative).some(row => row.status === "mismatch"), false)
})
