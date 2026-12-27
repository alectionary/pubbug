import assert from "node:assert/strict";
import test from "node:test";
import { runLogicChecks } from "../src/lib/forensics/logic-checks.ts";

test("scanExcelOverflowCells flags literal ####/### Excel overflow tokens inside numeric table rows", () => {
  const table = [
    "Table 5.2. Zircon Double Dating (ZDD) Dating Results",
    "64.905 m 4\t238.3\t35.7\t622.5\t615.5\t0.0\t####\t0.602\t0.61\t28.9",
    "16\t314.0\t47.1\t53.6\t32.5\t3.8\t61.1\t0.072\t442\t∞\t###\t89.2",
  ].join("\n");

  const hits = runLogicChecks(table).filter((f) => f.label.includes("Excel column-width overflow"));
  assert.equal(hits.length, 2, `Expected 2 Excel overflow hits, got ${JSON.stringify(hits)}`);
  assert.equal(hits[0]?.reported, "####");
  assert.equal(hits[1]?.reported, "###");
});

test("scanExcelOverflowCells ignores Markdown headings and footnote markers", () => {
  const clean = [
    "#### 4.2.1 Results for 2020 and 2025",
    "Table footnote ### indicates p < 0.001 across 3 models (2015, 2020, 2025).",
    "Sample #123 had 45.2 and 67.8 mg/L.",
  ].join("\n");

  const hits = runLogicChecks(clean).filter((f) => f.label.includes("Excel column-width overflow"));
  assert.equal(hits.length, 0, `Clean Markdown/footnotes must not false-flag, got ${JSON.stringify(hits)}`);
});

test("temporal_contradiction suppresses future-vs-baseline climate projections while catching reversed study dates", () => {
  const prose =
    "Tagaris et al. (2009) project about 3700 deaths/year for the A1B scenario with constant anthropogenic emissions, population and baseline mortality rates between 2050 and 2001.";
  const hits = runLogicChecks(prose).filter((f) => f.detector === "temporal_contradiction");
  assert.equal(
    hits.length,
    0,
    `Projection between 2050 and 2001 must not false-flag temporal_contradiction, got ${JSON.stringify(hits)}`,
  );

  const reversed = "Patients were enrolled in the retrospective cohort from 2024 to 2018 across five hospitals.";
  const trueHits = runLogicChecks(reversed).filter((f) => f.detector === "temporal_contradiction");
  assert.equal(trueHits.length, 1, "True backward enrollment range must still be flagged");
});
