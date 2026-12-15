import { test } from "node:test";
import assert from "node:assert/strict";
import { require } from "./load-engine.mjs";

const { scanNumbers } = require("../src/lib/forensics/numbers.ts");
const { resolvePaperInput } = require("../src/lib/forensics/paper-fetch.ts");

for (const [sentence, expected] of [
  ["99.7% of 52 patients", [52]],
  ["Of the 52 enrolled patients, 99.7% responded.", [52]],
  ["GA (n = 52). GA: 99.7%", [52]],
  ["GA (n = 52)\tCS (n = 66)\nGA versus CS (99.7% vs. 50%)", [52]],
  ["66 (56%) CS and 52 (44%) GA. 99.7% in GA", [52]],
  ["GA (n = 52). GA (n = 500). GA: 99.7%", []],
  ["GA (n = 52). GA: 33.3%", []],
  ["Of 52 patients, 95% CI was narrow.", []],
  ["Unweighted 99.7% of 52 patients", [52]],
  ["Weighted 99.7% of 52 patients", []],
  ["Approximately 99.7% of 52 patients", []],
  ["66.6% of 3 participants", []],
  ["Of 52 patients, 98.0% of the 50 respondents agreed.", []],
  ["We enrolled 52 patients. We observed 99.7% sensitivity.", []],
]) {
  test(sentence, () => {
    const findings = scanNumbers(sentence);
    assert.deepEqual(
      findings.map((f) => f.proof.inputs[0]),
      expected,
    );
    for (const f of findings) assert.ok(sentence.includes(f.excerpt));
  });
}

test("all rounded and truncated counts survive extraction at printed precision", () => {
  for (let n = 2; n <= 40; n++) {
    for (let k = 0; k <= n; k++) {
      for (const quantize of [Math.round, Math.floor]) {
        const pct = (quantize((1000 * k) / n) / 10).toFixed(1);
        assert.deepEqual(scanNumbers(pct + "% of " + n + " patients"), []);
      }
    }
  }
});

const xml = (id) =>
  '<article><article-id pub-id-type="pmc">' +
  id +
  "</article-id><body><table><tr><td>GA</td><td>99.7&#37;</td></tr></table><ref-list>unrelated</ref-list></body></article>";

function providers(t, replies) {
  t.mock.method(globalThis, "fetch", async (url) => {
    const [fragment, response] = replies.shift() ?? [];
    assert.ok(url.includes(fragment), url);
    return response;
  });
  t.after(() => assert.equal(replies.length, 0));
}

test("ID conversion, retry, wrong article rejection and Europe PMC table recovery", async (t) => {
  providers(t, [
    ["openalex", Response.json({})],
    ["crossref", Response.json({})],
    ["idconv", Response.json({ records: [{ pmcid: "PMC123" }] })],
    ["BioC_json", new Response(null, { status: 503 })],
    ["BioC_json", new Response(null, { status: 404 })],
    ["efetch", new Response(xml("456").replace("GA", "wrong".repeat(500)))],
    ["fullTextXML", new Response(xml("123"))],
  ]);
  const paper = await resolvePaperInput("10.1234/test");
  assert.match(paper.fullTextSource, /Europe PMC/);
  assert.equal(paper.fullTextExcerpt, "GA\t99.7%");
});

test("HTML error pages cannot be reported as full text", async (t) => {
  providers(t, [
    ["openalex", Response.json({ ids: { pmcid: "PMC123" } })],
    ["crossref", Response.json({ message: { abstract: "Summary" } })],
    ["BioC_json", new Response("bad json")],
    ["efetch", new Response("<html>" + "error".repeat(500) + "</html>")],
    ["fullTextXML", new Response(null, { status: 403 })],
  ]);
  const paper = await resolvePaperInput("10.1234/test");
  assert.equal(paper.fullTextExcerpt, "Summary");
  assert.match(paper.fullTextFallbackReason, /BioC.*efetch.*Europe PMC.*403/);
});
