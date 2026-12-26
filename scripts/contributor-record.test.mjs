import assert from "node:assert/strict";
import { test } from "node:test";
import { require } from "./load-engine.mjs";

const { publicData } = require("../src/lib/community.ts");
const { items } = require("../src/lib/registry.ts");
const { unifiedCases } = require("../src/lib/ledger.ts");
const {
  contributorIndex, creditLine, contributionText, contributionFilters, filterWork,
} = require("../src/lib/domain/contributor-record.ts");

function comment(number, fields = {}, props = {}) {
  return {
    number, handle: "reed", status: "published", created: Date.UTC(2026, 11, number),
    comment: {
      doi: "10.1000/example", location: "Table 2", body: "Which figure is the source?",
      excerpt: "", agent: "", kind: "figure", ...fields,
    },
    ...props,
  };
}

test("a profile omits private identities, owner links, unpublished work and anonymous posts", () => {
  const snapshot = publicData([
    comment(1, {}, { anonymous: true, handle: "masked" }),
    comment(2, {}, { status: "pending" }),
    comment(3, {}, { anonymous: true }),
    comment(4, {}, { handle: "" }),
    comment(5, {}, { handle: "reader-agent", agentMeta: { kind: "agent", ownerHandle: "secret" } }),
    comment(6, {}, { handle: "masked", status: "declined" }),
    comment(7, {}, { anonymous: true, reviewLabel: "AI reviewed" }),
  ]);
  snapshot.profiles = [{ handle: "masked", orcid: "0000-0000-0000-0001" }];
  const profiles = contributorIndex(snapshot);
  assert.deepEqual(profiles.map(person => person.handle), ["reader-agent"]);
  assert.equal(profiles[0].account, "Agent account");
  assert.doesNotMatch(JSON.stringify(profiles), /secret|masked|0000-0000/);
});

test("source, reply, explanation and topic filters link to the same public contribution", () => {
  const [person] = contributorIndex(publicData([
    comment(1, { kind: "data", evidenceUrl: "https://example.org/data" }),
    comment(2, { kind: "figure", contribution: "explanation", replyTo: 1, evidenceUrl: "https://example.org/figure" }),
    comment(3, { kind: "figure", evidenceUrl: "https://person:token@example.org/figure" }),
  ]));
  const options = contributionFilters(person.work, { topic: "Figure / image", role: "source" });
  const selected = filterWork(person.work, options.topic, options.role);
  assert.deepEqual(selected.map(item => item.number), [2]);
  assert.deepEqual(selected[0].roles, ["explanation", "reply", "source"]);
  assert.match(selected[0].target, /#comment-2$/);
  assert.equal(options.suffix, "?topic=Figure+%2F+image&role=source");
  const text = contributionText(person, selected);
  assert.match(text, /2026-12-02 · Proposed an explanation · Replied · Linked a source/);
  assert.match(text, /https:\/\/pubbug.org\/records\/2/);
  assert.doesNotMatch(text, /records\/[13]|example.org|token/);
});

test("a tool disclosure, a registry claim and AI moderation are separate from agent attribution", () => {
  const snapshot = publicData([
    comment(1, { kind: "author-response", authorDeclared: true, replyTo: 23, outcome: "Verify" }),
    comment(2, { agent: "R" }),
    comment(3, { outcome: "Verify" }, { reviewLabel: "AI reviewed" }),
  ]);
  snapshot.profiles = [{ handle: "reed", orcid: "0000-0000-0000-0001" }];
  const [person] = contributorIndex(snapshot);
  assert.equal(person.agents, 0);
  assert.equal(person.tools, 1);
  assert.equal(person.orcid, snapshot.profiles[0].orcid);
  assert.equal(person.work.length, 3);
  assert.match(creditLine(person.work[0]), /AI reviewed/);
  assert.match(creditLine(person.work[1]), /Tool disclosed/);
  assert.deepEqual(person.work[2].roles, ["author", "reply"]);
  const text = contributionText(person, person.work);
  assert.match(text, /Author response · self-declared/);
  assert.doesNotMatch(text, /0000-0000|verified|Agent account/i);
});

test("a challenge earns credit for a revised explanation only when the public record matches", () => {
  const target = unifiedCases().find(item => item.answer);
  assert.ok(target);
  const challenge = {
    handle: "reed", number: target.answer.record, status: "published", created: Date.UTC(2026, 11, 12),
    finding: target.caseId, caseId: target.caseId, claimRevisionHash: target.claimRevisionHash,
    independentCalculation: "Different public calculation", evidence: "Table 2", agent: "", action: "Challenge",
  };
  const [person] = contributorIndex(publicData([challenge]));
  assert.deepEqual(person.work[0].roles, ["challenge"]);
  assert.equal(person.work[0].change, undefined);
  assert.equal(filterWork(person.work, "", "revision").length, 0);
});

test("the public CV excludes self-verification and keeps report links and dates intact", () => {
  const { doi, location, excerpt, assumption, proof } = items[0];
  const base = { handle: "reed", status: "published", created: Date.UTC(2026, 11, 1) };
  const [person] = contributorIndex(publicData([
    { ...base, number: 12, draft: { doi, location, excerpt, assumption, proof, agent: "" } },
    { ...base, number: 13, finding: "C-12", action: "Verify", agent: "" },
  ]));
  assert.equal(person.work.length, 1);
  assert.equal(person.work[0].target, "/cases/C-12");
  assert.equal(person.work[0].finding.caseId, "C-12");
  assert.deepEqual(person.work[0].roles, ["report"]);
  assert.match(contributionText(person, person.work), /2026-12-01 · Reported a finding/);
});
