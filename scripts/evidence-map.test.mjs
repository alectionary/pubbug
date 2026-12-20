import test from "node:test";
import assert from "node:assert/strict";
import { require } from "./load-engine.mjs";
const { collect, adjudicate } = require("@/lib/evidence-map");
const { restore, report, referee } = require("@/lib/author-review");
const { mappedExample: v } = require("@/app/author-review/example");
const { files, map } = v;
const [entry] = map.entries;
const archive = (version) =>
  JSON.stringify({ format: "pubbug.author.v1", history: [version] });
test("reject made up, duplicated and ambiguous links and refuse changed archives", () => {
  const result = collect(files, {
    entries: [
      entry,
      entry,
      {
        ...entry,
        links: [{ role: "Result", file: 1, quote: "not in the log" }],
      },
    ],
  });
  assert.equal(result.omitted, 2);
  assert.equal(result.entries.length, 1);
  assert.equal(result.entries[0].review, undefined);
  assert.equal(
    collect([...files.slice(0, 1), { text: files[1].text.repeat(2) }], map)
      .entries.length,
    0,
  );
  assert.throws(
    () => restore(archive({ ...v, issues: [], files: files.slice(0, 1) })),
    /linked passage/,
  );
  assert.match(report(restore(archive(v))[0], []), /Both groups then/);
  const review = { ...entry.review, index: 0 };
  assert.equal(
    adjudicate(result, { reviews: [review, review] }).entries[0].review,
    undefined,
  );
});
test("deep review tests grounded links before adjudication, then survives a missing second reading", async () => {
  for (const fail of [true, false]) {
    let editor = false;
    const result = await referee(
      { files, study: v.study, journal: "", focus: "" },
      [],
      async (prompt) => {
        if (prompt.includes("Build a map of")) return JSON.stringify(map);
        if (prompt.includes("Independently challenge each")) {
          assert.match(prompt, /Attendance log/);
          if (fail) return "bad";
          return JSON.stringify({ reviews: [{ ...entry.review, index: 0 }] });
        }
        if (prompt.includes("Adjudicate the independent")) {
          editor = prompt.includes('"claimReview"');
          return JSON.stringify({ ...v, comparisons: [] });
        }
        return "No new issues";
      },
      () => {},
      [],
      true,
    );
    assert.ok(editor);
    assert.equal(
      result.map.entries[0].review?.status,
      fail ? undefined : "Tension",
    );
  }
});
const { inspectScripts, handoff, record } = require("@/lib/project-review");
test("a private handoff accounts for disputed, changed and incomplete drafts", async () => {
  const edited = {
    ...v,
    issues: [{ ...v.issues[0], state: "Disagree", draftReply: "unsent text" }],
  };
  assert.ok(handoff(edited, true, true).some((s) => s.includes("Disagree")));
  const first = await record(edited, 1, true, true);
  assert.doesNotMatch(first, /unsent text/);
  const next = await record(
    { ...edited, files: files.slice(0, 1) },
    2,
    true,
    true,
  );
  assert.notEqual(first.split("\n")[1], next.split("\n")[1]);
});
test("code leads point to their own source and preserve uncertainty", () => {
  const text = "X = StandardScaler().fit_transform(X)\na,b=train_test_split(X)";
  const result = inspectScripts([...files, { text, name: "analysis.py" }]);
  assert.equal(result.issues.length, 1);
  assert.equal(result.issues[0].evidence[0].file, 2);
  assert.match(result.issues[0].defense, /cannot establish/);
  assert.equal(inspectScripts([{ text, name: "draft.md" }]).issues.length, 0);
});
test("an unmatched reviewer request stays open even without AI", () => {
  const request = {
    name: "Reviewer request 1",
    coverage: "Author-supplied reviewer request",
    text: "Please explain the missing scores.",
  };
  const version = { ...v, files: [...files, request] };
  assert.ok(
    handoff(version, false, false).some((x) => x.includes(request.text)),
  );
  const linked = {
    ...entry,
    links: [{ role: "Reviewer", file: 2, quote: request.text }],
    review: { ...entry.review, status: "Consistent" },
  };
  assert.ok(
    !handoff(
      { ...version, map: { entries: [linked], omitted: 0 } },
      false,
      false,
    ).some((x) => x.includes(request.text)),
  );
});
test("link table calculations to the supplied spreadsheet and match bibliography keys", () => {
  const { projectChecks } = require("@/lib/project-review");
  const source = [
    {
      name: "paper.tex",
      text: "We cite \\cite{known,missing}.\n% \\cite{ignored}",
    },
    { name: "zotero.bib", text: "@article{known,title={Trial}}" },
    {
      name: "studies.csv",
      text: "Study,Mean difference,SE\nAlpha,1,1\nBeta,2,1\nGamma,3,1",
    },
  ];
  const result = projectChecks(source);
  assert.equal(result.findings.length, 2);
  assert.equal(result.findings[0].file, 2);
  assert.match(result.findings[1].title, /missing/);
  assert.equal(projectChecks(source.slice(0, 1)).findings.length, 0);
});
test("replay an impossible median against a corrected table and abstain on ambiguous rows", () => {
  const { investigateTables } = require("@/lib/bunsen-review");
  const header = "Group | Arm A | Arm B | Arm C";
  const row = "Median age, years (IQR) | 14 (10–22) | 13 (10–16) | 10 (13–17)";
  const original = [header, row, "Count | 50 | 50 | 50"].join("\n");
  const fix = original.replace("10 (13–17)", "13 (10–17)");
  const match = investigateTables(original).items.find(
    (x) => x.rule === "median",
  );
  assert.equal(match.evidence, row);
  assert.deepEqual(match.columns, [3]);
  assert.deepEqual(investigateTables(fix).items, []);
  assert.deepEqual(investigateTables(original + "\n" + row).items, []);
  assert.equal(investigateTables("x".repeat(16001)).skipped, true);
});

for (const text of [
  "We standardized all features using the entire dataset before splitting.",
  "We treated all observations from each participant as independent.",
  "We classified participants who received treatment during follow-up as treated from baseline.",
]) {
  test("default co-author checklist keeps the design concern in " + text, () => {
    const { projectChecks, specialistIssues } = require("@/lib/project-review");
    const draftFiles = [{ name: "draft.txt", text }];
    const issues = specialistIssues(projectChecks(draftFiles));
    assert.equal(issues.length, 1);
    const items = handoff({ files: draftFiles, issues, comparisons: [] }, false, false);
    assert.ok(items.some((item) => item.includes(issues[0].title)), issues[0].title);
  });
}
