import test from "node:test";
import assert from "node:assert/strict";
import { require } from "./load-engine.mjs";

const {
  externalReports,
  reportDirectory,
  scanTotals,
  externalBrief,
} = require("@/lib/external-reports");
const { rechecks } = require("@/lib/rechecks");

test("paper aliases join independent reports without merging review states", () => {
  const wood = externalReports("https://doi.org/10.1038/S41467-024-55782-X");
  assert.deepEqual(wood, externalReports("PMC11718251"));
  assert.deepEqual(wood, externalReports("PMID:" + wood.pmid));
  assert.deepEqual(
    wood.links.map((l) => l.source),
    ["Blacklight", "Metascience Observatory", "Audit Science"],
  );
  assert.match(externalBrief(wood), /AI only/);
  assert.match(externalBrief(wood), /finding\/4634/);
  assert.match(wood.recheck.title, /80 wood/);
  assert.equal(externalReports("10.1038/s41467-024-55782-x-more"), null);
});

test("only reviewed comparisons receive a replay, even when other sources overlap", () => {
  for (const r of rechecks) {
    assert.ok(externalReports(r.doi).recheck.url.endsWith("#" + r.id));
    assert.ok(r.paragraphs.length >= 3);
  }
  assert.equal(
    externalReports("doi-10-1038-s41598-026-56297-9").links[1].source,
    "X discussion",
  );
  assert.equal(externalReports("10.18632/oncotarget.2890").recheck, null);
  assert.equal(
    reportDirectory.filter((p) => externalReports(p.doi || p.pmid)?.recheck)
      .length,
    25,
  );
  const followups = rechecks.filter((r) => r.script === "/recheck-eight.py");
  assert.equal(new Set(followups.map((r) => r.doi)).size, 8);
  for (const r of followups) {
    assert.ok(r.sources.some((url) => url.endsWith(".xml")));
    assert.match(r.paragraphs.join(" "), /Metascience Observatory/);
    assert.ok(externalReports(r.doi).links.some((l) => l.source === "Metascience Observatory"));
  }
  const shoulder = externalReports("PMC13577524");
  assert.equal(shoulder.links[0].source, "Blacklight");
  assert.match(shoulder.recheck.url, /#shoulder$/);
  assert.match(shoulder.recheck.title, /15 correlations/);
  assert.equal(scanTotals.papers, 1273);
  assert.equal(scanTotals.tested, 575);
  assert.equal(scanTotals.matched, 34);
  assert.match(
    externalReports("10.1371/journal.pgph.0006354").recheck.url,
    /#observations/,
  );
});

test("all indexed source links are HTTPS and retrievable by paper identifier", () => {
  let audits = 0;
  for (const p of reportDirectory) {
    const found = externalReports(p.doi || p.pmid);
    assert.deepEqual(found.links, p.links);
    for (const l of p.links) {
      assert.equal(new URL(l.url).protocol, "https:");
      if (l.source === "Audit Science") audits++;
    }
  }
  assert.equal(audits, 9864);
});

test("the paper API keeps external leads out of published cases and scan passes", async () => {
  const { NextRequest } = require("next/server");
  const { handlePaperRecordRequest } = require("@/lib/paper-record-response");
  const doi = "10.1038/s41598-026-56297-9";
  const request = new NextRequest(
    "https://pubbug.org/api/paper-record/" + doi + "?live=0",
  );
  const response = await handlePaperRecordRequest(request, doi);
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.external_reports.links.length, 2);
  assert.match(body.external_reports.recheck.url, /#engineering/);
  assert.equal(body.cases.length, 0);
  assert.equal(body.external_reports.screening, null);
  assert.equal(body.epistemic_standing, "no_claims_reviewed");
  const text = await handlePaperRecordRequest(request, doi, "txt");
  assert.match(await text.text(), /academia_ethic/);
});
