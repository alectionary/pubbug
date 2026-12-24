import { readdirSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";
import { require } from "./load-engine.mjs";

const { calculators } = require("../src/lib/tools.ts");
const { researchTools } = require("../src/lib/research-tools.ts");

test("each calculator and research tool owns a distinct route",()=>{
  const owners = new Map(readdirSync("src/app/tools",{withFileTypes:true})
    .filter(entry=>entry.isDirectory()).map(entry=>[entry.name,"filesystem route"]));
  for (const {slug,title} of [...calculators,...researchTools]) {
    assert.ok(!owners.has(slug),`/tools/${slug} already belongs to ${owners.get(slug)}, also claimed by ${title}`);
    owners.set(slug,title);
  }
});
