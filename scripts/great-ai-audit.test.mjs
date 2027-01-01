import test from "node:test";
import assert from "node:assert/strict";
import { require } from "./load-engine.mjs";

const { buildGreatAiAuditData } = require("@/lib/great-ai-audit");

test("summary and 25 independent rechecks match live dataset with unique DOIs", () => {
  const data = buildGreatAiAuditData();
  assert.equal(data.rechecks.length, 25);
  assert.equal(data.summary.recheckedCount, 25);
  assert.equal(data.rechecks.length, data.summary.recheckedCount);

  const uniqueDois = new Set(data.rechecks.map((item) => item.doi.toLowerCase()));
  assert.equal(uniqueDois.size, 25);

  assert.equal(
    data.summary.singleSourceCount + data.summary.multiSourceCount,
    data.summary.totalPapers,
  );
  assert.equal(
    data.summary.twoSourceCount +
      data.summary.threeSourceCount +
      data.summary.fourSourceCount,
    data.summary.multiSourceCount,
  );
  assert.ok(data.summary.totalLinks >= data.summary.totalPapers);
  assert.ok(data.summary.totalSources > 0);
  assert.ok(data.summary.ledgerOverlapCount >= 0);
  assert.equal(data.summary.asOf, "2026-12-27");
  assert.equal(data.summary.briefUpdated, "2027-01-01");
  assert.match(data.summary.snapshotUrl, /^https:\/\/github\.com\//);
  assert.ok(data.ledger.totalCases >= 300);
  assert.ok(data.ledger.openScriptCases >= 300);
  assert.ok(data.ledger.correctedCases >= 1);
  assert.ok(data.ledger.retractedCases >= 1);
  assert.equal(data.ledger.overlapWithDirectory, data.summary.ledgerOverlapCount);

  for (const dossier of data.rechecks) {
    assert.ok(dossier.id.length > 0);
    assert.ok(dossier.doi.length > 0);
    assert.ok(dossier.domain.length > 0);
    assert.ok(dossier.title.length > 0);
    assert.ok(dossier.reportedLabel.length > 0);
    assert.ok(dossier.reportedValue.length > 0);
    assert.ok(dossier.calculatedLabel.length > 0);
    assert.ok(dossier.calculatedValue.length > 0);
    assert.ok(dossier.summary.length > 0);
    assert.ok(dossier.openQuestion.length > 0);
    assert.ok(dossier.journal.length > 0, dossier.id);
    assert.ok(dossier.year >= 2020, dossier.id);
    assert.ok(dossier.sourceAuditors.length > 0, dossier.id);
    assert.ok(dossier.recheckUrl.startsWith("/"), dossier.id);
    assert.ok(dossier.paperUrl.startsWith("/paper/"), dossier.id);
  }
});

test("featured 3 rechecks preserve wood, flies, and engineering anchors", () => {
  const data = buildGreatAiAuditData();
  const featured = data.rechecks.filter((item) => item.featured);
  assert.equal(featured.length, 3);
  const anchorIds = featured.map((item) => item.anchorId).toSorted();
  assert.deepEqual(anchorIds, ["engineering", "flies", "wood"]);
  for (const item of featured) {
    assert.equal(item.id, item.anchorId);
    assert.equal(item.recheckUrl, "/investigations/rechecks#" + item.id);
  }
});

test("screening funnel is monotonic with zero shifted matches", () => {
  const { funnel } = buildGreatAiAuditData();
  assert.ok(funnel.papers >= funnel.xml);
  assert.ok(funnel.papers >= funnel.tested);
  assert.ok(funnel.tested >= funnel.matched);
  assert.ok(funnel.matched >= funnel.extendedBeyond12);
  assert.equal(funnel.verifiedSecondReader, funnel.matched);
  assert.equal(funnel.shiftedMatches, 0);
  assert.ok(funnel.pairs > 0);
});

test("all 15 shoulder correlations parse within [-1, 1] and sort by descending gap", () => {
  const { shoulderCorrelations } = buildGreatAiAuditData();
  assert.equal(shoulderCorrelations.length, 15);
  for (let i = 0; i < shoulderCorrelations.length; i += 1) {
    const row = shoulderCorrelations[i];
    assert.ok(row.reported >= -1 && row.reported <= 1, row.id);
    assert.ok(row.workbook >= -1 && row.workbook <= 1, row.id);
    assert.ok(row.rounded >= -1 && row.rounded <= 1, row.id);
    assert.ok(Math.abs(row.gap - Math.abs(row.reported - row.workbook)) < 1e-12);
    assert.ok(row.pair.includes("↔"), row.pair);
    if (i > 0) {
      assert.ok(shoulderCorrelations[i - 1].gap >= row.gap);
    }
  }
  assert.equal(shoulderCorrelations[0].id, "ASES_Score--DASH_Score");
});

test("overlaps include at least 7 four-source consensus papers and top pairs", () => {
  const { overlaps, summary } = buildGreatAiAuditData();
  assert.ok(overlaps.fourSourcePapers.length >= 7);
  assert.equal(overlaps.fourSourcePapers.length, summary.fourSourceCount);
  for (const paper of overlaps.fourSourcePapers) {
    assert.ok(paper.sources.length >= 4, paper.doi);
    assert.ok(paper.linkCount >= 4, paper.doi);
    assert.ok(paper.paperUrl.endsWith("#external-reports"), paper.doi);
  }
  assert.equal(overlaps.topPairs.length, 6);
  for (let i = 1; i < overlaps.topPairs.length; i += 1) {
    assert.ok(overlaps.topPairs[i - 1].papers >= overlaps.topPairs[i].papers);
  }
});

test("topics and sources have positive counts and valid directory hrefs", () => {
  const { topics, sources, summary } = buildGreatAiAuditData();
  assert.ok(topics.length > 0);
  for (let i = 0; i < topics.length; i += 1) {
    const topic = topics[i];
    assert.ok(topic.papers > 0, topic.key);
    assert.ok(topic.sharePct >= 0 && topic.sharePct <= 100, topic.key);
    assert.ok(topic.blurb.length > 0, topic.key);
    assert.equal(topic.href, "/investigations/rechecks?topic=" + topic.key);
    if (i > 0) assert.ok(topics[i - 1].papers >= topic.papers);
  }

  assert.equal(sources.length, summary.totalSources);
  for (let i = 0; i < sources.length; i += 1) {
    const src = sources[i];
    assert.ok(src.papers > 0, src.name);
    assert.ok(src.links >= src.papers, src.name);
    assert.ok(src.focus.length > 0, src.name);
    assert.equal(
      src.href,
      "/investigations/rechecks?source=" + encodeURIComponent(src.name),
    );
    if (i > 0) assert.ok(sources[i - 1].papers >= src.papers);
  }
});

test("years span 2010–2026 with peak matching max bucket and seed controls/artifacts populated", () => {
  const data = buildGreatAiAuditData();
  const { years, seedControls, artifacts } = data;
  assert.equal(years.recent.length, 17);
  assert.equal(years.recent[0].year, 2010);
  assert.equal(years.recent[years.recent.length - 1].year, 2026);

  let maxBucket = years.recent[0];
  for (let i = 0; i < years.recent.length; i += 1) {
    const bucket = years.recent[i];
    assert.equal(bucket.year, 2010 + i);
    assert.equal(bucket.href, "/investigations/rechecks?period=year-" + bucket.year);
    if (bucket.papers > maxBucket.papers) maxBucket = bucket;
  }
  assert.equal(years.peakYear, maxBucket.year);
  assert.equal(years.peakPapers, maxBucket.papers);
  assert.ok(years.earlierCount > 0);

  assert.equal(seedControls.length, 4);
  for (const item of seedControls) {
    assert.ok(item.matchedCount > item.controlCount, item.id);
    assert.ok(item.matchedCount <= item.totalCount, item.id);
  }

  assert.equal(artifacts.length, 9);
  assert.strictEqual(buildGreatAiAuditData(), data);
});

test("top journals aggregate canonical names, capture open-data share, and match directory filter", () => {
  const { searchReports } = require("@/lib/report-search");
  const { journals, summary } = buildGreatAiAuditData();
  assert.equal(journals.top.length, 10);
  assert.ok(journals.totalUnique > 100);
  assert.ok(journals.withJournalCount > 0 && journals.withJournalCount <= summary.totalPapers);
  assert.ok(journals.topTenSharePct > 20 && journals.topTenSharePct < 100);
  assert.equal(journals.top[0].name, "Nature Communications");
  assert.ok(journals.top[0].papers > 2000);

  for (let i = 0; i < journals.top.length; i += 1) {
    const entry = journals.top[i];
    assert.ok(entry.papers > 0, entry.name);
    assert.ok(entry.openDataNote.length > 0, entry.name);
    assert.equal(
      entry.href,
      "/investigations/rechecks?journal=" + encodeURIComponent(entry.name),
    );
    if (i > 0) {
      assert.ok(journals.top[i - 1].papers >= entry.papers);
    }
    const found = searchReports({ journal: entry.name, limit: "5" });
    assert.ok(found.total >= entry.papers, entry.name);
  }
});
