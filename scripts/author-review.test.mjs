import test from "node:test";
import assert from "node:assert/strict";
import { require } from "./load-engine.mjs";
const {
  edited,
  restore,
  referee,
  challenge,
  report,
} = require("@/lib/author-review");
const { example } = require("@/app/author-review/example");
const issue = example.issues[0];

test("independent readers stay separate until the challenge, and the editor cannot invent evidence", async () => {
  const calls = [];
  const { files, study, journal, focus } = example;
  const result = await referee(
    { files, study, journal, focus },
    [],
    async (prompt) => {
      calls.push(prompt);
      return calls.length < 9
        ? "PRIVATE-READING"
        : JSON.stringify({
            ...example,
            issues: [
              issue,
              { ...issue, evidence: [{ file: 0, quote: "not in the paper" }] },
            ],
          });
    },
    () => {},
    [],
  );
  assert.equal(calls.length, 10);
  const prefix = calls[0].split("\nDATA\n")[0] + "\nDATA\n" + JSON.stringify({ files }).slice(0, -1);
  assert.ok(calls.every((call) => call.startsWith(prefix)));
  assert.ok(calls.slice(0, 6).every((p) => !p.includes("PRIVATE-READING")));
  assert.ok(calls[6].includes("PRIVATE-READING"));
  assert.ok(calls[7].includes("PRIVATE-READING"));
  assert.ok(calls[8].includes("PRIVATE-READING"));
  assert.equal(result.issues.length, 1);
  assert.match(result.limitations, /omitted/);
  assert.equal(result.issues[0].state, "Open");
  await assert.rejects(
    referee(
      { files, study, journal, focus },
      [issue],
      async () => JSON.stringify(example),
      () => {},
      [],
    ),
    /incomplete/,
  );
});

test("reassessment requires matching evidence", async () => {
  const reply = {
    decision: "Withdraw",
    answer: "See the attendance record.",
    file: 1,
    quote: issue.evidence[2].quote,
  };
  await assert.rejects(
    challenge(example, issue, "See supplement", async () =>
      JSON.stringify({ ...reply, file: 0 }),
    ),
    /outside/,
  );
  const r = await challenge(example, issue, "See supplement", async () =>
    JSON.stringify(reply),
  );
  assert.match(r.answer, /Attendance log/);
});

test("private archive validates original text and exports nonoverlapping accepted changes", () => {
  const accepted = { ...issue, owner: "Alex", accepted: issue.edit };
  const v = { ...example, issues: [accepted] };
  const raw = JSON.stringify({ format: "pubbug.author.v1", history: [v] });
  const saved = restore(raw)[0];
  assert.ok(edited(saved).includes(issue.edit));
  assert.ok(!edited(saved).includes(issue.evidence[0].quote));
  assert.ok(edited(example).includes(issue.evidence[0].quote));
  assert.match(report(saved, []), /Alex/);
  assert.throws(
    () => edited({ ...v, issues: [accepted, accepted] }),
    /overlap/,
  );
  assert.throws(
    () => restore(raw.replace("Tutoring increased", "Tutoring changed")),
    /match/,
  );
});
test("a resolution needs a passage in this version, including on restore", async () => {
  const comparisons = ["Resolved", "Partly addressed", "Resolved"].map(
    (status, index) => ({
      index,
      status,
      reason: "changed",
      evidence:
        index === 0
          ? issue.evidence[0]
          : index === 1
            ? { file: 0, quote: "not in the paper" }
            : undefined,
    }),
  );
  const v = { ...example, comparisons };
  const result = await referee(
    example,
    [issue, issue, issue],
    async () => JSON.stringify(v),
    () => {},
    [],
  );
  for (const record of [
    result,
    restore(JSON.stringify({ format: "pubbug.author.v1", history: [v] }))[0],
  ]) {
    assert.deepEqual(
      record.comparisons.map((c) => c.status),
      ["Resolved", "Cannot tell", "Cannot tell"],
    );
  }
});
test("uncertain replies can request missing materials without a quote", async () => {
  const answer = "Please supply the original analysis plan.";
  const reply = await challenge(example, issue, "See protocol", async () =>
    JSON.stringify({ answer, decision: "Uncertain" }),
  );
  assert.equal(reply.answer, answer);
  await assert.rejects(
    challenge(example, issue, "See protocol", async () =>
      JSON.stringify({ answer, decision: "Uphold" }),
    ),
    /outside/,
  );
});
test("a detailed report survives six or more matching passages and a malformed neighbor", async () => {
  const evidence = example.files[0].text
    .split("\n")
    .filter((t) => t.length >= 5)
    .map((quote) => ({ file: 0, quote }));
  assert.ok(evidence.length > 5);
  const issues = Array.from({ length: 16 }, (_, n) => ({
    ...issue,
    title: "Check " + n,
    evidence,
  }));
  const r = await referee(
    example,
    [],
    async () =>
      JSON.stringify({ ...example, issues: [...issues, { evidence: [] }] }),
    () => {},
    [],
  );
  assert.equal(r.issues.length, 16);
  assert.ok(r.letter.includes("Check 0"));
  assert.ok(r.letter.includes(issue.action));
  assert.match(r.limitations, /omitted/);
  const saved = restore(
    JSON.stringify({
      format: "pubbug.author.v1",
      history: [{ ...example, ...r }],
    }),
  );
  assert.deepEqual(saved[0].issues[0].evidence, evidence);
});
const { replay } = require("@/lib/author-arithmetic");
const { parseRows, summarize } = require("@/lib/author-summary");
const { assessment } = require("@/lib/author-review");
test("numeric checks require unique passages and whole inputs and are replayed on restore", () => {
  const text = "Cases 51 among 168 respondents.";
  const files = [{ name: "Trial", text, coverage: "Text" }];
  const c = {
    method: "percent",
    label: "Cases",
    values: [51, 168],
    sources: [{ file: 0, quote: text }],
    assumption: "Independent",
  };
  assert.match(replay(files, c).result, /30.3571%/);
  assert.match(replay(files, c).result, /Wilson/);
  for (const other of [
    { values: [1, 168] },
    { values: [51, 0] },
    { values: [51, 51] },
    { sources: [{ file: 2, quote: text }] },
    { values: [51, 16], sources: [{ file: 0, quote: "Cases 51 among 16" }] },
  ]) {
    assert.equal(replay(files, { ...c, ...other }), undefined);
  }
  assert.equal(replay([{ text: text + text }], c), undefined);
  const archive = JSON.stringify({
    format: "pubbug.author.v1",
    history: [{ ...example, files, issues: [], calculations: [c] }],
  });
  assert.equal(restore(archive)[0].calculations[0].method, "percent");
  assert.throws(
    () => restore(archive.replace("51,168", "52,168")),
    /calculation/,
  );
});
const run = (method, values) => {
  const text = "Reported inputs " + values.join(" | ");
  return replay([{ text }], {
    label: "Paper",
    method,
    values,
    assumption: "Independent",
    sources: [{ file: 0, quote: text }],
  })?.result;
};
test("locally replayed contrasts preserve direction and distinguish measures", () => {
  assert.match(
    run("anova", [1, 1, 3, 3, 1, 3]),
    /F\(1, 4\) = 6 · p = 0.070484/,
  );
  assert.match(run("chiSquare", [0, 1]), /p = 1/);
  assert.match(run("t", [0, 10]), /p = 1/);
  assert.match(run("f", [6, 1, 4]), /p = 0.070484/);
  assert.match(
    run("risk", [20, 100, 10, 100]),
    /10 percentage points · risk ratio 2 · odds ratio 2.25/,
  );
  assert.match(run("means", [3, 2, 4, 1, 2, 4]), /1.41421/);
  assert.match(run("sample", [1000, 3.84, 0.5, 0.05]), /round up to 278/);
  assert.match(run("ratio", [10, 4]), /2.5/);
  assert.match(run("sum", [5, 4, 2]), /= 11/);
  assert.match(run("correlation", [-0.4, 32]), /Fisher/);
  assert.match(run("change", [50, 25]), /− 50.*-50%/);
  assert.match(run("difference", [-2, 5]), /= -7/);
  assert.equal(run("ratio", [1, 0]), undefined);
  assert.equal(run("risk", [101, 100, 25, 90]), undefined);
});
test("local summaries separate strict and inclusive cutoffs without copying row identifiers", () => {
  const rows = parseRows(
    'person,group,score\r\n"PRIVATE,ROW",A,4\nB,A,5\nC,A,6\nD,A,NA\nE,B,8',
    ",",
  );
  const result = summarize(rows, 2, "5", 1);
  assert.match(result, /Above 5 · 1\/3/);
  assert.match(result, /At least 5 · 2\/3/);
  assert.match(result, /1 excluded/);
  assert.doesNotMatch(result, /PRIVATE/);
  assert.throws(() => parseRows("a,b\n1,2,3", ","));
  assert.throws(() => parseRows('a,b\n1,"2', ","));
  assert.equal(summarize(rows, 2, "", 1), "");
});
test("a reassessment supersedes the earlier letter and keeps private edits out of challenge prompts", async () => {
  const original = "A claim to withdraw.";
  const i = {
    ...issue,
    draftReply: "private rough reply",
    draftEdit: "private unapproved change",
  };
  const answer = "Only the cutoff is disputed.";
  const reply = await challenge(
    example,
    i,
    "check again",
    async (prompt) => {
      assert.ok(prompt.includes(original));
      assert.doesNotMatch(prompt, /private rough|private unapproved/);
      return JSON.stringify({ decision: "Qualify", answer, ...i.evidence[0] });
    },
    original,
  );
  const v = {
    ...example,
    issues: [{ ...i, replies: [reply] }],
    letter: original,
  };
  assert.doesNotMatch(report(v, []), /A claim to withdraw/);
  assert.ok(report(v, []).includes(answer));
  assert.equal(assessment(v).updates[0].decision, "Qualify");
  assert.equal(
    assessment({
      ...v,
      issues: [
        {
          ...i,
          state: "Withdrawn by reviewer",
          replies: [{ ...reply, decision: "Withdraw" }],
        },
      ],
    }).current.length,
    0,
  );
});
const replayGroupSize = (phrase) => {
  const text = "A 23 ± 2, B 21 ± 3. " + phrase;
  return replay([{ text }], {
    method: "means",
    label: "A versus B",
    assumption: "Independent groups",
    values: [23, 2, 16, 21, 3, 16],
    sources: [{ file: 0, quote: text }],
  });
};
test("repeat a size only when the quoted text explicitly assigns it to each group", () => {
  assert.ok(replayGroupSize("n = 16 per cell"));
  assert.ok(replayGroupSize("n=16 in each group"));
  assert.equal(replayGroupSize("n = 16 total"), undefined);
  assert.equal(replayGroupSize("n = 16 per year"), undefined);
});
test("distinguish a post-test interaction from a change in that interaction", () => {
  const text =
    "At start 46.29 43.55 44.29 49.94. Later 65.13 55.58 70.11 71.83.";
  const spec = {
    method: "contrast",
    label: "A vs B across strata 1 and 2",
    assumption: "Stable strata",
    values: [46.29, 43.55, 44.29, 49.94, 65.13, 55.58, 70.11, 71.83],
    sources: [{ file: 0, quote: text }],
  };
  const result = replay([{ text }], spec);
  assert.match(
    result.result,
    /8\.39.*11\.27.*Change in contrast = 2\.88.*Descriptive only/,
  );
  assert.equal(
    replay([{ text }], { ...spec, values: [...spec.values.slice(0, 7), 2.88] }),
    undefined,
  );
});
test("reconstruct cross-tabs, reject empty margins, and keep crude odds separate", () => {
  assert.match(
    run("table", [30, 10, 20, 20]),
    /50\/80 events.*5\.33333.*0\.0209213.*crude odds ratio A vs B = 3/,
  );
  assert.match(run("table", [2, 0, 1, 6]), /Sparse cells/);
  assert.equal(run("table", [1, 0, 2, 0]), undefined);
  assert.equal(run("table", [1, 2, 3]), undefined);
  assert.match(run("logit", [0, 0.2]), /Odds ratio = 1 .*two-sided p = 1/);
  assert.match(run("interval", [-2, -5, 1]), /includes the null 0/);
  assert.match(run("logInterval", [2, 1.25, 3.2]), /excludes the null 1/);
  assert.match(run("interval", [3, 2, 12]), /Asymmetric/);
  assert.equal(run("logInterval", [0.1, 0, 1]), undefined);
});
test("separate repeated measurements from independent strata", () => {
  assert.match(
    run("paired", [6, 2, 8, 3, 100]),
    /Second minus first = 2 .*0\.1 to 0\.5.*rank test cannot/,
  );
  assert.match(
    run("combined", [10, 1, 3, 12, 1, 3]),
    /Combined n = 6 .*mean = 11 .*SD = 1\.41421/,
  );
  assert.equal(run("paired", [1, 2, 3, 4, 0]), undefined);
  assert.equal(run("combined", [1, 2, 3, 4, 1, -1]), undefined);
});
test("diagnostic denominators are conditional and predictive values use reconstructed cells", () => {
  assert.match(
    run("diagnostic", [100, 20, 90, 75]),
    /TP 18, FN 2, TN 60, FP 20 .*sensitivity 90% .*specificity 75% .*PPV 47\.3684% .*NPV 96\.7742%/,
  );
  assert.equal(run("diagnostic", [20, 25, 90, 75]), undefined);
  assert.match(run("diagnostic", [100, 20, 0, 100]), /PPV undefined/);
  assert.match(run("proportionSize", [1000000, 50, 5, 95]), /→ 384 complete/);
  assert.equal(run("proportionSize", [1000, 50, 5, 90]), undefined);
});
const checkWordCount = (text, method, values) =>
  replay([{ text }], {
    method,
    label: "Summary",
    assumption: "Complete sample",
    values,
    sources: [{ file: 0, quote: text }],
  });
test("quoted words must be complete counts and cannot be reused or silently converted into scores", () => {
  assert.match(
    checkWordCount(
      "Twenty-four students answered out of 70.",
      "percent",
      [24, 70],
    ).result,
    /34\.2857%/,
  );
  for (const text of [
    "Twenty-four hundred among 70.",
    "Twenty-fourth entry in 70.",
    "Twenty-four percent of 70.",
  ])
    assert.equal(checkWordCount(text, "percent", [24, 70]), undefined);
  assert.equal(
    checkWordCount("Twenty-four out of 70.", "sum", [24, 24]),
    undefined,
  );
  assert.equal(
    checkWordCount("Twenty-four out of 70.", "ratio", [24, 70]),
    undefined,
  );
});
test("confidence intervals express the scale of a null result without assuming equivalence", () => {
  assert.match(
    run("means", [10, 2, 10, 10, 2, 10]),
    /Welch 95% CI -1\.87912 to 1\.87912/,
  );
  assert.doesNotMatch(run("means", [1, 0, 3, 2, 0, 4]), /Welch/);
});
test("partial identification uses the correct populations and both extremes", () => {
  assert.match(run("overlap", [7, 6, 10]), /3 to 6 of 10 .*7 to 10/);
  assert.match(run("overlap", [2, 1, 10]), /0 to 1 of 10 .*2 to 3/);
  assert.equal(run("overlap", [11, 0, 10]), undefined);
  assert.match(
    run("attrition", [4, 8, 10, 2, 5, 10]),
    /observed 10 percentage points .*bounds -30 to 40/,
  );
  assert.match(run("attrition", [1, 2, 2, 1, 4, 4]), /bounds 25 to 25/);
  assert.equal(run("attrition", [4, 3, 10, 1, 5, 8]), undefined);
  assert.match(run("diagnostic", [100, 20, 90, 75]), /Youden J = 0\.65/);
});
test("missing category sensitivity covers both margins and every possible table", () => {
  const observed = run(
    "missingGroups",
    [326, 170, 16, 16, 43, 37, 16, 31, 92, 69],
  );
  assert.match(
    observed,
    /320\/326 .*0\.0475742.*400 possible.*0\.0149656 to 0\.159262/,
  );
  assert.match(
    run("missingGroups", [10, 4, 2, 1, 2, 4]),
    /0 events and 1 non-event.*2 possible.*Small expected/,
  );
  for (const inputs of [
    [10, 4, 2, 1, 2, 5],
    [10, 3, 2, 1, 2, 4],
    [10, 4, 0, 0, 2, 4],
    [10, 4, 1, 3, 1, 5],
    [10, 4, 1, 3, 1],
    [1000000, 100, 1, 3, 1, 4],
  ])
    assert.equal(run("missingGroups", inputs), undefined);
});

const quoteIssue = (quote) => ({
  ...issue,
  evidence: [{ file: 0, quote }],
  edit: "",
});

test("recover a mistyped letter only from a unique verbatim passage, never a changed number", async () => {
  const genuine = "Meta-analyses will use at least 2 studies out of 15.";
  const mistyped = genuine.replace("Meta", "Met\u0430");
  const source = { file: 0, quote: mistyped };
  const study = { ...example, files: [{ ...example.files[0], text: genuine }] };
  const answer = {
    ...example,
    retain: [1],
    issues: [mistyped, mistyped.replace("15", "16")].map(quoteIssue),
    comparisons: [
      { index: 0, status: "Resolved", reason: "Changed", evidence: source },
    ],
    questions: [
      {
        question: "Which two?",
        evidence: source,
        why: "Selection",
        prepare: "List",
      },
    ],
    calculations: [
      {
        label: "Included",
        method: "percent",
        values: [2, 15],
        sources: [source],
        assumption: "Complete.",
      },
    ],
  };
  const reviewDraft = (packet) =>
    referee(
      packet,
      [issue],
      async () => JSON.stringify(answer),
      () => {},
      [],
    );
  const r = await reviewDraft(study);
  assert.deepEqual(
    r.issues.map((i) => i.evidence[0].quote),
    [genuine],
  );
  assert.equal(r.questions[0].evidence.quote, genuine);
  assert.equal(r.calculations[0].sources[0].quote, genuine);
  assert.equal(r.comparisons[0].evidence.quote, genuine);
  const challengeReply = async () =>
    JSON.stringify({ ...source, answer: "Confirmed", decision: "Qualify" });
  assert.ok(
    (await challenge(study, issue, "Recheck", challengeReply)).answer.includes(
      genuine,
    ),
  );
  const history = [{ ...study, ...r }];
  restore(JSON.stringify({ format: "pubbug.author.v1", history }));
  history[0].issues[0].evidence[0].quote = mistyped;
  assert.throws(
    () => restore(JSON.stringify({ format: "pubbug.author.v1", history })),
    /match/,
  );
  const repeated = await reviewDraft({
    ...study,
    files: [{ ...study.files[0], text: genuine + " " + genuine }],
  });
  assert.equal(repeated.issues.length, 0);
});

test("do not reinterpret a different scientific symbol, negation, file or value as a typography change", async () => {
  const quote = "Group A showed no change in p at 7 days.";
  const inputs = [
    quote.replace(" p ", " \u0440 "),
    quote.replace("no ", ""),
    quote.replace("7", "8"),
  ];
  const r = await referee(
    { ...example, files: [{ ...example.files[0], text: quote }] },
    [],
    async () =>
      JSON.stringify({
        ...example,
        issues: inputs.map(quoteIssue),
      }),
    () => {},
    [],
  );
  assert.equal(r.issues.length, 0);
});

test("binary comparisons show both the size of the difference and conditional evidence in sparse tables", () => {
  assert.match(
    run("risk", [1, 21, 0, 21]),
    /Newcombe 95% CI for the difference -11.1902 to 22.6694 .*Fisher exact p = 1\b/,
  );
  assert.match(
    run("risk", [1, 10, 9, 13]),
    /-79.0963 to -18.6523 .*Fisher exact p = 0.00968213/,
  );
  assert.match(run("table", [9, 4, 1, 9]), /Fisher exact p = 0.00968213/);
  assert.doesNotMatch(run("risk", [0, 10, 0, 10]), /Fisher|ratio/);
  assert.doesNotMatch(run("risk", [50000, 100000, 50000, 100000]), /Fisher/);
});

test("enumerating small fixed-margin tables reproduces probability-ordered Fisher tests", () => {
  const choose = (n, k) => (k === 0 ? 1 : (n * choose(n - 1, k - 1)) / k);
  const { fisher } = require("@/lib/author-inference");
  for (let n = 1; n <= 8; n++)
    for (let m = 1; m <= 8; m++)
      for (let s = 1; s < n + m; s++) {
        const weights = new Map();
        for (let i = Math.max(0, s - m); i <= Math.min(n, s); i++)
          weights.set(i, choose(n, i) * choose(m, s - i));
        for (const [a, w] of weights) {
          const expected =
            [...weights.values()].reduce(
              (sum, v) => sum + (v <= w ? v : 0),
              0,
            ) / choose(n + m, s);
          assert.equal(
            Number(fisher(a, n, s - a, m).split(" = ")[1]),
            Number(expected.toPrecision(6)),
            [a, n, s - a, m].join(","),
          );
        }
      }
});

test("missing pairings can move exact inference across the threshold", () => {
  assert.match(
    run("pairedMargins", [12, 6, 20]),
    /-30 percentage points .*6 to 18 .*p = 0.03125 .*p = 0.237885/,
  );
  assert.match(
    run("pairedMargins", [90, 94, 100]),
    /4 to 16 .*p = 0.125 .*p = 0.454498/,
  );
  assert.match(run("pairedMargins", [4, 4, 4]), /No discordant pairs/);
  assert.equal(run("pairedMargins", [4, 5, 4]), undefined);
  assert.equal(run("pairedMargins", [4.5, 5, 6]), undefined);
  assert.match(
    run("differencePrecision", [4, 1, 1, 1]),
    /First minus second = 3 .* SE 0 to 2 .*correlation above -0.171/,
  );
  assert.match(
    run("differencePrecision", [4, 1, 4, 1]),
    /No admissible correlation/,
  );
  assert.match(
    run("differencePrecision", [6, 1, 1, 1]),
    /excludes zero even at the largest SE/,
  );
  assert.equal(run("differencePrecision", [4, 0, 1, 1]), undefined);
});

test("multi-step calculations use reported inputs, permit conditional arithmetic, and cannot execute arbitrary expressions", () => {
  const text = "Cases 21 of 50. The second sample had 32 of 80.";
  const files = [{ name: "Paper", coverage: "", text }];
  const spec = {
    method: "derive",
    label: "Crude ratio",
    assumption: "Independent samples",
    values: [21, 50, 32, 80],
    sources: [{ file: 0, quote: text }],
    work: {
      inputs: ["A cases", "A total", "B cases", "B total"],
      steps: [
        { label: "Ratio", formula: "(x1/x2)/(x3/x4)" },
        { label: "Change in percent", formula: "100*(s1-1)" },
        { label: "Check", formula: "min(exp(ln(s1)), max(abs(-s1),sqrt(s2)))" },
      ],
    },
  };
  const { scenario } = require("@/lib/author-arithmetic");
  assert.match(
    replay(files, spec).result,
    /s1 Ratio .* = 1.05\ns2 .* = 5\ns3 .* = 1.05/,
  );
  assert.match(
    scenario(spec, ["24", "50", "32", "80"]),
    /s1 Ratio .* = 1.2\ns2 .* = 20/,
  );
  assert.equal(scenario(spec, ["24", "0", "32", "80"]), undefined);
  assert.equal(replay(files, { ...spec, values: [22, 50, 32, 80] }), undefined);
  assert.equal(replay(files, { ...spec, method: "risk" }), undefined);
  assert.equal(replay(files, { ...spec, work: undefined }), undefined);
  const draft = { ...example, files, issues: [], calculations: [spec] };
  const raw = JSON.stringify({ format: "pubbug.author.v1", history: [draft] });
  assert.match(report(restore(raw)[0], []), /s2 Change in percent/);
  for (const formula of [
    "x5",
    "s1",
    "s2",
    "x1+15",
    "x1/0",
    "sqrt(-x2)",
    "exp(1000+x1)",
    "x1**2",
    "x1 x2",
    "x1.",
    "x1(x2)",
    "x1 +",
    "ln(0)*x1",
    "x1.constructor",
    "x1 + globalThis",
    "min(x1)",
    "x1\n2",
    "x1; x1",
    "x1 + " + "(".repeat(200) + "x2",
  ]) {
    const bad = structuredClone(spec);
    bad.work.steps[0].formula = formula + " + x1 + x2 + x3 + x4";
    assert.equal(replay(files, bad), undefined, formula);
  }
  assert.throws(() => restore(raw.replace("100*(s1-1)", "1")), /calculation/);
  assert.throws(
    () => restore(raw.replace("(x1/x2)/(x3/x4)", "x1/x2")),
    /calculation/,
  );
});

test("challenge sees the second calculation pass and only selected results reach a finding", async () => {
  const quote = "The study included 2 of 8 records.";
  const files = [{ name: "Study", text: quote, coverage: "" }];
  const plan = (method, label) => ({
    label,
    method,
    assumption: "Complete",
    sources: [{ file: 0, quote }],
    values: [2, 8],
  });
  const calls = [];
  const packet = { ...example, files };
  const r = await referee(
    packet,
    [],
    async (prompt) => {
      calls.push(prompt);
      if (prompt.includes("Design arithmetic checks"))
        return JSON.stringify({
          calculations: [
            prompt.includes("NEW,")
              ? plan("percent", "Second result")
              : plan("ratio", "First result"),
          ],
        });
      if (prompt.includes("Adjudicate the independent reports"))
        return JSON.stringify({
          ...example,
          retain: [2, 999, 2],
          issues: [
            { ...issue, checks: [1, 2, 2, 3], evidence: [{ file: 0, quote }] },
          ],
        });
      if (prompt.includes("Anticipate reviewer questions"))
        return '{"questions":[]}';
      return "Reader";
    },
    () => {},
    [],
  );
  assert.equal(calls.length, 10);
  assert.match(calls[7], /Check 2 · Second result/);
  assert.match(calls[7], /The study included 2 of 8 records/);
  assert.deepEqual(r.issues[0].checks, [1]);
  assert.deepEqual(
    r.calculations.map((c) => c.label),
    ["Second result"],
  );
  const raw = JSON.stringify({
    format: "pubbug.author.v1",
    history: [{ ...packet, ...r }],
  });
  const out = report(restore(raw)[0], []);
  assert.match(out, /Related calculations · 1/);
  assert.doesNotMatch(out, /First result/);
  assert.throws(
    () => restore(raw.replace('"checks":[1]', '"checks":[2]')),
    /missing calculation/,
  );
});

test("a decimal comma is an explicit choice per source and cannot split into two counts", () => {
  const text =
    "Coefficient 0,507 with standard error 0,16. Group A had 1,200 records.";
  const check = (values, decimal, quote = text.split(". ")[0]) =>
    replay([{ text }], {
      method: "ratio",
      label: "Signal",
      values,
      sources: [{ file: 0, quote, decimal }],
      assumption: "Same scale",
    })?.result;
  assert.match(check([0.507, 0.16], "comma"), /3.16875/);
  assert.equal(check([507, 16]), undefined);
  assert.equal(check([0.507, 0.16]), undefined);
  assert.equal(
    check([1200, 1200], undefined, "Group A had 1,200 records."),
    undefined,
  );
  assert.equal(run("sum", [5, 8]), "5 + 8 = 13");
  assert.match(
    replay([{ text }], {
      method: "difference",
      label: "Check",
      values: [1200, 0.507],
      sources: [
        { file: 0, quote: "Group A had 1,200 records." },
        { file: 0, quote: "Coefficient 0,507", decimal: "comma" },
      ],
      assumption: "Illustrative only",
    })?.result,
    /1199.49/,
  );
});

const verifyF = (text, values, decimal) =>
  replay([{ text }], {
    method: "f",
    label: "Interaction",
    values,
    sources: [{ file: 0, quote: text, decimal }],
    assumption:
      "Recheck the printed test with the reported degrees of freedom.",
  })?.result;

test("compact F degrees of freedom survive reopening without splitting decimal estimates", () => {
  const text = "Source | F(1,60) | p\nInteraction | 6.214 | 0.015";
  assert.match(verifyF(text, [6.214, 1, 60]), /0\.01/);
  assert.ok(verifyF("F [2,150] = 4.12", [4.12, 2, 150]));
  assert.ok(verifyF("F(2,150) = 4,12", [4.12, 2, 150], "comma"));
  assert.equal(verifyF("Statistic = 6.214 (1,60)", [6.214, 1, 60]), undefined);
  assert.equal(verifyF("F(2,150) = 4.12 at 5", [4.12, 2150, 5]), undefined);
  assert.equal(verifyF("F(2,150) = 4,12", [4.12, 2, 15], "comma"), undefined);
});

test("classification checks recover candidate class sizes using the printed rounding, not a guessed split", () => {
  const values = [
    430, 71.43, 49.02, 85.37, 69.92, 47.06, 84.15, 67.67, 17.65, 98.78, 57.14,
    41.18, 67.07,
  ];
  const text =
    "430 records\nA | 71.43 | 49.02 | 85.37\nB | 69.92 | 47.06 | 84.15\nC | 67.67 | 17.65 | 98.78\nD | 57.14 | 41.18 | 67.07";
  const check = checkWordCount(text, "classification", values);
  assert.ok(check);
  assert.match(check.result, /3 possible totals.*133, 266, 399/);
  assert.match(check.result, /430 .*not compatible/);
  assert.match(check.result, /51 positive.*82 negative/);
  assert.match(check.result, /TP 25.*TN 70/);
  assert.match(check.result, /cross-validation/);
  assert.match(check.result, /does not identify/);
  const { scenario } = require("@/lib/author-arithmetic");
  assert.match(
    scenario(check.spec, ["133", ...values.slice(1).map(String)]),
    /133 is compatible/,
  );
  assert.match(
    scenario(check.spec, ["132", ...values.slice(1).map(String)]),
    /No possible totals/,
  );
  assert.equal(
    scenario(check.spec, ["132", "71.435", ...values.slice(2).map(String)]),
    undefined,
  );
  const raw = JSON.stringify({
    format: "pubbug.author.v1",
    history: [
      {
        ...example,
        files: [{ ...example.files[0], text }],
        issues: [],
        calculations: [check.spec],
      },
    ],
  });
  assert.match(report(restore(raw)[0], []), /133, 266, 399/);
  assert.equal(
    checkWordCount(text, "classification", [431, ...values.slice(1)]),
    undefined,
  );
});

test("preserve trailing zeroes, handle unknown tie rules, guard impossible and excessive denominator searches", () => {
  const values = [200, 85, 80, 90];
  const full = checkWordCount(
    "N of 200 | 85.00 | 80.00 | 90.00",
    "classification",
    values,
  );
  const coarse = checkWordCount(
    "N of 200 | 85 | 80 | 90",
    "classification",
    values,
  );
  assert.ok(full && coarse);
  assert.notEqual(full.result, coarse.result);
  assert.match(full.result, /10 possible totals/);
  assert.match(run("classification", [8, 88, 100, 75]), /8 is compatible/);
  assert.match(run("classification", [8, 87, 100, 75]), /8 is compatible/);
  assert.match(run("classification", [20, 100, 80, 80]), /No possible totals/);
  for (const v of [
    [1000000000, 90, 90, 90],
    [20, 110, 100, 90],
    [2, 0, -1, 0],
    [12, 20, 40],
    [1, 100, 100, 100],
    [9.1, 50, 50, 50],
    [10000, 100, 100, 100],
  ])
    assert.equal(run("classification", v), undefined);
});

test("count and mean use distinct quoted inputs while ungrounded denominators remain unavailable", () => {
  const text = "Concordance for the three raters was 0.52, 0.76 and 0.64.";
  const calc = (formula) =>
    replay([{ text }], {
      method: "derive",
      label: "Unweighted summary",
      assumption: "Equal rater weights",
      values: [0.52, 0.76, 0.64],
      work: { inputs: ["A", "B", "C"], steps: [{ label: "Result", formula }] },
      sources: [{ file: 0, quote: text }],
    });
  assert.match(calc("mean(x1,x2,x3)").result, /= 0\.64$/);
  assert.match(calc("(x1+x2+x3) / count(x1,x2,x3)").result, /= 0\.64$/);
  for (const formula of [
    "mean(x1,x2,1,x3)",
    "count(x1,x1,x2,x3)",
    "mean(x1, x2+1, x3)",
    "count(s1,x1,x2,x3)",
    "1+1+1",
  ])
    assert.equal(calc(formula), undefined);
});

const writtenShortfall = (text, method = "difference") =>
  replay([{ text }], {
    method,
    label: "Study shortfall",
    assumption: "Disjoint studies",
    values: [9, 10],
    sources: [{ file: 0, quote: text }],
    ...(method === "derive"
      ? {
          work: {
            inputs: ["Reported", "Required"],
            steps: [{ label: "Shortfall", formula: "x1-x2" }],
          },
        }
      : {}),
  });

test("arithmetic may use written sample counts with an explicit unit, never an arbitrary number word", () => {
  for (const method of ["difference", "derive"]) {
    assert.match(
      writtenShortfall("9 included, minimum ten studies.", method).result,
      /-1/,
    );
    assert.match(
      writtenShortfall("9 included, using ten machine learning models.", method)
        .result,
      /-1/,
    );
    for (const text of [
      "9 included, score of ten.",
      "9 studies, ten percent.",
      "9 cases in ten thousand studies.",
      "9 cases, ten-point scale.",
      "9 cases on a scale from one to ten.",
    ])
      assert.equal(writtenShortfall(text, method), undefined);
  }
});

test("every possible small confusion matrix gives the same compatible totals as direct enumeration", () => {
  const { classification } = require("@/lib/author-classification");
  const expected = new Map();
  for (let n = 2; n <= 10; n++) {
    for (let p = 1; p < n; p++) {
      for (let tp = 0; tp <= p; tp++) {
        for (let tn = 0; tn <= n - p; tn++) {
          const rates = [
            Math.round((100 * (tp + tn)) / n),
            Math.round((100 * tp) / p),
            Math.round((100 * tn) / (n - p)),
          ];
          expected.set(rates.join(), []);
        }
      }
    }
  }
  for (const [key, totals] of expected) {
    const rates = key.split(",").map(Number);
    const [acc, sens, spec] = rates;
    for (let n = 2; n <= 10; n++) {
      for (let p = 1; p < n; p++) {
        for (let tp = 0; tp <= p; tp++) {
          for (let tn = 0; tn <= n - p; tn++) {
            if (
              Math.abs((100 * (tp + tn)) / n - acc) <= 0.5 &&
              Math.abs((100 * tp) / p - sens) <= 0.5 &&
              Math.abs((100 * tn) / (n - p) - spec) <= 0.5 &&
              !totals.includes(n)
            )
              totals.push(n);
          }
        }
      }
    }
    const result = classification([10, ...rates], [0, 0, 0]);
    assert.equal(result.split(" · ")[1].split(".")[0], totals.join(", "), key);
  }
});

test("the author report never appends declined objections or preliminary reader notes", () => {
  const v = {
    ...example,
    issues: [
      {
        ...issue,
        owner: "Alex",
        draftReply: "unsubmitted reply",
        draftEdit: "unapproved replacement",
      },
    ],
    readings: [
      { role: "Methods", report: "superseded criticism" },
      { role: "Challenge", report: "an objection later discarded" },
    ],
  };
  const out = report(v, []);
  assert.match(out, /Alex/);
  assert.doesNotMatch(
    out,
    /superseded criticism|an objection later discarded|unsubmitted reply|unapproved replacement/,
  );
  assert.equal(
    restore(JSON.stringify({ format: "pubbug.author.v1", history: [v] }))[0]
      .readings.length,
    2,
  );
});

test("the offline review escapes manuscript markup, links calculations to unique sources and keeps the private record separate", () => {
  const { formattedReview } = require("@/lib/author-report");
  const attempted =
    '</style><img src=x onerror="bad"> & <script>bad()</script>';
  const quote = "There were 15 events in 42 participants.";
  const value = {
    ...example,
    files: [
      {
        ...example.files[0],
        text: attempted + "\n" + quote + "\nPRIVATE REST",
      },
    ],
    engine: attempted,
    journal: attempted,
    readings: [{ role: "Methods", report: "preliminary objection" }],
    calculations: [
      {
        method: "percent",
        label: attempted,
        values: [15, 42],
        sources: [{ file: 0, quote }],
        assumption: "Complete follow-up",
      },
    ],
    issues: [
      {
        ...issue,
        title: attempted,
        owner: attempted,
        evidence: [{ file: 0, quote }],
        checks: [1],
        draftEdit: "PRIVATE EDIT",
        draftReply: "PRIVATE REPLY",
      },
    ],
  };
  const out = formattedReview(value, [], 3);
  assert.match(out, /Private manuscript review · Draft 3/);
  assert.match(out, /&lt;img src=x onerror=&quot;bad&quot;&gt;/);
  assert.match(out, /Content-Security-Policy/);
  assert.match(out, /35\.7143%/);
  assert.match(out, /href="#check-1"/);
  assert.equal(out.split(quote).length, 2);
  assert.doesNotMatch(out, /<img|<script|PRIVATE|preliminary objection/);
  const ids = [...out.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(new Set(ids).size, ids.length);
  for (const match of out.matchAll(/href="([^"]+)"/g)) {
    assert.equal(match[1][0], "#");
    assert.ok(ids.includes(match[1].slice(1)), match[1]);
  }
  const gone = formattedReview(
    {
      ...value,
      issues: [
        {
          ...value.issues[0],
          state: "Withdrawn by reviewer",
          replies: [
            {
              author: "author message",
              answer: "agreement",
              decision: "Withdraw",
            },
          ],
        },
      ],
    },
    [],
    4,
  );
  assert.doesNotMatch(
    gone,
    /There were 15|35\.7143%|author message|check-1|Original assessment/,
  );
  assert.match(gone, /withdrawn concern/);
  assert.throws(
    () =>
      formattedReview(
        {
          ...value,
          calculations: [{ ...value.calculations[0], values: [14, 42] }],
        },
        [],
        1,
      ),
    /calculation/,
  );
});
