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

test("separate readers never see each other, and the editor cannot invent evidence", async () => {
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
  assert.equal(calls.length, 8);
  assert.ok(calls.slice(0, 7).every((p) => !p.includes("PRIVATE-READING")));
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
  assert.match(r.limitations, /omitted/);
  const saved = restore(
    JSON.stringify({
      format: "pubbug.author.v1",
      history: [{ ...example, ...r }],
    }),
  );
  assert.deepEqual(saved[0].issues[0].evidence, evidence);
});
