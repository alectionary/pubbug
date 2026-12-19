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
  const observed = run("missingGroups", [326, 170, 16, 16, 43, 37, 16, 31, 92, 69]);
  assert.match(observed, /320\/326 .*0\.0475742.*400 possible.*0\.0149656 to 0\.159262/);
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
