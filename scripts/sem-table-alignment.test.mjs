import test from "node:test";
import assert from "node:assert/strict";
import { require as tsReq } from "./load-engine.mjs";

const { extractBiocDocumentText } = tsReq("../src/lib/forensics/paper-fetch.ts");
const { scanSemFitIndices } = tsReq("../src/lib/forensics/sem-fit.ts");
const { scanSemAdvanced } = tsReq("../src/lib/forensics/sem-advanced.ts");
const { parseTablesFromText, scanSemMeasurementTables } = tsReq(
  "../src/lib/forensics/clinical-tables.ts",
);

test("sem_reliability_bounds avoids column shift on lower-triangular tables with blank leading header and CR construct abbreviation (PMC8419428)", () => {
  // Exact Table 2 structure from 10.3389/fpsyg.2021.724440 (PMC8419428):
  // leading blank header cell trimmed so hdr[0] is Cronbach's alpha,
  // row EM has same length as hdr (8 cells), and CR is a construct abbreviation.
  const cleanTable = [
    "Table 2. Reliability, validity, and correlation matrix.",
    "Cronbach's α\tAVE\tComposite reliability\tEE\tEI\tCR\tEM\tESE",
    "EE\t0.819\t0.593\t0.851\t0.770",
    "EI\t0.879\t0.665\t0.908\t0.168\t0.815",
    "CR\t0.858\t0.625\t0.892\t0.241\t0.328\t0.791",
    "EM\t0.905\t0.613\t0.908\t0.175\t0.399\t0.290\t0.783",
    "ESE\t0.918\t0.738\t0.928\t0.218\t0.427\t0.279\t0.208\t0.859\t",
  ].join("\n");
  const cleanHits = scanSemAdvanced(cleanTable).filter(
    (f) => f.detector === "sem_reliability_bounds",
  );
  assert.equal(cleanHits.length, 0);

  // Even if construct abbreviation "CR" appears before "Composite reliability",
  // explicit "Composite reliability" takes precedence over bare "CR".
  const crBeforeWord = [
    "Table 2. Reliability and correlations.",
    "CR\tAVE\tComposite reliability\tAlpha",
    "CR\t0.791\t0.625\t0.892\t0.858",
    "EM\t0.290\t0.613\t0.908\t0.905",
  ].join("\n");
  assert.equal(
    scanSemAdvanced(crBeforeWord).filter(
      (f) => f.detector === "sem_reliability_bounds",
    ).length,
    0,
  );

  // Paired positive twin: real AVE > CR impossibility in the same layout is caught.
  const impossibleTable = [
    "Table 2. Reliability, validity, and correlation matrix.",
    "Cronbach's α\tAVE\tComposite reliability\tEE\tEI\tCR\tEM\tESE",
    "EE\t0.819\t0.593\t0.851\t0.770",
    "EM\t0.905\t0.860\t0.720\t0.175\t0.399\t0.290\t0.783",
  ].join("\n");
  const posHits = scanSemAdvanced(impossibleTable).filter(
    (f) => f.detector === "sem_reliability_bounds",
  );
  assert.equal(posHits.length, 1);
  assert.match(posHits[0].reported, /AVE\s*=\s*0\.860/);
  assert.match(posHits[0].reported, /CR\s*=\s*0\.720/);
});

test("scanSemMeasurementTables aligns rowspan continuation rows without reading bootstrap SM as loading (PMC11400971)", () => {
  // Exact Table 2 structure from 10.1016/j.heliyon.2024.e36505 (PMC11400971):
  // continuation rows drop the rowspan leading Factors Name cell and trailing CA/CR/AVE.
  const cleanRowspan = [
    "Table 2. Construct validity and reliability.",
    "Factors Name\tAssociations\tFactor Loading\tSM\tSD\tT Statistics\tIR\tCA\tCR\tAVE",
    "5. IMO Train the Trainer (IMOTTT)\tKnowledge (1)\t0.851\t0.606\t0.058\t14.650\t0.724\t0.821\t0.881\t0.651",
    "Understanding (2)\t0.689\t0.468\t0.052\t13.360\t0.475",
    "Application (3)\t0.815\t0.563\t0.058\t13.972\t0.664",
    "Evaluation (4)\t0.859\t0.604\t0.044\t19.335\t0.738",
    "6. MET Institute Training (METIT)\tCurriculum (1)\t0.728\t0.520\t0.062\t11.742\t0.530\t0.703\t0.830\t0.620",
    "Delivery (2)\t0.806\t0.581\t0.055\t14.655\t0.650",
    "Assessment (3)\t0.815\t0.590\t0.051\t15.980\t0.664",
  ].join("\n");
  assert.equal(
    scanSemMeasurementTables(parseTablesFromText(cleanRowspan), cleanRowspan).length,
    0,
  );

  // Paired positive twin: genuine CR/AVE contradiction on the same rowspan layout
  // is still caught, computed from true loadings (AVE=0.6502, CR=0.8806), not SM (0.4063).
  const badRowspan = cleanRowspan.replace(
    "0.821\t0.881\t0.651",
    "0.821\t0.960\t0.880",
  );
  const posHits = scanSemMeasurementTables(
    parseTablesFromText(badRowspan),
    badRowspan,
  );
  assert.equal(posHits.length, 1);
  assert.match(posHits[0].computed, /AVE\s*=\s*0\.6503/);
  assert.match(posHits[0].computed, /CR\s*=\s*0\.8807/);

  // Explicit empty leading placeholder cell (from jatsTableToTabLines) must NOT double-shift.
  const emptyPlaceholder = [
    "Table 2. Construct validity and reliability.",
    "Factors Name\tAssociations\tFactor Loading\tSM\tSD\tT Statistics\tIR\tCA\tCR\tAVE",
    "5. IMOTTT\tKnowledge (1)\t0.851\t0.606\t0.058\t14.650\t0.724\t0.821\t0.881\t0.651",
    "\tUnderstanding (2)\t0.689\t0.468\t0.052\t13.360\t0.475",
    "\tApplication (3)\t0.815\t0.563\t0.058\t13.972\t0.664",
    "\tEvaluation (4)\t0.859\t0.604\t0.044\t19.335\t0.738",
  ].join("\n");
  assert.equal(
    scanSemMeasurementTables(
      parseTablesFromText(emptyPlaceholder),
      emptyPlaceholder,
    ).length,
    0,
  );

  // SmartPLS 4 rho_a printed in bare "CR" column when AVE matches exact loadings
  // (PMC11464438 Organizational dissent: AVE 0.798 == 0.7982, CA 0.915, rho_a 0.918 vs rho_c 0.9405).
  const smartPlsRhoA = [
    "We analyzed the reflective measurement model using SmartPLS 4 (PLS-SEM).",
    "Table 5. Model Factor Analysis Results.",
    "Factor\tStatements\tFactor load\tStatement reliability\tCA\tCR\tAVE",
    "Organizational dissent\tOO1\t0.907\t0.823\t0.915\t0.918\t0.798",
    "OO2\t0.887\t0.787",
    "OO3\t0.925\t0.855",
    "OO4\t0.853\t0.727",
  ].join("\n");
  assert.equal(
    scanSemMeasurementTables(parseTablesFromText(smartPlsRhoA), smartPlsRhoA)
      .length,
    0,
  );
});

test("extractBiocDocumentText and scanSemFitIndices align final table row and LaTeX X^2/df header (PMC11657639)", () => {
  // Exact Table 3 XML from 10.1186/s12889-024-21016-4 (PMC11657639, PubBug #250):
  // previously trailing tab on header/row 1 (stripped by .trim() on last row only)
  // plus unmatched LaTeX X^2/df header caused offset=-1 on Adjusted Model.
  const tableXml =
    '<table><thead><tr><th>CFA Index</th><th><inline-formula><alternatives><tex-math>\\documentclass[12pt]{minimal}\\begin{document}$$X^2$$\\end{document}</tex-math><mml:math><mml:msup><mml:mi>X</mml:mi><mml:mn>2</mml:mn></mml:msup></mml:math></alternatives></inline-formula>/df</th><th>RMSEA</th><th>IFI</th><th>CFI</th><th>TLI</th><th><italic>P</italic>-value</th></tr></thead><tbody><tr><td>Original Model</td><td>4.035</td><td>0.091</td><td>0.799</td><td>0.797</td><td>0.823</td><td>&lt; 0.001</td></tr><tr><td>Adjusted Model</td><td>2.982</td><td>0.076</td><td>0.921</td><td>0.903</td><td>0.917</td><td>&lt; 0.001</td></tr></tbody></table>';
  const ex = extractBiocDocumentText(
    {
      id: "PMC11657639",
      passages: [
        { infons: { section_type: "INTRO" }, text: "Confirmatory factor analysis." },
        { infons: { section_type: "TABLE", type: "table", xml: tableXml }, text: "flattened" },
      ],
    },
    "PMC11657639",
  );
  const tableLines = ex.text
    .split("\n")
    .filter((l) => l.includes("\t"));
  assert.equal(tableLines.length, 3);
  assert.deepEqual(
    tableLines.map((l) => l.split("\t").length),
    [7, 7, 7],
  );

  const hits = scanSemFitIndices(ex.text);
  const tliCfi = hits.filter((h) => /TLI exceeds CFI/i.test(h.label));
  const cfiIfi = hits.filter((h) => /CFI exceeds IFI/i.test(h.label));
  assert.equal(cfiIfi.length, 0);
  assert.equal(tliCfi.length, 2);
  assert.match(tliCfi[0].reported, /CFI = 0\.797, TLI = 0\.823/);
  assert.match(tliCfi[1].reported, /CFI = 0\.903, TLI = 0\.917/);

  // Legacy pre-extracted text with trailing tabs on non-final rows only must also align.
  const legacyTrailingTab = [
    "CFA Index\t\\documentclass[12pt]{minimal} \\begin{document}$$X^2$$\\end{document} X 2 /df\tRMSEA\tIFI\tCFI\tTLI\tP -value\t",
    "Original Model\t4.035\t0.091\t0.799\t0.797\t0.823\t< 0.001\t",
    "Adjusted Model\t2.982\t0.076\t0.921\t0.903\t0.917\t< 0.001",
  ].join("\n");
  const legacyHits = scanSemFitIndices(legacyTrailingTab);
  assert.equal(
    legacyHits.filter((h) => /CFI exceeds IFI/i.test(h.label)).length,
    0,
  );
  assert.equal(
    legacyHits.filter((h) => /TLI exceeds CFI/i.test(h.label)).length,
    2,
  );

  // Paired positive twin: genuine CFI > IFI on the final row is still caught.
  const genuineCfiGtIfi = [
    "CFA Index\tX 2 /df\tRMSEA\tIFI\tCFI\tTLI\tP -value",
    "Original Model\t4.035\t0.091\t0.820\t0.815\t0.790\t< 0.001",
    "Adjusted Model\t2.982\t0.076\t0.880\t0.940\t0.910\t< 0.001",
  ].join("\n");
  const cfiHits = scanSemFitIndices(genuineCfiGtIfi).filter((h) =>
    /CFI exceeds IFI/i.test(h.label),
  );
  assert.equal(cfiHits.length, 1);
  assert.match(cfiHits[0].reported, /CFI = 0\.940, IFI = 0\.880/);
});
