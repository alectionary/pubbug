import assert from "node:assert/strict";
import test from "node:test";
import { require as tsReq } from "./load-engine.mjs";

const {
  auditStataCodeFile,
  preprocessStataLineAligned,
  preprocessStataStatements,
} = tsReq("../src/lib/forensics/stata-code-audit.ts");
const {
  auditReplicationScript,
  preprocessStataSource,
} = tsReq("../src/lib/forensics/replication-sensitivity.ts");

test("1. Nested block comments (/* /* ... */ */) preserve line numbers and suppress commented-out code", () => {
  const nestedDo = [
    "version 18",
    "/* outer comment",
    "   /* inner comment */",
    "   merge m:m id using still_commented.dta",
    '   use "/Users/alice/old.dta", clear',
    "   . reg y x",
    "   # not a real stata line",
    "*/",
    "/*/",
    "   merge m:m id using also_commented.dta",
    "*/",
    "merge m:m id using real.dta",
  ].join("\n");

  const stmts = preprocessStataStatements(nestedDo);
  assert.equal(stmts.length, 2);
  assert.equal(stmts[0]?.line, 1);
  assert.equal(stmts[1]?.line, 12);
  assert.equal(stmts[1]?.code, "merge m:m id using real.dta");

  const stataHits = auditStataCodeFile({ name: "nested.do", content: nestedDo });
  assert.equal(stataHits.length, 1);
  assert.equal(stataHits[0]?.rule, "stata_merge_mm");
  assert.equal(stataHits[0]?.line, 12);

  const reproDiags = auditReplicationScript({ path: "code/nested.do", content: nestedDo });
  assert.equal(reproDiags.length, 0);

  const aligned = preprocessStataLineAligned(nestedDo).split("\n");
  assert.equal(aligned.length, 12);
  assert.equal(aligned[11], "merge m:m id using real.dta");
});

test("2. Compound double quotes (`\"...\"') and plain double quotes shield //, /*, ;, and ,", () => {
  const quotedDo = [
    "version 18",
    `local msg \`"outer \`"inner // /* ; ,"' still string // /*"' // real comment /* not block`,
    'local url "https://example.org/data.dta" // strip this /* not block',
    `csdid y x, ivar(id) time(year) gvar(g) title(\`"Effect, "A, B" (2026)"') base_period(universal)`,
    "honestdid, pre(1/3) post(4/6)",
  ].join("\n");

  const stmts = preprocessStataStatements(quotedDo);
  assert.equal(stmts.length, 5);
  assert.ok(stmts[1]?.code.includes(`\`"inner // /* ; ,"'`));
  assert.ok(!stmts[1]?.code.includes("real comment"));
  assert.ok(stmts[2]?.code.includes('"https://example.org/data.dta"'));
  assert.ok(!stmts[2]?.code.includes("strip this"));

  assert.equal(auditStataCodeFile({ name: "quoted.do", content: quotedDo }).length, 0);
  assert.equal(auditReplicationScript({ path: "code/quoted.do", content: quotedDo }).length, 0);

  // Comma inside compound quotes must not mask an unguarded csdid missing base_period(universal)
  const badCsdid = [
    `csdid y x if label == \`"a, base_period(universal)"', ivar(id) time(year) gvar(g)`,
    "honestdid, pre(1/3) post(4/6)",
  ].join("\n");
  const badHits = auditStataCodeFile({ name: "bad_csdid.do", content: badCsdid });
  assert.equal(badHits.length, 1);
  assert.equal(badHits[0]?.rule, "stata_honestdid_csdid_base_period");
});

test("3. // comments containing /* do not open block comments, while unquoted /* on * lines do", () => {
  const slashSlashDo = [
    "// leading comment with /* inside",
    "gen x = 1 // trailing comment with /* inside",
    "gen y = 2 /// continuation with /* inside",
    "    + 3",
    "merge m:m id using real_after_slash.dta",
  ].join("\n");
  const slashHits = auditStataCodeFile({ name: "slash.do", content: slashSlashDo });
  assert.equal(slashHits.length, 1);
  assert.equal(slashHits[0]?.rule, "stata_merge_mm");
  assert.equal(slashHits[0]?.line, 5);

  const starBlockDo = [
    '* star comment with quoted "/*" does NOT open block',
    "merge m:m id using caught_after_quoted_star.dta",
    "* star comment with unquoted /* DOES open block",
    "merge m:m id using inside_star_block.dta",
    "*/",
    "merge m:m id using caught_after_star_block.dta",
  ].join("\n");
  const starHits = auditStataCodeFile({ name: "star_block.do", content: starBlockDo });
  assert.deepEqual(
    starHits.map((h) => h.line),
    [2, 6],
  );
});

test("4. Raw mata / python / input ... end blocks are skipped with exact line preservation", () => {
  const rawBlocksDo = [
    "version 18",
    "python:",
    "# Python comment must not trigger reproai_stata_hash_comment",
    'pattern = "/* unclosed block marker inside python"',
    "merge_mm = 1",
    "end",
    "qui mata:",
    "/* mata comment",
    "end_idx = 5",
    "end",
    "cap: input str10 label double val",
    '"row1" 10',
    '"row2" 20',
    "end",
    'mata: st_numscalar("ok", 1)',
    'python: print("single line python")',
    "mata clear",
    "merge m:m id using real_after_blocks.dta",
    'cd ""',
  ].join("\n");

  const aligned = preprocessStataSource(rawBlocksDo).split("\n");
  assert.equal(aligned.length, 19);
  assert.equal(aligned[2], "");
  assert.equal(aligned[7], "");
  assert.equal(aligned[11], "");
  assert.equal(aligned[17], "merge m:m id using real_after_blocks.dta");
  assert.equal(aligned[18], 'cd ""');

  const stataHits = auditStataCodeFile({ name: "blocks.do", content: rawBlocksDo });
  assert.equal(stataHits.length, 1);
  assert.equal(stataHits[0]?.rule, "stata_merge_mm");
  assert.equal(stataHits[0]?.line, 18);

  const reproDiags = auditReplicationScript({ path: "code/blocks.do", content: rawBlocksDo });
  assert.equal(reproDiags.length, 1);
  assert.equal(reproDiags[0]?.checkType, "reproai_stata_empty_cd");
  assert.equal(reproDiags[0]?.line, 19);
});

test("5. #delimit ; / #delimit cr (and #d..#delim abbreviations) join statements, respect quotes, and distinguish * vs //", () => {
  const delimDo = [
    "version 18",
    "#d ;",
    "* multi-line star comment",
    "  merge m:m id using commented_star.dta",
    "  . reg y x ;",
    'gen msg = "a ; b" // trailing ; in slash comment does not end statement',
    "  if income > 50000 ;",
    `gen msg2 = \`"x ; "y ; z""'`,
    "  if wage >= 20 ;",
    "mer m:m id",
    '  using "other.dta" ;',
    "rdrobust y x,",
    "  c(0)",
    "  bwselect(CCT) ;",
    "#delim cr",
    "gen after_cr = 1 if bonus > 100",
  ].join("\n");

  const stmts = preprocessStataStatements(delimDo);
  assert.equal(stmts.length, 6);
  assert.equal(stmts[1]?.line, 6);
  assert.match(stmts[1]?.code ?? "", /gen msg = "a ; b"\s+if income > 50000/);
  assert.equal(stmts[2]?.line, 8);
  assert.match(stmts[2]?.code ?? "", /if wage >= 20/);
  assert.equal(stmts[3]?.line, 10);
  assert.match(stmts[3]?.code ?? "", /mer m:m id\s+using "other\.dta"/);
  assert.equal(stmts[5]?.line, 16);

  const stataHits = auditStataCodeFile({ name: "delim.do", content: delimDo });
  const hitSummary = stataHits.map((h) => `${h.rule}@${h.line}`);
  assert.deepEqual(hitSummary, [
    "stata_missing_gt_trap@6",
    "stata_missing_gt_trap@8",
    "stata_merge_mm@10",
    "stata_missing_gt_trap@16",
  ]);

  const reproDiags = auditReplicationScript({ path: "code/delim.do", content: delimDo });
  assert.equal(reproDiags.length, 1);
  assert.equal(reproDiags[0]?.checkType, "reproai_stata_rdrobust_deprecated_bw");
  assert.equal(reproDiags[0]?.line, 12);
});

test("6. Prefix & abbreviation normalization catches colon prefixes, loop abbreviations, g/ge, and mer/merg", () => {
  const abbrDo = [
    "qui: cap: mer m:m id using a.dta",
    "quietl: merg m:m id using b.dta",
    "captu noisil g ln_rev = ln(rev + 1)",
    "noi: ppmlhdfe ln_rev treat",
    "quie: ge hi_wage = 1 if wage > 25",
    "qui forv s = 1/10 {",
    '  di "{txt}iteration `s\'"',
    "  cap: set seed `s'",
    "  nois: reg y treat",
    "}",
    "capt: forea v of varlist x1 x2 {",
    "  set seed 123",
    "  xtreg y `v', fe",
    "}",
  ].join("\n");

  const hits = auditStataCodeFile({ name: "abbr.do", content: abbrDo });
  const rulesAndLines = new Set(hits.map((h) => `${h.rule}@${h.line}`));
  assert.ok(rulesAndLines.has("stata_merge_mm@1"));
  assert.ok(rulesAndLines.has("stata_merge_mm@2"));
  assert.ok(rulesAndLines.has("stata_poisson_log_outcome@4"));
  assert.ok(rulesAndLines.has("stata_missing_gt_trap@5"));
  assert.ok(rulesAndLines.has("stata_seed_loop@8"));
  assert.ok(rulesAndLines.has("stata_seed_loop@12"));

  // #delimit ; loop with abbreviated forv still catches stata_seed_loop
  const delimLoopDo = [
    "#delimit ;",
    "qui forv s = 1/5 {",
    "  set seed `s';",
    "  reg y treat;",
    "}",
    "#delimit cr",
  ].join("\n");
  const delimLoopHits = auditStataCodeFile({ name: "delim_loop.do", content: delimLoopDo });
  assert.equal(delimLoopHits.length, 1);
  assert.equal(delimLoopHits[0]?.rule, "stata_seed_loop");
  assert.equal(delimLoopHits[0]?.line, 3);
});

test("7. stata_missing_gt_trap FP guards: inrange, missing()==0, guaranteed-non-missing tracking & invalidation, and idempotent missing assigns", () => {
  const guardedDo = [
    "use survey.dta, clear",
    "gen a = 1 if income > 50000 & inrange(income, 0, 1000000)",
    "gen b = 1 if income > 50000 & missing(income) == 0",
    "gen c = 1 if income > 50000 & mi(income) == 0",
    "gen d = 1 if income > 50000 & 0 == missing(income)",
    "duplicates tag firm_id year, gen(dup_tag)",
    "drop if dup_tag > 0",
    "bys mpg: /// sorting by mpg",
    "gen dup = cond(_N==1,0,_n)",
    "drop if dup > 1",
    "gen row_rank = _n",
    "keep if row_rank > 5",
    "gen grp_n = _N",
    "drop if grp_n > 100",
    "egen n_valid = count(score)",
    "keep if n_valid > 3",
    "egen n_nonmiss = rownonmiss(x1 x2 x3)",
    "drop if n_nonmiss > 2",
    "egen n_miss = rowmiss(x1 x2 x3)",
    "drop if n_miss > 0",
    "replace income = . if income > 1000000",
    "replace income = .a if income >= 999999",
    "gen clean_income = income",
    "replace clean_income = . if income > 1000000",
  ].join("\n");

  assert.equal(auditStataCodeFile({ name: "guarded.do", content: guardedDo }).length, 0);

  // TPs that MUST still fire
  const unguardedDo = [
    "use survey.dta, clear",
    "gen bad_inrange = 1 if income > 50000 & inrange(income, 0, .)",
    "bys mpg: gen dup = cond(_N == 1, 0, _n)",
    "replace dup = . if mpg == 20",
    "gen after_replace_dot = 1 if dup > 1",
    "duplicates tag firm_id, generate(dtag)",
    "mvdecode dtag, mv(0)",
    "gen after_mvdecode = 1 if dtag > 0",
    "egen cond_cnt = count(score) if group == 1",
    "drop if cond_cnt > 5",
    "gen cond_rank = _n if group == 1",
    "drop if cond_rank > 5",
    "gen other_var = 1",
    "replace other_var = . if income > 1000000",
    "gen copy_mod = income",
    "replace copy_mod = 0 if missing(copy_mod)",
    "replace copy_mod = . if income > 1000000",
  ].join("\n");

  const hits = auditStataCodeFile({ name: "unguarded.do", content: unguardedDo });
  assert.deepEqual(
    hits.map((h) => `${h.rule}@${h.line}`),
    [
      "stata_missing_gt_trap@2",
      "stata_missing_gt_trap@5",
      "stata_missing_gt_trap@8",
      "stata_missing_gt_trap@10",
      "stata_missing_gt_trap@12",
      "stata_missing_gt_trap@14",
      "stata_missing_gt_trap@17",
    ],
  );
});

test("8. stata_hardcoded_row_replace suppresses sequential synthetic-column construction while flagging isolated overrides", () => {
  const syntheticDo = [
    "clear",
    "set obs 4",
    "gen w = 0.4 in 1",
    "replace w = 0.3 in 2",
    "replace w = 0.2 in 3",
    "replace w = 0.1 in 4",
    "gen score = .",
    "gen str10 grp = \"\"",
    "replace score = 10 in 1",
    'replace grp = "A" in 1',
    "replace score = 20 in 2",
    'replace grp = "B" in 2',
    "replace score = 30 in 3",
    'replace grp = "C" in 3',
  ].join("\n");

  assert.equal(auditStataCodeFile({ name: "synthetic.do", content: syntheticDo }).length, 0);

  const tamperedDo = [
    "use survey.dta, clear",
    "replace outcome = 99 in 42",
    "replace score = 5 in 12/15",
    "gen outcome2 = 0",
    "replace outcome2 = 99 in 1",
    "clear",
    "set obs 50",
    "gen w = 0.5 in 1",
    "replace w = 0.9 in 5",
  ].join("\n");

  const hits = auditStataCodeFile({ name: "tampered.do", content: tamperedDo });
  assert.deepEqual(
    hits.map((h) => `${h.rule}@${h.line}`),
    [
      "stata_hardcoded_row_replace@2",
      "stata_hardcoded_row_replace@3",
      "stata_hardcoded_row_replace@5",
      "stata_hardcoded_row_replace@9",
    ],
  );
});

test("9. reproai_stata_console_prompt ignores dot-banner comments while flagging real Stata prompts", () => {
  const bannerDo = [
    "version 18",
    ".\t************************",
    ".   ---- section ----",
    ". 123",
  ].join("\n");
  assert.equal(auditReplicationScript({ path: "code/banner.do", content: bannerDo }).length, 0);

  const promptDo = [
    "version 18",
    ". reg y x",
    ".   _pctile income, nq(4)",
  ].join("\n");
  const diags = auditReplicationScript({ path: "code/prompt.do", content: promptDo });
  assert.deepEqual(
    diags.map((d) => `${d.checkType}@${d.line}`),
    ["reproai_stata_console_prompt@2", "reproai_stata_console_prompt@3"],
  );
});
