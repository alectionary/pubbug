"use client";
import { paperLink } from "@/lib/community";


import { useMemo, useState } from "react";
import {
  Info,
  FileSpreadsheet,
  FileText,

  LockKeyhole,

} from "lucide-react";
import { paperMatcher, type PaperIdentifierCarrier } from "@/lib/domain/paper-id";
import { STATUS_LABELS } from "@/lib/ledger-labels";
import type { UnifiedCase } from "@/lib/ledger";
import { normalizeIdentifier } from "@/lib/proof";
import { WatchButton } from "./WatchButton";
import { StartReport } from "./StartReport";
import styles from "./PaperEntry.module.css";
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

const EXAMPLE_RESULT = "Treatment succeeded in 3 of 8 (75.0%).";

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

export type PriorCaseSummary = Pick<
  UnifiedCase,
  "canonicalPath" | "question" | "location" | "status" | "response" | "title" | "slug" | "doi" | "pmid" | "pmcid"
> & {
  works: PaperIdentifierCarrier[];
};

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
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

const EMPTY_CASES: PriorCaseSummary[] = [];

export function SuperValidator({
  cases = EMPTY_CASES,
  initialTarget = "paper",
  initialQuery = "",
  initialMode = "Paper ID",
  showOverviewBand = true,
}: {
  cases?: PriorCaseSummary[];
  initialTarget?: TargetMode | undefined;
  initialQuery?: string | undefined;
  initialMode?: PaperInputTab;
  showOverviewBand?: boolean | undefined;
}) {
  const [target, setTarget] = useState<TargetMode>(initialTarget);
  const [agent, selectAgent] = useState("local");
  const studio = "/studio?agent=" + agent;

  const [mode, choose] = useState<PaperInputTab>(initialMode);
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
    showQuick(undefined);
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
    if (!/^(10\.\d{4,9}\/\S+|(?:PMID:)?\d{5,9}|\d{4}\.\d{4,5}(?:v\d+)?)$/i.test(normalizeIdentifier(raw))) {
      warn("Enter a DOI, PubMed ID or arXiv ID. For sentences or tables, choose Paste text.");
      return;
    }
    setTarget("paper");
    choose("Paper ID");
    clearResults();
    if (overrideId) edit(overrideId);
    wait(true);
    warn("");
    setCollabReport(null);
    setDraftResult(null);
    setPaperCodeReport(null);
    setStatusLine("Looking for the paper and checking its results…");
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
        throw new Error(auditData.error || "Could not check this paper.");
      }
      setPaperReport(auditData);
      if (repoTrim && !codeRes?.ok) {
        warn("The paper scan finished, but the code repository could not be checked.");
      }
      if (codeRes && codeRes.ok) {
        const codeData = (await codeRes.json()) as CodeAuditReport;
        setPaperCodeReport(codeData);
      }
      setStatusLine("Your results are ready below.");
    } catch (e) {
      warn(e instanceof Error ? e.message : "Could not check this paper.");
      setStatusLine("");
    } finally {
      wait(false);
    }
  }

  async function openPDF(file: File) {
    clearResults();
    wait(true);
    warn("");
    if (agent !== "local") {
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
    setStatusLine("Looking up the author in OpenAlex and checking retractions, PubBug cases, co-authors, and abstracts…");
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
    setDraftResult(null);
    setStatusLine("Checking your files in this browser…");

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
      title: "Private manuscript draft",
      sourceText: draftResult.textReport?.paper.fullTextExcerpt || draftText,
      deterministicSummary: summarizeDeterministicSignals({
        privateDraft: true,
        audit: draftResult.textReport,
        sheet: draftResult.sheets[0] ?? null,
        code: draftResult.codeReport,
      }),
    };
  }

  const activeAudit = paperReport || draftResult?.textReport || null;
  const activeCode = paperCodeReport || draftResult?.codeReport || null;
  const flags = draftResult?.totalFlags ?? ((activeAudit?.totalFlags || 0) + (activeCode?.findings.length || 0));
  const remainingNumbers = quickResults
    ? quickResults.slice(5).filter((row) => row.mismatch)
    : activeAudit?.numberChecks ?? [];
  const preview = useMemo(() => {
    if (target !== "paper" || mode !== "Paper ID" || paperReport || !id.trim()) return [];
    return cases.filter(paperMatcher(id));
  }, [cases, id, mode, target, paperReport]);

  return (
    <>
      <section className="intro audit-entry">
        <div className={styles.entry}>
          <div>
            <h1>{target === "paper" ? "Check a research paper" : target === "draft" ? "Check your draft" : "Look up a researcher"}</h1>
            {target === "paper" && <p className={styles.lead}>See what other readers found and check whether the numbers add up.</p>}
            {target === "paper" && (
              <>
                <div className={styles.controls}>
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
                        {label === "Paper ID" ? "DOI or ID" : label}
                      </button>
                    ))}
                  </div>
                  <details className={styles.picker}>
                    <summary>{agent === "local" ? "Use an AI assistant" : "Change assistant"}</summary>
                    <label className={styles.agent}>
                      Review with
                    <select value={agent} disabled={busy} onChange={(e) => selectAgent(e.target.value)}>
                      <option value="local">PubBug · free</option>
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
                  </details>
                </div>

                {mode === "Paper ID" ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (agent === "local") {
                        void runPaperSuperValidate();
                      } else {
                        openPaperInStudio();
                      }
                    }}
                  >
                    <label htmlFor="paper-id">DOI, PubMed ID or arXiv ID</label>
                    <div className={styles.search}>
                      <input
                        disabled={busy}
                        id="paper-id"
                        required
                        placeholder="Paste a DOI or paper ID"
                        value={id}
                        onChange={(e) => {
                          changePaper(e.target.value);
                        }}
                      />
                      <button type="submit" disabled={busy || !id.trim()}>
                        {busy ? "Checking…" : agent === "local" ? "Check paper" : "Load paper"}
                      </button>
                    </div>
                    {agent !== "local" && <small>Open the paper in Studio. You can connect your agent and review the source before it runs.</small>}
                    <div aria-live="polite">
                      <PriorCases rows={preview} />
                    </div>
                    {agent === "local" && id.trim() && <details className="sv-extra-attach">
                      <summary>Include a table or GitHub repository</summary>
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
                    </details>}
                    {!id.trim() && <div className={styles.sample}>
                      No paper handy? <button type="button" disabled={busy} onClick={() => changePaper("10.1038/s41467-024-52161-4")}>Try a published example</button>
                    </div>}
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
                        : "PubBug reads the PDF in your browser."}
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
                            if (agent === "local") runPastedTextSuperValidate();
                          else transferToStudio("passage", text);
                          }
                        }}
                        onChange={(e) => {
                          clearResults();
                          paste(e.target.value);
                        }}
                      />
                    </label>
                    <div className="actions">
                      <button type="button" disabled={!text.trim()}
                        onClick={() => agent === "local" ? runPastedTextSuperValidate() : transferToStudio("passage", text)}>
                        {agent === "local" ? "Check text" : "Load text"}
                      </button>
                      <button
                        type="button"
                        className="run"
                        onClick={() => {
                          paste(EXAMPLE_RESULT);
                          runPastedTextSuperValidate(EXAMPLE_RESULT);
                        }}
                      >
                        Try example
                      </button>
                    </div>
                    <small>Text checks run in your browser. Nothing is published.</small>
                    {quickResults && (
                      <section aria-label="Local arithmetic" className="quick-check">
                        <strong role="status">
                          {quickResults.length
                            ? `${quickResults.filter((c) => c.mismatch).length} of ${quickResults.length} calculations need review`
                            : "No simple calculation found. See the other checks below."}
                        </strong>
                        {quickResults.slice(0, 5).map(({ excerpt, proof, assumption, mismatch }) => (
                          <div
                            key={`${excerpt}|${proof.method}|${proof.inputs.join(",")}|${proof.reported}|${assumption}`}
                          >
                            <b>{excerpt}</b>
                            <Replay proof={proof} defaultOpen />
                            <small>{assumption}</small>
                            {mismatch && text !== EXAMPLE_RESULT && <StartReport {...{ excerpt, proof, assumption }} />}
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
                    {busy ? "Screening…" : "Find papers"}
                  </button>
                </div>
                <p className="entry-note">
                  Find published cases and retraction notices linked to this researcher’s papers. Check the author match before interpreting results.
                </p>
              </form>
            )}

            {target === "draft" && (
              <div className="sv-mode-body">
                <div className="sv-privacy-banner">
                  <LockKeyhole size={15} />
                  <span>
                    <strong>Your local check stays in this tab.</strong> Nothing is published. Only share text with your own agent or model if you have permission.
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
                  Or paste draft results or tables to check in this browser
                  <textarea
                    rows={3}
                    spellCheck={false}
                    autoComplete="off"
                    disabled={busy}
                    value={draftText}
                    placeholder="Paste manuscript sections, tables, or stats…"
                    onKeyDown={(e) => {
                      if ((e.metaKey || e.ctrlKey) && e.key === "Enter" && !busy && draftText.trim()) {
                        e.preventDefault();
                        void runPrivateDraftFiles([]);
                      }
                    }}
                    onChange={(e) => { clearResults(); setDraftText(e.target.value); }}
                  />
                </label>
                <div className="actions">
                  <button
                    type="button"
                    disabled={busy || !draftText.trim()}
                    onClick={() => void runPrivateDraftFiles([])}
                  >
                    Check my draft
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

            {!busy && !activeAudit && !collabReport && !draftResult && (
              <div className={styles.other}>
                {target !== "paper" && <button type="button" onClick={() => { clearResults(); setTarget("paper"); }}>Check a paper</button>}
                {target !== "draft" && <button type="button" onClick={() => { clearResults(); setTarget("draft"); }}>Check a private draft</button>}
                {target !== "collaborator" && <button type="button" onClick={() => { clearResults(); setTarget("collaborator"); }}>Look up a researcher</button>}
              </div>
            )}
          </div>
        </div>

        {(activeAudit || activeCode || draftResult || collabReport) && (
          <section className="sv-report" aria-label="Check results">
            {activeAudit && (
              <div className="card sv-report-card">
                <div className="sv-report-head">
                  <div>
                    <div className="meta">
                      <span className={flags ? "pill pill-challenge" : "pill"}>
                        {flags} automated {flags === 1 ? "flag" : "flags"}
                      </span>
                      <span className="pill">{activeAudit.coverage.scope === "full_text" && activeAudit.paper.fullTextTruncated ? "partial text" : activeAudit.coverage.scope.replaceAll("_", " ")}</span>
                      <span className="pill">
                        {activeAudit.coverage.detectorsRun} checks
                      </span>
                      {activeAudit.paper.isRetracted && (
                        <span className="pill pill-challenge">RETRACTED</span>
                      )}
                    </div>
                    <h2>{activeAudit.paper.title}</h2>
                    <small className="sv-muted">
                      {activeAudit.paper.doi ? `DOI: ${activeAudit.paper.doi} · ` : ""}
                      {activeAudit.paper.journal ? `${activeAudit.paper.journal} · ` : ""}
                      {activeAudit.scannedCharCount.toLocaleString()} characters checked
                    </small>
                  </div>
                  <div className="actions">
                    {activeAudit.paper.doi && <WatchButton key={activeAudit.paper.doi} doi={activeAudit.paper.doi} title={activeAudit.paper.title} />}
                    <button type="button" className="run" onClick={clearResults}>
                      Clear
                    </button>
                  </div>
                </div>

                {!activeAudit.scannedCharCount && (
                  <p className="notice">No readable text was available. Add a PDF or paste the results to check the paper.</p>
                )}
                {activeAudit.paper.fullTextFallbackReason && <p className="notice">{activeAudit.paper.fullTextFallbackReason}</p>}
                {activeAudit.paper.fullTextTruncated && <p className="notice">Only the start of the paper was scanned. Paste later sections to check them separately.</p>}
                {activeAudit.coverage.detectorErrors.length > 0 && (
                  <p className="notice">Incomplete scan. These checks failed: {activeAudit.coverage.detectorErrors.join(", ")}.</p>
                )}
                <PriorCases rows={activeAudit.existingFindings} />
                {activeAudit.paper.doi && (
                  <div className={styles.next}>
                    <a href={paperLink(activeAudit.paper.doi)}>Open paper record</a>
                    <a href={"/contribute?doi=" + encodeURIComponent(activeAudit.paper.doi)}>Report a finding</a>
                    {["codex", "claude"].map((provider) => (
                      <a key={provider} href={"/studio?agent=" + provider + "&q=" + encodeURIComponent(activeAudit.paper.doi) + "#load"}>
                        Review with {provider === "codex" ? "Codex" : "Claude Code"}
                      </a>
                    ))}
                  </div>
                )}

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
                      Possible inconsistencies (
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

                {(remainingNumbers.length > 0 ||
                  activeAudit.statChecks.length > 0 ||
                  activeAudit.grimChecks.length > 0 ||
                  activeAudit.advancedChecks.length > 0) && (
                  <div className="sv-group">
                    <h3>
                      Numbers to check (
                      {remainingNumbers.length +
                        activeAudit.statChecks.length +
                        activeAudit.grimChecks.length +
                        activeAudit.advancedChecks.length}
                      )
                    </h3>
                    <div className="sv-list">
                      {remainingNumbers.map((n) => (
                        <article
                          key={`num:${n.excerpt}|${n.proof.method}|${n.proof.inputs.join(",")}|${n.proof.reported}`}
                          className="sv-finding-card"
                        >
                          <strong>{n.excerpt}</strong>
                          <Replay proof={n.proof} defaultOpen />
                          <small className="sv-muted">{n.assumption}</small>
                          {paperReport && <StartReport doi={activeAudit.paper.doi} excerpt={n.excerpt} proof={n.proof} assumption={n.assumption} />}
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
                    <h3>Wording to review ({activeAudit.phraseChecks.length})</h3>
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
                      ML &amp; analysis code checks ({activeCode.findings.length}{" "}
                      leakage or eval flags in {activeCode.filesScanned} file{activeCode.filesScanned === 1 ? "" : "s"})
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
                    <h3>Other explanations to consider</h3>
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
                        {collabReport.summary.retractedCount} retraction{collabReport.summary.retractedCount === 1 ? "" : "s"} ·{" "}
                        {collabReport.summary.pubbugCaseCount} PubBug case{collabReport.summary.pubbugCaseCount === 1 ? "" : "s"} ·{" "}
                        {collabReport.summary.totalAutomatedLeads} abstract lead{collabReport.summary.totalAutomatedLeads === 1 ? "" : "s"}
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
                  <h3>Screened papers ({collabReport.works.length})</h3>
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
                              {w.automatedLeads.length} abstract lead{w.automatedLeads.length === 1 ? "" : "s"}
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
                              Check this paper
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

            {deepInput && <details className={styles.more}>
              <summary>Get a second opinion with AI</summary>
              <p>Use your own agent, API key or local model. To verify an agent’s reply against a draft, use the <a href="/notebook">private manuscript checker</a>.</p>
              <DeepAuditRunner input={deepInput} studioHref={studio} />
            </details>}
          </section>
        )}
      </section>

      {showOverviewBand && target === "paper" && !activeAudit && !busy && !id.trim() && mode === "Paper ID" && (
        <div className={styles.example}>
          <AuditLibrary studio={studio} />
        </div>
      )}
    </>
  );
}
