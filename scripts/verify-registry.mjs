import { checkLayout } from "./card-layout.mjs";
import { createRequire } from "node:module";
import assert from "node:assert/strict";
import fs from "node:fs";
import ts from "typescript";
const require = createRequire(import.meta.url);
require.extensions[".ts"] = (m, file) =>
  m._compile(
    ts.transpileModule(fs.readFileSync(file, "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        esModuleInterop: true,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText,
    file,
  );
const { validate, calculate, issue } = require("../src/lib/proof.ts");
const { leaderboard, proposals } = require("../src/lib/community.ts");
const { runDeterministicAudit } = require("../src/lib/forensics/audit.ts");
const items = require("../data/cases.json");
const credits = require("../data/credits.json");
assert.ok(items.length);
assert.equal(new Set(items.map((i) => i.id)).size, items.length);
for (const item of items) {
  assert.match(item.id, /^PB-\d+$/);
  assert.equal(new URL(item.source).protocol, "https:");
  assert.ok(validate(item).mismatch);
}
for (const c of credits) assert.ok(items.some((i) => i.id === c.id));
assert.equal(
  leaderboard(credits).flatMap((u) => u.work).length,
  credits.length,
);
const run = (method, inputs, reported, operator = "=") =>
  calculate({ method, inputs, reported, operator });
assert.equal(run("frequency", [52], "99.7").result, "98.1 or 100.0");
assert.equal(run("frequency", [286], "99.7").mismatch, false);
assert.equal(run("product", [7000, 60], "420000").mismatch, false);
assert.equal(run("grim", [12], "3.42").mismatch, false);
assert.equal(run("grim", [12], "3.43").mismatch, true);
assert.equal(run("ratio", [1, 3], ".33").mismatch, false);
assert.throws(() => run("ratio", [1, 0], "1"));
assert.throws(() => run("constructor", [1, 1], "1"));
for (const [m, args, reported] of [
  ["t", [2, 10], ".07339"],
  ["chi2", [3.841459, 1], ".05"],
  ["z", [1.96], ".05"],
  ["F", [11.36, 1, 58], ".0013"],
  ["r", [0.5, 10], ".09785"],
])
  assert.equal(run(m, args, reported).mismatch, false, m);
const user = { login: "test" };
const body = new URL(issue("test", items[0])).searchParams.get("body");
assert.equal(
  proposals([
    { body, user },
    { body: "unstructured", user },
    { body: '{"proof":{"code":"return true"}}', user },
  ]).length,
  1,
);
const credit = { id: "PB-001", handle: "Test", role: "report", issue: 1 };
assert.deepEqual(
  leaderboard([
    credit,
    { ...credit, handle: "test", role: "verify" },
    credit,
    { ...credit, handle: "other", role: "verify" },
  ]).map((u) => u.points),
  [10, 4],
);
const audit = await runDeterministicAudit(
  "Example DOI 10.1055/a-2870-7457. M = 3.43, n = 12. t(28) = 1.20, p = .004. F(1, 58) = 11.36, p < .001",
);
assert.equal(audit.paper.source, "raw");
assert.equal(audit.statChecks.length, 2);
assert.equal(audit.grimChecks.length, 1);
console.log(
  items.length +
    " records replayed. Calculation, audit, import and credit checks passed.",
);

const numbers = await runDeterministicAudit(
  "99.7% of 52 patients. 3 of 10 (10%). 7000 × 60 = 42000. 3/10 (30%).",
);
assert.deepEqual(
  numbers.numberChecks.map((n) => n.result),
  ["30", "98.1 or 100.0", "420000"],
);
assert.equal(validate({ ...items[0], doi: "PMID:42344379" }).mismatch, true);

assert.throws(
  () => checkLayout("<div>Finding {id}</div>"),
  /Multiple card children/,
);
assert.throws(
  () => checkLayout("<section><b>Paper</b><span>2026</span></section>"),
  /Multiple card children/,
);
const realFetch = globalThis.fetch;
try {
  globalThis.fetch = async (url) =>
    Response.json(
      url.includes("openalex.org")
        ? {
            ids: {
              pmcid: "https://www.ncbi.nlm.nih.gov/pmc/articles/13289828",
            },
          }
        : url.includes("/PMC13289828/unicode")
          ? [
              {
                documents: [
                  {
                    id: "PMC13289828",
                    passages: [
                      { text: "Results ".repeat(310) + "99.7% of 52 patients" },
                    ],
                  },
                ],
              },
            ]
          : {},
    );
  const report = await runDeterministicAudit("10.1055/a-2870-7457");
  assert.equal(report.existingFindings[0].id, "PB-003");
  assert.match(report.paper.fullTextSource, /BioC/);
  assert.equal(report.numberChecks.length, 1);
} finally {
  globalThis.fetch = realFetch;
}
const { reviews } = require("../src/lib/community.ts");
const review = {
  finding: "PB-003",
  action: "Challenge",
  independentCalculation: "Counted 51 of 52",
  evidence: "See table 2",
};
assert.equal(
  reviews([
    { body: JSON.stringify(review), user },
    { body: JSON.stringify({ ...review, evidence: "" }), user },
  ]).length,
  1,
);
