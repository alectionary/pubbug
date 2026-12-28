import assert from "node:assert/strict";
import test from "node:test";
import { execFileSync, spawn } from "node:child_process";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { require } from "./load-engine.mjs";

const { parseReferenceFile } = require("../src/lib/forensics/bibtex.ts");
const dossier = require("../src/lib/dossier.ts");
const studio = require("../src/lib/studio.ts");
const studioScan = require("../src/lib/studio-scan.ts");

test("parseReferenceFile extracts identifiers from BibTeX and RIS exports", () => {
  const bib = `
@article{smith2024,
  title = {Evaluating {Biomedical} Models},
  journal = {Nature Medicine},
  year = {2024},
  doi = {10.1038/s41591-024-00001-x}
}
@misc{doe2025,
  title = {Preprint Check},
  eprint = {2501.01234},
  archivePrefix = {arXiv},
  year = {2025}
}
`;
  const parsedBib = parseReferenceFile(bib);
  assert.equal(parsedBib.format, "bibtex");
  assert.equal(parsedBib.totalEntries, 2);
  assert.deepEqual(parsedBib.identifiers, [
    "10.1038/s41591-024-00001-x",
    "arXiv:2501.01234",
  ]);
  assert.equal(parsedBib.references[0].title, "Evaluating Biomedical Models");

  const ris = [
    "TY  - JOUR",
    "TI  - Clinical Trial Outcomes",
    "JO  - Lancet",
    "PY  - 2023",
    "DO  - 10.1016/S0140-6736(23)00001-1",
    "ER  - ",
  ].join("\n");
  const parsedRis = parseReferenceFile(ris);
  assert.equal(parsedRis.format, "ris");
  assert.equal(parsedRis.totalEntries, 1);
  assert.deepEqual(parsedRis.identifiers, ["10.1016/S0140-6736(23)00001-1"]);
});

test("summarizeVerification and exportWorkflowReport support scientist workflows", () => {
  const session = {
    id: "sess-1",
    title: "Draft Manuscript",
    doi: "10.1000/example",
    text: "Group A had 3 of 8 (37.5%) responders and Group B had 3 of 8 (75.0%) responders. t(28) = 2.45, p = .021.",
    coverage: "Full manuscript draft",
    existing: [],
    workflow: "presubmit",
    dossierSummary: "Spreadsheet (source.csv): 1 sheet(s), 0 formula cells, 1 anomaly flag(s).",
    notes: "Confirm Table 1 denominator for Group B.",
    reviews: [],
    pinnedDrafts: [
      {
        doi: "10.1000/example",
        location: "Table 1",
        excerpt: "3 of 8 (75.0%)",
        assumption: "Assumes unweighted integer counts.",
        agent: "pubbug-local",
        proof: { method: "percent", inputs: [3, 8], operator: "=", reported: "75.0" },
      },
    ],
    decisions: {},
  };

  const scan = studioScan.scanStudioSource(session);
  const receipt = studio.summarizeVerification(session, scan);
  assert.ok(receipt.consistent >= 2);
  assert.ok(receipt.flagged >= 1);
  assert.equal(receipt.pending, 1);

  const presubmit = studio.exportWorkflowReport(session, "presubmit", scan);
  assert.match(presubmit, /Pre-Submission Verification Receipt/);
  assert.match(presubmit, /consistent calculations reproduced/);
  assert.match(presubmit, /Attached source data/);

  session.decisions[studio.findingKey(session.pinnedDrafts[0])] = "retain";
  const referee = studio.exportWorkflowReport(session, "peer-review");
  assert.match(referee, /Peer Review Quantitative Verification Notes/);
  assert.match(referee, /Question for authors/);
  assert.doesNotMatch(referee, /\bfraud\b|\bfabricat/i);

  const authorQuery = studio.exportWorkflowReport(session, "author-query");
  assert.match(authorQuery, /Dear Authors/);

  const pubpeer = studio.exportWorkflowReport(session, "pubpeer");
  assert.match(pubpeer, /do not infer intent or cause/i);

  const builtPrompt = studio.prompt(session, "Audit", "", [], { playbook: "presubmit" });
  assert.match(builtPrompt, /attachedEvidenceSummary/);
  assert.match(builtPrompt, /pre-submission check/i);
});

test("pubbug verify CLI audits local manuscript folders offline and honors --ci", async () => {
  const work = await mkdtemp(join(tmpdir(), "pubbug-verify-"));
  try {
    await writeFile(join(work, "clean.tex"), "We observed 3 of 8 (37.5%) and t(28) = 2.45, p = .021.\n");
    const cleanOut = execFileSync(process.execPath, ["bin/pubbug.mjs", "verify", join(work, "clean.tex"), "--ci"], {
      encoding: "utf8",
    });
    const cleanJson = JSON.parse(cleanOut);
    assert.equal(cleanJson.status, "clean");
    assert.ok(cleanJson.consistent >= 2);
    assert.equal(cleanJson.flagged, 0);

    await writeFile(join(work, "draft.tex"), "Group B had 3 of 8 (75.0%) responders.\n");
    await writeFile(join(work, "train.py"), "X_s = StandardScaler().fit_transform(X)\nX_tr, X_te = train_test_split(X_s)\n");
    await writeFile(join(work, "refs.bib"), "@article{a, title={T}, doi={10.1055/a-2870-7457}}\n");

    let exitCode = 0;
    let output = "";
    try {
      output = execFileSync(process.execPath, ["bin/pubbug.mjs", "verify", work, "--ci"], {
        encoding: "utf8",
      });
    } catch (e) {
      exitCode = e.status;
      output = e.stdout;
    }
    assert.equal(exitCode, 1);
    const flaggedJson = JSON.parse(output);
    assert.equal(flaggedJson.status, "needs_review");
    assert.ok(flaggedJson.flagged >= 2);
    assert.equal(flaggedJson.bibIdentifierCount, 1);
  } finally {
    await rm(work, { recursive: true, force: true });
  }
});

test("public/mcp.tgz standalone runs check_local_bibtex, audit_local_dossier, and run_bunsen_detector", async () => {
  const work = await mkdtemp(join(tmpdir(), "pubbug-mcp-dossier-"));
  try {
    execFileSync("tar", ["-xzf", "public/mcp.tgz", "-C", work]);
    const bibPath = join(work, "library.bib");
    const texPath = join(work, "paper.tex");
    await writeFile(bibPath, "@article{k1, title={Test}, doi={10.1038/s41467-024-49308-8}}\n");
    await writeFile(texPath, "We found t(28) = 2.45, p = .021 and M = 3.45 (n = 8).\n");

    const mcpBin = join(work, "package", "mcp.mjs");
    const child = spawn(process.execPath, [mcpBin], {
      cwd: work,
      env: { ...process.env, PUBBUG_API_URL: "http://127.0.0.1:9", BUNSEN_FORENSICS_DIR: join(work, "missing-bunsen") },
      stdio: ["pipe", "pipe", "pipe"],
    });

    const lines = [];
    let stdoutBuf = "";
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      stdoutBuf += chunk;
      const parts = stdoutBuf.split("\n");
      stdoutBuf = parts.pop() ?? "";
      for (const p of parts) {
        if (p.trim()) lines.push(JSON.parse(p));
      }
    });

    const requests = [
      { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "check_local_bibtex", arguments: { filePath: bibPath } } },
      { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "audit_local_dossier", arguments: { targetPath: work } } },
      { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "run_bunsen_detector", arguments: { detector: "scan_github_ml", targetPath: work } } },
    ];
    child.stdin.end(requests.map((r) => JSON.stringify(r)).join("\n") + "\n");
    await new Promise((resolve) => child.once("close", resolve));

    assert.equal(lines.length, 3);
    const bibOut = JSON.parse(lines[0].result.content[0].text);
    assert.deepEqual(bibOut.identifiers, ["10.1038/s41467-024-49308-8"]);

    const dossierOut = JSON.parse(lines[1].result.content[0].text);
    assert.ok(dossierOut.filesScanned >= 2);
    assert.equal(dossierOut.bibFiles.length, 1);
    assert.ok(dossierOut.receipt.consistent >= 1);
    assert.ok(dossierOut.receipt.flagged >= 1);

    const bunsenOut = JSON.parse(lines[2].result.content[0].text);
    assert.equal(bunsenOut.detector, "scan_github_ml");
    assert.equal(typeof bunsenOut.available, "boolean");
  } finally {
    await rm(work, { recursive: true, force: true });
  }
});

function makeMockFile(name, content) {
  return {
    name,
    text: async () => content,
    arrayBuffer: async () => new TextEncoder().encode(content).buffer,
  };
}

test("ingestDossierFiles combines manuscript, source data, code, and BibTeX into one dossier", async () => {
  const result = await dossier.ingestDossierFiles([
    makeMockFile("draft.tex", "Results: 3 of 8 (75.0%) in Table 1."),
    makeMockFile("source.csv", "x,a,b\n1,10,10\n2,20,20\n3,30,30\n4,40,40\n5,50,50\n6,60,60\n"),
    makeMockFile("train.py", "X_s = StandardScaler().fit_transform(X)\nX_tr, X_te = train_test_split(X_s)\n"),
    makeMockFile("refs.bib", "@article{a, title={Paper}, doi={10.1055/a-2870-7457}}"),
  ]);

  assert.equal(result.errors.length, 0);
  assert.equal(result.textTitle, "draft.tex");
  assert.match(result.textContent, /75\.0%/);
  assert.ok(dossier.countDossierAttachments(result.assets) >= 3);
  const summary = dossier.buildDossierSummary(result.assets);
  assert.match(summary, /Spreadsheet \(source\.csv\)/);
  assert.match(summary, /Code audit/);
  assert.match(summary, /Reference export \(bibtex\)/);
});
