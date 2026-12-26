import assert from "node:assert/strict";
import test from "node:test";
import { require } from "./load-engine.mjs";

const { conversationKind, readerHeading, readerConversations, conversationCoverage } = require("../src/lib/domain/conversations.ts");
const day = 86_400_000;
const now = Date.UTC(2026, 11, 26);

function note(number, handle, age, comment = {}, fields = {}) {
  return {
    number, handle, status: "published", created: now - day * age,
    comment: { doi: "10.1000/a", body: "Which column gives the total?", agent: "", kind: "general", ...comment },
    ...fields,
  };
}

test("classifies reports, tool disclosures and agent accounts separately from discussion", () => {
  assert.equal(conversationKind(note(1, "a", 9)), "reader");
  assert.equal(conversationKind(note(1, "a", 9, {}, {reviewLabel: "AI reviewed"})), "reader");
  assert.equal(conversationKind(note(1, "a", 9, { agent: "R" })), "assisted");
  assert.equal(conversationKind(note(1, "a", 9, { agent: "R" }, {agentMeta: {kind:"agent"}})), "agent");
  assert.equal(conversationKind(note(1, "a", 9, { outcome: "Unsure" })), "assessment");
  assert.equal(conversationKind(note(1, "a", 9, { positions: { observation: "Challenge" } })), "assessment");
  assert.equal(conversationKind({ draft: { agent: "Python" }}), "assisted");
  assert.equal(conversationKind({ finding: "C-1", agent: "" }), "assessment");
});

test("tool runs, checks, self replies and pending comments never bump reader questions", () => {
  const opening = note(1, "a", 10);
  const recent = note(2, "b", 6);
  const replies = [
    note(3, "c", 5, {replyTo:1}, {agentMeta:{kind:"agent"}}),
    note(4, "d", 4, {replyTo:1, agent:"Calculator"}),
    note(5, "a", 3, {replyTo:1}),
    note(6, "e", 2, {replyTo:1}, {status:"pending"}),
    note(7, "f", 1, {replyTo:1, outcome:"Verify"}),
    note(8, "g", -1, {replyTo:1}),
  ];
  const rows = readerConversations([opening, recent, ...replies], now);
  assert.deepEqual(rows.map(t => [t.first.number, t.latest.number, t.replies.length]), [[2,2,0],[1,1,0]]);
});

test("reply coverage gives every question a full week, counts a nested reply once and observes returns", () => {
  const posts = [
    note(1, "ada", 10),
    note(2, "ADA", 8, {replyTo:1}),
    note(3, "bob", 6, {replyTo:2, kind:"author-response"}),
    note(4, "eve", 5, {replyTo:3}),
    note(5, "ada", 3, {doi:"10.1000/b"}),
    note(6, "ada", 2, {doi:"10.1000/c"}),
    note(7, "liz", 7),
    note(8, "max", 0, {replyTo:7}),
    note(9, "tim", 37),
    note(10, "ian", 15),
    note(11, "pat", 7, {replyTo:10}),
    note(12, "ted", 18, {}, {publishedAt:now - day}),
  ].toReversed();
  assert.deepEqual(conversationCoverage(posts, now), { recent:3, eligible:3, answered:2, askers:2, returning:1 });
  assert.equal(readerConversations(posts, now).find(t => t.first.number === 1).latest.number, 4);
});

test("coverage excludes anonymous or editorial posts, mismatched sources, author statements and URL parameters", () => {
  const base = [
    note(1, "a", 10, {caseId:"case", claimRevisionHash:"source"}),
    note(2, "other", 9, {replyTo:1, doi:"10.1000/b"}),
    note(3, "other", 9, {replyTo:1, caseId:"other"}),
    note(4, "other", 9, {replyTo:1, claimRevisionHash:"different"}),
    note(5, "other", 9, {replyTo:1}, {anonymous:true}),
    note(6, "", 9, {replyTo:1}),
    note(7, "pubbug", 9, {replyTo:1}),
    note(8, "bunsen", 9),
    note(9, "c", 9, {body:"Figure https://example.org/?figure=2"}),
    note(10, "b", 9, {authorDeclared:true}),
    note(11, "b", 9, {kind:"author-response"}),
    note(12, "", 9),
    note(13, "e", 9, {}, {anonymous:true}),
    note(14, "f", 9, {replyTo:1,agent:"AI"}),
  ];
  assert.deepEqual(conversationCoverage(base, now), { recent:0, eligible:1, answered:0, askers:0, returning:0 });
});

test("the return measure needs a new paper, a later day and a reply before the new question", () => {
  const posts = [
    note(1,"a", 36),
    note(2,"a", 35, {doi:"10.1000/b"}),
    note(3,"b", 34, {replyTo:1}),
    note(4,"a", 33.9, {doi:"10.1000/c"}),
    note(5,"a", 30, {doi:"10.1000/A"}),
    note(6,"a", 3, {doi:"10.1000/b"}),
  ];
  assert.deepEqual(conversationCoverage(posts, now), { recent:1, eligible:4, answered:1, askers:1, returning:0 });
  assert.equal(conversationCoverage([...posts, note(7, "a", 4, {doi:"10.1000/b"})], now).returning, 1);
});


test("long posts lead with an intact reader question without turning a URL into a question", () => {
  const lead = "The totals in the first two columns are consistent with the figures in the appendix. The third column differs from the text by 3.5 percent.";
  assert.equal(readerHeading(lead + " Which group is missing? The adjustments are unclear."), "Which group is missing?");
  assert.equal(readerHeading(lead + " See https://example.org/a?"), "");
  assert.equal(readerHeading(lead), "");
  assert.equal(readerHeading("Which row? 390"), "Which row? 390");
  assert.equal(readerHeading(lead + " 数値は正しいですか？"), "数値は正しいですか？");
});
