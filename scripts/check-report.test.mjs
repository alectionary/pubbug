import test from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { require } from "./load-engine.mjs";

const { CheckReport } = require("@/components/CheckReport.tsx");

test("file results remain readable with or without a manuscript", () => {
  const draftResult = {
    filesProcessed: ["table.csv", "data.xml", "refs.bib", "script.py"],
    sheets: [{ filename: "table.csv", anomalies: [], summary: { sheetCount: 1, numericCellCount: 42 } }],
    xmlChecks: [{ file: "data.xml", tables: 1, consistent: 0, findings: [{location:"Table 1",detail:"Check the denominator",severity:"HIGH"}] }],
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
