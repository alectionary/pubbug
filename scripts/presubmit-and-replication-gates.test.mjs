import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { runDissertationCli } from "../bin/dissertation.mjs";
import { require as tsReq } from "./load-engine.mjs";

const { auditLeanFiles, crossCheckLeanTheoremInventory } = tsReq(
  "../src/lib/forensics/lean-audit.ts",
);
const { auditPdfHyperlinks } = tsReq("../src/lib/forensics/pdf-links-audit.ts");
const {
  buildSourceInventory,
  validateDisagreementRecords,
  validateAvailabilityLedger,
} = tsReq("../src/lib/forensics/dissertation-inventory.ts");

function escapePdfLiteral(text) {
  return text.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}

function buildLinkTestPdf(spec) {
  const objects = [];
  const nextObjNum = () => objects.length + 1;

  const catalogNum = nextObjNum();
  objects.push("");
  const pagesNum = nextObjNum();
  objects.push("");
  const fontNum = nextObjNum();
  objects.push(
    `${fontNum} 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n`,
  );

  const pageSpecs = spec.pages ?? [{ lines: ["Page 1"] }];
  const pageObjNums = [];

  for (let i = 0; i < pageSpecs.length; i++) {
    const pNum = nextObjNum();
    objects.push("");
    pageObjNums.push(pNum);
  }

  let namesObjNum = null;
  if (spec.namedDests && Object.keys(spec.namedDests).length > 0) {
    const entries = Object.entries(spec.namedDests)
      .toSorted(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([name, target]) => {
        if (typeof target === "number") {
          const pRef = pageObjNums[target];
          return `(${escapePdfLiteral(name)}) [${pRef} 0 R /Fit]`;
        }
        return `(${escapePdfLiteral(name)}) ${target}`;
      })
      .join(" ");
    const destsTreeNum = nextObjNum();
    objects.push(`${destsTreeNum} 0 obj\n<< /Names [ ${entries} ] >>\nendobj\n`);
    namesObjNum = nextObjNum();
    objects.push(`${namesObjNum} 0 obj\n<< /Dests ${destsTreeNum} 0 R >>\nendobj\n`);
  }

  for (let i = 0; i < pageSpecs.length; i++) {
    const pSpec = pageSpecs[i];
    const pNum = pageObjNums[i];
    const contentLines = [];
    let y = 720;
    for (const line of pSpec.lines ?? []) {
      contentLines.push(`BT /F1 12 Tf 72 ${y} Td (${escapePdfLiteral(line)}) Tj ET`);
      y -= 18;
    }
    const stream = `${contentLines.join("\n")}\n`;
    const contentNum = nextObjNum();
    objects.push(
      `${contentNum} 0 obj\n<< /Length ${Buffer.byteLength(stream, "utf8")} >>\nstream\n${stream}endstream\nendobj\n`,
    );

    const annotNums = [];
    for (let aIdx = 0; aIdx < (pSpec.links ?? []).length; aIdx++) {
      const link = pSpec.links[aIdx];
      const aNum = nextObjNum();
      const rect = link.rect ?? [72, 700 - aIdx * 20, 260, 716 - aIdx * 20];
      const rectStr = `[${rect.join(" ")}]`;
      let body = `<< /Type /Annot /Subtype /Link /Rect ${rectStr} /Border [0 0 0]`;
      if (link.uri !== undefined) {
        body += ` /A << /S /URI /URI (${escapePdfLiteral(link.uri)}) >>`;
      } else if (link.namedDest !== undefined) {
        body += ` /Dest (${escapePdfLiteral(link.namedDest)})`;
      } else if (link.explicitPageIndex !== undefined) {
        body += ` /Dest [${link.explicitPageIndex} /Fit]`;
      } else if (link.explicitPageRef !== undefined) {
        const refObj = pageObjNums[link.explicitPageRef];
        body += ` /Dest [${refObj} 0 R /Fit]`;
      } else if (link.rawDest !== undefined) {
        body += ` /Dest ${link.rawDest}`;
      }
      body += " >>";
      objects.push(`${aNum} 0 obj\n${body}\nendobj\n`);
      annotNums.push(aNum);
    }

    const annotsPart =
      annotNums.length > 0 ? ` /Annots [${annotNums.map((n) => `${n} 0 R`).join(" ")}]` : "";
    objects[pNum - 1] =
      `${pNum} 0 obj\n<< /Type /Page /Parent ${pagesNum} 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ${fontNum} 0 R >> >> /Contents ${contentNum} 0 R${annotsPart} >>\nendobj\n`;
  }

  const namesPart = namesObjNum ? ` /Names ${namesObjNum} 0 R` : "";
  objects[catalogNum - 1] =
    `${catalogNum} 0 obj\n<< /Type /Catalog /Pages ${pagesNum} 0 R${namesPart} >>\nendobj\n`;
  objects[pagesNum - 1] =
    `${pagesNum} 0 obj\n<< /Type /Pages /Kids [${pageObjNums.map((n) => `${n} 0 R`).join(" ")}] /Count ${pageObjNums.length} >>\nendobj\n`;

  const chunks = [Buffer.from("%PDF-1.4\n", "utf8")];
  const offsets = [0];
  let bytePos = chunks[0].length;
  for (const obj of objects) {
    offsets.push(bytePos);
    const buf = Buffer.from(obj, "utf8");
    chunks.push(buf);
    bytePos += buf.length;
  }

  const xrefOffset = bytePos;
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) {
    xref += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  }
  xref += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogNum} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  chunks.push(Buffer.from(xref, "utf8"));
  return Buffer.concat(chunks);
}

test("Lean 4 static auditor strips nested comments, docstrings, strings, and char literals without false positives", () => {
  const cleanLean = [
    "/- outer comment /- deeply nested sorry and axiom fake_ax -/ still inside outer comment: admit native_decide -/",
    "/-- Docstring explaining why we avoid sorry, admit, unsafe, and custom axiom declarations. -/",
    "-- TODO: remove sorry and axiom fake_inline",
    "namespace CleanProofs",
    "def note : String := \"sorry and \\\"admit\\\" and axiom fake\"",
    "def ch : Char := 's'",
    "def esc : Char := '\\n'",
    "def sorry_helper (x' : Nat) : Nat := x' + 1",
    "theorem thm_one (n : Nat) : n + 0 = n := by",
    "  simpa using Nat.add_zero n",
    "lemma lem_two (x' y' : Nat) (h : x' = y') : y' = x' := h.symm",
    "end CleanProofs",
  ].join("\n");

  const pinnedManifest = JSON.stringify(
    {
      version: "1.1.0",
      packagesDir: ".lake/packages",
      packages: [
        {
          type: "git",
          name: "mathlib",
          url: "https://github.com/leanprover-community/mathlib4",
          rev: "0123456789abcdef0123456789abcdef01234567",
        },
        {
          type: "path",
          name: "local_pkg",
          dir: "../local",
        },
      ],
    },
    null,
    2,
  );

  const report = auditLeanFiles([
    { name: "lean-toolchain", content: "leanprover/lean4:v4.14.0\n" },
    { name: "lake-manifest.json", content: pinnedManifest },
    { name: "CleanProofs.lean", content: cleanLean },
  ]);

  assert.equal(report.clean, true, JSON.stringify(report.findings));
  assert.equal(report.toolchain, "leanprover/lean4:v4.14.0");
  assert.equal(report.manifestChecked, true);
  assert.equal(report.leanFilesScanned, 1);
  assert.equal(report.theorems.length, 2);
  assert.equal(report.theorems[0].qualifiedName, "CleanProofs.thm_one");
  assert.equal(report.theorems[0].proved, true);
  assert.equal(report.theorems[1].qualifiedName, "CleanProofs.lem_two");
  assert.equal(report.theorems[1].proved, true);
});

test("Lean 4 static auditor detects sorry, admit, sorryAx, custom axiom, native_decide, unsafe bypasses, and unpinned lake-manifest", () => {
  const dirtyLean = [
    "namespace Main.Theory",
    "axiom oracle_positivity : ∀ n : Nat, n < n + 1",
    "theorem thm_good (n : Nat) : n = n := rfl",
    "theorem thm_bad (P : Prop) : P := by",
    "  sorry",
    "lemma lem_admit (Q : Prop) : Q := by",
    "  admit",
    "theorem thm_sorry_ax (R : Prop) : R := sorryAx R false",
    "theorem thm_native : 2 + 2 = 4 := by",
    "  native_decide",
    "theorem thm_reduce : True := by",
    "  have _ := @Lean.ofReduceBool",
    "  trivial",
    "@[inline, implemented_by fastImpl]",
    "def checkedFn (n : Nat) : Nat := n",
    "@[extern \"c_magic\"]",
    "opaque magicFn (n : Nat) : Nat",
    "unsafe def rawCast (n : Nat) : Nat := n",
    "end Main.Theory",
  ].join("\n");

  const unpinnedManifest = JSON.stringify(
    {
      version: "1.1.0",
      packages: [
        {
          type: "git",
          name: "mathlib",
          url: "https://github.com/leanprover-community/mathlib4",
          rev: "main",
        },
        {
          type: "git",
          name: "aesop",
          url: "https://github.com/leanprover-community/aesop",
        },
      ],
    },
    null,
    2,
  );

  const report = auditLeanFiles([
    { name: "Theory.lean", content: dirtyLean },
    { name: "lake-manifest.json", content: unpinnedManifest },
  ]);

  assert.equal(report.clean, false);
  const byDetector = (d) => report.findings.filter((f) => f.detector === d);

  const sorryHits = byDetector("lean_incomplete_proof_sorry");
  assert.equal(sorryHits.length, 3);
  assert.ok(sorryHits.every((f) => f.severity === "CRITICAL"));
  assert.deepEqual(
    sorryHits.map((f) => f.symbol),
    ["sorry", "admit", "sorryAx"],
  );

  const axiomHits = byDetector("lean_custom_axiom");
  assert.equal(axiomHits.length, 1);
  assert.equal(axiomHits[0].severity, "HIGH");
  assert.equal(axiomHits[0].namespace, "Main.Theory");
  assert.equal(axiomHits[0].declaration, "Main.Theory.oracle_positivity");

  const nativeHits = byDetector("lean_native_decide_trust_expansion");
  assert.equal(nativeHits.length, 2);
  assert.ok(nativeHits.every((f) => f.severity === "MEDIUM"));

  const unsafeHits = byDetector("lean_unsafe_bypass");
  assert.equal(unsafeHits.length, 3);
  assert.ok(unsafeHits.every((f) => f.severity === "HIGH"));

  const manifestHits = byDetector("lean_unpinned_manifest");
  assert.equal(manifestHits.length, 2);
  assert.ok(manifestHits.every((f) => f.severity === "MEDIUM"));

  assert.equal(report.summary.theoremsTotal, 6);
  assert.equal(report.summary.theoremsWithSorry, 3);
  assert.equal(report.summary.theoremsProved, 3);

  const statements = [
    {
      id: "stmt-1",
      kind: "Theorem",
      number: "1",
      label: "Theorem 1",
      title: "Identity",
      page: 10,
      pages: [10],
      reviewStatus: "auto",
    },
    {
      id: "stmt-2",
      kind: "Theorem",
      number: "2",
      label: "Theorem 2",
      title: "Incomplete",
      page: 12,
      pages: [12],
      reviewStatus: "auto",
    },
    {
      id: "stmt-3",
      kind: "Lemma",
      number: "3",
      label: "Lemma 3",
      title: "Missing formalization",
      page: 15,
      pages: [15],
      reviewStatus: "auto",
    },
  ];

  const xcheck = crossCheckLeanTheoremInventory(report, statements, {
    "Theorem 1": "Main.Theory.thm_good",
    "Theorem 2": "Main.Theory.thm_bad",
    "Lemma 3": "Main.Theory.lem_nonexistent",
  });

  assert.equal(xcheck.allMappedProved, false);
  assert.equal(xcheck.provedCount, 1);
  assert.equal(xcheck.sorryCount, 1);
  assert.equal(xcheck.missingCount, 1);
  assert.equal(xcheck.missingOrIncomplete.length, 2);
});

test("PDF hyperlink auditor passes clean PDF with valid named dest, valid DOI, and JS ?? operator without FP", async () => {
  const cleanPdf = buildLinkTestPdf({
    namedDests: { SecResults: 1 },
    pages: [
      {
        lines: [
          "Chapter 1: Introduction",
          "Code snippet: const fallback = value ?? 0; and see Section 2.",
        ],
        links: [
          { namedDest: "SecResults" },
          { explicitPageRef: 1 },
          { uri: "https://doi.org/10.1038/nature12373" },
          { uri: "mailto:researcher@stanford.edu" },
          {
            uri: "https://github.com/org/repo/blob/0805456deadbeef1234567890abcdef12345678/proof.lean",
          },
        ],
      },
      {
        lines: ["Section 2: Results", "All cross-references resolved cleanly."],
      },
    ],
  });

  const report = await auditPdfHyperlinks(cleanPdf, {
    filename: "clean-manuscript.pdf",
    flagMutableGitBlobs: true,
  });

  assert.equal(report.clean, true, JSON.stringify(report.findings));
  assert.equal(report.pageCount, 2);
  assert.equal(report.totalLinkAnnotations, 5);
  assert.equal(report.internalLinksChecked, 2);
  assert.equal(report.externalLinksChecked, 3);
  assert.equal(report.namedDestinationsCount, 1);
});

test("PDF hyperlink auditor detects broken named dest, out-of-range page dest, local/placeholder/mutable URIs, empty link, and LaTeX ?? / [?]", async () => {
  const brokenPdf = buildLinkTestPdf({
    namedDests: { ExistingDest: 1 },
    pages: [
      {
        lines: [
          "As shown in Figure ?? and Eq. (??), previous work [?] disagrees.",
        ],
        links: [
          { namedDest: "MissingSec" },
          { explicitPageIndex: 99 },
          { rawDest: "[999 0 R /Fit]" },
          { uri: "http://localhost:3000/draft" },
          { uri: "file:///Users/researcher/thesis.pdf" },
          { uri: "https://example.com/todo" },
          { uri: "https://doi.org/10.xxxx/placeholder" },
          { uri: "https://github.com/org/repo/blob/main/scripts/run.py" },
          { uri: "" },
          {},
        ],
      },
      {
        lines: ["Page 2: Appendix", "Nullish code operator x ?? y must not trigger."],
      },
    ],
  });

  const report = await auditPdfHyperlinks(brokenPdf, {
    filename: "broken-draft.pdf",
    flagMutableGitBlobs: true,
  });

  assert.equal(report.clean, false);
  const detectors = new Set(report.findings.map((f) => f.detector));

  assert.ok(detectors.has("pdf_broken_named_destination"), "missing broken named dest");
  assert.ok(detectors.has("pdf_out_of_range_page_dest"), "missing out-of-range page dest");
  assert.ok(detectors.has("pdf_broken_page_ref"), "missing broken page ref");
  assert.ok(detectors.has("pdf_leaked_local_uri"), "missing leaked local uri");
  assert.ok(detectors.has("pdf_placeholder_uri"), "missing placeholder uri");
  assert.ok(detectors.has("pdf_mutable_git_blob_uri"), "missing mutable git blob uri");
  assert.ok(detectors.has("pdf_malformed_or_empty_uri"), "missing empty uri");
  assert.ok(detectors.has("pdf_empty_link_annotation"), "missing empty link annotation");

  const texFindings = report.findings.filter(
    (f) => f.detector === "pdf_unresolved_reference_token",
  );
  assert.equal(texFindings.length, 3, JSON.stringify(texFindings));
  assert.equal(
    texFindings.some((f) => f.excerpt?.includes("x ?? y")),
    false,
    "code operator ?? must not trigger",
  );

  const noTexReport = await auditPdfHyperlinks(brokenPdf, {
    filename: "broken-draft.pdf",
    checkUnresolvedTexTokens: false,
  });
  assert.equal(
    noTexReport.findings.filter((f) => f.detector === "pdf_unresolved_reference_token").length,
    0,
  );
});

test("validateDisagreementRecords enforces self-error-first two-hypothesis protocol for camelCase and snake_case inputs", () => {
  const inventory = buildSourceInventory(
    [
      {
        pageNumber: 12,
        text: "Table 2.1: Regression Results\nTerm\tBeta\nX\t0.42",
        lines: [{ text: "Table 2.1: Regression Results", bold: true }],
      },
      {
        pageNumber: 14,
        text: "Figure 2.1: Regression Slope Across Subgroups",
        lines: [{ text: "Figure 2.1: Regression Slope Across Subgroups", bold: true }],
        drawingOpCount: 200,
      },
    ],
    { filename: "study.pdf" },
  );

  const validCamel = validateDisagreementRecords(
    [
      {
        id: "DIS-01",
        exhibitLabel: "Table 2.1",
        metric: "Standardized slope beta",
        publishedValue: 0.42,
        replicatedValue: 0.24,
        selfErrorHypothesis:
          "Our script may have used listwise deletion instead of FIML or swapped standardized vs unstandardized beta.",
        selfErrorRuledOutBy:
          "Verified raw sample N=296 with zero missing cells and checked both standardized (0.24) and unstandardized (0.29) slopes in R.",
        paperErrorHypothesis:
          "Digit transposition (0.24 printed as 0.42) in Table 2.1 while Figure 2.1 plots 0.24.",
        classification: "verified_paper_discrepancy",
        correspondingFigure: "Figure 2.1",
        plottedIn: {
          figureLabel: "Figure 2.1",
          digitizedValue: 0.241,
          readingError: 0.005,
          agreesWith: "replication",
        },
      },
    ],
    { inventory },
  );
  assert.equal(validCamel.valid, true, validCamel.errors.join("\n"));
  assert.equal(validCamel.totalRecords, 1);
  assert.equal(validCamel.verifiedDiscrepancies, 1);

  const validSnake = validateDisagreementRecords(
    {
      disagreements: [
        {
          id: "DIS-02",
          exhibit_label: "Table 2.1",
          claim: "Intercept precision",
          published_value: "1.20",
          replicated_value: "1.204",
          self_error_hypothesis:
            "Our extraction could have rounded intermediate standard deviations before computing the intercept.",
          classification: "benign_rounding_or_mcse",
        },
      ],
    },
    { inventory },
  );
  assert.equal(validSnake.valid, true, validSnake.errors.join("\n"));
  assert.equal(validSnake.verifiedDiscrepancies, 0);

  const invalidUnruled = validateDisagreementRecords(
    [
      {
        id: "DIS-03",
        exhibitLabel: "Table 9.9",
        metric: "Slope beta",
        publishedValue: 0.42,
        replicatedValue: 0.24,
        selfErrorHypothesis: "no bug",
        selfErrorRuledOutBy: "checked",
        classification: "verified_paper_discrepancy",
        correspondingFigure: "Figure 2.1",
      },
    ],
    { inventory },
  );
  assert.equal(invalidUnruled.valid, false);
  assert.ok(invalidUnruled.errors.some((e) => e.includes("Table 9.9")));
  assert.ok(invalidUnruled.errors.some((e) => e.includes("selfErrorHypothesis")));
  assert.ok(invalidUnruled.errors.some((e) => e.includes("selfErrorRuledOutBy")));
  assert.ok(invalidUnruled.errors.some((e) => e.includes("paperErrorHypothesis")));
  assert.ok(invalidUnruled.errors.some((e) => e.includes("plottedIn")));
});

test("validateAvailabilityLedger checks all 5 places, ISO dates, contradictions, and archival warnings", () => {
  const consistentLedger = validateAvailabilityLedger({
    manuscriptStatement: {
      status: "present",
      checkedDate: "2026-04-15",
      detail: "Data Availability section states de-identified CSV and R scripts are on OSF.",
      claimsPublicData: true,
      claimsPublicCode: true,
    },
    publisherSupplement: {
      status: "absent",
      checkedDate: "2026-04-15",
      detail: "Journal article page contains no downloadable supplementary files.",
    },
    dataRepository: {
      status: "present",
      checkedDate: "2026-04-15",
      detail: "OSF storage holds analysis_data.csv (N=296) matching Table 1 counts.",
      urlOrIdentifier: "https://osf.io/abc12/",
    },
    codeHost: {
      status: "present",
      checkedDate: "2026-04-15",
      detail: "Public GitHub repository hosts R scripts and renv.lock.",
      urlOrIdentifier: "https://github.com/example-lab/study-replication",
    },
    archivalRecord: {
      status: "absent",
      checkedDate: "2026-04-15",
      detail: "No Zenodo DOI, OSF frozen registration, or Software Heritage snapshot located.",
    },
  });

  assert.equal(consistentLedger.valid, true, consistentLedger.errors.join("\n"));
  assert.equal(consistentLedger.placesChecked, 5);
  assert.equal(consistentLedger.contradictions.length, 0);
  assert.equal(consistentLedger.warnings.length, 1);

  const strictArchival = validateAvailabilityLedger(
    {
      manuscript_statement: {
        status: "present",
        checked_date: "2026-04-15",
        detail: "States code is publicly available on GitHub.",
        claims_public_code: true,
      },
      publisher_supplement: {
        status: "not_applicable",
        checked_date: "2026-04-15",
        detail: "Preprint server does not host separate publisher supplements.",
      },
      data_repository: {
        status: "gated",
        checked_date: "2026-04-15",
        detail: "Controlled-access clinical registry requires IRB DUA approval.",
      },
      code_host: {
        status: "present",
        checked_date: "2026-04-15",
        detail: "GitHub repository contains model fitting scripts.",
        url_or_identifier: "https://github.com/example-lab/model-fit",
      },
      archival_record: {
        status: "absent",
        checked_date: "2026-04-15",
        detail: "No archival snapshot exists on Zenodo or Software Heritage.",
      },
      require_archival_snapshot: true,
    },
  );
  assert.equal(strictArchival.valid, false);
  assert.equal(strictArchival.warnings.length, 1);
  assert.ok(strictArchival.errors.some((e) => e.includes("archivalRecord")));

  const contradictory = validateAvailabilityLedger({
    manuscriptStatement: {
      status: "present",
      checkedDate: "2026-02-30",
      detail: "Manuscript states all raw data and code are publicly posted online.",
      claimsPublicData: true,
      claimsPublicCode: true,
    },
    publisherSupplement: {
      status: "absent",
      checkedDate: "2026-04-15",
      detail: "No supplement files attached on publisher landing page.",
    },
    dataRepository: {
      status: "absent",
      checkedDate: "2026-04-15",
      detail: "Searched OSF, Zenodo, Figshare, and Dataverse; no dataset found.",
    },
    codeHost: {
      status: "absent",
      checkedDate: "2026-04-15",
      detail: "Repository link in footnote returns HTTP 404 Not Found.",
    },
    archivalRecord: {
      status: "absent",
      checkedDate: "2026-04-15",
      detail: "No archived snapshot found in Zenodo or Software Heritage.",
    },
  });
  assert.equal(contradictory.valid, false);
  assert.equal(contradictory.contradictions.length, 2);
  assert.ok(contradictory.errors.some((e) => e.includes("YYYY-MM-DD")));
});

test("runDissertationCli supports lean-audit, pdf-links, and validate --disagreements --availability", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "pubbug-presubmit-"));
  try {
    const leanDir = path.join(tmpDir, "formal");
    fs.mkdirSync(leanDir, { recursive: true });
    fs.writeFileSync(path.join(leanDir, "lean-toolchain"), "leanprover/lean4:v4.14.0\n");
    fs.writeFileSync(
      path.join(leanDir, "Proofs.lean"),
      [
        "namespace Thesis",
        "theorem main_bound (n : Nat) : n = n := rfl",
        "theorem helper_gap (P : Prop) : P := by sorry",
        "end Thesis",
      ].join("\n"),
    );

    const invPath = path.join(tmpDir, "inventory.json");
    const inventory = buildSourceInventory(
      [
        {
          pageNumber: 5,
          text: [
            "Table 1.1: Summary Means",
            "Theorem 1: Main Bound",
            "Theorem 2: Helper Gap",
          ].join("\n"),
          lines: [
            { text: "Table 1.1: Summary Means", bold: true },
            { text: "Theorem 1: Main Bound", bold: true },
            { text: "Theorem 2: Helper Gap", bold: true },
          ],
        },
      ],
      { filename: "thesis.pdf" },
    );
    fs.writeFileSync(invPath, JSON.stringify(inventory, null, 2));

    const mapPath = path.join(tmpDir, "theorem-map.json");
    fs.writeFileSync(
      mapPath,
      JSON.stringify({
        "Theorem 1": "Thesis.main_bound",
        "Theorem 2": "Thesis.helper_gap",
      }),
    );

    const leanOutPath = path.join(tmpDir, "lean-report.json");
    const leanExitNonStrict = await runDissertationCli([
      "lean-audit",
      leanDir,
      "--inventory",
      invPath,
      "--theorem-map",
      mapPath,
      "--out",
      leanOutPath,
    ]);
    assert.equal(leanExitNonStrict, 0);
    const leanReport = JSON.parse(fs.readFileSync(leanOutPath, "utf8"));
    assert.equal(leanReport.summary.critical, 1);
    assert.equal(leanReport.theoremCrossCheck.provedCount, 1);
    assert.equal(leanReport.theoremCrossCheck.sorryCount, 1);
    assert.equal(leanReport.theoremCrossCheck.allMappedProved, false);

    const leanExitStrict = await runDissertationCli([
      "lean-audit",
      leanDir,
      "--inventory",
      invPath,
      "--theorem-map",
      mapPath,
      "--strict",
      "--out",
      leanOutPath,
    ]);
    assert.equal(leanExitStrict, 2);

    const pdfPath = path.join(tmpDir, "broken.pdf");
    fs.writeFileSync(
      pdfPath,
      buildLinkTestPdf({
        pages: [
          {
            lines: ["See Section ?? for proofs."],
            links: [{ uri: "http://localhost:8080/preview" }],
          },
        ],
      }),
    );
    const pdfOutPath = path.join(tmpDir, "pdf-links.json");
    const pdfExitStrict = await runDissertationCli([
      "pdf-links",
      pdfPath,
      "--strict",
      "--out",
      pdfOutPath,
    ]);
    assert.equal(pdfExitStrict, 2);
    const pdfReport = JSON.parse(fs.readFileSync(pdfOutPath, "utf8"));
    assert.equal(pdfReport.clean, false);
    assert.ok(pdfReport.findings.some((f) => f.detector === "pdf_leaked_local_uri"));
    assert.ok(pdfReport.findings.some((f) => f.detector === "pdf_unresolved_reference_token"));

    const disPath = path.join(tmpDir, "disagreements.json");
    fs.writeFileSync(
      disPath,
      JSON.stringify([
        {
          id: "DIS-1",
          exhibitLabel: "Table 1.1",
          metric: "Group mean",
          publishedValue: 4.12,
          replicatedValue: 3.12,
          selfErrorHypothesis:
            "Extraction could have dropped baseline outliers or misread the decimal column.",
          selfErrorRuledOutBy:
            "Verified all N=100 observations from raw CSV match Table 1.1 sample size and SD.",
          paperErrorHypothesis: "Leading digit typo (3.12 typeset as 4.12) in Table 1.1.",
          classification: "verified_paper_discrepancy",
        },
      ]),
    );

    const availValidPath = path.join(tmpDir, "availability-valid.json");
    fs.writeFileSync(
      availValidPath,
      JSON.stringify({
        manuscriptStatement: {
          status: "present",
          checkedDate: "2026-04-15",
          detail: "Manuscript links OSF repository for data and code.",
          claimsPublicData: true,
          claimsPublicCode: true,
        },
        publisherSupplement: {
          status: "absent",
          checkedDate: "2026-04-15",
          detail: "No publisher-hosted supplement attached to article page.",
        },
        dataRepository: {
          status: "present",
          checkedDate: "2026-04-15",
          detail: "OSF project includes analysis dataset matching N=100.",
          urlOrIdentifier: "https://osf.io/xyz99/",
        },
        codeHost: {
          status: "present",
          checkedDate: "2026-04-15",
          detail: "GitHub repo contains reproducible analysis scripts.",
          urlOrIdentifier: "https://github.com/lab/repro-study",
        },
        archivalRecord: {
          status: "present",
          checkedDate: "2026-04-15",
          detail: "Zenodo release archives exact commit snapshot.",
          urlOrIdentifier: "https://doi.org/10.5281/zenodo.1234567",
        },
      }),
    );

    const valOutPath = path.join(tmpDir, "validate-out.json");
    const valExitOk = await runDissertationCli([
      "validate",
      invPath,
      "--disagreements",
      disPath,
      "--availability",
      availValidPath,
      "--out",
      valOutPath,
    ]);
    assert.equal(valExitOk, 0);
    const valOkJson = JSON.parse(fs.readFileSync(valOutPath, "utf8"));
    assert.equal(valOkJson.valid, true);
    assert.equal(valOkJson.disagreementsValidation.verifiedDiscrepancies, 1);
    assert.equal(valOkJson.availabilityValidation.placesChecked, 5);

    const availBadPath = path.join(tmpDir, "availability-bad.json");
    fs.writeFileSync(
      availBadPath,
      JSON.stringify({
        manuscriptStatement: {
          status: "present",
          checkedDate: "2026-04-15",
          detail: "Claims all data are publicly available.",
          claimsPublicData: true,
        },
        publisherSupplement: {
          status: "absent",
          checkedDate: "2026-04-15",
          detail: "No supplementary data files provided on publisher website.",
        },
        dataRepository: {
          status: "absent",
          checkedDate: "2026-04-15",
          detail: "No public repository dataset located across OSF or Zenodo.",
        },
        codeHost: {
          status: "not_applicable",
          checkedDate: "2026-04-15",
          detail: "No custom software claimed in manuscript.",
        },
        archivalRecord: {
          status: "not_applicable",
          checkedDate: "2026-04-15",
          detail: "No archival code snapshot required.",
        },
      }),
    );
    const valExitFail = await runDissertationCli([
      "validate",
      "--availability",
      availBadPath,
      "--out",
      valOutPath,
    ]);
    assert.equal(valExitFail, 2);
    const valFailJson = JSON.parse(fs.readFileSync(valOutPath, "utf8"));
    assert.equal(valFailJson.valid, false);
    assert.equal(valFailJson.availabilityValidation.contradictions.length, 1);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
