"use client";

import { useMemo, useState } from "react";
import {
  Info,
  FileSpreadsheet,
  FileText,
  FlaskConical,
  LockKeyhole,
  UserCheck,
} from "lucide-react";
import { paperMatcher, STATUS_LABELS, unifiedCases, type UnifiedCase } from "@/lib/ledger";
import { normalizeIdentifier } from "@/lib/proof";
import { PROVIDER_NAMES, type Provider } from "@/lib/studio";
import type { PaperAuditReport } from "@/lib/forensics/audit";
import type { CollaboratorReport } from "@/lib/forensics/collaborator";
import { checkNumbers, scanNumbers } from "@/lib/forensics/numbers";
import { runStatCheck } from "@/lib/forensics/statcheck";
import { runGrimScan } from "@/lib/forensics/grim";
import { runPhraseScan } from "@/lib/forensics/phrases";
import {
  scanAnovaEta,
  scanCarlisleBaseline,
  scanContextGuardrails,
  scanMlMetrics,
  scanRegressionCi,
} from "@/lib/forensics/advanced";
import { scanClinicalAndMatrixTables } from "@/lib/forensics/clinical-tables";
import { runLogicChecks } from "@/lib/forensics/logic-checks";
import {
  analyzeCsvText,
  analyzeXlsxBuffer,
  type SpreadsheetReport,
} from "@/lib/forensics/xray-sheet";
import { auditMlCodeFiles, type CodeAuditReport } from "@/lib/forensics/code-audit";
import { screenJatsXml } from "@/lib/domain/preflight-gate";
import { parseReferenceFile } from "@/lib/forensics/bibtex";
import { readPages } from "@/app/notebook/check";
import {
  CREDIT_PACKS,
  summarizeDeterministicSignals,
  type SuperValidationInput,
} from "@/lib/validator";
import { Replay } from "./Replay";
import { AuditLibrary } from "./AuditLibrary";
import { DeepAuditRunner } from "./DeepAuditRunner";

type TargetMode = "paper" | "collaborator" | "draft";
type PaperInputTab = "Paper ID" | "PDF" | "Paste text";

interface DraftBundleResult {
  filesProcessed: string[];
  textReport: PaperAuditReport | null;
  sheets: SpreadsheetReport[];
  codeReport: CodeAuditReport | null;
  xmlFindings: Array<{ file: string; severity: string; location: string; detail: string }>;
  bibDois: string[];
  totalFlags: number;
}

const DEMO_PASSAGE = [
  "In our study of N = 40 patients, treatment succeeded in 3 of 8 (75.0%) subjects and 99.7% of 52 patients in the validation cohort.",
  "Comparison between groups gave t(68) = 1.20, p = .004 (reported significant) and correlation r = 1.14.",
  "Our classifier achieved sensitivity 82.0%, specificity 88.0%, and overall accuracy 94.5% with F1 = 0.96 (precision 0.85, recall 0.88).",
  "95% CI: 2.40 to 1.15; SD = -1.2.",
].join("\n");

function buildLocalTextAudit(
  title: string,
  text: string,
  sourceLabel: string,
): PaperAuditReport {
  const numberChecks = scanNumbers(text);
  const statChecks = runStatCheck(text);
  const grimChecks = runGrimScan(text);
  const phraseChecks = runPhraseScan(text);
  const mlChecks = scanMlMetrics(text);
  const anovaChecks = scanAnovaEta(text);
  const regChecks = scanRegressionCi(text);
  const carlisleChecks = scanCarlisleBaseline(text);
  const clinical = scanClinicalAndMatrixTables(text);
  const advancedChecks = [
    ...mlChecks,
    ...anovaChecks,
    ...regChecks,
    ...carlisleChecks,
    ...clinical.findings,
  ];
  const logicChecks = runLogicChecks(text);
  const contextGuardrails = scanContextGuardrails(text);

  return {
    paper: {
      source: "raw",
      identifier: title,
      title,
      authors: [],
      journal: sourceLabel,
      publishedYear: new Date().getUTCFullYear(),
      doi: "",
      abstract: text.slice(0, 800),
      fullTextExcerpt: text,
      fullTextSource: sourceLabel,
      citedByCount: 0,
      isRetracted: false,
      updates: [],
      retractedReferences: [],
      totalReferencesChecked: 0,
    },
    existingFindings: [],
    numberChecks,
    statChecks,
    grimChecks,
    phraseChecks,
    advancedChecks,
    logicChecks,
    contextGuardrails,
    coverage: {
      scope: "pasted_text",
      tablesParsed: clinical.tablesParsed,
      detectorsRun: 11,
      detectorErrors: [],
    },
    totalFlags:
      numberChecks.length +
      statChecks.length +
      grimChecks.length +
      phraseChecks.length +
      advancedChecks.length +
      logicChecks.length,
    adversarialPrompt: "",
    scannedCharCount: text.length,
    auditedAt: new Date().toISOString(),
  };
}

function PriorCases({ rows }: {
  rows: Pick<UnifiedCase, "canonicalPath" | "question" | "location" | "status" | "response" | "title">[];
}) {
  if (!rows.length) return null;
  return (
    <section className="sv-group" aria-label="Existing PubBug cases" style={{ overflowWrap: "anywhere" }}>
      <h3>{rows.length === 1 ? "One existing case" : rows.length + " existing cases"}</h3>
      <div className="sv-list">
        {rows.map((row) => (
          <article className="sv-finding-card" key={row.canonicalPath}>
            <div className="meta">
              <span className="pill">{STATUS_LABELS[row.status]}</span>
              <span>{row.location}</span>
            </div>
            <strong><a href={row.canonicalPath}>{row.question || row.title}</a></strong>
            {row.response && <p><b>Author response</b> · {row.response}</p>}
            <div className="actions">
              <a href={row.canonicalPath}>Read the evidence</a>
              <a href={row.canonicalPath + "#verify"}>Verify or challenge</a>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

export function SuperValidator({
  cases,
  initialTarget = "paper",
  initialQuery = "",
  showOverviewBand = true,
}: {
  cases?: UnifiedCase[];
  initialTarget?: TargetMode | undefined;
  initialQuery?: string | undefined;
  showOverviewBand?: boolean | undefined;
}) {
  const [target, setTarget] = useState<TargetMode>(initialTarget);
  const [agent, selectAgent] = useState("local");
  const studioAgent = agent === "hosted" ? "local" : agent;
  const studio = "/studio?agent=" + studioAgent;

  const [mode, choose] = useState<PaperInputTab>("Paper ID");
  const [id, edit] = useState(initialQuery);
  const [githubUrl, setGithubUrl] = useState("");
  const [extraText, setExtraText] = useState("");
  const [text, paste] = useState("");
  const [error, warn] = useState("");
  const [busy, wait] = useState(false);
  const [statusLine, setStatusLine] = useState("");
  const [quickResults, showQuick] = useState<ReturnType<typeof checkNumbers>>();

  const [paperReport, setPaperReport] = useState<PaperAuditReport | null>(null);
  const [paperCodeReport, setPaperCodeReport] = useState<CodeAuditReport | null>(null);

  const [collabQuery, setCollabQuery] = useState("");
  const [collabReport, setCollabReport] = useState<CollaboratorReport | null>(null);

  const [draftText, setDraftText] = useState("");
  const [draftResult, setDraftResult] = useState<DraftBundleResult | null>(null);
  const [pdfDragging, setPdfDragging] = useState(false);
  const [draftDragging, setDraftDragging] = useState(false);

  function clearResults() {
    setPaperReport(null);
    setPaperCodeReport(null);
    setCollabReport(null);
    setDraftResult(null);
    setStatusLine("");
    warn("");
  }

  function changePaper(value: string) {
    clearResults();
    edit(value);
  }

  function openPaperInStudio() {
    const raw = id.trim();
    const key = normalizeIdentifier(raw);
    if (!/^(10\.\d{4,9}\/\S+|(?:PMID:)?\d{5,9}|\d{4}\.\d{4,5}(?:v\d+)?)$/i.test(key)) {
      warn("Enter a DOI, PubMed ID or arXiv ID. To check a passage, choose Paste text.");
      return;
    }
    location.assign(studio + "&q=" + encodeURIComponent(raw) + "#load");
  }

  function transferToStudio(key: string, value: string) {
    try {
      sessionStorage.setItem("pubbug-" + key, value);
      location.assign(studio + "#" + key);
    } catch {
      warn("This browser could not transfer the text. Open Studio and add the source there.");
      wait(false);
    }
  }

  async function runPaperSuperValidate(overrideId?: string) {
    const raw = (overrideId ?? id).trim();
    if (!raw) {
      warn("Enter a DOI, PubMed ID, arXiv ID, or paper URL to validate.");
      return;
    }
    setTarget("paper");
    choose("Paper ID");
    setPaperReport(null);
    if (overrideId) edit(overrideId);
    wait(true);
    warn("");
    setCollabReport(null);
    setDraftResult(null);
    setPaperCodeReport(null);
    setStatusLine("Fetching full text, Crossref notices, retracted citations, and running 11 forensic & logic detectors…");
    try {
      const auditPromise = fetch("/api/audit", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          input: raw,
          ...(extraText.trim() ? { extraText: extraText.trim() } : {}),
        }),
      });
      const repoTrim = githubUrl.trim();
      const codePromise = repoTrim
        ? fetch("/api/code-audit", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ repoUrl: repoTrim }),
          }).catch(() => null)
        : Promise.resolve(null);

      const [auditRes, codeRes] = await Promise.all([auditPromise, codePromise]);
      const auditData = (await auditRes.json()) as PaperAuditReport & { error?: string };
      if (!auditRes.ok) {
        throw new Error(auditData.error || "Could not validate this paper.");
      }
      setPaperReport(auditData);
      if (repoTrim && !codeRes?.ok) {
        warn("The paper scan finished, but the code repository could not be checked.");
      }
      if (codeRes && codeRes.ok) {
        const codeData = (await codeRes.json()) as CodeAuditReport;
        setPaperCodeReport(codeData);
      }
      setStatusLine(
        `Scanned ${auditData.scannedCharCount.toLocaleString()} characters across ${auditData.coverage.detectorsRun} deterministic detectors.`,
      );
    } catch (e) {
      warn(e instanceof Error ? e.message : "Super validation failed.");
      setStatusLine("");
    } finally {
      wait(false);
    }
  }

  async function openPDF(file: File) {
    wait(true);
    warn("");
    if (agent !== "local" && agent !== "hosted") {
      try {
        const { extract } = await import("@/lib/studio");
        transferToStudio("pdf", JSON.stringify(await extract(file)));
      } catch (e) {
        warn(e instanceof Error ? e.message : "Could not read the PDF. Try pasting the text.");
        wait(false);
      }
      return;
    }

    try {
      setCollabReport(null);
      setDraftResult(null);
      setPaperCodeReport(null);
      const pages = await readPages(file, (msg) => setStatusLine(msg));
      const fullText = pages.join("\n\n");
      const report = buildLocalTextAudit(
        file.name,
        fullText,
        `Local browser PDF (${pages.length} pages · zero upload)`,
      );
      setPaperReport(report);
      setStatusLine(`Checked ${file.name} locally (${pages.length} pages, zero upload).`);
    } catch (e) {
      warn(e instanceof Error ? e.message : "Could not read the PDF. Try pasting the text.");
      setStatusLine("");
    } finally {
      wait(false);
    }
  }

  function runPastedTextSuperValidate(sampleOverride?: string) {
    const body = (sampleOverride ?? text).trim();
    if (!body) return;
    warn("");
    setCollabReport(null);
    setDraftResult(null);
    setPaperCodeReport(null);
    const localNums = checkNumbers(body);
    showQuick(localNums);
    const report = buildLocalTextAudit(
      "Pasted manuscript passage",
      body,
      "Local browser text scan (zero upload)",
    );
    setPaperReport(report);
    setStatusLine(`Checked ${body.length.toLocaleString()} characters locally in your browser.`);
  }

  async function runCollaboratorScreen(overrideQuery?: string) {
    const q = (overrideQuery ?? collabQuery).trim();
    if (q.length < 2) {
      warn("Enter a researcher's name, 16-digit ORCID, or OpenAlex author ID.");
      return;
    }
    if (overrideQuery) setCollabQuery(overrideQuery);
    wait(true);
    warn("");
    setPaperReport(null);
    setPaperCodeReport(null);
    setDraftResult(null);
    setStatusLine("Resolving author in OpenAlex, cross-checking retractions, PubBug cases, co-authors, and abstract math…");
    try {
      const res = await fetch("/api/validate/collaborator", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ query: q }),
      });
      const data = (await res.json()) as CollaboratorReport & { error?: string };
      if (!res.ok) {
        throw new Error(data.error || "Could not screen collaborator.");
      }
      setCollabReport(data);
      setStatusLine(
        `Screened ${data.summary.screenedWorks} works for ${data.resolved.name}.`,
      );
    } catch (e) {
      warn(e instanceof Error ? e.message : "Collaborator screen failed.");
      setStatusLine("");
    } finally {
      wait(false);
    }
  }

  async function runPrivateDraftFiles(fileList: FileList | File[]) {
    const files = Array.from(fileList);
    if (!files.length && !draftText.trim()) return;
    wait(true);
    warn("");
    setPaperReport(null);
    setPaperCodeReport(null);
    setCollabReport(null);
    setStatusLine("Running private local Super Validator in your browser (zero bytes uploaded)…");

    try {
      const filesProcessed: string[] = [];
      const textParts: string[] = [];
      if (draftText.trim()) {
        textParts.push(draftText.trim());
        filesProcessed.push("Pasted draft text");
      }
      const sheets: SpreadsheetReport[] = [];
      const codeFiles: Array<{ name: string; content: string }> = [];
      const xmlFindings: DraftBundleResult["xmlFindings"] = [];
      const bibDois = new Set<string>();

      for (const f of files) {
        const lower = f.name.toLowerCase();
        filesProcessed.push(f.name);
        if (lower.endsWith(".pdf")) {
          const pages = await readPages(f, (msg) => setStatusLine(`${f.name}: ${msg}`));
          textParts.push(pages.join("\n\n"));
        } else if (lower.endsWith(".xlsx")) {
          setStatusLine(`Checking spreadsheet ${f.name} locally…`);
          sheets.push(await analyzeXlsxBuffer(await f.arrayBuffer(), f.name));
        } else if (lower.endsWith(".csv") || lower.endsWith(".tsv")) {
          sheets.push(analyzeCsvText(await f.text(), f.name));
        } else if (lower.endsWith(".xml") || lower.endsWith(".nxml")) {
          const res = screenJatsXml(await f.text(), f.name);
          for (const item of res.findings) {
            xmlFindings.push({
              file: f.name,
              severity: item.severity,
              location: item.location,
              detail: item.detail,
            });
          }
        } else if (lower.endsWith(".py") || lower.endsWith(".ipynb")) {
          codeFiles.push({ name: f.name, content: await f.text() });
        } else if (lower.endsWith(".bib") || lower.endsWith(".ris")) {
          const parsedRefs = parseReferenceFile(await f.text());
          for (const ident of parsedRefs.identifiers) {
            bibDois.add(ident);
          }
        } else {
          const plain = await f.text();
          if (plain.trim()) textParts.push(plain);
        }
      }

      const combinedText = textParts.join("\n\n");
      const textReport = combinedText.trim()
        ? buildLocalTextAudit(
            files[0]?.name || "Private draft manuscript",
            combinedText,
            `Private local pre-submission check (${filesProcessed.length} input${filesProcessed.length === 1 ? "" : "s"} · zero upload)`,
          )
        : null;
      const codeReport = codeFiles.length
        ? auditMlCodeFiles(codeFiles, "Local draft code")
        : null;

      const sheetAnomalies = sheets.reduce((n, s) => n + s.anomalies.length, 0);
      const totalFlags =
        (textReport?.totalFlags || 0) +
        sheetAnomalies +
        (codeReport?.findings.length || 0) +
        xmlFindings.length;

      setDraftResult({
        filesProcessed,
        textReport,
        sheets,
        codeReport,
        xmlFindings,
        bibDois: [...bibDois],
        totalFlags,
      });
      setStatusLine(
        `Private draft check finished: ${filesProcessed.length} input(s), ${totalFlags} flag(s) to review.`,
      );
    } catch (e) {
      warn(e instanceof Error ? e.message : "Could not process draft files locally.");
      setStatusLine("");
    } finally {
      wait(false);
    }
  }

  let deepInput: SuperValidationInput | null = null;
  if (paperReport) {
    deepInput = {
      mode: "paper",
      title: paperReport.paper.title,
      ...(paperReport.paper.doi ? { identifier: paperReport.paper.doi } : {}),
      sourceText: [
        paperReport.paper.fullTextExcerpt || paperReport.paper.abstract,
        extraText.trim(),
      ]
        .filter(Boolean)
        .join("\n\n"),
      deterministicSummary: summarizeDeterministicSignals({
        audit: paperReport,
        code: paperCodeReport,
      }),
    };
  } else if (collabReport) {
    deepInput = {
      mode: "collaborator",
      title: `${collabReport.resolved.name} (${collabReport.resolved.institution || collabReport.resolved.openAlexId})`,
      identifier: collabReport.resolved.orcid || collabReport.resolved.openAlexId,
      sourceText: JSON.stringify(
        {
          researcher: collabReport.resolved,
          summary: collabReport.summary,
          flaggedCoauthors: collabReport.flaggedCoauthors,
          topWorks: collabReport.works.slice(0, 25).map((w) => ({
            title: w.title,
            year: w.year,
            doi: w.doi,
            journal: w.journal,
            citedBy: w.citedByCount,
            retracted: w.isRetracted,
            pubbugCases: w.pubbugCases,
            automatedLeads: w.automatedLeads,
          })),
        },
        null,
        2,
      ),
      deterministicSummary: summarizeDeterministicSignals({
        collaborator: collabReport,
      }),
    };
  } else if (draftResult) {
    deepInput = {
      mode: "draft",
      title: draftResult.filesProcessed.join(" + ") || "Private manuscript draft",
      sourceText: draftResult.textReport?.paper.fullTextExcerpt || draftText,
      deterministicSummary: summarizeDeterministicSignals({
        audit: draftResult.textReport,
        sheet: draftResult.sheets[0] ?? null,
        code: draftResult.codeReport,
      }),
    };
  }

  const activeAudit = paperReport || draftResult?.textReport || null;
  const activeCode = paperCodeReport || draftResult?.codeReport || null;
  const flags = draftResult?.totalFlags ?? ((activeAudit?.totalFlags || 0) + (activeCode?.findings.length || 0));
  const preview = useMemo(() => {
    if (target !== "paper" || mode !== "Paper ID" || paperReport || !id.trim()) return [];
    return (cases ?? unifiedCases()).filter(paperMatcher(id));
  }, [cases, id, mode, target, paperReport]);

  return (
    <>
      <section className="intro audit-entry">
        <div className="opening">
          <div>
            <h1>Check any paper, collaborator, or draft.</h1>
            <p>
              Run statistical, spreadsheet, code, citation, and logic checks on a published paper, a prospective collaborator, or your own unpublished manuscript.
            </p>
            <p className="author-link">
              Submitting a paper? <a href="/notebook">Check your manuscript privately with AI</a>. Bring your own AI key or use zero-retention credits.
            </p>

            <div className="sv-target-tabs" role="tablist" aria-label="What do you want to validate?">
              <button
                type="button"
                disabled={busy}
                role="tab"
                aria-selected={target === "paper"}
                className={target === "paper" ? "sv-target-tab active" : "sv-target-tab"}
                onClick={() => {
                  setTarget("paper");
                  clearResults();
                }}
              >
                <FlaskConical size={15} />
                <span>Check a paper</span>
              </button>
              <button
                type="button"
                disabled={busy}
                role="tab"
                aria-selected={target === "collaborator"}
                className={target === "collaborator" ? "sv-target-tab active" : "sv-target-tab"}
                onClick={() => {
                  setTarget("collaborator");
                  clearResults();
                }}
              >
                <UserCheck size={15} />
                <span>Check a collaborator</span>
              </button>
              <button
                type="button"
                disabled={busy}
                role="tab"
                aria-selected={target === "draft"}
                className={target === "draft" ? "sv-target-tab active" : "sv-target-tab"}
                onClick={() => {
                  setTarget("draft");
                  clearResults();
                }}
              >
                <LockKeyhole size={15} />
                <span>Check your own draft</span>
              </button>
            </div>

            {target === "paper" && (
              <>
                <div className="entry-controls">
                  <div className="source-switch" role="group" aria-label="Choose a source">
                    {(["Paper ID", "PDF", "Paste text"] as const).map((label) => (
                      <button
                        type="button"
                        key={label}
                        disabled={busy}
                        aria-pressed={mode === label}
                        onClick={() => {
                          if (mode !== label) clearResults();
                          choose(label);
                          warn("");
                        }}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <label className="agent-choice">
                    Review with
                    <select
                      value={agent}
                      disabled={busy}
                      onChange={(e) => selectAgent(e.target.value)}
                    >
                      <option value="local">Browser only (free)</option>
                      <option value="hosted">PubBug Hosted (1 credit / $9)</option>
                      <option value="codex">Codex</option>
                      <option value="claude">Claude Code</option>
                      <option value="gemini">Gemini CLI</option>
                      <option value="opencode">OpenCode</option>
                      <option value="agy">Antigravity</option>
                      <option value="openai">OpenAI API key</option>
                      <option value="anthropic">Anthropic API key</option>
                      <option value="gemini-api">Gemini API key</option>
                      <option value="openrouter">OpenRouter API key</option>
                    </select>
                  </label>
                </div>

                {mode === "Paper ID" ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (agent === "local" || agent === "hosted") {
                        void runPaperSuperValidate();
                      } else {
                        openPaperInStudio();
                      }
                    }}
                  >
                    <label htmlFor="paper-id">DOI, PubMed ID or arXiv ID</label>
                    <div className="search">
                      <input
                        disabled={busy}
                        id="paper-id"
                        required
                        placeholder="10.1055/a-2870-7457"
                        value={id}
                        onChange={(e) => {
                          changePaper(e.target.value);
                        }}
                      />
                      <button
                        type="button"
                        disabled={busy || !id.trim()}
                        onClick={() => void runPaperSuperValidate()}
                      >
                        {busy ? "Validating…" : "Super Validate"}
                      </button>
                      <button
                        type="button"
                        className="run"
                        disabled={busy}
                        onClick={openPaperInStudio}
                      >
                        Load paper
                      </button>
                    </div>
                    <div aria-live="polite">
                      <PriorCases rows={preview} />
                    </div>
                    <details className="sv-extra-attach">
                      <summary>+ Optional: attach GitHub code repo or extra table text</summary>
                      <div className="sv-extra-fields">
                        <input
                          type="url"
                          placeholder="GitHub repo URL to audit for ML/data leakage (https://github.com/owner/repo)"
                          value={githubUrl}
                          disabled={busy}
                          onChange={(e) => { clearResults(); setGithubUrl(e.target.value); }}
                        />
                        <textarea
                          rows={2}
                          placeholder="Optional extra table rows or supplementary text to include in the scan"
                          value={extraText}
                          disabled={busy}
                          onChange={(e) => { clearResults(); setExtraText(e.target.value); }}
                        />
                      </div>
                    </details>
                    <div className="hero-samples">
                      <span>Explore a case:</span>
                      <button
                        type="button"
                        className="sample-link"
                        disabled={busy}
                        onClick={() => {
                          changePaper("10.1055/a-2870-7457");
                          warn("");
                        }}
                      >
                        99.7% of 52 patients
                      </button>
                      <button
                        type="button"
                        className="sample-link"
                        disabled={busy}
                        onClick={() => {
                          changePaper("10.1016/j.chemosphere.2024.143319");
                          warn("");
                        }}
                      >
                        10x black plastic error
                      </button>
                      <button
                        type="button"
                        className="sample-link"
                        disabled={busy}
                        onClick={() => {
                          changePaper("10.1038/s41467-024-52161-4");
                          warn("");
                        }}
                      >
                        Nature Comms spectra
                      </button>
                    </div>
                  </form>
                ) : mode === "PDF" ? (
                  <div
                    onDragEnter={(e) => {
                      e.preventDefault();
                      if (!busy) setPdfDragging(true);
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      if (!busy) setPdfDragging(true);
                    }}
                    onDragLeave={() => setPdfDragging(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setPdfDragging(false);
                      if (busy) return;
                      const file = e.dataTransfer.files?.[0];
                      if (file) void openPDF(file);
                    }}
                  >
                    <label
                      className={pdfDragging ? "studio-drop drop-active" : "studio-drop"}
                    >
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                        <FileText size={18} />
                        <span>{busy ? "Reading PDF…" : "Drop or choose a PDF up to 30 MB"}</span>
                      </span>
                      <span className="run">Select PDF</span>
                      <input
                        type="file"
                        accept=".pdf,application/pdf"
                        disabled={busy}
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) void openPDF(file);
                          e.target.value = "";
                        }}
                      />
                    </label>
                    <small role="status">
                      {busy
                        ? statusLine || "Reading PDF…"
                        : "Runs locally in this browser with zero upload. For figures & blots, open Forensic Lab."}
                    </small>
                  </div>
                ) : (
                  <div>
                    <label>
                      Paste a result or table
                      <textarea
                        rows={4}
                        value={text}
                        placeholder="3 of 8 (75.0%) · t(28) = 1.20, p = .004 · Sensitivity 82%, Specificity 88%, Accuracy 94.5%"
                        onKeyDown={(e) => {
                          if ((e.metaKey || e.ctrlKey) && e.key === "Enter" && text.trim()) {
                            e.preventDefault();
                            runPastedTextSuperValidate();
                          }
                        }}
                        onChange={(e) => {
                          paste(e.target.value);
                          showQuick(undefined);
                          warn("");
                        }}
                      />
                    </label>
                    <div className="actions">
                      <button
                        type="button"
                        disabled={!text.trim()}
                        onClick={() => runPastedTextSuperValidate()}
                      >
                        Check text
                      </button>
                      <button
                        type="button"
                        className="run"
                        disabled={!text.trim()}
                        onClick={() => transferToStudio("passage", text)}
                      >
                        Load text
                      </button>
                      <button
                        type="button"
                        className="run"
                        onClick={() => {
                          paste(DEMO_PASSAGE);
                          runPastedTextSuperValidate(DEMO_PASSAGE);
                        }}
                      >
                        Try example
                      </button>
                    </div>
                    {quickResults && (
                      <section aria-label="Local arithmetic" className="quick-check">
                        <strong role="status">
                          {quickResults.length
                            ? `${quickResults.filter((c) => c.mismatch).length} of ${quickResults.length} calculations need review`
                            : "No supported calculation found. Studio can also check test statistics and means."}
                        </strong>
                        {quickResults.slice(0, 5).map(({ excerpt, proof, assumption }) => (
                          <div
                            key={`${excerpt}|${proof.method}|${proof.inputs.join(",")}|${proof.reported}|${assumption}`}
                          >
                            <b>{excerpt}</b>
                            <Replay proof={proof} defaultOpen />
                            <small>{assumption}</small>
                          </div>
                        ))}
                        {quickResults.length > 5 && <small>Showing the first five.</small>}
                        <button
                          type="button"
                          className="run"
                          onClick={() => transferToStudio("excerpt", text)}
                        >
                          Continue in Studio
                        </button>
                      </section>
                    )}
                  </div>
                )}
              </>
            )}

            {target === "collaborator" && (
              <form
                className="sv-mode-body"
                onSubmit={(e) => {
                  e.preventDefault();
                  void runCollaboratorScreen();
                }}
              >
                <label htmlFor="collab-query">
                  Researcher name, ORCID iD, or OpenAlex author URL
                </label>
                <div className="search">
                  <input
                    id="collab-query"
                    required
                    placeholder="e.g. 0000-0002-1825-0097 or researcher full name"
                    value={collabQuery}
                    onChange={(e) => {
                      setCollabQuery(e.target.value);
                      warn("");
                    }}
                  />
                  <button type="submit" disabled={busy || collabQuery.trim().length < 2}>
                    {busy ? "Screening…" : "Screen collaborator"}
                  </button>
                </div>
                <p className="entry-note">
                  Checks their OpenAlex publication record against indexed retractions, PubBug's public case ledger, co-author overlap on flagged papers, and automated math, statistics, and logic checks across available abstracts.
                </p>
              </form>
            )}

            {target === "draft" && (
              <div className="sv-mode-body">
                <div className="sv-privacy-banner">
                  <LockKeyhole size={15} />
                  <span>
                    <strong>100% private in-browser check.</strong> Your unpublished PDF, Excel or CSV source data, JATS XML, Python or Jupyter code, and BibTeX stay inside this tab. Zero bytes are uploaded.
                  </span>
                </div>
                <div
                  onDragEnter={(e) => {
                    e.preventDefault();
                    if (!busy) setDraftDragging(true);
                  }}
                  onDragOver={(e) => {
                    e.preventDefault();
                    if (!busy) setDraftDragging(true);
                  }}
                  onDragLeave={() => setDraftDragging(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDraftDragging(false);
                    if (busy) return;
                    if (e.dataTransfer.files?.length) {
                      void runPrivateDraftFiles(e.dataTransfer.files);
                    }
                  }}
                >
                  <label
                    className={draftDragging ? "studio-drop drop-active" : "studio-drop"}
                  >
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                      <FileSpreadsheet size={18} />
                      <span>
                        {busy
                          ? statusLine || "Scanning draft files locally…"
                          : "Drop PDF + .xlsx/.csv source data + .py/.ipynb code + .xml + .bib"}
                      </span>
                    </span>
                    <span className="run">Select draft files</span>
                    <input
                      type="file"
                      multiple
                      accept=".pdf,.xlsx,.csv,.tsv,.xml,.nxml,.py,.ipynb,.bib,.txt"
                      disabled={busy}
                      onChange={(e) => {
                        if (e.target.files?.length) void runPrivateDraftFiles(e.target.files);
                        e.target.value = "";
                      }}
                    />
                  </label>
                </div>
                <label>
                  Or paste unpublished results / tables to check locally
                  <textarea
                    rows={3}
                    value={draftText}
                    placeholder="Paste manuscript sections, tables, or stats…"
                    onKeyDown={(e) => {
                      if ((e.metaKey || e.ctrlKey) && e.key === "Enter" && !busy && draftText.trim()) {
                        e.preventDefault();
                        void runPrivateDraftFiles([]);
                      }
                    }}
                    onChange={(e) => setDraftText(e.target.value)}
                  />
                </label>
                <div className="actions">
                  <button
                    type="button"
                    disabled={busy || !draftText.trim()}
                    onClick={() => void runPrivateDraftFiles([])}
                  >
                    Validate draft locally
                  </button>
                  <button
                    type="button"
                    className="run"
                    disabled={busy}
                    onClick={() => {
                      setDraftText(DEMO_PASSAGE);
                      const report = buildLocalTextAudit(
                        "Sample unpublished draft",
                        DEMO_PASSAGE,
                        "Private local pre-submission check (zero upload)",
                      );
                      setDraftResult({
                        filesProcessed: ["Sample unpublished draft"],
                        textReport: report,
                        sheets: [],
                        codeReport: null,
                        xmlFindings: [],
                        bibDois: [],
                        totalFlags: report.totalFlags,
                      });
                    }}
                  >
                    Try sample draft
                  </button>
                  <a className="run" href="/lab">
                    Inspect figures &amp; blots in Lab
                  </a>
                </div>
              </div>
            )}

            {statusLine && !error && (
              <p className="sv-status-line" role="status">
                {statusLine}
              </p>
            )}
            {error && (
              <p role="alert">
                {error} <a href="/studio">Open Studio</a>
              </p>
            )}

            {target === "paper" && (
              <p className="entry-note">
                {agent === "local" ? (
                  "Instant deterministic checks run free. Upgrade any report to a 2-pass deep AI audit per run, or connect your own agent."
                ) : agent === "hosted" ? (
                  "Runs the free deterministic scan first, then lets you run our managed 2-pass Overturn-Challenged AI audit (1 credit / $9)."
                ) : ["openai", "anthropic", "gemini-api", "openrouter", "custom"].includes(agent) ? (
                  <>
                    Uses your {PROVIDER_NAMES[agent as Provider]} key directly from your browser via{" "}
                    <a href={studio + "#api-key"}>Audit Studio</a>. Nothing runs or publishes automatically.
                  </>
                ) : (
                  <>
                    Uses your {PROVIDER_NAMES[agent as Provider]} account via{" "}
                    <a href={studio + "#setup"}>PubBug Companion</a>. Nothing runs or publishes automatically.
                  </>
                )}
              </p>
            )}

            <div className="entry-doors">
              <a href="/lab">Figures &amp; spreadsheet lab</a>
              <a href="/agents">Connect your own agents (MCP)</a>
              <a href="/start">2-minute guided check</a>
              <a href="#findings">Browse open bugs</a>
              <a href="/companion">Desktop app (Mac / Win)</a>
            </div>
          </div>
          <AuditLibrary studio={studio} />
        </div>

        {(activeAudit || activeCode || draftResult || collabReport) && (
          <section className="sv-report" aria-label="Super Paper Validator results">
            {activeAudit && (
              <div className="card sv-report-card">
                <div className="sv-report-head">
                  <div>
                    <div className="meta">
                      <span className={flags ? "pill pill-challenge" : "pill"}>
                        {flags} automated {flags === 1 ? "flag" : "flags"}
                      </span>
                      <span className="pill">{activeAudit.coverage.scope.replaceAll("_", " ")}</span>
                      <span className="pill">
                        {activeAudit.coverage.detectorsRun} deterministic detectors
                      </span>
                      {activeAudit.paper.isRetracted && (
                        <span className="pill pill-challenge">RETRACTED</span>
                      )}
                    </div>
                    <h2>{activeAudit.paper.title}</h2>
                    <small className="sv-muted">
                      {activeAudit.paper.doi ? `DOI: ${activeAudit.paper.doi} · ` : ""}
                      {activeAudit.paper.journal ? `${activeAudit.paper.journal} · ` : ""}
                      {activeAudit.scannedCharCount.toLocaleString()} characters scanned ·{" "}
                      {activeAudit.coverage.tablesParsed} table(s) parsed
                    </small>
                  </div>
                  <div className="actions">
                    {activeAudit.paper.doi && (
                      <a
                        className="run"
                        href={`/studio?agent=${studioAgent}&q=${encodeURIComponent(activeAudit.paper.doi)}#load`}
                      >
                        Open in Studio
                      </a>
                    )}
                    <button type="button" className="run" onClick={clearResults}>
                      Clear
                    </button>
                  </div>
                </div>

                {!activeAudit.scannedCharCount && (
                  <p className="notice">No readable text was available. Add a PDF or paste the results to check the paper.</p>
                )}
                {activeAudit.paper.fullTextFallbackReason && <p className="notice">{activeAudit.paper.fullTextFallbackReason}</p>}
                {activeAudit.paper.fullTextTruncated && <p className="notice">Only the beginning of the article was scanned. Paste later sections to check them separately.</p>}
                {activeAudit.coverage.detectorErrors.length > 0 && (
                  <p className="notice">Incomplete scan. These checks failed: {activeAudit.coverage.detectorErrors.join(", ")}.</p>
                )}
                <PriorCases rows={activeAudit.existingFindings} />

                {(activeAudit.paper.retractedReferences.length > 0 ||
                  activeAudit.paper.updates.length > 0) && (
                  <div className="sv-group">
                    <h3>
                      Publisher notices &amp; retracted references
                    </h3>
                    <div className="sv-list">
                      {activeAudit.paper.updates.map((u) => (
                        <article key={u.doi} className="sv-finding-card">
                          <strong>
                            {u.label} {u.date ? `(${u.date})` : ""}
                          </strong>
                          <small>Notice DOI: {u.doi}</small>
                        </article>
                      ))}
                      {activeAudit.paper.retractedReferences.map((ref) => (
                        <article key={ref.openAlexId} className="sv-finding-card">
                          <div className="meta">
                            <span className="pill pill-challenge">Retracted citation</span>
                            {ref.year && <span>{ref.year}</span>}
                          </div>
                          <strong>{ref.title}</strong>
                          {ref.doi && <small>DOI: {ref.doi}</small>}
                        </article>
                      ))}
                    </div>
                  </div>
                )}

                {activeAudit.logicChecks.length > 0 && (
                  <div className="sv-group">
                    <h3>
                      Logical &amp; structural contradictions (
                      {activeAudit.logicChecks.length})
                    </h3>
                    <div className="sv-list">
                      {activeAudit.logicChecks.map((f) => (
                        <article key={f.id} className="sv-finding-card">
                          <div className="meta">
                            <span
                              className={
                                f.severity === "CRITICAL" ? "pill pill-challenge" : "pill"
                              }
                            >
                              {f.severity}
                            </span>
                            <span>{f.label}</span>
                          </div>
                          <blockquote>{f.excerpt}</blockquote>
                          <p>
                            <strong>Reported:</strong> {f.reported} · <strong>Expected:</strong>{" "}
                            {f.expected}
                          </p>
                          <p>{f.explanation}</p>
                          <small className="sv-muted">{f.assumption}</small>
                        </article>
                      ))}
                    </div>
                  </div>
                )}

                {(activeAudit.numberChecks.length > 0 ||
                  activeAudit.statChecks.length > 0 ||
                  activeAudit.grimChecks.length > 0 ||
                  activeAudit.advancedChecks.length > 0) && (
                  <div className="sv-group">
                    <h3>
                      Math, statistics, ML &amp; clinical table checks (
                      {activeAudit.numberChecks.length +
                        activeAudit.statChecks.length +
                        activeAudit.grimChecks.length +
                        activeAudit.advancedChecks.length}
                      )
                    </h3>
                    <div className="sv-list">
                      {activeAudit.numberChecks.map((n) => (
                        <article
                          key={`num:${n.excerpt}|${n.proof.method}|${n.proof.inputs.join(",")}|${n.proof.reported}`}
                          className="sv-finding-card"
                        >
                          <strong>{n.excerpt}</strong>
                          <Replay proof={n.proof} defaultOpen />
                          <small className="sv-muted">{n.assumption}</small>
                        </article>
                      ))}
                      {activeAudit.statChecks.map((s) => (
                        <article key={s.id} className="sv-finding-card">
                          <div className="meta">
                            <span
                              className={s.isDecisionError ? "pill pill-challenge" : "pill"}
                            >
                              {s.isDecisionError ? "Decision error" : "StatCheck mismatch"}
                            </span>
                            <span>{s.rawMatch}</span>
                          </div>
                          <p>{s.explanation}</p>
                        </article>
                      ))}
                      {activeAudit.grimChecks.map((g) => (
                        <article key={g.id} className="sv-finding-card">
                          <div className="meta">
                            <span className="pill pill-challenge">GRIM impossibility</span>
                            <span>{g.rawMatch}</span>
                          </div>
                          <p>{g.explanation}</p>
                        </article>
                      ))}
                      {activeAudit.advancedChecks.map((a) => (
                        <article key={a.id} className="sv-finding-card">
                          <div className="meta">
                            <span
                              className={
                                a.severity === "CRITICAL" ? "pill pill-challenge" : "pill"
                              }
                            >
                              {a.severity}
                            </span>
                            <span>{a.label}</span>
                          </div>
                          <blockquote>{a.excerpt}</blockquote>
                          <p>{a.explanation}</p>
                          <small className="sv-muted">{a.assumption}</small>
                        </article>
                      ))}
                    </div>
                  </div>
                )}

                {activeAudit.phraseChecks.length > 0 && (
                  <div className="sv-group">
                    <h3>Wording, tortured phrases &amp; LLM artifacts ({activeAudit.phraseChecks.length})</h3>
                    <div className="sv-list">
                      {activeAudit.phraseChecks.map((p) => (
                        <article key={p.id} className="sv-finding-card">
                          <div className="meta">
                            <span className="pill pill-challenge">{p.kind}</span>
                            <span>
                              "{p.phrase}" instead of "{p.canonicalTerm}"
                            </span>
                          </div>
                          <blockquote>{p.snippet}</blockquote>
                        </article>
                      ))}
                    </div>
                  </div>
                )}

                {draftResult && draftResult.sheets.length > 0 && (
                  <div className="sv-group">
                    <h3>
                      Source spreadsheet check (
                      {draftResult.sheets.reduce((n, s) => n + s.anomalies.length, 0)} anomalies)
                    </h3>
                    <div className="sv-list">
                      {draftResult.sheets.flatMap((sheet) =>
                        sheet.anomalies.length > 0 ? (
                          sheet.anomalies.map((an) => (
                            <article key={`${sheet.filename}:${an.id}`} className="sv-finding-card">
                              <div className="meta">
                                <span className="pill pill-challenge">{an.severity}</span>
                                <span>
                                  {sheet.filename} · {an.sheet} · {an.location}
                                </span>
                              </div>
                              <strong>{an.title}</strong>
                              <p>{an.detail}</p>
                            </article>
                          ))
                        ) : (
                          <article key={sheet.filename} className="sv-finding-card">
                            <div className="meta">
                              <span className="pill pill-verified">Clean spreadsheet</span>
                              <span>{sheet.filename}</span>
                            </div>
                            <small>
                              {sheet.summary.sheetCount} sheets, {sheet.summary.numericCellCount}{" "}
                              numeric cells checked, 0 automated anomalies.
                            </small>
                          </article>
                        ),
                      )}
                    </div>
                  </div>
                )}

                {activeCode && (
                  <div className="sv-group">
                    <h3>
                      ML &amp; analysis code audit ({activeCode.findings.length}{" "}
                      leakage / eval flags across {activeCode.filesScanned} file(s))
                    </h3>
                    <div className="sv-list">
                      {activeCode.findings.length > 0 ? (
                        activeCode.findings.map((f) => (
                          <article key={f.id} className="sv-finding-card">
                            <div className="meta">
                              <span className="pill pill-challenge">{f.severity}</span>
                              <span>
                                {f.file}:{f.line}
                              </span>
                            </div>
                            <strong>{f.title}</strong>
                            <pre className="sv-code-line">{f.snippet}</pre>
                            <p>{f.explanation}</p>
                          </article>
                        ))
                      ) : (
                        <article className="sv-finding-card">
                          <span className="pill pill-verified">0 leakage patterns flagged</span>
                        </article>
                      )}
                    </div>
                  </div>
                )}

                {draftResult && draftResult.xmlFindings.length > 0 && (
                  <div className="sv-group">
                    <h3>JATS XML table checks ({draftResult.xmlFindings.length})</h3>
                    <div className="sv-list">
                      {draftResult.xmlFindings.map((x) => (
                        <article
                          key={`xml:${x.file}:${x.location}:${x.detail}`}
                          className="sv-finding-card"
                        >
                          <div className="meta">
                            <span className="pill">{x.severity}</span>
                            <span>
                              {x.file} · {x.location}
                            </span>
                          </div>
                          <p>{x.detail}</p>
                        </article>
                      ))}
                    </div>
                  </div>
                )}

                {draftResult && draftResult.bibDois.length > 0 && (
                  <div className="sv-group">
                    <h3>Extracted BibTeX references ({draftResult.bibDois.length} DOIs)</h3>
                    <p className="sv-muted">
                      Screen all {draftResult.bibDois.length} citations for retractions and PubBug cases in the{" "}
                      <a href="/screen">Reference &amp; BibTeX Screener</a>
                    </p>
                  </div>
                )}

                {flags === 0 && activeAudit.scannedCharCount > 0 && !activeAudit.coverage.detectorErrors.length && (
                  <div className="sv-clean-box">
                    <Info size={18} />
                    <div>
                      <strong>No automated flags in the text checked.</strong>
                      <p>Text checks can miss problems in figures, source data and comparisons across sections. Review the original materials before drawing conclusions.</p>
                    </div>
                  </div>
                )}

                {activeAudit.contextGuardrails.length > 0 && (
                  <div className="sv-group">
                    <h3>Anti-false-positive guardrails detected</h3>
                    <div className="sv-list">
                      {activeAudit.contextGuardrails.map((g) => (
                        <p key={g.id} className="notice">
                          <strong>{g.label}:</strong> {g.advice}
                        </p>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {collabReport && (
              <div className="card sv-report-card">
                <div className="sv-report-head">
                  <div>
                    <div className="meta">
                      <span
                        className={
                          collabReport.summary.retractedCount > 0 ||
                          collabReport.summary.pubbugCaseCount > 0
                            ? "pill pill-challenge"
                            : "pill pill-verified"
                        }
                      >
                        {collabReport.summary.retractedCount} retraction(s) ·{" "}
                        {collabReport.summary.pubbugCaseCount} PubBug case(s) ·{" "}
                        {collabReport.summary.totalAutomatedLeads} abstract lead(s)
                      </span>
                      {collabReport.resolved.orcid && (
                        <span className="pill">ORCID {collabReport.resolved.orcid}</span>
                      )}
                      {collabReport.resolved.hIndex !== undefined && (
                        <span className="pill">h-index {collabReport.resolved.hIndex}</span>
                      )}
                    </div>
                    <h2>{collabReport.resolved.name}</h2>
                    <small className="sv-muted">
                      {collabReport.resolved.institution || "Institution unlisted"}
                      {collabReport.resolved.country ? ` (${collabReport.resolved.country})` : ""} ·{" "}
                      {collabReport.resolved.worksCount.toLocaleString()} indexed works ·{" "}
                      {collabReport.resolved.citedByCount.toLocaleString()} citations
                    </small>
                  </div>
                  <button type="button" className="run" onClick={clearResults}>
                    Clear
                  </button>
                </div>

                {collabReport.alternatives.length > 0 && (
                  <div className="sv-alt-authors">
                    <small>Wrong researcher? Switch profile:</small>
                    <div className="hero-samples">
                      {collabReport.alternatives.map((alt) => (
                        <button
                          key={alt.openAlexId}
                          type="button"
                          className="sample-link"
                          onClick={() => void runCollaboratorScreen(alt.openAlexId)}
                        >
                          {alt.name}
                          {alt.institution ? ` · ${alt.institution}` : ""} ({alt.worksCount} works)
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="sv-stat-strip">
                  <div>
                    <strong>{collabReport.summary.screenedWorks}</strong>
                    <small>Works screened</small>
                  </div>
                  <div>
                    <strong>{collabReport.summary.retractedCount}</strong>
                    <small>Retractions</small>
                  </div>
                  <div>
                    <strong>{collabReport.summary.pubbugCaseCount}</strong>
                    <small>PubBug cases</small>
                  </div>
                  <div>
                    <strong>{collabReport.summary.papersWithAutomatedLeads}</strong>
                    <small>Papers with math or logic leads</small>
                  </div>
                </div>

                {collabReport.flaggedCoauthors.length > 0 && (
                  <div className="sv-group">
                    <h3>Co-authors on retracted or PubBug-flagged works</h3>
                    <div className="hero-samples">
                      {collabReport.flaggedCoauthors.map((co) => (
                        <button
                          key={co.openAlexId || co.name}
                          type="button"
                          className="sample-link"
                          onClick={() => void runCollaboratorScreen(co.openAlexId || co.name)}
                        >
                          {co.name} ({co.retractedTogether} retracted, {co.pubbugFlaggedTogether}{" "}
                          PubBug)
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="sv-group">
                  <h3>Screened publication record ({collabReport.works.length})</h3>
                  <div className="sv-list">
                    {collabReport.works.slice(0, 20).map((w) => (
                      <article key={w.openAlexId} className="sv-finding-card">
                        <div className="meta">
                          {w.isRetracted && (
                            <span className="pill pill-challenge">RETRACTED</span>
                          )}
                          {w.pubbugCases.map((c) => (
                            <a
                              key={c.caseId}
                              href={c.canonicalPath}
                              className="pill pill-challenge"
                            >
                              {c.caseId}
                            </a>
                          ))}
                          {w.automatedLeads.length > 0 && (
                            <span className="pill">
                              {w.automatedLeads.length} abstract lead(s)
                            </span>
                          )}
                          {w.year && <span>{w.year}</span>}
                          {w.journal && <span>{w.journal}</span>}
                          <span>{w.citedByCount.toLocaleString()} citations</span>
                        </div>
                        <strong>{w.title}</strong>
                        {w.automatedLeads.length > 0 && (
                          <ul className="sv-mini-leads">
                            {w.automatedLeads.map((l) => (
                              <li key={`${l.detector}:${l.label}:${l.excerpt}`}>
                                <strong>[{l.severity}] {l.label}:</strong> {l.detail}
                              </li>
                            ))}
                          </ul>
                        )}
                        {w.doi && (
                          <div className="actions">
                            <button
                              type="button"
                              className="run"
                              onClick={() => void runPaperSuperValidate(w.doi)}
                            >
                              Super Validate full paper
                            </button>
                            <small>DOI: {w.doi}</small>
                          </div>
                        )}
                      </article>
                    ))}
                  </div>
                </div>

                <p className="notice">{collabReport.coverageNote}</p>
              </div>
            )}

            {deepInput && <DeepAuditRunner input={deepInput} studioHref={studio} />}
          </section>
        )}
      </section>

      {showOverviewBand && (
        <section className="workflow-band sv-overview-band" aria-label="Super Paper Validator capabilities and pricing">
          <div className="sv-overview-head">
            <h2>What PubBug checks</h2>
            <a className="run" href="/validate">
              Open dedicated Super Validator
            </a>
          </div>
          <div className="sv-suite-grid">
            <article className="card sv-suite-card">
              <strong>Math and statistics</strong>
              <p>
                StatCheck p-value recomputation, GRIM integer means, whole-person percentages, ANOVA partial η², OR and HR log-CI symmetry, Carlisle RCT balance, and clinical 2×2 Bayes checks.
              </p>
            </article>
            <article className="card sv-suite-card">
              <strong>Logical and structural contradictions</strong>
              <p>
                Sample-size N drift against degrees of freedom, impossible metric bounds (p&gt;1, |r|&gt;1, SD&lt;0, inverted CIs), duplicate table rows, sex percentages over 100%, and 2-pass Overturn-Challenged AI logic checks.
              </p>
            </article>
            <article className="card sv-suite-card">
              <strong>Source data, code, and figures</strong>
              <p>
                Excel and CSV checks for live RAND formulas, hidden sheets, cloned or shifted columns, and partial-series reuse, plus ML code leakage checks, JATS XML table checks, and Forensic Lab blot and spectra lenses.
              </p>
            </article>
            <article className="card sv-suite-card">
              <strong>Collaborators and citations</strong>
              <p>
                Screen any researcher by name or ORCID across OpenAlex retractions, PubBug cases, co-author overlap, and abstract math, or screen full BibTeX reference lists before citing.
              </p>
            </article>
          </div>

          <div className="sv-lanes-summary">
            <article className="card sv-lane-card">
              <div className="sv-exec-top">
                <h3>Managed 2-pass AI audit</h3>
                <strong>From $5 / deep audit</strong>
              </div>
              <p>
                Deterministic checks are always free. For a 2-pass AI audit with hostile Overturn Challenge and no setup, pay per run (${CREDIT_PACKS[0]?.priceUsd}) or buy a credit pack (5 for ${CREDIT_PACKS[1]?.priceUsd}, 20 for ${CREDIT_PACKS[3]?.priceUsd}).
              </p>
              <div className="workflow-card-links">
                <a href="/validate">Start a validation</a>
                <a href="/studio?mode=presubmit">Pre-submission check</a>
              </div>
            </article>

            <article className="card sv-lane-card">
              <div className="sv-exec-top">
                <h3>Connect your own agent</h3>
                <strong>0 PubBug markup</strong>
              </div>
              <p>
                Connect Claude Code, Codex, Cursor, Gemini CLI, T3 Code, or Antigravity via remote MCP (<code>https://pubbug.org/api/mcp</code>), paste your own browser API key (OpenAI, Anthropic, Gemini, OpenRouter, Ollama), or use our local Desktop Companion.
              </p>
              <div className="workflow-card-links">
                <a href="/agents">Connect via MCP &amp; CLI</a>
                <a href="/studio#api-key">Use your browser API key</a>
              </div>
            </article>
          </div>
        </section>
      )}
    </>
  );
}
