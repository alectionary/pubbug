import assert from "node:assert/strict";
import test from "node:test";
import { require as tsReq } from "./load-engine.mjs";

const { auditStataCodeFile } = tsReq("../src/lib/forensics/stata-code-audit.ts");
const { auditMlCodeFiles } = tsReq("../src/lib/forensics/code-audit.ts");

test("Anti-FP guard 1: stata_missing_gt_trap suppresses conjoined/adjacent finite upper bounds and self-propagating arithmetic replace", () => {
  const cleanDo = [
    "use clinical.dta, clear",
    "gen x_week = -4 if x >= -28 & x <= -22",
    "keep if time_end >= -13 & time_end < 34",
    "keep if ageatprimary >= 18",
    "keep if ageatprimary <= 100",
    "replace q28weight = q28weight / 100 if q28weight > 99999",
    "replace q28weight = q28weight / 10 if q28weight > 9999",
  ].join("\n");

  const cleanHits = auditStataCodeFile({ name: "clean_gt.do", content: cleanDo }).filter(
    (f) => f.rule === "stata_missing_gt_trap",
  );
  assert.equal(cleanHits.length, 0);

  const tpDo = [
    "use clinical.dta, clear",
    "gen los_bin = 1 if los_CHE > 3",
    "replace los_bin = 0 if los_bin == .",
    "keep if bridge_duration_num > 450",
    "replace flag = 1 if score >= 50",
  ].join("\n");

  const tpHits = auditStataCodeFile({ name: "tp_gt.do", content: tpDo }).filter(
    (f) => f.rule === "stata_missing_gt_trap",
  );
  assert.deepEqual(
    tpHits.map((f) => f.line),
    [2, 4, 5],
  );
});

test("Anti-FP guard 2: stata_hardcoded_row_replace suppresses post-set-obs table appends while still catching raw dataset overrides", () => {
  const benignAppend = [
    "use survey.dta, clear",
    "collapse (mean) treat_correct, by(study case type)",
    "set obs 10",
    'replace study = "Bihar" in 9',
    'replace study = "Bihar" in 10',
    'replace type = "Vignette" in 9',
  ].join("\n");

  const benignHits = auditStataCodeFile({
    name: "figures.do",
    content: benignAppend,
  }).filter((f) => f.rule === "stata_hardcoded_row_replace");
  assert.equal(benignHits.length, 0);

  const tpOverride = [
    "use survey.dta, clear",
    "replace outcome = 99 in 14",
  ].join("\n");

  const tpHits = auditStataCodeFile({
    name: "tamper.do",
    content: tpOverride,
  }).filter((f) => f.rule === "stata_hardcoded_row_replace");
  assert.equal(tpHits.length, 1);
  assert.equal(tpHits[0]?.line, 2);
});

test("stata_cond_bool_missing_gt: catches unguarded cond(v > k, ...) and bare boolean gen=(v > k) while suppressing bounded/if-guarded forms", () => {
  const script = [
    "use workers.dta, clear",
    "g higher_educ = cond(educ > 40, 1, 0)",
    "g unemp_prob = cond(time_end >= 0 & job_spell == 0, 1, 0)",
    "gen byte high_bmi = (bmi > 30)",
    "g secondary = cond(educ > 20 & educ <= 40, 1, 0)",
    "g safe_cond = cond(educ > 40 & !missing(educ), 1, 0)",
    "gen double best12 = max(cond(deadlift1 > 0, deadlift1, .), cond(deadlift2 > 0, deadlift2, .))",
    "gen double adj = cond(deadlift3 > 0 & abs(deadlift3 - best3) < 0.005, total - best3, total)",
    "gen byte weekly = (sexfreq >= 4) if sf_asked",
    "gen byte post = (year >= 2018)",
  ].join("\n");

  const hits = auditStataCodeFile({ name: "cond_gt.do", content: script }).filter(
    (f) => f.rule === "stata_cond_bool_missing_gt",
  );
  assert.deepEqual(
    hits.map((f) => f.line),
    [2, 3, 4],
  );
});

test("stata_contradictory_if: catches mutually exclusive == / != and impossible numeric bounds with 0 FPs on valid conjunctions", () => {
  const script = [
    "use birth.dta, clear",
    "replace q31alac = . if (q25babies == 1 | q25babies == .) & q30aapg == . & q30aapg != . & q45astatus == .",
    "keep if age > 50 & age < 30",
    "replace q31blac = . if q30bapg == . & q31blac != .",
    "keep if age >= 18 & age <= 65",
    "keep if x == 1 | x != 1",
  ].join("\n");

  const hits = auditStataCodeFile({ name: "contra.do", content: script }).filter(
    (f) => f.rule === "stata_contradictory_if",
  );
  assert.deepEqual(
    hits.map((f) => f.line),
    [2, 3],
  );
});

test("stata_local_scope_in_program: catches top-level local referenced inside program define and suppresses locally/syntax-bound locals", () => {
  const script = [
    'local treated_ids "1 2 3 6 9"',
    "program define make_did_vars",
    "    syntax, POLICYYEAR(integer)",
    "    gen byte treat = 0",
    "    foreach i of local treated_ids {",
    "        replace treat = 1 if id == `i'",
    "    }",
    "end",
    "program define safe_prog",
    "    syntax, TREATED_IDS(numlist)",
    "    foreach i of local treated_ids {",
    "        replace treat = 1 if id == `i'",
    "    }",
    "end",
  ].join("\n");

  const hits = auditStataCodeFile({ name: "scope.do", content: script }).filter(
    (f) => f.rule === "stata_local_scope_in_program",
  );
  assert.equal(hits.length, 1);
  assert.equal(hits[0]?.line, 5);
  assert.equal(hits[0]?.severity, "CRITICAL");
});

test("stata_inlist_string_limit: catches string inlist() with >=11 total args and ignores <=10 args or numeric inlist()", () => {
  const script = [
    'replace Area = 2 if inlist(prov, "a","b","c","d","e","f","g","h","i","j")',
    'replace Area = 1 if inlist(prov, "a","b","c","d","e","f","g","h","i")',
    "replace flag = 1 if inlist(code, 1,2,3,4,5,6,7,8,9,10,11,12)",
  ].join("\n");

  const hits = auditStataCodeFile({ name: "inlist.do", content: script }).filter(
    (f) => f.rule === "stata_inlist_string_limit",
  );
  assert.equal(hits.length, 1);
  assert.equal(hits[0]?.line, 1);
});

test("stata_negative_macro_varname: catches negative forvalues macro in varname and literal hyphenated varnames", () => {
  const script = [
    "local lead_min = -4",
    "local lag_max = 3",
    "forvalues k = `lead_min'/`lag_max' {",
    "    gen evt_`k' = (rel == `k')",
    "}",
    "drop evt_-1",
    "forvalues m = 1/5 {",
    "    gen ok_`m' = (rel == `m')",
    "}",
  ].join("\n");

  const hits = auditStataCodeFile({ name: "negvar.do", content: script }).filter(
    (f) => f.rule === "stata_negative_macro_varname",
  );
  assert.deepEqual(
    hits.map((f) => f.line),
    [4, 6],
  );
});

test("stata_summarize_multivar_r_return: catches r(mean) after multi-variable summarize and suppresses single-var summarize", () => {
  const script = [
    "summarize res_share hhi total_twh, detail",
    'display "Mean RES share: " %5.1f (r(mean)*100) "%"',
    "summarize res_share",
    'display "Actual RES share: " %5.1f (r(mean)*100) "%"',
  ].join("\n");

  const hits = auditStataCodeFile({ name: "sumr.do", content: script }).filter(
    (f) => f.rule === "stata_summarize_multivar_r_return",
  );
  assert.equal(hits.length, 1);
  assert.equal(hits[0]?.line, 2);
});

test("stata_bare_if_truthy_after_merge: catches bare keep/drop if var after unrestricted merge and suppresses keep(3) or known non-missing flags", () => {
  const script = [
    "use calls.dta, clear",
    "merge m:1 date using holidays.dta",
    "gen pre_period = (_m == 1)",
    "drop _m",
    "preserve",
    "keep if vacation_create_time",
    "restore",
    "drop if pre_period",
    "use calls.dta, clear",
    "merge m:1 date using holidays.dta, keep(3) nogen",
    "keep if vacation_create_time",
  ].join("\n");

  const hits = auditStataCodeFile({ name: "merge_bare.do", content: script }).filter(
    (f) => f.rule === "stata_bare_if_truthy_after_merge",
  );
  assert.equal(hits.length, 1);
  assert.equal(hits[0]?.line, 6);
});

test("stata_sequential_scaling_shadow: catches ascending division thresholds and allows descending order", () => {
  const script = [
    "replace q31lac = q31lac/10 if q31lac > 50",
    "replace q31lac = q31lac/100 if q31lac > 100",
    "replace q28weight = q28weight/100 if q28weight > 99999",
    "replace q28weight = q28weight/10 if q28weight > 9999",
  ].join("\n");

  const hits = auditStataCodeFile({ name: "scale.do", content: script }).filter(
    (f) => f.rule === "stata_sequential_scaling_shadow",
  );
  assert.equal(hits.length, 1);
  assert.equal(hits[0]?.line, 1);
});

test("stata_missing_gt_trap guards: egen rowtotal (non-missing) and arithmetic-derived missing replacement", () => {
  const script = [
    "egen count_total = rowtotal(a1 a2 a3)",
    "replace a1 = . if count_total > 5",
    "egen miss_total = rowtotal(a1 a2 a3), missing",
    "replace a2 = 1 if miss_total > 5",
    "gen flag_diff = n_check - n_kids",
    "replace flag_diff = . if n_kids > 7",
    "replace other_flag = 1 if n_kids > 7",
  ].join("\n");

  const hits = auditStataCodeFile({ name: "psych_guards.do", content: script }).filter(
    (f) => f.rule === "stata_missing_gt_trap",
  );
  assert.deepEqual(
    hits.map((h) => h.line),
    [4, 7],
  );
});

test("stata_unstable_sort_order_dep guards: unique keys from collapse by() and bysort gen _n", () => {
  const script = [
    "collapse (sum) n, by(item)",
    "sort item",
    "gen mid = item + 0.5 * (item[_n+1] - item)",
    "use panel.dta, clear",
    "bysort grp: gen seq = _n",
    "sort grp seq",
    "replace x = x[_n-1] if seq > 1",
    "sort grp",
    "gen bad_seq = _n",
  ].join("\n");

  const hits = auditStataCodeFile({ name: "unique_keys.do", content: script }).filter(
    (f) => f.rule === "stata_unstable_sort_order_dep",
  );
  assert.deepEqual(
    hits.map((h) => h.line),
    [5, 8],
  );
});

test("stata_unstable_sort_order_dep guards: xtset/tsset/isid/reshape/merge 1:1/bysort keep-first unique provenance", () => {
  const script = [
    "use panel.dta, clear",
    "xtset pidp wave",
    "bysort pidp (wave): gen prev_care = care[_n-1]",
    "use wide.dta, clear",
    "reshape long inc_, i(hhid) j(year)",
    "bysort hhid (year): gen d_inc = inc_ - inc_[_n-1]",
    "use events.dta, clear",
    "isid patid eventdate",
    "bysort patid (eventdate): gen gap = eventdate - eventdate[_n-1]",
    "use multi.dta, clear",
    "bysort patid (eventdate): keep if _n == _N",
    "bysort patid: gen tag = _n",
    "use panel2.dta, clear",
    "xtset pidp",
    "bysort pidp (wave): gen bad_prev = care[_n-1]",
  ].join("\n");

  const hits = auditStataCodeFile({ name: "panel_unique.do", content: script }).filter(
    (f) => f.rule === "stata_unstable_sort_order_dep",
  );
  assert.deepEqual(
    hits.map((h) => h.line),
    [11, 15],
  );
});

test("stata_hardcoded_row_replace guard: set obs N immediate tail-row append vs interior row override", () => {
  const script = [
    "use icd10.dta, clear",
    "set obs 17935",
    'replace code = "U50.9" in 17935',
    'replace description = "Pending" in 17935',
    "use survey.dta, clear",
    "set obs 50",
    "replace outcome = 99 in 17",
  ].join("\n");

  const hits = auditStataCodeFile({ name: "tail_append.do", content: script }).filter(
    (f) => f.rule === "stata_hardcoded_row_replace",
  );
  assert.deepEqual(
    hits.map((h) => h.line),
    [7],
  );
});

test("stata_missing_gt_trap guard: keep if x < . / drop if missing(x) provenance and merge invalidation", () => {
  const script = [
    "use cohort.dta, clear",
    "keep if height < .",
    "replace tall = 1 if height > 180",
    "drop if missing(weight)",
    "replace heavy = 1 if weight > 100",
    "merge 1:1 id using extra.dta",
    "replace heavy2 = 1 if weight > 100",
  ].join("\n");

  const hits = auditStataCodeFile({ name: "nonmiss_prov.do", content: script }).filter(
    (f) => f.rule === "stata_missing_gt_trap",
  );
  assert.deepEqual(
    hits.map((h) => h.line),
    [7],
  );
});

test("stata_missing_gt_trap guards: egen total/sum, missing-propagating math RHS, and egen xtile", () => {
  const script = [
    "use panel.dta, clear",
    "bysort year: egen long n_lf = total(panel == 1)",
    "keep if n_lf >= 220",
    "gen lnincome = log(income + 1) if income > 0",
    "gen evalue_lb = .",
    "replace evalue_lb = fe_rr + sqrt(fe_rr * (fe_rr - 1)) if fe_rr >= 1",
    "egen cflisenq = xtile(cflisen) if cflisen >= 0, n(4) by(yr)",
    "gen flagged = 0",
    "replace flagged = fe_rr + 1 if fe_rr >= 1",
    "replace hhinckat_1 = 5 if hhincome >= 3000",
  ].join("\n");

  const hits = auditStataCodeFile({ name: "math_egen_guards.do", content: script }).filter(
    (f) => f.rule === "stata_missing_gt_trap",
  );
  assert.deepEqual(
    hits.map((h) => h.line),
    [9, 10],
  );
});

test("stata_missing_gt_trap guard: propagates non-missing through _n/numeric-local arithmetic chains", () => {
  const script = [
    "use macro.dta, clear",
    "local pretrends = 0",
    "gen t = _n - `pretrends'",
    "gen h = t - 1",
    "drop if h > 10",
    "gen d_post = event_ride > 99 if ride >= 99",
  ].join("\n");

  const hits = auditStataCodeFile({ name: "lp_horizon.do", content: script }).filter(
    (f) => f.rule === "stata_missing_gt_trap",
  );
  assert.deepEqual(
    hits.map((h) => h.line),
    [6],
  );
});

test("stata_unstable_sort_order_dep guard: expand after unique key produces identical copies", () => {
  const script = [
    "use countries.dta, clear",
    "isid country_code",
    "expand 39",
    "bysort country_code: gen year = 1988 + _n",
    "bysort country_code: gen bad = _n",
  ].join("\n");

  const hits = auditStataCodeFile({ name: "expand_unique.do", content: script }).filter(
    (f) => f.rule === "stata_unstable_sort_order_dep",
  );
  assert.deepEqual(
    hits.map((h) => h.line),
    [5],
  );
});

test("stata_if_cmd_on_var: catches programming if on dataset variable and skips scalars", () => {
  const script = [
    "gen no_kids_postt = 0",
    "scalar thresh = 1",
    "if no_kids_postt > 0 {",
    "  replace avg_age = avg_age + 1",
    "}",
    "if thresh > 0 {",
    "  display 1",
    "}",
  ].join("\n");

  const hits = auditStataCodeFile({ name: "prog_if.do", content: script }).filter(
    (f) => f.rule === "stata_if_cmd_on_var",
  );
  assert.equal(hits.length, 1);
  assert.equal(hits[0]?.line, 3);
});

test("stata_misplaced_div_paren: catches ((a + b/2)) and allows ((a + b)/2)", () => {
  const script = [
    "gen autonomy_Schw = ((AFFAUT + INTELLAU/2)) - EMBEDD",
    "gen autonomy_ok = ((AFFAUT + INTELLAU)/2) - EMBEDD",
    "gen idv_Inglehart = (self_expression + secular_rational)/2",
  ].join("\n");

  const hits = auditStataCodeFile({ name: "div_paren.do", content: script }).filter(
    (f) => f.rule === "stata_misplaced_div_paren",
  );
  assert.equal(hits.length, 1);
  assert.equal(hits[0]?.line, 1);
});

test("Loop 7 guards: replace-missing fill marks var non-missing; preserve/count/restore suppresses duplicates drop force", () => {
  const script = [
    "replace pre_branches = 0 if missing(pre_branches)",
    "gen byte has_branch = pre_branches > 0",
    "gen hi_branch = 1 if pre_branches > 5",
    "preserve",
    "quietly duplicates drop id, force",
    "local n_ids = _N",
    "restore",
    "duplicates drop id, force",
    "regress y x",
  ].join("\n");

  const hits = auditStataCodeFile({ name: "loop7_guards.do", content: script });
  assert.equal(
    hits.filter((f) => f.rule === "stata_cond_bool_missing_gt" || f.rule === "stata_missing_gt_trap")
      .length,
    0,
  );
  const dupHits = hits.filter((f) => f.rule === "stata_duplicates_drop_force");
  assert.deepEqual(
    dupHits.map((f) => f.line),
    [8],
  );
});

test("stata_spaced_relational_op: catches `> =` and `< =` while ignoring `>=`, `<=`, and strings", () => {
  const script = [
    "gen eligible = (age > = 18)",
    "replace flag = 1 if income < = 500",
    "gen ok1 = (age >= 18)",
    "replace ok2 = 1 if income <= 500",
    'label var eligible "age > = 18"',
  ].join("\n");

  const hits = auditStataCodeFile({ name: "spaced_op.do", content: script }).filter(
    (f) => f.rule === "stata_spaced_relational_op",
  );
  assert.deepEqual(
    hits.map((f) => f.line),
    [1, 2],
  );
});

test("Precision guard: preserve/restore stack preserves unique keys and non-missing proofs across blocks", () => {
  const script = [
    "use panel.dta, clear",
    "isid firm year",
    "keep if !missing(sales)",
    "preserve",
    "collapse (mean) sales, by(firm)",
    "restore",
    "bysort firm year: gen prev = sales[_n-1]",
    "gen hi_sales = cond(sales > 100, 1, 0)",
    "gen hi_sales2 = 1 if sales > 100",
  ].join("\n");

  const hits = auditStataCodeFile({ name: "preserve_stack.do", content: script });
  assert.equal(
    hits.filter(
      (f) =>
        f.rule === "stata_unstable_sort_order_dep" ||
        f.rule === "stata_cond_bool_missing_gt" ||
        f.rule === "stata_missing_gt_trap",
    ).length,
    0,
  );
});

test("Precision guard: order-invariant sort-key idioms suppress unstable sort while non-key tie-breaks still flag", () => {
  const safeScript = [
    "bysort firm (year): gen first_yr = year[1]",
    "bysort firm (year): gen last_yr = year[_N]",
    "bysort firm (score): replace score = score[_n-1] if missing(score)",
    "sort grp",
    "gen grp_id = sum(grp != grp[_n-1])",
    "bysort firm: gen tag = (_n == 1)",
    "count if tag == 1",
  ].join("\n");

  const safeHits = auditStataCodeFile({ name: "sort_safe.do", content: safeScript }).filter(
    (f) => f.rule === "stata_unstable_sort_order_dep",
  );
  assert.equal(safeHits.length, 0);

  const unsafeScript = [
    "bysort firm (year): gen first_sales = sales[1]",
    "bysort firm: gen picked = sales if _n == 1",
  ].join("\n");
  const unsafeHits = auditStataCodeFile({ name: "sort_unsafe.do", content: unsafeScript }).filter(
    (f) => f.rule === "stata_unstable_sort_order_dep",
  );
  assert.deepEqual(
    unsafeHits.map((f) => f.line),
    [1, 2],
  );
});

test("Precision guard: group-constant egen/gegen columns suppress duplicates drop force and keep if _n==1 when only keys+constants survive", () => {
  const safeScript = [
    "egen mean_y = mean(y), by(firm)",
    "gegen tot_x = total(x), by(firm)",
    "keep firm mean_y tot_x",
    "duplicates drop firm, force",
    "bysort firm: keep if _n == 1",
  ].join("\n");

  const safeHits = auditStataCodeFile({ name: "group_const_safe.do", content: safeScript }).filter(
    (f) =>
      f.rule === "stata_duplicates_drop_force" || f.rule === "stata_unstable_sort_order_dep",
  );
  assert.equal(safeHits.length, 0);

  const unsafeScript = [
    "egen mean_y = mean(y), by(firm)",
    "keep firm mean_y raw_cost",
    "duplicates drop firm, force",
  ].join("\n");
  const unsafeHits = auditStataCodeFile({ name: "group_const_unsafe.do", content: unsafeScript }).filter(
    (f) => f.rule === "stata_duplicates_drop_force",
  );
  assert.equal(unsafeHits.length, 1);
});

test("Precision guard: expanded non-missingness tracking (keep <= finite, assert, gegen, inlist zero-fill, sum())", () => {
  const script = [
    "keep if age <= 65",
    "assert !missing(score)",
    "gegen n_obs = count(x), by(id)",
    "replace rev = 0 if inlist(rev, .)",
    "gen cum_n = sum(x)",
    "gen a = cond(age > 30, 1, 0)",
    "gen b = 1 if score > 50",
    "gen c = cond(n_obs > 5, 1, 0)",
    "gen d = rev > 0",
    "gen e = cum_n > 10",
  ].join("\n");

  const hits = auditStataCodeFile({ name: "nonmiss_expanded.do", content: script }).filter(
    (f) => f.rule === "stata_missing_gt_trap" || f.rule === "stata_cond_bool_missing_gt",
  );
  assert.equal(hits.length, 0);
});

test("Precision guard: svmat synthetic tables and event-study omitted base period suppress hardcoded_row_replace", () => {
  const script = [
    "svmat M, names(col)",
    "replace col1 = 99 in 3",
    "use raw.dta, clear",
    "gen coef = .",
    "replace coef = _b[t1] in 1",
    "replace coef = 0 in 2",
    "replace income = 500 in 4",
  ].join("\n");

  const hits = auditStataCodeFile({ name: "synthetic_event.do", content: script }).filter(
    (f) => f.rule === "stata_hardcoded_row_replace",
  );
  assert.deepEqual(
    hits.map((f) => f.line),
    [7],
  );
});

test("stata_svy_if_instead_of_subpop: catches complex svy: ... if without subpop() and allows subpop()", () => {
  const script = [
    "svyset psu [pw=wt], strata(stratum)",
    "svy: logistic y x if subgrp == 1",
    "svy, subpop(subgrp): logistic y x",
    "svy: mean y if !missing(x)",
    "svyset, clear",
    "svy: logistic y x if subgrp == 1",
  ].join("\n");

  const hits = auditStataCodeFile({ name: "svy_subpop.do", content: script }).filter(
    (f) => f.rule === "stata_svy_if_instead_of_subpop",
  );
  assert.deepEqual(
    hits.map((f) => f.line),
    [2],
  );
});

test("stata_manual_interaction_before_margins: catches gen prod = a*b before margins and allows factor ## syntax", () => {
  const buggy = [
    "gen inter = gdp * conflict",
    "mlogit y gdp conflict inter x, cluster(ccode)",
    "eststo m1",
    "margins, dydx(*) predict(outcome(1)) post",
    "estimates restore m1",
    "margins, dydx(*) predict(outcome(2)) post",
  ].join("\n");
  const buggyHits = auditStataCodeFile({ name: "manual_int.do", content: buggy }).filter(
    (f) => f.rule === "stata_manual_interaction_before_margins",
  );
  assert.deepEqual(
    buggyHits.map((f) => f.line),
    [4],
  );

  const clean = [
    "gen inter = gdp * conflict",
    "mlogit y c.gdp##c.conflict x, cluster(ccode)",
    "margins, dydx(*) predict(outcome(1))",
  ].join("\n");
  const cleanHits = auditStataCodeFile({ name: "factor_int.do", content: clean }).filter(
    (f) => f.rule === "stata_manual_interaction_before_margins",
  );
  assert.equal(cleanHits.length, 0);
});

test("stata_mi_disjoint_add and stata_mi_unpooled_est: catches disjoint univariate add() and bare estimation on stacked MI data", () => {
  const buggy = [
    "mi set mlong",
    "mi register imputed x1 x2",
    "mi impute regress x1 y z, add(15)",
    "mi impute logit x2 y z, add(15)",
    "mi estimate: logit y x1 x2 z",
    "logit y x1 x2 z",
    "logit y x1 x2 z if _mi_m == 0",
  ].join("\n");
  const hits = auditStataCodeFile({ name: "mi_bugs.do", content: buggy });
  assert.deepEqual(
    hits.filter((f) => f.rule === "stata_mi_disjoint_add").map((f) => f.line),
    [4],
  );
  assert.deepEqual(
    hits.filter((f) => f.rule === "stata_mi_unpooled_est").map((f) => f.line),
    [6],
  );

  const clean = [
    "mi set mlong",
    "mi register imputed x1 x2",
    "mi impute chained (regress) x1 (logit) x2 = y z, add(20)",
    "mi estimate: logit y x1 x2 z",
  ].join("\n");
  const cleanHits = auditStataCodeFile({ name: "mi_clean.do", content: clean });
  assert.equal(
    cleanHits.filter(
      (f) => f.rule === "stata_mi_disjoint_add" || f.rule === "stata_mi_unpooled_est",
    ).length,
    0,
  );
});

test("Anti-FP guards & var-to-var >: multi-arg !missing(a,b), next-line missing reset, LaTeX table strings, and gen high = (x > x_median)", () => {
  const script = [
    "keep if a > 0 & b > 0 & !missing(a, b)",
    "replace stunt = 0 if haz >= -2",
    "replace stunt = . if haz == .",
    'replace _var4 = "\\\\ \\multicolumn{4}{c}{Panel A}" in 19',
    "gen high = (water_gap > water_gap_median)",
    "gen safe_high = (water_gap > water_gap_median)",
    "replace safe_high = . if missing(water_gap)",
  ].join("\n");

  const hits = auditStataCodeFile({ name: "pivot1_guards.do", content: script });
  assert.equal(hits.filter((f) => f.rule === "stata_missing_gt_trap").length, 0);
  assert.equal(hits.filter((f) => f.rule === "stata_hardcoded_row_replace").length, 0);
  assert.deepEqual(
    hits.filter((f) => f.rule === "stata_cond_bool_missing_gt").map((f) => f.line),
    [5],
  );
});

test("Pivot-2 rules & anti-FP guards: missing RHS <, recode (else=0), undefined local in est, unbinned event study, collapse (count), and macro upper bound", () => {
  // 1. stata_missing_lt_rhs_var
  const ltScript = [
    "use children.dta, clear",
    'merge m:1 sex height_cm using "who_cutoffs.dta"',
    "gen byte wasting = 0",
    "replace wasting = 1 if weightkg < zscorew_c",
    "replace wasting = 1 if weightkg < zscorew_i & !missing(zscorew_i)",
    "replace ub_adj = ub_fsize if ub_fsize < ub_adj",
  ].join("\n");
  assert.deepEqual(
    auditStataCodeFile({ name: "lt_rhs.do", content: ltScript })
      .filter((f) => f.rule === "stata_missing_lt_rhs_var")
      .map((f) => f.line),
    [4],
  );

  // 2. stata_recode_else_missing_to_zero
  const recodeScript = [
    "use survey.dta, clear",
    "recode gender (1=1) (else=0)",
    'recode q1 (. = 1 "Missing") (else = 0 "Non-missing"), gen(mis_q1)',
    "recode q2 (missing=.) (1=1) (else=0), gen(q2_bin)",
    "recode q3 (1=1) (nonmissing=0), gen(q3_bin)",
  ].join("\n");
  assert.deepEqual(
    auditStataCodeFile({ name: "recode_else.do", content: recodeScript })
      .filter((f) => f.rule === "stata_recode_else_missing_to_zero")
      .map((f) => f.line),
    [2],
  );

  // 3. stata_undefined_local_in_est (including `prog def` and `unab` guards)
  const undefLocalScript = [
    "preserve",
    "local endyear 1700",
    "forvalues i = 0/2 {",
    "  xtivreg y`i' (x = z) `control1' if year <= `endyear', fe",
    "}",
    "unab sds : sd_*",
    "reg y x `sds'",
    "prog def myhelper",
    "  syntax varlist",
    "  reg `varlist'",
    "end",
  ].join("\n");
  assert.deepEqual(
    auditStataCodeFile({ name: "undef_local.do", content: undefLocalScript })
      .filter((f) => f.rule === "stata_undefined_local_in_est")
      .map((f) => f.line),
    [4],
  );

  // 4. stata_event_study_unbinned_endpoints
  const evBuggy = [
    "use panel.dta, clear",
    "forvalues k = 2/3 {",
    "  gen pre`k' = ev == -`k'",
    "}",
    "forvalues k = 0/3 {",
    "  gen post`k' = ev == `k'",
    "}",
    "reghdfe y pre* post*, absorb(id year) vce(cluster id)",
  ].join("\n");
  assert.equal(
    auditStataCodeFile({ name: "ev_unbinned.do", content: evBuggy }).filter(
      (f) => f.rule === "stata_event_study_unbinned_endpoints",
    ).length,
    1,
  );
  const evBinned = [
    "use panel.dta, clear",
    "gen pre4 = ev <= -4",
    "forvalues k = 2/3 {",
    "  gen pre`k' = ev == -`k'",
    "}",
    "reghdfe y pre*, absorb(id year)",
  ].join("\n");
  assert.equal(
    auditStataCodeFile({ name: "ev_binned.do", content: evBinned }).filter(
      (f) => f.rule === "stata_event_study_unbinned_endpoints",
    ).length,
    0,
  );

  // 5. Anti-FP guards: collapse (count) non-missing + macro upper bound `age >= 23 & age <= \`p50'`
  const antiFpScript = [
    "use firm.dta, clear",
    "collapse (count) ne=emp (mean) wage, by(firm)",
    "keep if ne >= 5",
    "use survey.dta, clear",
    "local p50 40",
    "gen byte young = 1 if age >= 23 & age <= `p50'",
  ].join("\n");
  assert.equal(
    auditStataCodeFile({ name: "pivot2_guards.do", content: antiFpScript }).filter(
      (f) => f.rule === "stata_missing_gt_trap",
    ).length,
    0,
  );
});

test("auditMlCodeFiles dispatches all 19 Stata econ/epi/svy/MI/panel rules end-to-end", () => {
  const mega = [
    "use panel.dta, clear",
    'local treated "1 2"',
    "program define mk",
    "  foreach i of local treated {",
    "  }",
    "end",
    "g hi = cond(educ > 40, 1, 0)",
    "replace x = . if a == . & a != .",
    'replace r = 2 if inlist(p,"1","2","3","4","5","6","7","8","9","10")',
    "drop evt_-1",
    "summarize a b",
    "di r(mean)",
    "merge m:1 id using other.dta",
    "replace wasting = 1 if weightkg < zscorew_c",
    "keep if holiday_flag",
    "recode gender (1=1) (else=0)",
    "replace lac = lac/10 if lac > 50",
    "replace lac = lac/100 if lac > 100",
    "gen n_post = 0",
    "if n_post > 0 {",
    "  replace x = 1",
    "}",
    "gen idx = ((a + b/2)) - c",
    "gen eligible = (age > = 18)",
    "svyset psu [pw=w], strata(st)",
    "svy: logit y x if sub == 1",
    "gen inter = gdp * conflict",
    "mlogit y gdp conflict inter",
    "margins, dydx(*)",
    "mi set mlong",
    "mi impute regress x1 y, add(10)",
    "mi impute logit x2 y, add(10)",
    "logit y x1 x2",
    "forvalues k = 0/3 {",
    "  gen post`k' = ev == `k'",
    "}",
    "reghdfe y post* `missing_ctrl', absorb(id year)",
  ].join("\n");

  const report = auditMlCodeFiles([{ name: "mega.do", content: mega }], "test-mega");
  const rules = new Set(report.findings.map((f) => f.rule));
  for (const expected of [
    "stata_local_scope_in_program",
    "stata_cond_bool_missing_gt",
    "stata_contradictory_if",
    "stata_inlist_string_limit",
    "stata_negative_macro_varname",
    "stata_summarize_multivar_r_return",
    "stata_bare_if_truthy_after_merge",
    "stata_sequential_scaling_shadow",
    "stata_if_cmd_on_var",
    "stata_misplaced_div_paren",
    "stata_spaced_relational_op",
    "stata_svy_if_instead_of_subpop",
    "stata_manual_interaction_before_margins",
    "stata_mi_disjoint_add",
    "stata_mi_unpooled_est",
    "stata_missing_lt_rhs_var",
    "stata_recode_else_missing_to_zero",
    "stata_undefined_local_in_est",
    "stata_event_study_unbinned_endpoints",
  ]) {
    assert.ok(rules.has(expected), `Missing expected rule ${expected}`);
  }
});
