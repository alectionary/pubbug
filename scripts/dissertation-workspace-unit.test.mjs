import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import test from "node:test";
import { require as loadTs } from "./load-engine.mjs";

const {
  MANIFEST_FILENAME,
  STATE_DIRNAME,
  VALID_CHAPTER_STATUSES,
  VALID_DISAGREEMENT_STATUSES,
  VALID_MODES,
} = loadTs("@/lib/dissertation-workspace/types");
const {
  MemoryWorkspaceStore,
  resolveContainedRelPath,
  sha256Bytes,
  sha256TextAsync,
  toBase64UrlUtf8,
} = loadTs("@/lib/dissertation-workspace/workspace-store");
const { parseYaml, stringifyYaml } = loadTs("@/lib/dissertation-workspace/yaml");
const {
  aggregatePageCoverage,
  buildCoverageWarning,
  computeChapterBindingCoverage,
  extractAuditPageCoverage,
  normalizeExhibitLabel,
} = loadTs("@/lib/dissertation-workspace/provenance");
const {
  computeChapterCacheKeyAsync,
  evaluateChapterStalenessFromStore,
  hashFilesCombinedFromStore,
} = loadTs("@/lib/dissertation-workspace/hash-graph-core");
const {
  attachUpstreamStalenessFromStore,
  evaluateJobLineageFromStore,
} = loadTs("@/lib/dissertation-workspace/lineage-core");
const {
  auditIncomingBundleFromStore,
  BUNDLE_SCHEMA,
  evaluateTwoHypothesisRubric,
  scanOutboundEgress,
} = loadTs("@/lib/dissertation-workspace/gates-core");
const {
  buildCleanRehearsalEnv,
  scanProjectPreflightFromStore,
  scanScriptPreflightPure,
} = loadTs("@/lib/dissertation-workspace/preflight-core");
const { renderStandardArtifact } = loadTs("@/lib/dissertation-workspace/exporters-core");
const { renderDossierMarkdown } = loadTs("@/lib/dissertation-workspace/dossier-core");
const {
  buildPubBugHandoff,
  buildPubBugScreenHandoff,
  extractProjectReferenceIdentifiersFromStore,
  extractReferenceIdentifiers,
  normalizeDoi,
} = loadTs("@/lib/dissertation-workspace/pubbug-handoff");

const REPO_ROOT = resolve(import.meta.dirname, "..");

test("browser-pure core modules enforce zero node:*, zero Buffer, zero process.*, zero import.meta, and zero cycles", () => {
  const wsDir = join(REPO_ROOT, "src", "lib", "dissertation-workspace");
  const BROWSER_PURE = new Set([
    "src/lib/dissertation-workspace/types.ts",
    "src/lib/dissertation-workspace/workspace-store.ts",
    "src/lib/dissertation-workspace/yaml.ts",
    "src/lib/dissertation-workspace/provenance.ts",
    "src/lib/dissertation-workspace/hash-graph-core.ts",
    "src/lib/dissertation-workspace/lineage-core.ts",
    "src/lib/dissertation-workspace/gates-core.ts",
    "src/lib/dissertation-workspace/preflight-core.ts",
    "src/lib/dissertation-workspace/exporters-core.ts",
    "src/lib/dissertation-workspace/dossier-core.ts",
    "src/lib/dissertation-workspace/pubbug-handoff.ts",
  ]);

  for (const rel of BROWSER_PURE) {
    const abs = join(REPO_ROOT, rel);
    assert.ok(existsSync(abs), `Missing browser-pure module ${rel}`);
    const src = readFileSync(abs, "utf8");
    assert.equal(/from\s+["']node:/.test(src) || /import\(\s*["']node:/.test(src), false, `${rel} imports node:*`);
    assert.equal(/\bBuffer\s*\./.test(src), false, `${rel} uses Buffer.*`);
    assert.equal(/\bprocess\.(?:env|cwd|platform|versions|argv)\b/.test(src), false, `${rel} uses process.*`);
    assert.equal(/\b(?:createRequire|__dirname|__filename)\b|\brequire\s*\(|\bimport\.meta\b/.test(src), false, `${rel} uses CJS/import.meta`);

    const deps = [...src.matchAll(/(?:import|export)[\s\S]*?from\s+["'](\.[^"']+)["']/g)].map((m) => m[1]);
    for (const spec of deps) {
      let target = resolve(dirname(abs), spec);
      if (!existsSync(target) && existsSync(`${target}.ts`)) target = `${target}.ts`;
      const targetRel = relative(REPO_ROOT, target).split("\\").join("/");
      assert.ok(BROWSER_PURE.has(targetRel), `${rel} imports non-browser module ${targetRel}`);
    }
  }

  for (const f of readdirSync(wsDir).filter((name) => name.endsWith(".ts"))) {
    const src = readFileSync(join(wsDir, f), "utf8");
    assert.equal(/\bimport\.meta\b/.test(src), false, `${f} must not use import.meta`);
  }
});

test("constants, YAML round-trip, WorkspaceStore containment, and Web Crypto hashing", async () => {
  assert.equal(MANIFEST_FILENAME, "thesis.yaml");
  assert.equal(STATE_DIRNAME, ".thesis-workbench");
  assert.ok(VALID_MODES.has("author_draft"));
  assert.ok(VALID_CHAPTER_STATUSES.has("verified"));
  assert.ok(VALID_DISAGREEMENT_STATUSES.has("explained"));

  const sample = {
    schema_version: 1,
    mode: "author_draft",
    title: "Draft Thesis",
    chapters: [{ id: "ch-1", sources: ["chapters/ch1.md"], bindings: [] }],
  };
  assert.deepEqual(parseYaml(stringifyYaml(sample)), sample);

  assert.equal(resolveContainedRelPath("chapters/ch1.md"), "chapters/ch1.md");
  assert.equal(resolveContainedRelPath("../escape.txt"), null);
  assert.equal(resolveContainedRelPath("/etc/passwd"), null);

  const raw = new Uint8Array([0, 1, 65, 66, 67, 9]);
  const sub = raw.subarray(2, 5);
  assert.equal(await sha256Bytes(sub), await sha256TextAsync("ABC"));
  assert.equal(toBase64UrlUtf8("hello α"), Buffer.from("hello α", "utf8").toString("base64url"));
});

test("provenance exhibit normalization, >40% skipped-pages coverage warning, staleness, and lineage DAG", async () => {
  assert.equal(normalizeExhibitLabel("Table 3.2: Model Fit"), "table 3.2");
  assert.equal(normalizeExhibitLabel("Fig. S1"), "figure s1");

  const cov = computeChapterBindingCoverage(
    { id: "ch-1", bindings: [{ exhibit: "Table 1" }] },
    { items: [{ label: "Table 1: Main" }, { label: "Table 10: Extra" }] },
  );
  assert.equal(cov.boundCount, 1);
  assert.equal(cov.unboundCount, 1);

  const pageCov = extractAuditPageCoverage({
    pageCount: 100,
    chapters: [
      { id: "ch-1", startPage: 1, endPage: 20, skipped: false },
      { id: "refs", title: "References", startPage: 21, endPage: 100, skipped: true },
    ],
  });
  const warn = buildCoverageWarning(aggregatePageCoverage([pageCov]));
  assert.ok(warn && warn.code === "high_skipped_pages" && warn.skippedPct === 80);

  const store = new MemoryWorkspaceStore({
    "chapters/ch1.md": "# Chapter 1\n",
    "scripts/fit.R": "x <- rnorm(10)\n",
    "outputs/t1.csv": "a,b\n1,2\n",
  });
  const pinned = (await hashFilesCombinedFromStore(store, ["outputs/t1.csv"])).combinedSha256;
  const stale = await evaluateChapterStalenessFromStore(store, {
    id: "ch-1",
    status: "verified",
    sources: ["chapters/ch1.md"],
    supplements: ["scripts/fit.R"],
    bindings: [{ exhibit: "Table 1", produced_by_job: "fit", output_files: ["outputs/t1.csv"], pinned_output_sha256: pinned }],
  });
  assert.equal(stale.staleCount, 0);

  const job = {
    id: "fit",
    chapter: "ch-1",
    command: ["Rscript", "scripts/fit.R"],
    inputs: ["scripts/fit.R"],
    outputs: ["outputs/t1.csv"],
    last_run_at: "2026-12-29T00:00:00Z",
    last_inputs_sha256: "0000",
    last_command_sha256: await sha256TextAsync(JSON.stringify(["Rscript", "scripts/fit.R"])),
  };
  const lineage = await evaluateJobLineageFromStore(store, job);
  assert.equal(lineage.state, "upstream_stale");
  const attached = await attachUpstreamStalenessFromStore(store, stale, [job]);
  assert.equal(attached.bindings[0].state, "upstream_stale");
  assert.equal(attached.isStale, true);

  const key = await computeChapterCacheKeyAsync({
    chapterId: "ch-1",
    sourcesSha256: stale.sourcesCombinedSha256,
    supplementsSha256: stale.supplementsCombinedSha256,
    checks: ["audit", "inventory"],
    engineHash: "0123456789abcdef",
  });
  assert.match(key, /^[a-f0-9]{64}$/);
});

test("gates, 7-rule script preflight, exporters, dossier, and opt-in DOI + /screen handoffs", async () => {
  const secret = ["sk", "proj_abcdefghijklmnopqrstuvwxyz123456"].join("-");
  const egress = scanOutboundEgress(`Key ${secret} at /Users/alice/thesis.csv`);
  assert.equal(egress.clean, false);
  assert.match(egress.redactedText, /\[REDACTED_SECRET\]/);
  assert.match(egress.redactedText, /\[REDACTED_HOME_PATH\]/);

  assert.equal(evaluateTwoHypothesisRubric({ status: "explained", hypotheses: [] }).passed, false);

  const store = new MemoryWorkspaceStore({
    "references.bib": "@article{k, doi = {10.1038/nature12373}, note = {PMID: 32511404}}\n",
    "chapters/ch1.md": "# Private Draft\n12500\n",
    "scripts/fit.R": 'df <- read.csv("data/missing.csv")\nx <- rnorm(10)\n',
  });
  const pf = await scanProjectPreflightFromStore(store, ["scripts/fit.R"]);
  assert.ok(pf.findings.some((f) => f.rule === "unseeded_rng"));
  assert.ok(pf.findings.some((f) => f.rule === "missing_local_reference"));
  assert.equal(scanScriptPreflightPure("notes.md", "rnorm(5)").length, 0);
  const env = buildCleanRehearsalEnv({ HTTP_PROXY: "http://proxy", KEEP: "1" });
  assert.equal(env.HTTP_PROXY, undefined);
  assert.equal(env.TZ, "UTC");

  const bundleRes = await auditIncomingBundleFromStore(store, {
    schema: BUNDLE_SCHEMA,
    jobs: [{ id: "j1", chapter: "ch-1", outputs: ["outputs/not-run.csv"] }],
    disagreements: [
      {
        id: "d1",
        chapter: "ch-1",
        status: "explained",
        hypotheses: [
          { side: "ours", statement: "Check R", tested: true, outcome: "Verified formula in R" },
          { side: "draft", statement: "Typo", tested: true, outcome: "Printed mismatch" },
        ],
      },
    ],
  }, { chapters: [{ id: "ch-1", bindings: [] }], disagreements: [] });
  assert.equal(bundleRes.downgradedDisagreements.length, 1);

  const refs = await extractProjectReferenceIdentifiersFromStore(store);
  assert.deepEqual(refs.identifiers, ["10.1038/nature12373", "PMID:32511404"]);
  assert.deepEqual(extractReferenceIdentifiers("12500\n90210\n"), []);
  const screen = buildPubBugScreenHandoff({ identifiers: refs.identifiers });
  assert.equal(screen.eligible, true);
  assert.ok(screen.url.startsWith("https://pubbug.org/screen?ids="));
  assert.equal(typeof screen.urlCount, "number");
  assert.equal(typeof screen.truncatedInUrl, "boolean");
  assert.equal(typeof screen.copyPayload, "string");
  assert.equal(typeof screen.privacyNote, "string");
  assert.equal("reason" in screen, false);

  const blockedScreen = buildPubBugScreenHandoff({
    identifiers: ["10.1038/nature12373"],
    origin: "javascript:alert(1)",
  });
  assert.equal(blockedScreen.eligible, false);
  assert.equal(typeof blockedScreen.reason, "string");
  assert.equal("url" in blockedScreen, false);
  assert.equal("copyPayload" in blockedScreen, false);

  assert.equal(normalizeDoi("https://digital.library.unt.edu/ark:/67531/metadc1833419/"), "10.12794/metadc1833419");
  const blockedHandoff = buildPubBugHandoff({ doi: "", finding: { excerpt: "F(1, 437) = 4.14, p = .036" } });
  assert.equal(blockedHandoff.eligible, false);
  assert.equal(typeof blockedHandoff.reason, "string");
  assert.equal("url" in blockedHandoff, false);
  assert.equal("kind" in blockedHandoff, false);

  const handoff = buildPubBugHandoff({
    doi: "10.12794/metadc1833419",
    finding: { chapterId: "ch-1", page: 5, excerpt: "F(1, 437) = 4.14, p = .036" },
  });
  assert.equal(handoff.eligible, true);
  assert.equal(handoff.kind, "contribute");
  assert.equal(typeof handoff.url, "string");
  assert.equal(typeof handoff.draft, "object");
  assert.equal("reason" in handoff, false);
  assert.equal("studioPayload" in handoff, false);

  const studioHandoff = buildPubBugHandoff({
    doi: "10.12794/metadc1833419",
    disagreement: { id: "dis-1", exhibit: "Table 1", reported: "12.3", computed: "14.5" },
  });
  assert.equal(studioHandoff.eligible, true);
  assert.equal(studioHandoff.kind, "studio");
  assert.equal(typeof studioHandoff.url, "string");
  assert.equal(typeof studioHandoff.studioPayload, "object");
  assert.equal(studioHandoff.sourceId, "dis-1");
  assert.equal("reason" in studioHandoff, false);
  assert.equal("draft" in studioHandoff, false);

  const status = {
    manifest: { title: "Private Draft", mode: "author_draft", jobs: [], disagreements: [], blockers: [] },
    chapters: [{ id: "ch-1", title: "Chapter 1", status: "drafting", sources: ["chapters/ch1.md"], supplements: [], bindings: [], staleness: { chapterId: "ch-1", sourcesCombinedSha256: "", supplementsCombinedSha256: "", missingSources: [], missingSupplements: [], bindings: [], staleCount: 0, missingOutputCount: 0, unpinnedCount: 0, isStale: false }, openDisagreements: 0 }],
    summary: { totalChapters: 1, verified: 0, stale: 0, drafting: 1, ready: 0, planned: 0, openDisagreements: 0 },
  };
  assert.match(renderDossierMarkdown(status), /# Dissertation Verification & Reproducibility Appendix/);
  assert.match(renderStandardArtifact(status, { format: "codecheck-yml" }).content, /codecheck\.org\.uk\/spec\/config\/2\.0/);
  assert.match(renderStandardArtifact(status, { format: "codecheck-html" }).content, /<!DOCTYPE html>/);
  assert.match(renderStandardArtifact(status, { format: "ssde-readme" }).content, /# Replication Package README/);
});

test("clearing a workspace forgets files when browser storage is unavailable", async () => {
  const { IndexedDbWorkspaceStore } = loadTs("@/lib/dissertation-workspace/indexeddb-store");
  const store = new IndexedDbWorkspaceStore("private");
  await store.writeText("draft.md", "unpublished");
  assert.deepEqual(await store.listFiles(), ["draft.md"]);
  await store.clearProject();
  assert.deepEqual(await store.listFiles(), []);
  assert.equal(await store.readText("draft.md"), null);
});
