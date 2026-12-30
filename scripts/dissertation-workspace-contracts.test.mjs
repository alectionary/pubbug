import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { zipSync } from "fflate";
import { require } from "./load-engine.mjs";

const { InProcessPubBugEngineAdapter } = require("@/lib/dissertation-workspace/engine-adapter");
const { MemoryWorkspaceStore } = require("@/lib/dissertation-workspace/workspace-store");
const { NodeWorkspaceStore } = require("@/lib/dissertation-workspace/node-workspace-store");
const { evaluateChapterStalenessFromStore } = require("@/lib/dissertation-workspace/hash-graph-core");
const { scanProjectPreflightFromStore } = require("@/lib/dissertation-workspace/preflight-core");
const {
  buildPubBugHandoff,
  extractProjectReferenceIdentifiersFromStore,
} = require("@/lib/dissertation-workspace/pubbug-handoff");
const { initProject, loadManifest, saveManifest } = require("@/lib/dissertation-workspace/manifest");
const {
  getProjectStatus,
  rehearseDeclaredJob,
  runAdHocFileCheck,
  runChecks,
  runDeclaredJob,
  verifyChapter,
} = require("@/lib/dissertation-workspace/orchestrator");
const { exportDossier } = require("@/lib/dissertation-workspace/dossier");
const { exportStandardArtifact } = require("@/lib/dissertation-workspace/exporters");
const { createProjectFromUrl } = require("@/lib/dissertation-workspace/hub");
const { decodeDraftHandoff, decodeStudioImport } = require("@/lib/handoff");

function escapeXml(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function buildSyntheticDocx(paragraphs) {
  const body = paragraphs
    .map((p) => `<w:p><w:r><w:t>${escapeXml(p)}</w:t></w:r></w:p>`)
    .join("");
  const docXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
    `<w:body>${body}</w:body></w:document>`;
  return Buffer.from(zipSync({ "word/document.xml": Buffer.from(docXml, "utf8") }));
}

async function withTempDir(prefix, fn) {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  try {
    return await fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("InProcessPubBugEngineAdapter satisfies all 7 contract methods including .docx extraction", async () => {
  await withTempDir("pubbug-dw-adapter-", async (dir) => {
    const adapter = new InProcessPubBugEngineAdapter();
    const info = await adapter.getEngineInfo();
    assert.equal(info.name, "pubbug");
    assert.match(info.engineHash, /^[a-f0-9]{16}$/);
    for (const cap of [
      "verify",
      "dissertation",
      "dissertation-chapter-filter",
      "dissertation-workspace",
      "offline-lock",
      "lean-audit",
      "pdf-links",
    ]) {
      assert.ok(info.capabilities.includes(cap), `Missing capability ${cap}`);
    }

    const docxPath = join(dir, "draft.docx");
    writeFileSync(
      docxPath,
      buildSyntheticDocx([
        "Chapter 1: Methods",
        "Table 1.1: Baseline Measures for N = 80 Participants",
        "In the primary comparison, t(38) = 4.20, p = 0.45.",
      ]),
    );
    const inv = await adapter.dissertationInventory(docxPath);
    assert.ok(inv.chapters.length >= 1);
    assert.ok(inv.items.some((i) => /Table\s+1\.1/i.test(i.label)));

    const audit = await adapter.dissertationAudit(docxPath);
    assert.equal(audit.exitCode, 0);
    assert.ok(audit.report.totals.totalFlags >= 1);

    await assert.rejects(() =>
      adapter.dissertationAudit(docxPath, { chapterIds: ["nonexistent-chapter-999"] }),
    );

    const leanDir = join(dir, "lean");
    mkdirSync(leanDir, { recursive: true });
    writeFileSync(join(leanDir, "Main.lean"), "theorem t : True := by\n  sorry\n", "utf8");
    const leanStrict = await adapter.leanAudit(leanDir, { strict: true });
    assert.equal(leanStrict.exitCode, 2);
    assert.equal(leanStrict.report.clean, false);

    const badMd = join(dir, "flagged.md");
    writeFileSync(badMd, "Primary outcome gave t(38) = 4.20, p = 0.45 and 3 of 8 (75.0%) passed.\n");
    const verified = await adapter.verifyPath(badMd);
    assert.equal(verified.exitCode, 1);
    assert.equal(verified.report.schema, "pubbug.preflight.v1");
    assert.ok(verified.report.flagged >= 1);
  });
});

test("NodeWorkspaceStore and MemoryWorkspaceStore maintain strict parity and symlink containment", async () => {
  await withTempDir("pubbug-dw-stores-", async (dir) => {
    const projectDir = join(dir, "proj");
    const outsideFile = join(dir, "secret.txt");
    mkdirSync(join(projectDir, "scripts"), { recursive: true });
    mkdirSync(join(projectDir, "outputs"), { recursive: true });
    writeFileSync(outsideFile, "TOP_SECRET", "utf8");
    symlinkSync(outsideFile, join(projectDir, "escape.txt"));

    const files = {
      "ch1.md": "See DOI 10.1234/example.2026 and PMID: 12345678.",
      "scripts/run.R": 'setwd("/Users/alice/private")\nread.csv("outputs/data.csv")\n',
      "outputs/data.csv": "x,y\n1,2\n",
    };
    for (const [rel, content] of Object.entries(files)) {
      writeFileSync(join(projectDir, rel), content, "utf8");
    }

    const nodeStore = new NodeWorkspaceStore(projectDir);
    const memStore = new MemoryWorkspaceStore(files);

    assert.equal(await nodeStore.exists("escape.txt"), false);
    assert.equal(nodeStore.hasSync("escape.txt"), false);
    assert.equal(await nodeStore.readText("../secret.txt"), null);

    const ch = {
      id: "ch-1",
      title: "Ch 1",
      status: "drafting",
      sources: ["ch1.md"],
      supplements: ["scripts/run.R"],
      checks: ["inventory", "audit"],
      bindings: [{ exhibit: "Table 1", output_files: ["outputs/data.csv"], pinned_output_sha256: "" }],
      lean_dirs: [],
    };
    const [nodeStale, memStale] = await Promise.all([
      evaluateChapterStalenessFromStore(nodeStore, ch),
      evaluateChapterStalenessFromStore(memStore, ch),
    ]);
    assert.deepEqual(nodeStale, memStale);

    const [nodePre, memPre] = await Promise.all([
      scanProjectPreflightFromStore(nodeStore, ["scripts/run.R"]),
      scanProjectPreflightFromStore(memStore, ["scripts/run.R"]),
    ]);
    assert.deepEqual(nodePre, memPre);

    const [nodeRefs, memRefs] = await Promise.all([
      extractProjectReferenceIdentifiersFromStore(nodeStore, { candidatePaths: ["ch1.md"] }),
      extractProjectReferenceIdentifiersFromStore(memStore, { candidatePaths: ["ch1.md"] }),
    ]);
    assert.deepEqual(nodeRefs, memRefs);
    assert.ok(nodeRefs.identifiers.includes("10.1234/example.2026"));
    assert.ok(nodeRefs.identifiers.includes("PMID:12345678"));
  });
});

test("Ad hoc no-DOI self-audit, stateful chapter verification, determinism rehearsal, and exports", async () => {
  await withTempDir("pubbug-dw-flow-", async (dir) => {
    const draftPath = join(dir, "chapter1.md");
    writeFileSync(
      draftPath,
      [
        "# Chapter 1: Preliminary Results",
        "Table 1.1: Baseline",
        "We tested 50 of 100 (50.0%) participants and found t(38) = 4.20, p = 0.45.",
      ].join("\n"),
      "utf8",
    );

    const adhoc = await runAdHocFileCheck(draftPath);
    assert.equal(adhoc.adhoc, true);
    assert.equal(adhoc.mode, "author_draft");
    assert.ok(adhoc.totalFlags >= 1);
    assert.equal(existsSync(join(dir, "thesis.yaml")), false);

    writeFileSync(
      join(dir, "compute.mjs"),
      'import { writeFileSync, mkdirSync } from "node:fs"; mkdirSync("outputs", { recursive: true }); writeFileSync("outputs/summary.csv", "a,b\\n1,2\\n");\n',
      "utf8",
    );
    await initProject(dir, { mode: "author_draft" });
    const { manifest } = await loadManifest(dir);
    const chId = manifest.chapters[0].id;
    manifest.jobs.push({
      id: "build-summary",
      chapter: chId,
      runtime: "local_shell",
      command: [process.execPath, "compute.mjs"],
      inputs: ["compute.mjs"],
      outputs: ["outputs/summary.csv"],
      design_count: 1,
      run_count: 0,
      seeds_detected: true,
    });
    manifest.chapters[0].bindings.push({
      exhibit: "Table 1.1",
      produced_by_job: "build-summary",
      output_files: ["outputs/summary.csv"],
      pinned_output_sha256: "",
    });
    await saveManifest(dir, manifest);

    await assert.rejects(() => runDeclaredJob(dir, "build-summary", { approve: false }));
    const runLog = await runDeclaredJob(dir, "build-summary", { approve: true });
    assert.equal(runLog.exitCode, 0);

    const rehearsal = await rehearseDeclaredJob(dir, "build-summary", { approve: true });
    assert.equal(rehearsal.deterministic, true);

    const report = await runChecks(dir, { useCache: false });
    assert.ok(report.rollup.totalFlags >= 1);

    const verified = await verifyChapter(dir, chId);
    assert.equal(verified.status, "verified");
    assert.equal(verified.pinnedBindings, 1);

    const dossier = await exportDossier(dir);
    assert.match(dossier.markdown, /Dissertation Verification & Reproducibility Appendix/i);

    const cc = await exportStandardArtifact(dir, { format: "codecheck-yml" });
    assert.match(cc.content, /codecheck|manifest:/i);
    const ssde = await exportStandardArtifact(dir, { format: "ssde-readme" });
    assert.match(ssde.content, /Data Availability|Computational/i);

    const status = await getProjectStatus(dir);
    const finding = report.chapters[0]?.findings?.[0];
    const blockedHandoff = buildPubBugHandoff({
      doi: status.manifest.doi,
      mode: status.manifest.mode,
      title: status.manifest.title,
      finding,
    });
    assert.equal(blockedHandoff.eligible, false);

    const liveHandoff = buildPubBugHandoff({
      doi: "10.1234/pubbug.2026.01",
      mode: "external_replication",
      title: status.manifest.title,
      finding,
    });
    assert.equal(liveHandoff.eligible, true);
    if (liveHandoff.kind === "contribute") {
      const draftParsed = decodeDraftHandoff(new URL(liveHandoff.url).hash);
      assert.ok(draftParsed, "contributeUrl hash must parse cleanly via PubBug's live DraftSchema");
      assert.equal(draftParsed.doi, "10.1234/pubbug.2026.01");
    } else {
      const studioParsed = decodeStudioImport(new URL(liveHandoff.url).hash);
      assert.ok(studioParsed, "studioUrl hash must parse cleanly via PubBug's live StudioImportSchema");
      assert.equal(studioParsed.doi, "10.1234/pubbug.2026.01");
    }
  });
});

test("createProjectFromUrl supports opt-in OpenAlex + fetchpdf recovery and respects PUBBUG_OFFLINE_ONLY=1", async () => {
  await withTempDir("pubbug-dw-hub-", async (dir) => {
    const fakePdf = Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n");
    const adapter = {
      async getEngineInfo() {
        return {
          name: "pubbug",
          pubbugVersion: "test",
          engineHash: "0123456789abcdef",
          schemaVersion: 1,
          capabilities: ["verify", "dissertation", "dissertation-chapter-filter"],
          resolvedPath: "in-process",
        };
      },
      async dissertationInventory() {
        return { chapters: [], items: [], statements: [], seeds: [], sourceSha256: "a".repeat(64) };
      },
      async dissertationAudit() {
        return { exitCode: 0, report: { chapters: [], totals: { totalFlags: 0, consistentChecks: 0 } } };
      },
      async verifyPath() {
        return { exitCode: 0, report: { findings: [] }, stderr: "" };
      },
      async validateCoverage() {
        return { exitCode: 0, validation: { valid: true } };
      },
      async leanAudit() {
        return { exitCode: 0, report: { clean: true, findings: [] } };
      },
      async pdfLinksAudit() {
        return { exitCode: 0, report: { clean: true, findings: [] } };
      },
    };

    const fetch403 = async (url) => {
      if (String(url).includes("api.openalex.org")) {
        return new Response(
          JSON.stringify({
            id: "https://openalex.org/W42",
            title: "Recovered Published Dissertation",
            best_oa_location: { pdf_url: "https://repo.example.edu/dissertation.pdf" },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      if (String(url) === "https://repo.example.edu/dissertation.pdf") {
        return new Response(fakePdf, {
          status: 200,
          headers: { "content-type": "application/pdf" },
        });
      }
      return new Response("Forbidden", { status: 403 });
    };

    await assert.rejects(() =>
      createProjectFromUrl({
        workspaceDir: dir,
        inputUrl: "10.1234/offline-test.2026",
        adapter,
        fetchImpl: fetch403,
        env: { PUBBUG_OFFLINE_ONLY: "1" },
      }),
    );

    const res = await createProjectFromUrl({
      workspaceDir: dir,
      inputUrl: "10.1234/oa-test.2026",
      adapter,
      fetchImpl: fetch403,
      env: {},
    });
    assert.equal(res.recoverySource, "openalex_best_oa");
    assert.equal(res.manifest.doi, "10.1234/oa-test.2026");
  });
});

test("verification follows the pinned draft", async () => {
  await withTempDir("pubbug-pin-", async (dir) => {
    const draft = join(dir, "draft.md");
    writeFileSync(draft, "# Initial draft");
    await initProject(dir, { mode: "author_draft" });
    const { manifest } = await loadManifest(dir);
    await verifyChapter(dir, manifest.chapters[0].id);
    assert.equal((await getProjectStatus(dir)).summary.verified, 1);
    writeFileSync(draft, "# Revised draft");
    const status = await getProjectStatus(dir);
    assert.equal(status.summary.verified, 0);
    assert.equal(status.chapters[0].status, "stale");
    assert.equal(status.chapters[0].staleness.isStale, true);
  });
});

test("a proof edit invalidates cached chapter checks", async () => {
  await withTempDir("pubbug-proof-", async (dir) => {
    writeFileSync(join(dir, "draft.md"), "# Draft");
    mkdirSync(join(dir, "proofs"));
    const proof = join(dir, "proofs", "Example.lean");
    writeFileSync(proof, "example : True := by trivial");
    await initProject(dir, { mode: "author_draft" });
    const { manifest } = await loadManifest(dir);
    manifest.chapters[0].lean_dirs = ["proofs"];
    await saveManifest(dir, manifest);
    const adapter = new InProcessPubBugEngineAdapter();
    let audits = 0;
    adapter.leanAudit = async () => {
      audits += 1;
      return { exitCode: 0, report: { findings: audits === 1 ? [] : [{ rule: "missing proof" }] } };
    };
    const check = async () => (await runChecks(dir, { adapter, useCache: true })).chapters[0];
    assert.equal((await check()).cached, false);
    assert.equal((await check()).cached, true);
    writeFileSync(proof, "example : True := by sorry");
    const changed = await check();
    assert.equal(changed.cached, false);
    assert.ok(changed.findings.some((f) => f.label === "missing proof"));
    assert.equal(audits, 2);
  });
});
