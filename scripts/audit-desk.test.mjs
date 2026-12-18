import assert from "node:assert/strict";
import test from "node:test";
import { require } from "./load-engine.mjs";

const { publicSource, statements, identifiers } = require("../src/lib/domain/audit-desk.ts");

test("public imports are restricted to post IDs and GitHub readmes",()=>{
  assert.equal(publicSource("https://x.com/person/status/123456?s=2").kind,"post");
  assert.equal(publicSource("https://github.com/org/repo").url,"https://api.github.com/repos/org/repo/readme");
  for (const link of ["https://github.com/../repo","https://x.com.evil/a/status/123456","https://localhost","https://github.com/o/r/private","https://x.com/a/status/123456/../foo"]) assert.equal(publicSource(link),null);
});

test("split repeated statements without splitting decimal values or DOI suffixes",()=>{
  const text="1. Difference 1.25 in 10.1000/a.b. Check PMID: 123456.\n• Check PMID: 123456.";
  assert.deepEqual(statements(text),["Difference 1.25 in 10.1000/a.b.","Check PMID: 123456."]);
  assert.deepEqual(identifiers(text),["10.1000/a.b","pmid:123456"]);
});
