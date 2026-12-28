"use client";
import { paperCompleted, recordEvent } from "@/lib/participation";
import { statConsequence, scanReading } from "@/lib/domain/scan-reading";
import { paperLink } from "@/lib/community-meta";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import {
  ArrowRight,
  FileSpreadsheet,
  FileText,
  Info,
  LockKeyhole,
  Sparkles,
} from "lucide-react";
import { paperMatcher, type PaperIdentifierCarrier } from "@/lib/domain/paper-id";
import { STATUS_LABELS } from "@/lib/ledger-labels";
import type { UnifiedCase } from "@/lib/ledger";
import { normalizeIdentifier } from "@/lib/proof-meta";
import { WatchButton } from "./WatchButton";
import { StartReport } from "./StartReport";
import styles from "./PaperEntry.module.css";
import type { PaperAuditReport } from "@/lib/forensics/audit";
import type { CollaboratorReport } from "@/lib/forensics/collaborator";
import { reviewCalculations } from "@/lib/domain/calculation-review";
import { runPhraseScan } from "@/lib/forensics/phrases";
import type { SpreadsheetReport } from "@/lib/forensics/xray-sheet";
import type { CodeAuditReport } from "@/lib/forensics/code-audit";
import { readPages } from "@/app/notebook/read-pages";
import {
  summarizeDeterministicSignals,
  type SuperValidationInput,
} from "@/lib/validator";
import { Replay } from "./Replay";
import { PaperChecks } from "./PassedChecks";
import { AuditLibrary } from "./AuditLibrary";
import { CheckReport, type DraftFiles } from "./CheckReport";
import { compareFlags } from "@/lib/domain/revision-check";
import { DeepAuditRunner } from "./DeepAuditRunner";

const VALIDATE_BASELINE_KEY = "pubbug.validate.baseline.v1";

type DraftSnapshot = {
  keys: string[];
  flagCount: number;
  savedAt: string;
};

function hashFingerprint(value: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    h1 ^= code;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= code + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return (h1 >>> 0).toString(16).padStart(8, "0") + (h2 >>> 0).toString(16).padStart(8, "0");
}

function readDraftSnapshot(): DraftSnapshot | null {
  try {
    const raw = localStorage.getItem(VALIDATE_BASELINE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<DraftSnapshot>;
    if (
      !parsed ||
      !Array.isArray(parsed.keys) ||
      !parsed.keys.every((k) => typeof k === "string") ||
      typeof parsed.flagCount !== "number" ||
      typeof parsed.savedAt !== "string"
    ) {
      return null;
    }
    return {
      keys: parsed.keys,
      flagCount: parsed.flagCount,
      savedAt: parsed.savedAt,
    };
  } catch {
    return null;
  }
}

function draftFlagKeys(bundle: DraftBundleResult): string[] {
  const keys: string[] = [];
  if (bundle.textReport) {
    for (const n of bundle.textReport.numberChecks) {
      keys.push(hashFingerprint(`num:${n.proof.method}:${n.excerpt}:${n.proof.reported}`));
    }
    for (const s of bundle.textReport.statChecks) {
      keys.push(hashFingerprint(`stat:${s.rawMatch}:${s.explanation}`));
    }
    for (const g of bundle.textReport.grimChecks) {
      keys.push(hashFingerprint(`grim:${g.rawMatch}:${g.explanation}`));
    }
    for (const p of bundle.textReport.phraseChecks) {
      keys.push(hashFingerprint(`phrase:${p.kind}:${p.phrase}:${p.snippet}`));
    }
    for (const a of bundle.textReport.advancedChecks) {
      keys.push(hashFingerprint(`adv:${a.label}:${a.excerpt}`));
    }
    for (const l of bundle.textReport.logicChecks) {
      keys.push(hashFingerprint(`logic:${l.label}:${l.excerpt}`));
    }
  }
  for (const sheet of bundle.sheets) {
    for (const an of sheet.anomalies) {
      keys.push(hashFingerprint(`sheet:${an.sheet}:${an.location}:${an.title}`));
    }
  }
  if (bundle.codeReport) {
    for (const f of bundle.codeReport.findings) {
      keys.push(hashFingerprint(`code:${f.file}:${f.line}:${f.title}`));
    }
  }
  for (const xml of bundle.xmlChecks) {
    for (const f of xml.findings) {
      keys.push(hashFingerprint(`xml:${f.location}:${f.detail}`));
    }
  }
  return keys;
}

type TargetMode = "paper" | "collaborator" | "draft";
type PaperInputTab = "Paper ID" | "PDF" | "Paste text";

interface DraftBundleResult extends DraftFiles {
  textReport: PaperAuditReport | null;
  codeReport: CodeAuditReport | null;
  totalFlags: number;
}

const PASSING_RESULT = "In this example, 3 of 8 (37.5%) returned. Each of 12 groups met four times, giving 12 × 4 = 48 sessions. The test gave z = 1.96, p = .050.";
const EXAMPLE_RESULT = "Treatment succeeded in 3 of 8 (75.0%).";

const DEMO_PASSAGE = [
  "In our study of N = 40 patients, treatment succeeded in 3 of 8 (75.0%) subjects and 99.7% of 52 patients in the validation cohort.",
  "Comparison between groups gave t(68) = 1.20, p = .004 (reported significant) and correlation r = 1.14.",
  "Our classifier achieved sensitivity 82.0%, specificity 88.0%, and overall accuracy 94.5% with F1 = 0.96 (precision 0.85, recall 0.88).",
  "95% CI: 2.40 to 1.15; SD = -1.2.",
].join("\n");

async function buildLocalTextAudit(
  title: string,
  text: string,
  sourceLabel: string,
  calculations = reviewCalculations(text),
): Promise<PaperAuditReport> {
  const [
    { scanAnovaEta, scanCarlisleBaseline, scanContextGuardrails, scanMlMetrics, scanRegressionCi },
    { scanClinicalAndMatrixTables },
    { runLogicChecks },
  ] = await Promise.all([
    import("@/lib/forensics/advanced"),
    import("@/lib/forensics/clinical-tables"),
    import("@/lib/forensics/logic-checks"),
  ]);
  const { numberChecks, statChecks, grimChecks, calculationReview } = calculations;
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
    calculationReview,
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
  review?: string;
  works: PaperIdentifierCarrier[];
};

function PriorCases({ rows }: {
  rows: Array<Pick<UnifiedCase, "canonicalPath" | "question" | "location" | "status" | "response" | "title"> & {review?:string}>;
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
              {row.review && <span>{row.review}</span>}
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

let cachedPriorCases: PriorCaseSummary[] | null = null;
let priorCasesPromise: Promise<PriorCaseSummary[]> | null = null;

function loadPriorCases(): Promise<PriorCaseSummary[]> {
  if (cachedPriorCases) return Promise.resolve(cachedPriorCases);
  if (priorCasesPromise) return priorCasesPromise;
  priorCasesPromise = (async () => {
    try {
      const res = await fetch("/api/cases?view=prior");
      if (!res.ok) return [];
      const data = (await res.json()) as { cases?: PriorCaseSummary[] } | PriorCaseSummary[];
      const rows = Array.isArray(data) ? data : Array.isArray(data.cases) ? data.cases : [];
      if (rows.length > 0) cachedPriorCases = rows;
      return rows;
    } catch {
      return [];
    } finally {
      priorCasesPromise = null;
    }
  })();
  return priorCasesPromise;
}

const subscribeToHydration = () => () => undefined;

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
  const [loadedCases, setLoadedCases] = useState<PriorCaseSummary[]>(() =>
    cases.length > 0 ? cases : cachedPriorCases ?? EMPTY_CASES,
  );
  const activeCases = cases.length > 0 ? cases : loadedCases;
  const [target, setTarget] = useState<TargetMode>(initialTarget);
  const [agent, selectAgent] = useState("local");
  const studio = "/studio?agent=" + agent;
  const local = agent === "local";

  const [mode, choose] = useState<PaperInputTab>(initialMode);
  const [id, edit] = useState(initialQuery);
  const [githubUrl, setGithubUrl] = useState("");
  const [extraText, setExtraText] = useState("");
  const [text, paste] = useState("");
  const [error, warn] = useState("");
  const [decision, setDecision] = useState("");
  const [busy, wait] = useState(false);
  const ready = useSyncExternalStore(subscribeToHydration, () => true, () => false);
  const controlsDisabled = !ready || busy;
  const [statusLine, setStatusLine] = useState("");
  const [quickResults, showQuick] = useState<ReturnType<typeof reviewCalculations>["numbers"]>();

  const [paperReport, setPaperReport] = useState<PaperAuditReport | null>(null);
  const [paperCodeReport, setPaperCodeReport] = useState<CodeAuditReport | null>(null);

  const [collabQuery, setCollabQuery] = useState("");
  const [collabReport, setCollabReport] = useState<CollaboratorReport | null>(null);

  const [draftText, setDraftText] = useState("");
  const [draftResult, setDraftResult] = useState<DraftBundleResult | null>(null);
  const [draftSnapshot, setDraftSnapshot] = useState<DraftSnapshot | null>(null);
  const [snapshotError, setSnapshotError] = useState("");
  const [pdfDragging, setPdfDragging] = useState(false);
  const [draftDragging, setDraftDragging] = useState(false);

  useEffect(() => {
    try {
      if (initialQuery && sessionStorage.getItem("pubbug-scan-once") === initialQuery && agent === "local") {
        sessionStorage.removeItem("pubbug-scan-once");
        document.querySelector<HTMLInputElement>("#paper-id")?.form?.requestSubmit();
      }
    } catch {}
  }, [initialQuery, agent]);

  useEffect(() => {
    if (cases.length > 0 || !initialQuery.trim()) return;
    let cancelled = false;
    void (async () => {
      const rows = await loadPriorCases();
      if (!cancelled && rows.length > 0) setLoadedCases(rows);
    })();
    return () => {
      cancelled = true;
    };
  }, [cases.length, initialQuery]);

  function ensurePriorCases() {
    if (cases.length > 0 || loadedCases.length > 0) return;
    void (async () => {
      const rows = await loadPriorCases();
      if (rows.length > 0) setLoadedCases(rows);
    })();
  }

  useEffect(() => {
    const saved = readDraftSnapshot();
    if (saved) queueMicrotask(() => setDraftSnapshot(saved));
  }, []);

  function saveDraftSnapshot(bundle: DraftBundleResult) {
    const keys = draftFlagKeys(bundle);
    const next: DraftSnapshot = {
      keys,
      flagCount: keys.length,
      savedAt: new Date().toISOString(),
    };
    setDraftSnapshot(next);
    try {
      localStorage.setItem(VALIDATE_BASELINE_KEY, JSON.stringify(next));
      setSnapshotError("");
    } catch {
      setSnapshotError("Could not save snapshot in this browser.");
    }
  }

  function forgetDraftSnapshot() {
    setDraftSnapshot(null);
    setSnapshotError("");
    try {
      localStorage.removeItem(VALIDATE_BASELINE_KEY);
    } catch {}
  }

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
    if (value.trim()) ensurePriorCases();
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
    setStatusLine("Fetching paper and checking results…");
    try {
      const auditPromise = fetch("/api/audit", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          input: raw,
          ...(!overrideId && extraText.trim() ? { extraText: extraText.trim() } : {}),
        }),
      });
      const repoTrim = overrideId ? "" : githubUrl.trim();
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
      setDecision("");
      if (auditData.scannedCharCount > 0 && auditData.coverage.scope !== "metadata_only" && auditData.paper.source !== "raw" && (overrideId || !extraText.trim())) {
        void paperCompleted(auditData.paper.doi || auditData.paper.identifier);
      }
      if (repoTrim && !codeRes?.ok) {
        warn("Paper scan finished, but the code repository check failed.");
      }
      if (codeRes && codeRes.ok) {
        const codeData = (await codeRes.json()) as CodeAuditReport;
        setPaperCodeReport(codeData);
      }
      setStatusLine("");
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
      const report = await buildLocalTextAudit(
        file.name,
        fullText,
        "Local PDF",
      );
      report.coverage.missingPages = pages.filter(page => !page.trim()).length;
      setPaperReport(report);
      setStatusLine(`Read ${pages.length - report.coverage.missingPages} of ${pages.length} ${pages.length === 1 ? "page" : "pages"} in your browser.`);
    } catch (e) {
      warn(e instanceof Error ? e.message : "Could not read the PDF. Try pasting the text.");
      setStatusLine("");
    } finally {
      wait(false);
    }
  }

  async function runPastedTextSuperValidate(sampleOverride?: string) {
    const body = (sampleOverride ?? text).trim();
    if (!body) return;
    warn("");
    setCollabReport(null);
    setDraftResult(null);
    setPaperCodeReport(null);
    wait(true);
    try {
      const calculations = reviewCalculations(body);
      showQuick(calculations.numbers);
      const report = await buildLocalTextAudit(
        "Your passage",
        body,
        "Checked in your browser",
        calculations,
      );
      setPaperReport(report);
      setStatusLine("");
    } catch {
      warn("Could not load local checks. Try again.");
    } finally {
      wait(false);
    }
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
    setStatusLine("Checking OpenAlex, retractions, PubBug cases, co-authors, and abstracts…");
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
      let missingPages = 0;
      const sheets: SpreadsheetReport[] = [];
      const codeFiles: Array<{ name: string; content: string }> = [];
      const xmlChecks: DraftFiles["xmlChecks"] = [];
      const identifiers = new Set<string>();
      let hasBibliography = false;

      for (const f of files) {
        const lower = f.name.toLowerCase();
        filesProcessed.push(f.name);
        if (lower.endsWith(".pdf")) {
          const pages = await readPages(f, (msg) => setStatusLine(`${f.name}: ${msg}`));
          missingPages += pages.filter(page => !page.trim()).length;
          textParts.push(pages.join("\n\n"));
        } else if (lower.endsWith(".xlsx")) {
          setStatusLine(`Checking spreadsheet ${f.name} locally…`);
          const { analyzeXlsxBuffer } = await import("@/lib/forensics/xray-sheet");
          sheets.push(await analyzeXlsxBuffer(await f.arrayBuffer(), f.name));
        } else if (lower.endsWith(".csv") || lower.endsWith(".tsv")) {
          const { analyzeCsvText } = await import("@/lib/forensics/xray-sheet");
          sheets.push(analyzeCsvText(await f.text(), f.name));
        } else if (lower.endsWith(".xml") || lower.endsWith(".nxml")) {
          const { screenJatsXml } = await import("@/lib/domain/preflight-gate");
          const res = screenJatsXml(await f.text(), f.name);
          xmlChecks.push({ file: f.name, tables: res.tablesExtracted, review: res.review, limit: res.limit, consistent: res.consistent, findings: res.findings });
        } else if (lower.endsWith(".py") || lower.endsWith(".ipynb")) {
          codeFiles.push({ name: f.name, content: await f.text() });
        } else if (lower.endsWith(".bib") || lower.endsWith(".ris")) {
          hasBibliography = true;
          const { parseReferenceFile } = await import("@/lib/forensics/bibtex");
          const parsedRefs = parseReferenceFile(await f.text());
          for (const ident of parsedRefs.identifiers) {
            identifiers.add(ident);
          }
        } else {
          const plain = await f.text();
          if (plain.trim()) textParts.push(plain);
        }
      }

      const combinedText = textParts.join("\n\n");
      const textReport = combinedText.trim()
        ? await buildLocalTextAudit(
            files[0]?.name || "Private draft manuscript",
            combinedText,
            "Private draft",
          )
        : null;
      if (textReport) textReport.coverage.missingPages = missingPages;
      const codeReport = codeFiles.length
        ? (await import("@/lib/forensics/code-audit")).auditMlCodeFiles(codeFiles, "Local draft code")
        : null;

      const sheetAnomalies = sheets.reduce((n, s) => n + s.anomalies.length, 0);
      const totalFlags =
        (textReport?.totalFlags || 0) +
        sheetAnomalies +
        (codeReport?.findings.length || 0) +
        xmlChecks.reduce((n, file) => n + file.findings.length, 0);

      setDraftResult({
        filesProcessed,
        textReport,
        sheets,
        codeReport,
        xmlChecks,
        bibliography: hasBibliography ? [...identifiers] : null,
        totalFlags,
      });
      setStatusLine(
        `Checked in this browser. ${totalFlags === 1 ? "One flag" : totalFlags + " flags"} to review.`,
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
      sourceText: paperReport.paper.fullTextExcerpt || paperReport.paper.abstract,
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
      ),
      deterministicSummary: summarizeDeterministicSignals({
        collaborator: collabReport,
      }),
    };
  } else if (draftResult?.textReport) {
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
  const hasExcerpt = activeAudit?.paper.fullTextSource.endsWith("+ User Excerpt");
  const scope = activeAudit && {
    full_text: activeAudit.paper.fullTextTruncated ? "Partial text" : "Full text",
    abstract_only: hasExcerpt ? "Abstract" : "Abstract only",
    pasted_text: target === "draft" ? "Draft text" : mode === "PDF" ? "Text from PDF" : "Pasted text",
    metadata_only: hasExcerpt ? "Paper details" : "Paper details only",
  }[activeAudit.coverage.scope];
  const activeCode = paperCodeReport || draftResult?.codeReport || null;
  const flags = draftResult?.totalFlags ?? ((activeAudit?.totalFlags || 0) + (activeCode?.findings.length || 0));
  const remainingNumbers = quickResults
    ? quickResults.slice(5).filter((row) => row.mismatch)
    : activeAudit?.numberChecks ?? [];
  const preview = useMemo(() => {
    if (target !== "paper" || mode !== "Paper ID" || paperReport || !id.trim()) return [];
    return activeCases.filter(paperMatcher(id));
  }, [activeCases, id, mode, target, paperReport]);

  const draftDelta = useMemo(() => {
    if (!draftSnapshot || !draftResult) return null;
    return compareFlags(draftSnapshot.keys, draftFlagKeys(draftResult));
  }, [draftSnapshot, draftResult]);

  return (
    <>
      <section className="intro audit-entry">
        <div className={styles.entry}>
          <div>
            <h1>{target === "paper" ? "Check a research paper" : target === "draft" ? "Check your draft" : "Look up a researcher"}</h1>
            <p className={styles.lead}>
              {target === "paper"
                ? "Enter a paper ID, open a PDF, or paste results to check the numbers."
                : target === "draft"
                  ? "Drafts, tables, and code stay in your browser during local checks."
                  : "List a researcher’s papers and flag corrections, retractions, or open questions."}
            </p>

            <div className={styles.targetWrap}>
              <div className={styles.targetSwitch} role="group" aria-label="Choose what to check">
                <button
                  type="button"
                  className={styles.targetBtn}
                  disabled={controlsDisabled}
                  aria-pressed={target === "paper"}
                  onClick={() => {
                    if (target !== "paper") {
                      clearResults();
                      setTarget("paper");
                    }
                  }}
                >
                  Published paper
                </button>
                <button
                  type="button"
                  className={styles.targetBtn}
                  disabled={controlsDisabled}
                  aria-pressed={target === "draft"}
                  onClick={() => {
                    if (target !== "draft") {
                      clearResults();
                      setTarget("draft");
                    }
                  }}
                >
                  <span>Private draft · Local</span>
                  <span className={styles.localDot} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className={styles.targetBtn}
                  disabled={controlsDisabled}
                  aria-pressed={target === "collaborator"}
                  onClick={() => {
                    if (target !== "collaborator") {
                      clearResults();
                      setTarget("collaborator");
                    }
                  }}
                >
                  Researcher
                </button>
              </div>
            </div>

            {target === "paper" && (
              <div className={styles.commandCard}>
                <div className={styles.commandBar}>
                  <div className="source-switch" role="group" aria-label="Choose a source">
                    {(["Paper ID", "PDF", "Paste text"] as const).map((label) => (
                      <button
                        type="button"
                        key={label}
                        disabled={controlsDisabled}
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
                    <summary>
                      <Sparkles size={14} aria-hidden="true" />
                      <span>{agent === "local" ? "Use an AI assistant" : "Change assistant"}</span>
                    </summary>
                    <div className={styles.pickerPanel}>
                      <label className={styles.agent}>
                        Review with
                        <select value={agent} disabled={controlsDisabled} onChange={(e) => {clearResults(); selectAgent(e.target.value);}}>
                          <option value="local">PubBug · free</option>
                          <option value="codex">Codex</option>
                          <option value="claude">Claude Code</option>
                          <option value="gemini">Gemini CLI</option>
                          <option value="grok">Grok Build</option>
                          <option value="opencode">OpenCode</option>
                          <option value="agy">Antigravity</option>
                          <option value="openai">OpenAI API key</option>
                          <option value="anthropic">Anthropic API key</option>
                          <option value="gemini-api">Gemini API key</option>
                          <option value="openrouter">OpenRouter API key</option>
                        </select>
                      </label>
                    </div>
                  </details>
                </div>

                <div className={styles.commandBody}>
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
                      <label htmlFor="paper-id" className={styles.fieldLabel}>DOI, PubMed ID or arXiv ID</label>
                      <div className={styles.search}>
                        <input
                          disabled={controlsDisabled}
                          id="paper-id"
                          required
                          placeholder="10.1038/s41467-024-52161-4"
                          aria-describedby="paper-id-help"
                          autoComplete="off"
                          spellCheck={false}
                          value={id}
                          onFocus={ensurePriorCases}
                          onChange={(e) => {
                            changePaper(e.target.value);
                          }}
                        />
                        <button type="submit" disabled={controlsDisabled || !id.trim()}>
                          {busy ? "Checking…" : agent === "local" ? "Check paper" : "Load paper"}
                          {!busy && <ArrowRight size={15} aria-hidden="true" />}
                        </button>
                      </div>
                      <div aria-live="polite">
                        <PriorCases rows={preview} />
                      </div>
                      {agent === "local" && id.trim() && <details className="sv-extra-attach">
                        <summary>{extraText.trim() || githubUrl.trim() ? "Extra material attached" : "Add a published table or GitHub repo"}</summary>
                        <div className="sv-extra-fields">
                          <p className={styles.hint}>Sent to PubBug with this check. For unpublished work, <a href="/notebook">check a private draft</a>.</p>
                          <label htmlFor="paper-repo">Public GitHub repository</label>
                          <input
                            id="paper-repo"
                            type="url"
                            placeholder="https://github.com/owner/repo"
                            value={githubUrl}
                            disabled={controlsDisabled}
                            onChange={(e) => { clearResults(); setGithubUrl(e.target.value); }}
                          />
                          <label htmlFor="paper-excerpt">Published table or passage</label>
                          <textarea
                            id="paper-excerpt"
                            rows={3}
                            maxLength={40000}
                            placeholder="Include column headings and units"
                            value={extraText}
                            disabled={controlsDisabled}
                            onChange={(e) => { clearResults(); setExtraText(e.target.value); }}
                          />
                        </div>
                      </details>}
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
                          disabled={controlsDisabled}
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
                          : local ? "Scanned images and figures require separate review." : "Studio opens extracted text; you choose when to run your assistant."}
                      </small>
                    </div>
                  ) : (
                    <div>
                      <label className={styles.fieldLabel}>
                        Paste a result or table
                        <textarea
                          rows={4}
                          value={text}
                          disabled={!ready}
                          placeholder="For example, 3 of 8 participants (75%) responded."
                          onKeyDown={(e) => {
                            if ((e.metaKey || e.ctrlKey) && e.key === "Enter" && text.trim()) {
                              e.preventDefault();
                              if (agent === "local") void runPastedTextSuperValidate();
                              else transferToStudio("passage", text);
                            }
                          }}
                          onChange={(e) => {
                            clearResults();
                            paste(e.target.value);
                          }}
                        />
                      </label>
                      <div className={styles.cardActions}>
                        <button type="button" disabled={!ready || !text.trim()}
                          onClick={() => { if (agent === "local") void runPastedTextSuperValidate(); else transferToStudio("passage", text); }}>
                          {agent === "local" ? "Check text" : "Load text"}
                        </button>
                        <button
                          type="button"
                          className="run"
                          disabled={!ready}
                          onClick={() => {
                            paste(EXAMPLE_RESULT);
                            void runPastedTextSuperValidate(EXAMPLE_RESULT);
                          }}
                        >
                          Try a mismatch
                        </button>
                        {local && <button type="button" className="run" disabled={!ready} onClick={() => {
                          paste(PASSING_RESULT);
                          void runPastedTextSuperValidate(PASSING_RESULT);
                        }}>
                          Try a passing example
                        </button>}
                      </div>
                    </div>
                  )}
                </div>

                <div className={styles.commandFooter}>
                  <span className={styles.footerNote} id={mode === "Paper ID" ? "paper-id-help" : undefined}>
                    {mode === "Paper ID" ? (
                      <>
                        <Info size={14} aria-hidden="true" />
                        <span>{local ? "Sent to PubBug for automated checks · Looks up public indexes" : "Opens in Studio before running your assistant"}</span>
                      </>
                    ) : (
                      <>
                        <LockKeyhole size={14} aria-hidden="true" />
                        <span>{local ? "Stays in your browser · Nothing is published" : "Studio opens your source before running your assistant"}</span>
                      </>
                    )}
                  </span>
                  <div className={styles.footerLinks}>
                    {mode === "Paper ID" && !id.trim() && (
                      <>
                        <button
                          type="button"
                          className={styles.footerSample}
                          disabled={controlsDisabled}
                          onClick={() => changePaper("10.1038/s41467-024-52161-4")}
                        >
                          Try a published example
                        </button>
                        <span className={styles.footerSep} aria-hidden="true">·</span>
                      </>
                    )}
                    <a href="/?papers=1">Find the paper</a>
                    <span className={styles.footerSep} aria-hidden="true">·</span>
                    <a href="/passed">Passed checks</a>
                  </div>
                </div>
              </div>
            )}

            {target === "collaborator" && (
              <div className={styles.commandCard}>
                <div className={styles.commandBar}>
                  <span className={styles.modeBadge}>
                    <Info size={14} aria-hidden="true" />
                    <span>Public author record</span>
                    <span className={styles.modeBadgeSub}>· OpenAlex &amp; PubBug</span>
                  </span>
                </div>
                <div className={styles.commandBody}>
                  <form
                    className="sv-mode-body"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void runCollaboratorScreen();
                    }}
                  >
                    <label htmlFor="collab-query" className={styles.fieldLabel}>
                      Researcher name, ORCID iD, or OpenAlex author URL
                    </label>
                    <div className={styles.search}>
                      <input
                        id="collab-query"
                        disabled={!ready}
                        required
                        placeholder="e.g. 0000-0002-1825-0097 or researcher full name"
                        value={collabQuery}
                        onChange={(e) => {
                          setCollabQuery(e.target.value);
                          warn("");
                        }}
                      />
                      <button type="submit" disabled={controlsDisabled || collabQuery.trim().length < 2}>
                        {busy ? "Screening…" : "Find papers"}
                        {!busy && <ArrowRight size={15} aria-hidden="true" />}
                      </button>
                    </div>
                  </form>
                </div>
                <div className={styles.commandFooter}>
                  <span className={styles.footerNote}>
                    <Info size={14} aria-hidden="true" />
                    <span>Check the author match before interpreting results.</span>
                  </span>
                  <div className={styles.footerLinks}>
                    <a href="/cases">Browse cases</a>
                  </div>
                </div>
              </div>
            )}

            {target === "draft" && (
              <div className={styles.commandCard}>
                <div className={styles.commandBar}>
                  <span className={styles.modeBadgeLocal}>
                    <LockKeyhole size={14} aria-hidden="true" />
                    <span>Local in this browser · Never published</span>
                  </span>
                </div>
                <div className={styles.commandBody}>
                  <div className="sv-mode-body">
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
                              : "Drop a PDF, spreadsheet, code, JATS XML or reference file here"}
                          </span>
                        </span>
                        <span className="run">Select draft files</span>
                        <input
                          type="file"
                          multiple
                          accept=".pdf,.xlsx,.csv,.tsv,.xml,.nxml,.py,.ipynb,.bib,.ris,.txt"
                          disabled={controlsDisabled}
                          onChange={(e) => {
                            if (e.target.files?.length) void runPrivateDraftFiles(e.target.files);
                            e.target.value = "";
                          }}
                        />
                      </label>
                    </div>
                    <label className={styles.fieldLabel}>
                      Or paste draft results or tables to check in this browser
                      <textarea
                        rows={3}
                        spellCheck={false}
                        autoComplete="off"
                        disabled={controlsDisabled}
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
                    <div className={styles.cardActions}>
                      <button
                        type="button"
                        disabled={controlsDisabled || !draftText.trim()}
                        onClick={() => void runPrivateDraftFiles([])}
                      >
                        Check my draft
                      </button>
                      <button
                        type="button"
                        className="run"
                        disabled={controlsDisabled}
                        onClick={() => {
                          clearResults();
                          setDraftText(DEMO_PASSAGE);
                          wait(true);
                          void (async () => {
                            try {
                              const report = await buildLocalTextAudit(
                                "Sample unpublished draft",
                                DEMO_PASSAGE,
                                "Private draft",
                              );
                              setDraftResult({
                                filesProcessed: ["Sample unpublished draft"],
                                textReport: report,
                                sheets: [],
                                codeReport: null,
                                xmlChecks: [],
                                bibliography: null,
                                totalFlags: report.totalFlags,
                              });
                            } catch {
                              warn("Could not load local checks. Try again.");
                            } finally {
                              wait(false);
                            }
                          })();
                        }}
                      >
                        Try sample draft
                      </button>
                      <a className="run" href="/lab">
                        Inspect figures &amp; blots in Lab
                      </a>
                    </div>
                    {draftSnapshot && !draftResult && (
                      <p className="notice" role="status" style={{ marginTop: 4 }}>
                        Snapshot from {draftSnapshot.savedAt.slice(0, 10)} ({draftSnapshot.flagCount} {draftSnapshot.flagCount === 1 ? "flag" : "flags"}, fingerprints only). Run your next draft to compare.{" "}
                        <button type="button" className="run" onClick={forgetDraftSnapshot}>
                          Forget snapshot
                        </button>
                      </p>
                    )}
                  </div>
                </div>
                <div className={styles.commandFooter}>
                  <span className={styles.footerNote}>
                    <LockKeyhole size={14} aria-hidden="true" />
                    <span>Share text with an external model only if you have permission.</span>
                  </span>
                  <div className={styles.footerLinks}>
                    <a href="/notebook">Manuscript checker</a>
                  </div>
                </div>
              </div>
            )}

            {statusLine && !error && (
              <p className={styles.statusBar} role="status">
                {statusLine}
              </p>
            )}
            {error && (
              <p className={styles.errorBar} role="alert">
                {error} <a href="/studio">Open Studio</a>
              </p>
            )}
          </div>
        </div>

        {(activeAudit || activeCode || draftResult || collabReport) && (
          <section className="sv-report" aria-label="Check results">
            {(draftResult || activeAudit || activeCode) && (
              <CheckReport
                draftResult={draftResult}
                activeCode={activeCode}
                clear={clearResults}
                textFlags={draftResult?.textReport?.totalFlags}
                tablesParsed={draftResult?.textReport?.coverage.tablesParsed}
                readinessSlot={
                  draftResult ? (
                    <div style={{ marginTop: 10 }}>
                      {draftDelta && draftSnapshot && (
                        <p className="notice" role="status" style={{ margin: "0 0 10px" }}>
                          <strong>
                            {draftDelta.fresh} new · {draftDelta.repeated} repeated · {draftDelta.missing} resolved
                          </strong>{" "}
                          since snapshot saved {draftSnapshot.savedAt.slice(0, 10)} ({draftSnapshot.flagCount} {draftSnapshot.flagCount === 1 ? "flag" : "flags"}).
                        </p>
                      )}
                      {snapshotError && <p role="alert">{snapshotError}</p>}
                      <div className="actions">
                        <button
                          type="button"
                          className="run"
                          onClick={() => saveDraftSnapshot(draftResult)}
                        >
                          {draftSnapshot ? "Update snapshot for next draft" : "Save snapshot for next draft"}
                        </button>
                        {draftSnapshot && (
                          <button type="button" className="run" onClick={forgetDraftSnapshot}>
                            Forget snapshot
                          </button>
                        )}
                      </div>
                    </div>
                  ) : undefined
                }
              >
                {activeAudit && <>
                <div className="sv-report-head">
                  <div>
                    <div className="meta">
                      {flags > 0 && <span className="pill pill-challenge">
                        {flags} automated {flags === 1 ? "flag" : "flags"}
                      </span>}
                      <span className="pill">{scope}{hasExcerpt && " plus supplied text"}</span>
                      {activeAudit.paper.isRetracted && (
                        <span className="pill pill-challenge">RETRACTED</span>
                      )}
                    </div>
                    <h2>{activeAudit.paper.title}</h2>
                    <small className="sv-muted">
                      {activeAudit.paper.doi && activeAudit.paper.source !== "raw"
                        ? `${activeAudit.paper.doi.startsWith("PMID:") ? "" : "DOI: "}${activeAudit.paper.doi} · `
                        : ""}
                      {activeAudit.paper.journal ? `${activeAudit.paper.journal} · ` : ""}
                      {activeAudit.scannedCharCount.toLocaleString()} characters checked
                    </small>
                  </div>
                  <div className="actions">
                    {activeAudit.paper.doi && activeAudit.paper.source !== "raw" && <WatchButton key={activeAudit.paper.doi} doi={activeAudit.paper.doi} title={activeAudit.paper.title} />}
                    <button type="button" className="run" onClick={clearResults}>
                      Clear results
                    </button>
                  </div>
                </div>

                {!busy && <PaperChecks report={activeAudit} flags={flags} incomplete={Boolean(error) || activeCode?.filesScanned === 0} />}
                {quickResults && (
                  <section aria-label="Local arithmetic" className="quick-check">
                    {quickResults.length > 0 && <strong>How the arithmetic works</strong>}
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
                {flags > 0 && <p className={styles.guidance}>Printed values were recalculated where possible. A mismatch alone does not overturn a conclusion; check groups, rounding, and methods in the paper.</p>}
                {!activeAudit.scannedCharCount && (
                  <p className="notice">No readable text found. Switch to PDF or Paste text to check results directly.</p>
                )}
                {activeAudit.paper.fullTextFallbackReason && (
                  activeAudit.paper.fullTextFallbackReason.startsWith("PMC full-text retrieval failed for ") ? (
                    <div className="notice">
                      <p>
                        {activeAudit.scannedCharCount > 0
                          ? "PubMed Central full text was unavailable; only the abstract was scanned. Upload the PDF or paste results above to check the rest."
                          : "PubMed Central returned no full text or abstract. Upload the PDF or paste results above to run checks."}
                      </p>
                      <details>
                        <summary>Technical details</summary>
                        <small>{activeAudit.paper.fullTextFallbackReason}</small>
                      </details>
                    </div>
                  ) : (
                    <p className="notice">{activeAudit.paper.fullTextFallbackReason}</p>
                  )
                )}
                {activeAudit.paper.fullTextTruncated && <p className="notice">Only the opening portion was scanned (plus later tables where available). Paste later sections separately to check them.</p>}
                {activeAudit.coverage.detectorErrors.length > 0 && (
                  <p className="notice">Scan incomplete. Failed checks: {activeAudit.coverage.detectorErrors.join(", ")}.</p>
                )}
                {paperReport && !(quickResults && text === PASSING_RESULT) && paperReport.paper.doi !== "10.1038/s41467-024-52161-4" && paperReport.scannedCharCount > 0 && <div className={styles.next}>
                  <a href="/second-reading">Verify a finding independently</a>
                  {decision ? <span role="status">{decision}</span> : <button type="button" onClick={async()=>{
                    setDecision("Recording your answer…");
                    const ok = await recordEvent("decision_changed");
                    setDecision(ok ? "Thank you. We recorded your answer anonymously." : "We couldn’t record your answer.");
                  }}>This check changed my decision</button>}
                </div>}
                <PriorCases rows={activeAudit.existingFindings} />
                {activeAudit.paper.doi && activeAudit.paper.source !== "raw" && (
                  <div className={styles.next}>
                    <a href={paperLink(activeAudit.paper.doi)}>Open paper record</a>
                    <a href={"/contribute?doi=" + encodeURIComponent(activeAudit.paper.doi)}>Report a finding</a>
                    {([["codex", "Codex"], ["claude", "Claude Code"], ["gemini", "Gemini CLI"], ["grok", "Grok Build"], ["agy", "Antigravity"]] as const).map(([provider, label]) => (
                      <a key={provider} href={"/studio?agent=" + provider + "&q=" + encodeURIComponent(activeAudit.paper.doi) + "#load"}>
                        Review with {label}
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
                              className="pill"
                            >
                              Check the source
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
                              Recalculated p-value
                            </span>
                            <span>{s.rawMatch}</span>
                          </div>
                          <p>{s.explanation}</p>
                          <p>{statConsequence(s)}</p>
                        </article>
                      ))}
                      {activeAudit.grimChecks.map((g) => (
                        <article key={g.id} className="sv-finding-card">
                          <div className="meta">
                            <span className="pill pill-challenge">Check the sample size</span>
                            <span>{g.rawMatch}</span>
                          </div>
                          <p>{g.explanation}</p>
                        </article>
                      ))}
                      {activeAudit.advancedChecks.map((a) => (
                        <article key={a.id} className="sv-finding-card">
                          <div className="meta">
                            <span
                              className="pill"
                            >
                              {a.proof ? "Depends on the stated assumptions" : "Needs source review"}
                            </span>
                            <span>{a.label}</span>
                          </div>
                          <blockquote>{a.excerpt}</blockquote>
                          <p>{a.explanation}</p>
                          <p>{scanReading(a)}</p>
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
                </>}
              </CheckReport>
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
                                <strong>{l.label}:</strong> {l.detail}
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
              <p>Run your own agent, API key, or local model. To verify an agent’s reply against a draft, use the <a href="/notebook">private manuscript checker</a>.</p>
              <DeepAuditRunner input={deepInput} studioHref={studio} />
            </details>}
          </section>
        )}
      </section>

      {showOverviewBand && target === "paper" && !activeAudit && !busy && !id.trim() && mode === "Paper ID" && (
        <div className={styles.example}>
          <AuditLibrary studio={studio} ready={ready} />
        </div>
      )}
    </>
  );
}
