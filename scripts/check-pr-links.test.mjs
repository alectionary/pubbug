import test from "node:test";
import assert from "node:assert/strict";
import { findUnlinkedReferences, formatDeepLinkAdvisory } from "./check-pr-links.mjs";

test("flags bare PR numbers, commit SHAs, PMC IDs, DOIs, case IDs, peer file paths, and mutable branch links", () => {
  const body = [
    "Follow-up to PR `#63` (`9d0fda9`) and Commit `0e0dfd3` / PR #32.",
    "Inspected `alectionary/vibe-math@5729b77` (`formalization/abbott-ctse/paper/CORRECTIONS.md` and `.agents/skills/replication-paper/scripts/checks.py`).",
    "Audited `PMC4065234`, DOI 10.1080/02699931.2013.866936, and case PB-001.",
    "Edited [`sem-fit.ts`](https://github.com/alectionary/pubbug/blob/feat/my-branch/src/lib/forensics/sem-fit.ts).",
  ].join("\n");

  const findings = findUnlinkedReferences(body);
  assert.deepEqual(findings.prs, ["#63", "#32"]);
  assert.deepEqual(findings.commits, ["9d0fda9", "0e0dfd3", "5729b77"]);
  assert.deepEqual(findings.pmcs, ["PMC4065234"]);
  assert.deepEqual(findings.dois, ["10.1080/02699931.2013.866936"]);
  assert.deepEqual(findings.cases, ["PB-001"]);
  assert.deepEqual(findings.files, [
    "formalization/abbott-ctse/paper/CORRECTIONS.md",
    ".agents/skills/replication-paper/scripts/checks.py",
  ]);
  assert.equal(findings.mutableBlobLinks.length, 1);

  const issues = formatDeepLinkAdvisory(findings);
  assert.equal(issues.length, 7);
});

test("passes cleanly when PRs, commits, PMC IDs, DOIs, cases, and commit-pinned files are deep-linked", () => {
  const body = [
    "Follow-up to [PR #63](https://github.com/dnncha/pubbug/pull/63) ([`9d0fda9`](https://github.com/dnncha/pubbug/commit/9d0fda9)) and [PR #32](https://github.com/dnncha/pubbug/pull/32) ([`0e0dfd3`](https://github.com/dnncha/pubbug/commit/0e0dfd3)).",
    "Inspected [`alectionary/vibe-math@5729b77`](https://github.com/alectionary/vibe-math/commit/5729b77) ([`CORRECTIONS.md`](https://github.com/alectionary/vibe-math/blob/5729b77/formalization/abbott-ctse/paper/CORRECTIONS.md)).",
    "Audited [`PMC4065234`](https://pmc.ncbi.nlm.nih.gov/articles/PMC4065234/), [DOI: 10.1080/02699931.2013.866936](https://doi.org/10.1080/02699931.2013.866936), and [PB-001](https://pubbug.org/cases/PB-001).",
    "Edited [`sem-fit.ts#L10-L20`](https://github.com/alectionary/pubbug/blob/7ed3f8c983c8d4a21ec24b400a6ac1dc9da65fda/src/lib/forensics/sem-fit.ts#L10-L20) and [`docs/peer-projects.md`](https://github.com/dnncha/pubbug/blob/main/docs/peer-projects.md).",
    "Verified with `node scripts/check-packages.mjs`, `python3 scripts/netcheck.py NET.md`, and `oxlint --deny-warnings src scripts`.",
    "Color token `#1a2b3c` and UUID `550e8400-e29b-41d4-a716-446655440000` are ignored.",
    "```bash",
    "git show 9d0fda9 src/lib/forensics/sem-fit.ts # PR #63 PMC4065234",
    "```",
  ].join("\n");

  const findings = findUnlinkedReferences(body);
  assert.deepEqual(findings, {
    prs: [],
    commits: [],
    pmcs: [],
    dois: [],
    cases: [],
    files: [],
    mutableBlobLinks: [],
  });
  assert.deepEqual(formatDeepLinkAdvisory(findings), []);
});

test("ignores non-SHA hex words, pure numbers, and markdown headings", () => {
  const body = [
    "## Summary",
    "### #1 Priority",
    "Checked 12345678 records and `deadbeef` / `cascade` identifiers.",
    "Range `8196216..89fbb0f` has a bare commit range that should be flagged.",
  ].join("\n");

  const findings = findUnlinkedReferences(body);
  assert.deepEqual(findings.prs, []);
  assert.deepEqual(findings.commits, ["89fbb0f"]);
  assert.deepEqual(findings.files, []);
});

test("unfinished link labels with repeated code spans leave the citation visible", () => {
  const body = "[" + "`x` ".repeat(100) + "PR #63";
  assert.deepEqual(findUnlinkedReferences(body).prs, ["#63"]);
});
