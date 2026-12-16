import assert from "node:assert/strict";
import { require } from "./load-engine.mjs";
const { findQuoteSpan, parseReview, findings, exportDossierMarkdown, restoreSession } = require("../src/lib/studio.ts");
const prefix = "word ".repeat(24);
for (const suffix of ["75%", "37%"]) {
  assert.equal(findQuoteSpan(prefix + "38%", prefix + suffix), null, "Reject a changed quote ending");
}
assert.deepEqual(findQuoteSpan("İ 3 of\n8", "3 of 8"), { start: 2, end: 8 });
const draft = { location: "Table 1", excerpt: "3 of 8 (75.0%)", assumption: "Unweighted counts", proof: { method: "percent", inputs: [3,8], reported: "75.0", operator: "=" } };
const paper = { title: "Test", text: draft.excerpt, doi: "", existing: [], coverage: "Excerpt" };
const response = { summary: "Check", evidence: "Replayed", limitations: "Unknown", drafts: [draft, {...draft, location:"Table 2"}, draft] };
const review = parseReview(JSON.stringify(response), "codex", "Blind review", "", paper);
assert.equal(review.drafts.length, 2);
const session = {...paper, id:"prior", reviews:[review, {...review, provider:"claude", mode:"Challenge"}]};
assert.equal(findings(session).length, 2);
assert.equal(findings(session)[0].paired, false);
session.reviews[1].mode = "Blind review";
assert.equal(findings(session)[0].paired, true);
const agySession = {...paper, id:"agy-pair", reviews:[review, {...review, provider:"agy", mode:"Blind review"}]};
assert.equal(findings(agySession)[0].paired, true);
assert.equal(restoreSession(agySession).reviews[1].provider, "agy");
const restored = restoreSession(session);
assert.notEqual(restored.id, session.id);
assert.equal(findings(restored)[0].paired, false);
assert.match(exportDossierMarkdown(restored), /Imported/);
assert.match(exportDossierMarkdown(session), /Table 2/);
assert.throws(() => restoreSession({...session, pinnedDrafts:[{...draft, proof:{...draft.proof,reported:"37.5"}}]}));
session.notes = "Private notebook";
session.reviews[0].summary = "Private transcript";
session.decisions = {[findings(session)[0].key]:"retain",[findings(session)[1].key]:"explained"};
const brief = exportDossierMarkdown(session, true);
assert.match(brief, /Table 1/);
assert.doesNotMatch(brief, /Table 2|Private|Agent Audit Log|Forensic Screen/);
assert.match(exportDossierMarkdown(session), /Private notebook/);
assert.equal(findings({...session,text:"Other paper"})[0].paired,false);
assert.equal(findQuoteSpan("13 of 8", "3 of 8"), null);
assert.equal(findQuoteSpan("p = 0.045", "p = 0.04"), null);
const repro = "The difference was not statistically significant (p = 0.21). Patients\u2019 scores fell by \u22122.1 points; p<0.05 overall.";
assert.equal(findQuoteSpan(repro, "statistically significant (p = 0.21)"), null);
assert.deepEqual(findQuoteSpan(repro, "Patients' scores fell"), { start: 61, end: 82 });
assert.deepEqual(findQuoteSpan(repro, "fell by -2.1 points"), { start: 78, end: 97 });
assert.equal(findQuoteSpan(repro, "2.1 points"), null);
assert.equal(findQuoteSpan(repro, "0.05 overall"), null);
assert.deepEqual(findQuoteSpan(repro, "not statistically significant (p = 0.21)"), { start: 19, end: 59 });
assert.deepEqual(findQuoteSpan("\u201Cpre\u2013post\u201D\u00A0(n\u2009=\u200912)", '"pre-post" (n = 12)'), { start: 0, end: 19 });
for (const dash of ["\u2010", "\u2011", "\u2012", "\u2013", "\u2212"]) {
  assert.deepEqual(findQuoteSpan(`a${dash}b`, "a-b"), { start: 0, end: 3 });
}
const ligText = "o\uFB00er: \uFB01rst \uFB02ow, o\uFB03ce, ba\uFB04e";
assert.deepEqual(findQuoteSpan(ligText, "offer"), { start: 0, end: 4 });
assert.deepEqual(findQuoteSpan(ligText, "first flow, office, baffle"), { start: 6, end: 26 });
assert.equal(findQuoteSpan("\uFB01nd", "ind"), null);
assert.equal(findQuoteSpan("Significant", "significant"), null);
for (const neg of ["not", "no", "non", "never", "without", "neither", "nor", "cannot", "didn't", "wasn\u2019t"]) {
  assert.equal(findQuoteSpan(`Result ${neg} significant`, "significant"), null);
}
assert.deepEqual(findQuoteSpan("minor effect", "effect"), { start: 6, end: 12 });
for (const lead of ["-", "\u2013", "\u2212", "<", "< ", ">", "> ", "\u2264", "\u2264 ", "\u2265", "\u2265 ", "<\u00A0", "\u2264\u2009"]) {
  assert.equal(findQuoteSpan(`p ${lead}0.05 overall`, "0.05 overall"), null);
}
assert.deepEqual(findQuoteSpan("p = 0.05 overall", "0.05 overall"), { start: 4, end: 16 });
assert.deepEqual(findQuoteSpan("2.1 points overall", "2.1 points"), { start: 0, end: 10 });
assert.deepEqual(findQuoteSpan("Arm A was not significant; Arm B was significant.", "significant"), { start: 37, end: 48 });
assert.deepEqual(findQuoteSpan("Change \u22122.1 points vs +2.1 points", "2.1 points"), { start: 23, end: 33 });
assert.deepEqual(
  [findQuoteSpan(ligText, "first flow, office, baffle"), findQuoteSpan(ligText, "first flow, office, baffle")],
  [{ start: 6, end: 26 }, { start: 6, end: 26 }],
);
const {checkNumbers, scanNumbers} = require("../src/lib/forensics/numbers.ts");
const sample = "3 of 8 (37.5%) and 3 of 8 (75.0%)";
assert.deepEqual(checkNumbers(sample).map(c => c.mismatch), [false,true]);
assert.equal(scanNumbers(sample).length, 1);
const {prompt, reviewsForThread} = require("../src/lib/studio.ts");
const blind = prompt(paper, "Blind review", "hidden question", [review], {selection:"hidden selection",playbook:"challenge"});
assert.doesNotMatch(blind, /hidden question|hidden selection|Private transcript|Challenge the prior/);
assert.deepEqual(reviewsForThread(session, "new-thread"), []);
assert.doesNotMatch(exportDossierMarkdown({...session,text:"Other paper"},true), /Table 1/);
