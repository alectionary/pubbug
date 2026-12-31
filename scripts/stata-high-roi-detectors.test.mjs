import assert from "node:assert/strict";
import test from "node:test";
import { require as tsReq } from "./load-engine.mjs";

const { auditStataCodeFile } = tsReq("../src/lib/forensics/stata-code-audit.ts");
const { auditMlCodeFiles } = tsReq("../src/lib/forensics/code-audit.ts");
const { scanScriptPreflightPure } = tsReq(
  "../src/lib/dissertation-workspace/preflight-core.ts",
);

test("stata_unstable_sort_order_dep: catches unstable sort/bysort/gsort paired with _n or row subscripts and suppresses order-invariant/stable/seeded sorts", () => {
  const tpScript = [
    "use panel.dta, clear",
    "sort id",
    "gen dup = _n",
    "qui: bys firm_id (year): keep if _n == 1",
    "cap: gsort -beta",
    "gen rank = _n",
    "noi: bysor group: gen prev_y = y[_n-1]",
    "so region",
    "gen first_val = y[1]",
    "by county, sort: gen next_val = y[_n+1]",
  ].join("\n");

  const tpHits = auditStataCodeFile({ name: "unstable.do", content: tpScript }).filter(
    (f) => f.rule === "stata_unstable_sort_order_dep",
  );
  assert.deepEqual(
    tpHits.map((f) => f.line),
    [2, 4, 5, 7, 8, 10],
  );
  assert.ok(tpHits.every((f) => f.severity === "HIGH"));

  const cleanScript = [
    "use panel.dta, clear",
    "bys foreign: gen count = _N",
    "sort id",
    "merge 1:1 id using other.dta",
    "gen after_merge = _n",
    "sort id, stable",
    "gen stable_rank = _n",
    "bysort id (year), stable: keep if _n == 1",
    "sort group",
    'di "label with _n and [1]"',
    "summarize price",
    "summarize weight",
    "gen far_away = _n",
    "set sortseed 20261230",
    "sort category",
    "gen seeded_rank = _n",
    "bys category: keep if _n == 1",
  ].join("\n");

  const fpHits = auditStataCodeFile({ name: "clean_sort.do", content: cleanScript }).filter(
    (f) => f.rule === "stata_unstable_sort_order_dep",
  );
  assert.equal(fpHits.length, 0);
});

test("stata_unseeded_stochastic: catches unseeded RNG/resampling once per file and suppresses prior set seed, set sortseed, inline seed(), and helper programs", () => {
  const unseededMulti = [
    "clear",
    "set obs 100",
    "gen u = runiform()",
    "gen z = rnormal()",
    "bootstrap, reps(100): reg z u",
  ].join("\n");
  const multiHits = auditStataCodeFile({
    name: "unseeded.do",
    content: unseededMulti,
  }).filter((f) => f.rule === "stata_unseeded_stochastic");
  assert.equal(multiHits.length, 1, "Must emit at most one finding per file");
  assert.equal(multiHits[0].line, 3);
  assert.equal(multiHits[0].severity, "MEDIUM");

  const lateSeed = [
    "clear",
    "set obs 50",
    "gen u = uniform()",
    "set seed 12345",
    "gen z = rnormal()",
  ].join("\n");
  const lateHits = auditStataCodeFile({ name: "late_seed.do", content: lateSeed }).filter(
    (f) => f.rule === "stata_unseeded_stochastic",
  );
  assert.equal(lateHits.length, 1);
  assert.equal(lateHits[0].line, 3);

  for (const [label, cmd] of [
    ["bootstrap", "bootstrap, reps(50): reg y x"],
    ["bstrap", "bstrap myprog, reps(50)"],
    ["bsample", "bsample 50"],
    ["sample", "sample 10"],
    ["drawnorm", "drawnorm x y, n(100)"],
    ["splitsample", "splitsample, generate(sp) split(0.8 0.2)"],
    ["permute", "permute treat r(diff), reps(200): mytest"],
    ["simulate", "simulate b=_b[x], reps(200): mysim"],
  ]) {
    const hits = auditStataCodeFile({
      name: `${label}.do`,
      content: `qui: ${cmd}\n`,
    }).filter((f) => f.rule === "stata_unseeded_stochastic");
    assert.equal(hits.length, 1, `Expected unseeded finding for ${label}`);
  }

  const seededClean = [
    "program define mysim, rclass",
    "  gen e = rnormal()",
    "end",
    "simulate idx=r(idx), reps(500) seed(1234): mysim",
    "bootstrap, reps(200) seed(42): reg y x",
    "splitsample, generate(sp) split(0.8 0.2) rseed(99)",
    "keep if sample == 1",
    'di "Documentation mentions runiform() and sample"',
    "set seed 98765",
    "gen u = runiform()",
    "drawnorm a b, n(50)",
  ].join("\n");
  assert.equal(
    auditStataCodeFile({ name: "seeded.do", content: seededClean }).filter(
      (f) => f.rule === "stata_unseeded_stochastic",
    ).length,
    0,
  );

  const sortSeeded = ["set sortseed 42", "gen u = runiform()"].join("\n");
  assert.equal(
    auditStataCodeFile({ name: "sortseed.do", content: sortSeeded }).filter(
      (f) => f.rule === "stata_unseeded_stochastic",
    ).length,
    0,
  );
});

test("stata_duplicates_drop_force: catches duplicates drop <varlist>, force and ignores duplicates drop without force or without varlist", () => {
  const tpScript = [
    "use merged.dta, clear",
    "duplicates drop firm_id, force",
    "cap duplicates drop make , force",
    "qui: duplicates drop covars sample*, force",
    "duplicates drop person_id year if active == 1, force",
  ].join("\n");
  const hits = auditStataCodeFile({ name: "dups.do", content: tpScript }).filter(
    (f) => f.rule === "stata_duplicates_drop_force",
  );
  assert.deepEqual(
    hits.map((f) => f.line),
    [2, 3, 4, 5],
  );
  assert.ok(hits.every((f) => f.severity === "HIGH"));

  const cleanScript = [
    "use merged.dta, clear",
    "duplicates drop",
    "duplicates drop if year == 2020",
    "duplicates drop, force",
  ].join("\n");
  assert.equal(
    auditStataCodeFile({ name: "clean_dups.do", content: cleanScript }).filter(
      (f) => f.rule === "stata_duplicates_drop_force",
    ).length,
    0,
  );
});

test("stata_destring_force: catches destring abbreviations with force and ignores non-force or option-argument matches", () => {
  const tpScript = [
    "destring income, replace force",
    "destr x y, gen(xn yn) force",
    "qui: destri, replace force",
    'cap destrin price, ignore("$") force replace',
  ].join("\n");
  const hits = auditStataCodeFile({ name: "destring.do", content: tpScript }).filter(
    (f) => f.rule === "stata_destring_force",
  );
  assert.deepEqual(
    hits.map((f) => f.line),
    [1, 2, 3, 4],
  );
  assert.ok(hits.every((f) => f.severity === "HIGH"));

  const cleanScript = [
    "destring income, replace",
    "destr x, gen(force_num)",
    'destring code, ignore("force") replace',
  ].join("\n");
  assert.equal(
    auditStataCodeFile({ name: "clean_destring.do", content: cleanScript }).filter(
      (f) => f.rule === "stata_destring_force",
    ).length,
    0,
  );
});

test("stata_default_float_id: catches large-integer ID constructions in default float and enforces strict anti-FP guards", () => {
  const tpScript = [
    "gen fips_id = state*1000000 + county*1000 + tract",
    "g id = year*1e6 + seq",
    "ge hhid = 100000 * region + hh",
    "generate census_tract = state * 10^6 + tract_num",
    "gen firm_id = real(firm_str)",
    "qui: gen gvkey = real(gvkey_str)",
    "bys group, stable: gen personid = group * 1000000 + _n",
  ].join("\n");
  const hits = auditStataCodeFile({ name: "float_ids.do", content: tpScript }).filter(
    (f) => f.rule === "stata_default_float_id",
  );
  assert.deepEqual(
    hits.map((f) => f.line),
    [1, 2, 3, 4, 5, 6, 7],
  );
  assert.ok(hits.every((f) => f.severity === "MEDIUM"));

  const cleanScript = [
    "gen id = _n",
    "gen id = (_n - mod(_n, 2)) / 2",
    "gen spec_id = .",
    "gen id = year*100 + month",
    "gen id = _n if population > 100000 & !missing(population)",
    "gen double fips_id = state*1000000 + county*1000 + tract",
    "gen long firm_id = real(firm_str)",
    "gen byte id = real(flag_str)",
    "gen int hh_id = real(small_str)",
    "gen str12 fips_id = string(x)",
    "gen revenue = price * 1000000",
    "gen protein = real(prot_str)",
    "gen contract = real(contract_str)",
    "set type double",
    "gen fips_code = state*1000000 + county*1000 + tract",
    "gen cusip = real(cusip_str)",
  ].join("\n");
  assert.equal(
    auditStataCodeFile({ name: "clean_ids.do", content: cleanScript }).filter(
      (f) => f.rule === "stata_default_float_id",
    ).length,
    0,
  );
});

test("auditMlCodeFiles dispatches all 5 new Stata high-ROI rules end-to-end", () => {
  const combined = [
    "use data.dta, clear",
    "bys firm_id (year): keep if _n == 1",
    "gen u = runiform()",
    "duplicates drop firm_id, force",
    "destring amount, replace force",
    "gen fips_id = state*1000000 + county*1000 + tract",
  ].join("\n");
  const report = auditMlCodeFiles([{ name: "pipeline.do", content: combined }], "test");
  const rules = new Set(report.findings.map((f) => f.rule));
  assert.ok(rules.has("stata_unstable_sort_order_dep"));
  assert.ok(rules.has("stata_unseeded_stochastic"));
  assert.ok(rules.has("stata_duplicates_drop_force"));
  assert.ok(rules.has("stata_destring_force"));
  assert.ok(rules.has("stata_default_float_id"));
});

test("preflight-core stata_unstable_sort catches sort/bysort/gsort with colon prefixes when order-dependent and suppresses order-invariant/stable/sortseeded sorts", () => {
  const badDo = [
    "version 18.0",
    "sort id",
    "gen dup = _n",
    "qui: bys firm_id (year): keep if _n == 1",
    "cap: gsort -beta",
    "gen rank = _n",
  ].join("\n");
  const badHits = scanScriptPreflightPure("scripts/run.do", badDo).filter(
    (f) => f.rule === "stata_unstable_sort",
  );
  assert.deepEqual(
    badHits.map((f) => f.line),
    [2, 4, 5],
  );

  const cleanDo = [
    "version 18.0",
    "bys foreign: gen count = _N",
    "sort id",
    "merge 1:1 id using other.dta",
    "sort id, stable",
    "gen ok_rank = _n",
    "set sortseed 12345",
    "sort grp",
    "gen seeded = _n",
  ].join("\n");
  const cleanHits = scanScriptPreflightPure("scripts/clean.do", cleanDo).filter(
    (f) => f.rule === "stata_unstable_sort",
  );
  assert.equal(cleanHits.length, 0);
});
