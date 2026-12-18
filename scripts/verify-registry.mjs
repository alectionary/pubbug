import "./batch.mjs";
import "./studio-evidence.mjs";
import { checkLayout } from "./card-layout.mjs";
import assert from "node:assert/strict";
import { require } from "./load-engine.mjs";
const { validate, calculate } = require("../src/lib/proof.ts");
const { contributors, publicData } = require("../src/lib/community.ts");
const { runDeterministicAudit } = require("../src/lib/forensics/audit.ts");
const items = require("../data/cases.json");
assert.ok(items.length);
assert.equal(new Set(items.map((i) => i.id)).size, items.length);
for (const item of items) {
  assert.match(item.id, /^PB-\d+$/);
  assert.equal(new URL(item.source).protocol, "https:");
  assert.ok(validate(item).mismatch);
}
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
assert.equal(
  publicData([{ number: 1, handle: "test", draft: items[0] }]).queue[0].run
    .mismatch,
  true,
);
assert.throws(() =>
  publicData([
    { number: 1, handle: "test", draft: { proof: { code: "return true" } } },
  ]),
);
const credit = { id: "PB-001", handle: "Test", role: "report", issue: 1 };
assert.deepEqual(
  contributors([
    credit,
    { ...credit, handle: "test", role: "verify" },
    credit,
    { ...credit, handle: "other", role: "verify" },
  ]).map((u) => [u.handle,u.work.length]),
  [["other",1],["test",1]],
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
for (const field of ["reading.lead","record.title"]) {
  const card = "const reading=caseReading(c); <section style={{display:'flex'}}><b>{record.title}</b><span>{reading.lead}</span></section>";
  assert.throws(() => checkLayout(card.replace(field, field+".slice(0,40)")), /Render the complete/);
}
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
  globalThis.fetch = async () => Response.json({});
  for (const [doi, slug] of [
    ["10.1038/s41467-024-52161-4", "liu-2024-bivo4-esr-lsv-scaling"],
    ["10.1038/s41586-020-03045-2", "watson-2021-treg-lactic-acid-seahorse-duplication"],
  ]) {
    const caseReport = await runDeterministicAudit("https://doi.org/" + doi.toUpperCase());
    assert.equal(caseReport.totalFlags, 0);
    const matches = caseReport.existingFindings.filter((c) => c.doi.toLowerCase() === doi);
    assert.ok(matches.length, "Missing existing case for " + doi);
    const { findUnifiedCase } = require("../src/lib/ledger.ts");
    const expected = findUnifiedCase(slug);
    assert.ok(expected);
    assert.equal(matches.filter((c) => c.canonicalPath === expected.canonicalPath).length, 1);
    assert.equal(matches[0].status, expected.status);
  }
} finally {
  globalThis.fetch = realFetch;
}
assert.equal(
  publicData([
    { number: 2, handle: "other", finding: "PB-003", action: "Challenge" },
  ]).people[0].work[0].role,
  "correct",
);
for (const item of items) assert.ok(item.question.endsWith("?"));
assert.equal(run("sum4", [0, 0, 1, 0], "5").result, "1");
assert.equal(run("accuracyRange", [0.79, 0.79, 2], "0.82").mismatch, true);
assert.equal(run("accuracyRange", [0.79, 0.79, 2], "0.80").mismatch, false);
assert.equal(run("accuracyRange", [98, 97, 2], "97.50").mismatch, false);
assert.throws(() => run("accuracyRange", [0.79, 0.79, 2], "50"));
assert.throws(() => run("accuracyRange", [0.99, 1.0, 2], "1.005"));
assert.equal(run("accuracyRange", [0.99, 1.0, 2], "1.00").result, "0.985 to 1");
assert.equal(run("sum", [2, 2], "4", "<").mismatch, true);
assert.equal(run("sum", [2, 2], "4", "<=").mismatch, false);
assert.equal(run("grim", [100], "3.43").inconclusive, true);
assert.equal(run("frequency", [1000], "99.7").inconclusive, true);
assert.equal(
  validate({ ...items[0], doi: "https://doi.org/10.1055/a-2870-7457 " })
    .mismatch,
  true,
);
const roundedStat = await runDeterministicAudit("F(1, 58) = 12.0, p < .001");
assert.equal(roundedStat.statChecks.length, 0);
assert.equal(run("f1Bound", [0.41, 0.87, 2], "0.65").mismatch, true);
assert.equal(run("f1Bound", [0.41, 0.87, 2], "0.56").mismatch, false);
assert.equal(run("f1Bound", [0.41, 0.87, 2], "0.20").mismatch, false);
assert.throws(() => run("f1Bound", [0.411, 0.87, 2], "0.65"));

const { reviewQueue, byDoi } = require("../src/lib/registry.ts");
assert.equal(byDoi("PMID:42344379")[0].id, "PB-003");
assert.equal(byDoi("PMC13289828")[0].id, "PB-003");
const first = reviewQueue([])[0];
const ordered = reviewQueue([{ finding: first.id }]);
assert.equal(ordered.at(-1).id, first.id);
assert.equal(ordered[0].publishedReviews, 0);

assert.equal(run("ciBound", [0.88, 1.53], "2.24").mismatch, true);
assert.equal(run("ciBound", [0.88, 1.53], "1.20").mismatch, false);
assert.equal(run("oddsRatio2x2", [2444, 1127, 4946, 1971], "1.43").mismatch, true);
assert.equal(run("oddsRatio2x2", [2444, 1127, 4946, 1971], "0.864").mismatch, false);
assert.equal(run("fisher2x2", [86, 128, 45, 62], "0.001").mismatch, true);
assert.equal(run("fisher2x2", [86, 128, 45, 62], "0.506").mismatch, false);
assert.equal(run("ppv", [84, 45, 32.2], "81.1").mismatch, true);
assert.equal(run("ppv", [84, 45, 32.2], "42.0").mismatch, false);
assert.equal(run("npv", [100, 97.7, 83.8], "51.2").mismatch, true);
assert.equal(run("npv", [100, 97.7, 83.8], "100.0").mismatch, false);
assert.equal(run("npv", [0.85, 0.82, 0.87], "0.847").mismatch, true);
assert.equal(run("npv", [0.85, 0.82, 0.87], "0.450").mismatch, false);
const ciAudit = await runDeterministicAudit("CVD row reported OR = 2.24 (95% CI: 0.88–1.53).");
assert.equal(ciAudit.numberChecks.length, 1);
assert.equal(ciAudit.numberChecks[0].proof.method, "ciBound");
assert.equal(
  publicData([
    {
      number: 9,
      handle: "peer",
      created: Date.now(),
      status: "published",
      comment: {
        doi: "10.1055/a-2870-7457",
        kind: "figure",
        location: "Figure 2",
        excerpt: "",
        body: "Panel B duplicates panel A after horizontal flip.",
        agent: "",
      },
    },
  ]).people[0].work[0].role,
  "comment",
);
const { dataset, comparison, replay } = require("../src/lib/dataset.ts");
const { items: registry } = require("../src/lib/registry.ts");
const exported = dataset(registry);
assert.equal(exported.items.length, items.length);
assert.deepEqual(Object.keys(exported.items[0]), ["id", "doi", "source", "corrected", "finding", "proof"]);
assert.deepEqual(replay(exported), registry.map(({ id, run: calc }) => ({ id, ...calc })));
assert.throws(() => replay({ ...exported, format: "other" }));
const sample = registry.find(i => i.id === "PB-003");
const alternative = { ...sample, proof: { ...sample.proof, inputs: [286] } };
const pair = replay(comparison(sample, alternative.proof));
assert.deepEqual(pair.map(r => r.mismatch), [true, false]);
assert.deepEqual(pair.map(r => r.scenario), ["registry", "hypothetical"]);
for (const { method, reference, cases } of require("./check-fixtures.json")) {
  assert.ok(reference.trim());
  assert.ok(cases.some(c => c.mismatch === false));
  assert.ok(cases.some(c => c.mismatch === true));
  assert.ok(cases.some(c => c.invalid));
  for (const { inputs, reported, operator, invalid, mismatch } of cases) {
    const evaluate = () => run(method, inputs, reported, operator);
    if (invalid) assert.throws(evaluate);
    else {
      const result = evaluate();
      assert.equal(result.inconclusive, false, reference);
      assert.equal(result.mismatch, mismatch, reference);
    }
  }
}
const {progress,feature}=require("../src/lib/challenge.ts");
const lead=require("../data/checks.json").find(c=>c.slug===feature);
const pairs=require("../data/figure1g.json");
assert.equal(pairs.length,501);
assert.ok(pairs.every(([c,d,e,f])=>Math.abs(d-f-255000)<0.000001 && Math.abs(c-e+0.05)<0.000001));
const { pinReview } = require("../src/lib/pin-review.ts");
const publication = (number, handle, outcome, days = 0) => {
  const comment = { doi: lead.doi, location: lead.location, outcome };
  const scope = pinReview(comment);
  assert.ok(scope);
  return { number, handle, status: "published", created: Date.now() - days * 86400000, comment: { ...comment, ...scope } };
};
const mixed=publicData([publication(1,"peer","Verify",8),publication(2,"peer","Challenge"),publication(3,"other","Verify"),publication(4,"third","Unsure"),publication(5,"fourth",undefined)]);
const summary=progress(mixed);
assert.equal(summary.completed,1);
assert.equal(summary.both,1);
assert.equal(summary.returningWeekly,1);
assert.equal(summary.repeat30d,1);
assert.deepEqual(mixed.people.find(p=>p.handle==="peer").work.map(w=>w.issue),[1,2]);
assert.ok(!("leaders" in summary) && !("goal" in summary) && !("points" in mixed.people[0]));
assert.equal(progress(publicData([publication(6,"peer","Unsure")])).completed,0);

const { analyzeSheets, buildDemoWorkbook, parseDelimited } = require("../src/lib/forensics/spreadsheet.ts");
const xpsReport = analyzeSheets(buildDemoWorkbook("xps"), "demo_xps.xlsx");
assert.equal(xpsReport.findings.length, 1);
assert.equal(xpsReport.findings[0].kind, "constant_offset");
assert.ok(Math.abs(xpsReport.findings[0].intercept + 68.52) < 1e-4);
const cvReport = analyzeSheets(buildDemoWorkbook("cv"), "demo_cv.xlsx");
assert.deepEqual(cvReport.findings.map(f => f.kind).toSorted(), ["affine_scaling", "exact_duplicate"]);
const jouleCsv = [
  "Current density (A cm-2),Cell Voltage (V),Power density (W cm-2)",
  "0.1,0.80,0.084",
  "0.2,0.75,0.1575",
  "0.3,0.70,0.2205",
  "0.4,0.65,0.273",
  "0.5,0.60,0.315",
  "0.6,0.55,0.3465",
  "0.7,0.50,0.3675",
  "0.8,0.45,0.378",
  "0.9,0.40,0.378",
  "1.0,0.35,0.3675",
  "1.1,0.30,0.3465",
  "1.2,0.25,0.315",
  "1.3,0.20,0.273",
  "1.4,0.15,0.2205",
  "1.5,0.10,0.1575",
].join("\n");
const jouleReport = analyzeSheets(parseDelimited(jouleCsv, "Fig2f"), "joule.csv");
assert.equal(jouleReport.findings.filter(f => f.kind === "joule_violation").length, 1);

const sup = require("../src/lib/forensics/supplement.ts");
assert.deepEqual(
  sup.generatePrngSequence("numpy_rand", 42, 5).map((x) => Number(x.toFixed(12))),
  [0.374540118847, 0.95071430641, 0.731993941811, 0.598658484197, 0.156018640442],
);
assert.deepEqual(
  sup.generatePrngSequence("numpy_randn", 42, 5).map((x) => Number(x.toFixed(12))),
  [0.496714153011, -0.138264301171, 0.647688538101, 1.523029856408, -0.234153374723],
);
assert.deepEqual(
  sup.generatePrngSequence("python_random", 42, 5).map((x) => Number(x.toFixed(12))),
  [0.639426798458, 0.025010755223, 0.275029318369, 0.223210738149, 0.736471214164],
);
const rescaledPrng = sup
  .generatePrngSequence("numpy_randn", 42, 15)
  .map((x) => Number((55.2 + 4.8 * x).toFixed(3)));
const prngCsv = [
  "Subject,VO2",
  ...rescaledPrng.map((v, i) => `S${i + 1},${v}`),
].join("\n");
const prngRep = sup.analyzeColumns(sup.parseDelimitedText(prngCsv, "Demo"), {
  fileName: "demo.csv",
  sheetCount: 1,
});
assert.equal(prngRep.prngHits.length, 1);
assert.equal(prngRep.prngHits[0].seed, 42);
assert.equal(prngRep.prngHits[0].family, "numpy_randn");
const figRep = sup.analyzeColumns(
  [
    { sheet: "Figure 1G", name: "La-Cu HS", values: pairs.map((r) => r[1]), rowIndices: pairs.map((_, i) => i + 2) },
    { sheet: "Figure 1G", name: "Cu HS", values: pairs.map((r) => r[3]), rowIndices: pairs.map((_, i) => i + 2) },
  ],
  { fileName: "figure1g.xlsx", sheetCount: 1 },
);
assert.equal(figRep.pairHits.length, 1);
assert.equal(figRep.pairHits[0].kind, "offset");

const {
  scanMlMetrics,
  scanAnovaEta,
  scanRegressionCi,
  scanCarlisleBaseline,
  scanContextGuardrails,
} = require("../src/lib/forensics/advanced.ts");
const {
  analyzeCsvText,
  createSampleSourceDataCsv,
} = require("../src/lib/forensics/xray-sheet.ts");
const {
  buildSampleSpectraCurves,
  compareSpectraCurves,
} = require("../src/lib/forensics/spectra.ts");
const {
  auditMlCodeFiles,
  SAMPLE_LEAKY_PYTHON,
} = require("../src/lib/forensics/code-audit.ts");
const {
  buildPubPeerDraft,
  buildEditorEmailDraft,
} = require("../src/lib/forensics/proof-bundle.ts");

assert.equal(
  scanMlMetrics("Sensitivity = 88.1%, Specificity = 91.0%, Accuracy = 95.4%.")
    .length,
  1,
);
assert.equal(
  scanMlMetrics("Precision = 0.41, Recall = 0.87, F1 = 0.65.").length,
  1,
);
assert.equal(
  scanAnovaEta("ANOVA F(1, 58) = 11.36, p < .001, partial eta-squared = 0.42.")
    .length,
  1,
);
assert.equal(
  scanRegressionCi("OR = 1.85 (95% CI 1.10 to 5.40)").length,
  1,
);
assert.equal(
  scanCarlisleBaseline(
    "Treatment n = 100 vs Control n = 100. 50.1 ± 10.0 vs 50.2 ± 10.0; 24.5 ± 4.0 vs 24.6 ± 4.0; 120.1 ± 12.0 vs 120.2 ± 12.0; 72.3 ± 8.0 vs 72.4 ± 8.0; 6.1 ± 1.2 vs 6.1 ± 1.2; 14.2 ± 2.1 vs 14.2 ± 2.1.",
  ).length,
  1,
);
assert.ok(
  scanContextGuardrails(
    "Same loading control was shared across panels; survey-weighted Bonferroni adjusted.",
  ).length >= 3,
);
const sheetCheck = analyzeCsvText(createSampleSourceDataCsv(), "sample.csv");
assert.ok(sheetCheck.anomalies.some((a) => a.kind === "random_formula"));
assert.ok(sheetCheck.anomalies.some((a) => a.kind === "tweaked_formula"));
assert.ok(sheetCheck.anomalies.some((a) => a.kind === "cloned_column"));
assert.ok(sheetCheck.anomalies.some((a) => a.kind === "shifted_column"));

const sampleCurves = buildSampleSpectraCurves();
const clonedCmp = compareSpectraCurves(sampleCurves[0], sampleCurves[1]);
const controlCmp = compareSpectraCurves(sampleCurves[0], sampleCurves[2]);
assert.equal(clonedCmp.verdict, "LIKELY_CLONED_NOISE");
assert.ok(clonedCmp.secondDiffR > 0.98);
assert.ok(controlCmp.secondDiffR < 0.35);

const codeCheck = auditMlCodeFiles(
  [{ name: "train.py", content: SAMPLE_LEAKY_PYTHON }],
  "sample",
);
assert.ok(codeCheck.findings.some((f) => f.rule === "presplit_oversampling"));
assert.ok(codeCheck.findings.some((f) => f.rule === "presplit_scaling"));
assert.ok(codeCheck.findings.some((f) => f.rule === "presplit_feature_selection"));
assert.ok(codeCheck.findings.some((f) => f.rule === "train_set_eval"));
assert.ok(codeCheck.findings.some((f) => f.rule === "test_leakage_early_stop"));

const draftText = buildPubPeerDraft({
  doi: "10.1038/example",
  lens: "Spectra / Vector",
  location: "Fig. 2a",
  summary: "High second-difference correlation.",
  observations: ["r2 = 0.999"],
  caveats: ["Check raw files."],
  contextChecks: [],
});
assert.match(draftText, /10\.1038\/example/);
assert.doesNotMatch(draftText, /\bfraud\b/i);
assert.doesNotMatch(
  buildEditorEmailDraft({
    doi: "10.1038/example",
    lens: "Math / Tables",
    location: "Table 1",
    summary: "Mismatch.",
    observations: ["A != B"],
    caveats: [],
    contextChecks: [],
  }),
  /\bfraud\b/i,
);
console.log("Forensic Lab detectors, spreadsheet X-ray, spectra aligner, code auditor, and proof bundle checks passed.");

const {
  runAntiFalsePositivePreflight,
  sanitizeNeutralTone,
} = require("../src/lib/forensics/anti-fp.ts");

const cleanTone = sanitizeNeutralTone(
  "Authors deliberately fabricated this fraud table.",
);
assert.doesNotMatch(cleanTone.cleaned, /\b(fraud|fabricated|deliberately)\b/i);
assert.ok(cleanTone.flaggedTerms.length >= 3);

const blockedMath = await runAntiFalsePositivePreflight(
  {
    lens: "Math / Tables",
    location: "Table 1",
    summary: "Mean check.",
    proof: {
      method: "grim",
      inputs: [12],
      reported: "3.42",
      operator: "=",
      claim: "arithmetic_mismatch",
    },
    competingExplanationsTested: ["Checked integer rounding"],
  },
  null,
  { skipNetwork: true },
);
assert.equal(blockedMath.status, "BLOCK_LIKELY_FP");
assert.ok(blockedMath.blockers.some((b) => b.id === "math-replay"));

const blockedSpectra = await runAntiFalsePositivePreflight(
  {
    lens: "Spectra / Vector",
    location: "Fig. 2a",
    summary: "Curves look alike.",
    secondDiffR: 0.25,
    competingExplanationsTested: ["Compared baseline"],
  },
  null,
  { skipNetwork: true },
);
assert.equal(blockedSpectra.status, "BLOCK_LIKELY_FP");
assert.ok(blockedSpectra.blockers.some((b) => b.id === "spectra-noise"));

const blockedShared = await runAntiFalsePositivePreflight(
  {
    lens: "Image / Blot",
    location: "Fig. 3b",
    summary: "Loading control panels match.",
    paperText: "The same loading control was used across panels 3a and 3b.",
    competingExplanationsTested: ["Checked contrast"],
  },
  null,
  { skipNetwork: true },
);
assert.equal(blockedShared.status, "BLOCK_LIKELY_FP");
assert.ok(blockedShared.blockers.some((b) => b.id === "context-guardrails"));

const passedMath = await runAntiFalsePositivePreflight(
  {
    lens: "Math / Tables",
    location: "Table 2",
    summary: "Reported 99.7% of 52 patients cannot come from a whole integer count.",
    proof: {
      method: "frequency",
      inputs: [52],
      reported: "99.7",
      operator: "=",
      claim: "arithmetic_mismatch",
    },
    competingExplanationsTested: ["Checked unweighted whole counts and rounding"],
  },
  null,
  { skipNetwork: true },
);
assert.equal(passedMath.status, "PASS");
assert.equal(passedMath.readinessScore, 100);
assert.ok(
  passedMath.passed.some(
    (c) => c.id === "math-replay" && /discrepancy independently reproduced/i.test(c.label),
  ),
);

const {
  PreflightInputError,
  validatePreflightProof,
} = require("../src/lib/forensics/anti-fp.ts");
const offsetProof = {
  method: "difference",
  inputs: [930.14, 584.14],
  reported: "346",
  operator: "=",
};
const duplicationFinding = {
  lens: "Spectra / Vector",
  location: "Supplementary Fig. 21, panel 1",
  summary: "Intensity column matches another paper's Fig. 1e in 601 of 601 rows.",
  competingExplanationsTested: ["Checked energy-scale conversion and units"],
};
for (const proof of [offsetProof, { ...offsetProof, claim: "arithmetic_mismatch" }]) {
  const input = { ...duplicationFinding, proof };
  assert.match(validatePreflightProof(input), /arithmetic/i);
  await assert.rejects(
    () => runAntiFalsePositivePreflight(input, null, { skipNetwork: true }),
    (e) =>
      e instanceof PreflightInputError &&
      !/false positive/i.test(e.message) &&
      /secondDiffR/.test(e.message),
  );
}
for (const lens of ["Image / Blot", "Spreadsheet / Source Data"]) {
  assert.match(
    validatePreflightProof({
      lens,
      proof: { ...offsetProof, claim: "arithmetic_mismatch" },
    }),
    /cannot be attached/,
  );
}
await assert.rejects(
  () =>
    runAntiFalsePositivePreflight(
      { ...duplicationFinding, lens: "Math / Tables", proof: offsetProof },
      null,
      { skipNetwork: true },
    ),
  PreflightInputError,
);
assert.equal(validatePreflightProof({ lens: "Spectra / Vector" }), null);
const spectraDuplication = await runAntiFalsePositivePreflight(
  { ...duplicationFinding, secondDiffR: 1 },
  null,
  { skipNetwork: true },
);
assert.equal(spectraDuplication.status, "PASS");
assert.equal(spectraDuplication.readinessScore, 100);
assert.ok(spectraDuplication.passed.some((c) => c.id === "spectra-noise"));
assert.ok(!spectraDuplication.blockers.some((b) => b.id === "math-replay"));

const benignSheetCsv = [
  "Sample,Raw,MeanConverted,ManualMean,SmoothX,SmoothY",
  "S01,10.1,=AVERAGE(B2:B11)*100,=SUM(B2:B11)/10,1,2.0",
  "S02,12.4,=AVERAGE(B2:B11)/1000,11.2,2,4.0",
  "S03,9.8,11.0,11.2,3,6.0",
  "S04,11.2,11.0,11.2,4,8.0",
  "S05,13.5,11.0,11.2,5,10.0",
  "S06,10.9,11.0,11.2,6,12.0",
  "S07,11.8,11.0,11.2,7,14.0",
  "S08,12.1,11.0,11.2,8,16.0",
  "S09,9.6,11.0,11.2,9,18.0",
  "S10,10.6,11.0,11.2,10,20.0",
].join("\n");
const benignSheet = analyzeCsvText(benignSheetCsv, "benign.csv");
assert.equal(
  benignSheet.anomalies.filter((a) => a.kind === "tweaked_formula").length,
  0,
);

const smoothCurvesCsv = [
  "Temp,CurveA,CurveB",
  ...Array.from({ length: 15 }, (_, i) => {
    const x = i + 1;
    const a = Math.exp(x * 0.12);
    const b = 2.5 * a + 3.0;
    return `${x},${a.toFixed(6)},${b.toFixed(6)}`;
  }),
].join("\n");
const smoothSheet = analyzeCsvText(smoothCurvesCsv, "smooth.csv");
assert.equal(
  smoothSheet.anomalies.filter((a) => a.kind === "shifted_column").length,
  0,
);

const cleanHelperPython = `from sklearn.preprocessing import StandardScaler
from sklearn.model_selection import train_test_split

def preprocess(X_tr):
    scaler = StandardScaler()
    return scaler.fit_transform(X_tr)

def main(X, y):
    X_train, X_test, y_train, y_test = train_test_split(X, y, test_size=0.2)
    X_train = preprocess(X_train)
`;
assert.equal(
  auditMlCodeFiles([{ name: "clean.py", content: cleanHelperPython }], "clean")
    .findings.length,
  0,
);

const multiSplitPython = `from imblearn.over_sampling import SMOTE
from sklearn.model_selection import train_test_split

X_tr1, X_te1, y_tr1, y_te1 = train_test_split(X1, y1, test_size=0.2)

smote = SMOTE(random_state=42)
X_res2, y_res2 = smote.fit_resample(X2, y2)
X_tr2, X_te2, y_tr2, y_te2 = train_test_split(X_res2, y_res2, test_size=0.2)
`;
assert.ok(
  auditMlCodeFiles([{ name: "multi.py", content: multiSplitPython }], "multi")
    .findings.some((f) => f.rule === "presplit_oversampling"),
);

const pctF1 = scanMlMetrics("Precision = 88.1%, Recall = 89.2%, F1 = 95.0%.");
assert.equal(pctF1.length, 1);
assert.equal(pctF1[0].proof.inputs[2], 3);

const nonBaselineLong =
  "Methods and efficacy results. ".repeat(200) +
  "Treatment n = 100 vs Control n = 100. 80.1 ± 10.0 vs 50.2 ± 10.0; 94.5 ± 4.0 vs 24.6 ± 4.0; 180.1 ± 12.0 vs 120.2 ± 12.0; 92.3 ± 8.0 vs 42.4 ± 8.0; 16.1 ± 1.2 vs 6.1 ± 1.2; 24.2 ± 2.1 vs 14.2 ± 2.1.";
assert.equal(scanCarlisleBaseline(nonBaselineLong).length, 0);

const { parseDriveUrl, extractDriveFolderEntries } = require("../src/lib/forensics/google-drive.ts");
assert.equal(
  parseDriveUrl("https://drive.google.com/drive/mobile/folders/1AbCdEfGhIjKlMnOpQrStUvWxYz").kind,
  "folder",
);
assert.equal(
  extractDriveFolderEntries(
    '<div id="entry-1AbCdEfGhIjKlMnOpQrStUv"><div class="flip-entry-title">Source_Data_Fig2.xlsx</div></div>',
  ).length,
  1,
);

console.log("Anti-false-positive preflight gate and regression checks passed.");
