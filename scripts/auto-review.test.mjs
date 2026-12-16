import assert from "node:assert/strict";
import test from "node:test";
import specs from "../data/replays.json" with { type: "json" };
import { decision } from "../store/rules.mjs";

for (const [id, spec] of Object.entries(specs)) {
  test(`${id} requires exact evidence and unanimous independent review`, () => {
    const { doi, location, excerpt, evidenceUrl, body, answers, sha256 } = spec;
    const comment = { doi, location, excerpt, evidenceUrl, body, kind: "data", outcome: "Verify", agent: "" };
    const reviews = ["Reproducer", "Challenger", "Editor"].map((role, i) => ({
      role,
      model: i === 1 ? "gpt-5.6-terra" : "gpt-5.6-luna",
      verdict: "support",
      reason: ["supported", "alternative", "scoped"][i],
    }));
    const report = { answers, sha256, reviews };
    const state = (entry, proof, hold = false) => decision(entry, proof, hold)?.state;
    assert.equal(state({ comment }, report), "auto");
    assert.equal(state({ comment }, report, true), "human");
    for (const field of Object.keys(comment)) {
      const changed = { ...comment, [field]: comment[field] + "!" };
      assert.equal(state({ comment: changed }, report), "human", field);
    }
    for (const patch of [{ replyTo: 1 }, { outcome: "Challenge" }, { agent: "bot" }]) {
      assert.equal(state({ comment: { ...comment, ...patch } }, report), "human", JSON.stringify(patch));
    }
    assert.equal(state({ comment, extra: true }, report), "human");
    for (const patch of [{ sha256: "changed" }, { answers: [] }, ...answers.map((_, i) => ({
      answers: answers.map((value, j) => i === j ? value + 1 : value),
    }))]) {
      assert.equal(state({ comment }, { ...report, ...patch }), "human", JSON.stringify(patch));
    }
    const reviewed = rows => state({ comment }, { ...report, reviews: rows });
    assert.equal(reviewed([]), undefined);
    assert.equal(reviewed(reviews.map(r => ({ ...r, model: reviews[0].model }))), "human");
    for (const [i, { role }] of reviews.entries()) {
      assert.equal(reviewed(reviews.filter((_, j) => j !== i)), undefined, role);
      const replace = patch => reviewed(reviews.map((r, j) => j === i ? { ...r, ...patch } : r));
      for (const verdict of ["revise", "human"]) {
        assert.equal(replace({ verdict, reason: "context" }), "human", role + " " + verdict);
      }
      for (const patch of [{ role: "other" }, { model: "unknown" }, { reason: "context" }]) {
        assert.equal(replace(patch), undefined, role + " " + JSON.stringify(patch));
      }
    }
  });
}
