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
      return calls.length < 8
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
  assert.equal(calls.length, 9);
  assert.ok(calls.slice(0, 6).every((p) => !p.includes("PRIVATE-READING")));
  assert.ok(calls[6].includes("PRIVATE-READING"));
  assert.ok(calls[7].includes("PRIVATE-READING"));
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
