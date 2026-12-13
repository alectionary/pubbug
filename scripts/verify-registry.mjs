#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

const registryDir = path.join(process.cwd(), "data", "pcves");
const files = fs
  .readdirSync(registryDir)
  .filter((f) => f.endsWith(".json"))
  .sort();

const requiredFields = [
  "id",
  "title",
  "paperTitle",
  "doi",
  "journal",
  "publishedYear",
  "authors",
  "category",
  "severity",
  "status",
  "summary",
  "quotedPassage",
  "proof",
];

let failed = 0;

for (const file of files) {
  const fullPath = path.join(registryDir, file);
  const entry = JSON.parse(fs.readFileSync(fullPath, "utf-8"));
  const expectedId = file.replace(/\.json$/, "");

  for (const field of requiredFields) {
    if (entry[field] === undefined || entry[field] === null) {
      console.error(`FAIL ${file}: missing required field "${field}"`);
      failed++;
    }
  }

  if (entry.id !== expectedId) {
    console.error(`FAIL ${file}: id "${entry.id}" does not match filename "${expectedId}"`);
    failed++;
    continue;
  }

  if (!Array.isArray(entry.proof?.assertions) || entry.proof.assertions.length === 0) {
    console.error(`FAIL ${file}: proof.assertions must contain at least one assertion`);
    failed++;
    continue;
  }

  try {
    const sandbox = Object.create(null);
    const wrapped = `(function() { "use strict";\n${entry.proof.code}\n})()`;
    const output = vm.runInNewContext(wrapped, sandbox, { timeout: 1000 });
    if (!output || output.discrepancyConfirmed !== true) {
      console.error(`FAIL ${file}: proof executed but discrepancyConfirmed !== true`, output);
      failed++;
    } else {
      console.log(`PASS ${entry.id} [${entry.severity}] (${entry.category})`);
    }
  } catch (err) {
    console.error(`FAIL ${file}: proof execution threw:`, err.message);
    failed++;
  }
}

if (failed > 0) {
  console.error(`\nRegistry verification failed with ${failed} error(s).`);
  process.exit(1);
}

console.log(`\nVerified ${files.length} PaperCVE entries. All deterministic proofs passed.`);
