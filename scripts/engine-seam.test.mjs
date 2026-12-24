import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { require as tsReq } from "./load-engine.mjs";

const { auditDissertationByChapter } = tsReq(
  "../src/lib/forensics/dissertation-inventory.ts",
);

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PUBBUG_CLI = path.join(ROOT_DIR, "bin", "pubbug.mjs");
const DISSERTATION_CLI = path.join(ROOT_DIR, "bin", "dissertation.mjs");

const SAMPLE_DISSERTATION = [
  "Chapter 1: Introduction",
  "",
  "In the pilot cohort, 3 of 8 (75.0%) participants completed the task.",
  "\f",
  "Chapter 2: Methods",
  "",
  "We enrolled 40 participants; 20 of 40 (50.0%) were assigned to treatment.",
  "\f",
  "Chapter 3: Results",
  "",
  "The primary contrast yielded t(38) = 4.20, p = 0.45.",
  "\f",
  "Appendix A: Additional Tables",
  "",
  "Supplemental check: 1 of 4 (80.0%) rows exceeded threshold.",
].join("\n");

test("auditDissertationByChapter filters to requested chapterIds and skips unselected chapters", async () => {
  const report = await auditDissertationByChapter(SAMPLE_DISSERTATION, {
    filename: "sample-thesis.txt",
    chapterIds: ["ch-3"],
  });

  assert.deepEqual(report.filteredChapterIds, ["ch-3"]);
  assert.equal(report.unmatchedChapterIds, undefined);
  assert.equal(report.totals.chaptersAudited, 1);

  const audited = report.chapters.filter((c) => !c.skipped);
  assert.equal(audited.length, 1);
  assert.equal(audited[0].chapter.number, "3");
  assert.ok(audited[0].totalFlags >= 1, "Chapter 3 statcheck mismatch should be flagged");

  const ch1 = report.chapters.find((c) => c.chapter.number === "1");
  assert.ok(ch1, "Chapter 1 segment should remain in chapter listing");
  assert.equal(ch1.skipped, true);
  assert.match(ch1.skipReason ?? "", /Filtered out/i);
  assert.equal(ch1.totalFlags, 0, "Filtered-out chapters must not run detectors");
});

test("auditDissertationByChapter matches multiple chapters and reports unmatchedChapterIds", async () => {
  const report = await auditDissertationByChapter(SAMPLE_DISSERTATION, {
    filename: "sample-thesis.txt",
    chapterIds: ["1", "appendix-a", "ch-99"],
  });

  assert.equal(report.totals.chaptersAudited, 2);
  assert.deepEqual(report.unmatchedChapterIds, ["ch-99"]);
  const auditedNumbers = report.chapters
    .filter((c) => !c.skipped)
    .map((c) => c.chapter.number);
  assert.deepEqual(auditedNumbers, ["1", "A"]);
});

test("pubbug version --json exposes version, engineHash, schemaVersion, and capabilities", () => {
  const stdout = execFileSync(process.execPath, [PUBBUG_CLI, "version", "--json"], {
    encoding: "utf8",
  });
  const payload = JSON.parse(stdout);
  assert.equal(payload.name, "pubbug");
  assert.equal(typeof payload.pubbugVersion, "string");
  assert.match(payload.engineHash, /^[a-f0-9]{16}$/);
  assert.equal(payload.schemaVersion, 1);
  assert.ok(Array.isArray(payload.capabilities));
  assert.ok(payload.capabilities.includes("dissertation"));
  assert.ok(payload.capabilities.includes("dissertation-chapter-filter"));
  assert.ok(payload.capabilities.includes("verify"));

  const plain = execFileSync(process.execPath, [PUBBUG_CLI, "version"], {
    encoding: "utf8",
  });
  assert.match(plain, /pubbug \d+\.\d+\.\d+ \(engine [a-f0-9]{16}\)/);
});

test("CLI dissertation audit supports --chapter, --chapters, and exits 1 when filter matches nothing", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "pubbug-engine-seam-"));
  try {
    const draftPath = path.join(tmpDir, "thesis.txt");
    fs.writeFileSync(draftPath, SAMPLE_DISSERTATION, "utf8");

    const singleOut = execFileSync(
      process.execPath,
      [PUBBUG_CLI, "dissertation", "audit", draftPath, "--chapter", "ch-3"],
      { encoding: "utf8" },
    );
    const singleReport = JSON.parse(singleOut);
    assert.equal(singleReport.totals.chaptersAudited, 1);
    assert.deepEqual(singleReport.filteredChapterIds, ["ch-3"]);

    const multiOut = execFileSync(
      process.execPath,
      [DISSERTATION_CLI, "audit", draftPath, "--chapters", "1,A"],
      { encoding: "utf8" },
    );
    const multiReport = JSON.parse(multiOut);
    assert.equal(multiReport.totals.chaptersAudited, 2);

    const missingRes = spawnSync(
      process.execPath,
      [PUBBUG_CLI, "dissertation", "audit", draftPath, "--chapter", "ch-999"],
      { encoding: "utf8" },
    );
    assert.equal(missingRes.status, 1);
    assert.match(missingRes.stderr, /No dissertation chapters matched/i);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
