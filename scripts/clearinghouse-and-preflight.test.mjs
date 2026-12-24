import assert from "node:assert/strict";
import { test } from "node:test";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { require } from "./load-engine.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const { unifiedCases, DETECTOR_CALIBRATIONS } = require("../src/lib/ledger.ts");
const {
  ABSENCE_IS_NOT_CLEAN_NOTE,
  CLEARINGHOUSE_SCHEMA,
  batchLookupDois,
  filterClearinghouseCases,
  formatNdjson,
} = require("../src/lib/domain/clearinghouse.ts");
const {
  PREFLIGHT_ISOLATION_GUARANTEE,
  PREFLIGHT_SCHEMA,
  buildPreflightReceipt,
  screenJatsXml,
  toSarif,
} = require("../src/lib/domain/preflight-gate.ts");

test("Clearinghouse API domain projects triage, 5-part proof standard, calibrations, and NDJSON", () => {
  assert.ok(DETECTOR_CALIBRATIONS.length >= 7);
  const all = unifiedCases(null);
  assert.ok(all.length >= 133);

  const p0Only = filterClearinghouseCases(all, { priorityTier: "P0" });
  assert.ok(p0Only.length > 0);
  for (const r of p0Only) {
    assert.equal(r.schema, CLEARINGHOUSE_SCHEMA);
    assert.equal(r.triage.priorityTier, "P0");
    assert.ok(r.proofStandard.completeness.total === 5);
  }

  const strictFpr = filterClearinghouseCases(all, { maxFpr: 0.01 });
  assert.ok(strictFpr.length > 0);
  for (const r of strictFpr) {
    const bound = r.proofStandard.calibration.fprUpper95Ci ?? r.proofStandard.calibration.empiricalFpr;
    assert.ok(typeof bound === "number" && bound <= 0.01);
  }

  const ndjson = formatNdjson(p0Only.slice(0, 3));
  const lines = ndjson.trim().split("\n");
  assert.equal(lines.length, 3);
  assert.equal(JSON.parse(lines[0]).caseId, p0Only[0].caseId);
});

test("batchLookupDois resolves known DOIs and marks absent DOIs as not clean", () => {
  const all = unifiedCases(null);
  const sampleDoi = all.find((c) => c.doi)?.doi;
  assert.ok(sampleDoi);
  const unknownDoi = "10.9999/nonexistent-paper-2026";
  const res = batchLookupDois(all, [sampleDoi, unknownDoi]);
  assert.equal(res.queried, 2);
  assert.equal(res.matched, 1);
  assert.equal(res.unmatched, 1);
  assert.equal(res.results[sampleDoi].matched, true);
  assert.ok(res.results[sampleDoi].cases.length >= 1);
  assert.equal(res.results[unknownDoi].matched, false);
  assert.equal(res.results[unknownDoi].note, ABSENCE_IS_NOT_CLEAN_NOTE);
});

test("Pre-Publication Gate screens JATS XML deterministically and emits isolated PreflightReceipt + SARIF", () => {
  const xml = `
    <article>
      <body>
        <table-wrap id="t1">
          <label>Table 1</label>
          <p>Sensitivity was 80.0% and specificity was 85.0%, with overall accuracy of 99.0%.</p>
          <p>F(1, 58) = 1.02, p = 0.001</p>
        </table-wrap>
      </body>
    </article>
  `;
  const screened = screenJatsXml(xml, "manuscript.nxml");
  assert.equal(screened.tablesExtracted, 1);
  assert.ok(screened.findings.length >= 1);

  const receipt = buildPreflightReceipt({
    targetPath: "manuscript.nxml",
    files: [{ file: "manuscript.nxml", sha256: "a".repeat(64), bytes: xml.length }],
    findings: screened.findings,
    consistent: screened.consistent,
    privacyMode: "local-cli",
  });
  assert.equal(receipt.schema, PREFLIGHT_SCHEMA);
  assert.equal(receipt.isolationGuarantee, PREFLIGHT_ISOLATION_GUARANTEE);
  assert.equal(receipt.status, "needs_review");

  const sarif = toSarif(receipt);
  assert.equal(sarif.version, "2.1.0");
  assert.equal(sarif.runs[0].results.length, screened.findings.length);
});

test("CLI pubbug preflight scans JATS XML locally and exits cleanly with receipt and SARIF", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "pubbug-preflight-"));
  const xmlPath = path.join(tmpDir, "draft.nxml");
  fs.writeFileSync(
    xmlPath,
    "<article><body><table-wrap><label>Table 2</label><p>t(28) = 0.50, p = 0.001</p></table-wrap></body></article>\n",
    "utf8",
  );
  try {
    const out = execFileSync("node", ["bin/pubbug.mjs", "preflight", xmlPath], {
      cwd: ROOT,
      encoding: "utf8",
    });
    const parsed = JSON.parse(out);
    assert.equal(parsed.schema, PREFLIGHT_SCHEMA);
    assert.equal(parsed.isolationGuarantee, PREFLIGHT_ISOLATION_GUARANTEE);
    assert.equal(parsed.filesScanned, 1);
    assert.match(parsed.files[0].sha256, /^[0-9a-f]{64}$/);
    assert.ok(parsed.flagged >= 1);

    const sarifOut = execFileSync("node", ["bin/pubbug.mjs", "preflight", xmlPath, "--sarif"], {
      cwd: ROOT,
      encoding: "utf8",
    });
    const sarif = JSON.parse(sarifOut);
    assert.equal(sarif.version, "2.1.0");
    assert.ok(sarif.runs[0].results.length >= 1);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("JATS checks require a replayable match and preserve uncertainty by segment", () => {
  for (const body of ["No numbers", "50% of 200 patients.", "Weighted 3 of 8 (37.5%)"]) {
    const scan = screenJatsXml("<article><body>" + body + "</body></article>", "draft.xml");
    assert.equal(scan.consistent, 0, body);
    assert.deepEqual(scan.review.matches, []);
  }
  const scan = screenJatsXml("<article><body><p>1 of 5 (40%).</p><table-wrap><label>Table 2</label><p>3 of 8 (37.5%)</p></table-wrap></body></article>", "draft.xml");
  assert.equal(scan.findings.length, 1);
  assert.equal(scan.consistent, 1);
  assert.equal(scan.review.matches[0].where, "Table 2");
  assert.equal(scan.review.matches[0].reason, "37.5% from the counts");
});
