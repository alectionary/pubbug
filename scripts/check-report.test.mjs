import test from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { require } from "./load-engine.mjs";

require.extensions[".css"] = module => { module.exports = {}; };
const { CheckReport } = require("@/components/CheckReport.tsx");

test("file results remain readable with or without a manuscript", () => {
  const draftResult = {
    filesProcessed: ["table.csv", "data.xml", "refs.bib", "script.py"],
    sheets: [{ filename: "table.csv", anomalies: [], summary: { sheetCount: 1, numericCellCount: 42 } }],
    xmlChecks: [{ file: "data.xml", tables: 1, consistent: 0, review: {matches: [], inconclusive: 0}, findings: [{location:"Table 1",detail:"Check the denominator",severity:"HIGH"}] }],
    bibliography: ["10.1234/reference"],
  };
  const activeCode = { filesScanned: 1, findings: [{id:"1",file:"script.py",title:"Training data overlap"}] };
  for (const children of [null, "Text results"]) {
    const html = renderToStaticMarkup(createElement(CheckReport, {draftResult, activeCode}, children));
    for (const text of ["42 numeric cells", "Check the denominator", "10.1234/reference", "Training data overlap"]) {
      assert.ok(html.includes(text), "CheckReport.tsx omitted " + text + " with " + (children || "no manuscript"));
    }
  }
});

test("file reports distinguish a replayed calculation from an empty or inconclusive XML screen", () => {
  const { screenJatsXml } = require("@/lib/domain/preflight-gate.ts");
  for (const [body,expected] of [
    ["Only prose", "No calculations to verify"],
    ["50% of 200 patients.", "The numbers need more context"],
    ["3 of 8 (37.5%)", "37.5% from the counts"],
  ]) {
    const scan = screenJatsXml("<article><body>" + body + "</body></article>", "draft.xml");
    const xmlChecks = [{ file:"draft.xml", tables:scan.tablesExtracted, ...scan }];
    const draftResult = {filesProcessed:["draft.xml"], sheets:[], xmlChecks, bibliography:null};
    const html = renderToStaticMarkup(createElement(CheckReport, {draftResult, activeCode:null}));
    assert.ok(html.includes(expected), expected);
    assert.equal(html.includes('data-outcome="passed"'), body.startsWith("3 of 8"));
  }
});
