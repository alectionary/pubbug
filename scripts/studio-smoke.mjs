import assert from "node:assert/strict";
const origin = "http://127.0.0.1:3976";
const html = await (await fetch(origin)).text();
const key = html.match(/"X-PubBug":"([a-f0-9]+)"/)[1];
const post = (path, data, from = origin) =>
  fetch(origin + path, {
    method: "POST",
    headers: { origin: from, "X-PubBug": key },
    body: JSON.stringify(data),
  });
assert.equal(
  (await post("/status", {}, "https://invalid.example")).status,
  403,
);
assert.equal(
  (await post("/run", { provider: "unknown", prompt: "test" })).status,
  400,
);
const status = await (await post("/status", {})).json();
for (const name of ["codex", "claude", "agy", "gemini", "grok", "opencode", "acp"])
  assert.equal(typeof status[name], "boolean");
console.log(status);
for (const provider of process.argv.slice(2)) {
  assert.ok(status[provider]);
  const response = await post("/run", {
    provider,
    prompt:
      "Use only this synthetic example. A table reports 3 out of 8 as 75.0%. Recalculate and return only JSON with keys summary (short public explanation) and percent (number). Do not use any tools.",
  });
  const events = (await response.text())
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  console.log(
    provider,
    events.map((e) => e.message || e.kind),
  );
  const result = events.at(-1).text || "";
  const data = JSON.parse(
    result.slice(result.indexOf("{"), result.lastIndexOf("}") + 1),
  );
  assert.equal(data.percent, 37.5);
  console.log(provider, data.percent);
}
if (process.env.PUBBUG_TEST_PAPER) {
  const { require: load } = await import("./load-engine.mjs");
  const { prompt, parseReview } = load("../src/lib/studio.ts");
  const { calculate } = load("../src/lib/proof.ts");
  const { paper: p } = await (
    await fetch("https://pubbug.org/api/audit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ input: "10.1055/a-2870-7457" }),
    })
  ).json();
  const paper = {
    title: p.title,
    doi: p.doi,
    text: p.fullTextExcerpt,
    coverage: p.fullTextSource,
    existing: [],
  };
  const previous = [];
  for (const mode of ["Audit", "Challenge"]) {
    const question =
      "Check whether the comfort percentages are compatible with the group sizes.";
    const res = await post("/run", {
      provider: "codex",
      prompt: prompt(paper, mode, question, previous),
    });
    const events = (await res.text())
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
    const event = events.at(-1);
    assert.equal(event.kind, "result");
    const report = parseReview(event.text, "codex", mode, question, paper);
    assert.notEqual(report.summary, "Unstructured response");
    console.log(
      mode,
      paper.doi,
      paper.text.length,
      report.summary.slice(0, 200),
      report.draft ? calculate(report.draft.proof) : "No reproducible draft",
    );
    previous.push(report);
  }
}
