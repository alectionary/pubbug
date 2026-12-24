"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Activity,
  Bot,
  Check,
  Code2,
  Copy,
  FileSpreadsheet,
  FolderOpen,
  Image as ImageIcon,
  Play,
  Search,
  Upload,
  X,
} from "lucide-react";
import type { PaperAuditReport } from "@/lib/forensics/audit";
import { reviewCalculations } from "@/lib/domain/calculation-review";
import { runPhraseScan } from "@/lib/forensics/phrases";
import {
  scanAnovaEta,
  scanCarlisleBaseline,
  scanContextGuardrails,
  scanMlMetrics,
  scanRegressionCi,
} from "@/lib/forensics/advanced";
import { scanClinicalAndMatrixTables } from "@/lib/forensics/clinical-tables";
import { scanRegressionTables } from "@/lib/forensics/stat-table";
import { scanSemFitIndices } from "@/lib/forensics/sem-fit";
import { scanSemAdvanced } from "@/lib/forensics/sem-advanced";
import { scanPsychometrics } from "@/lib/forensics/psychometrics";
import { scanPsychometricsWave2 } from "@/lib/forensics/psychometrics-wave2";
import { scanPsychometricsWave3 } from "@/lib/forensics/psychometrics-wave3";
import { scanPsychometricsWave4 } from "@/lib/forensics/psychometrics-wave4";
import { scanPsychometricsWave5 } from "@/lib/forensics/psychometrics-wave5";
import { scanPsychometricsWave6 } from "@/lib/forensics/psychometrics-wave6";
import { scanPsychometricsWave7Revelle } from "@/lib/forensics/psychometrics-wave7-revelle";
import { scanPsychometricsWave8Preacher } from "@/lib/forensics/psychometrics-wave8-preacher";
import { scanPsychometricsWave9Reise } from "@/lib/forensics/psychometrics-wave9-reise";
import { scanPsychometricsWave10Borsboom } from "@/lib/forensics/psychometrics-wave10-borsboom";
import { scanPsychometricsWave11Thissen } from "@/lib/forensics/psychometrics-wave11-thissen";
import { scanPsychometricsWave12Enders } from "@/lib/forensics/psychometrics-wave12-enders";
import { scanPsychometricsWave13Icc } from "@/lib/forensics/psychometrics-wave13-icc";
import { scanPsychometricsWave14Effects } from "@/lib/forensics/psychometrics-wave14-effects";
import { scanPsychometricsWave15Mixture } from "@/lib/forensics/psychometrics-wave15-mixture";
import { scanPsychometricsWave16Corr } from "@/lib/forensics/psychometrics-wave16-corr";
import { scanIndustrialEngineering } from "@/lib/forensics/field-industrial-eng";
import { scanFieldSociology } from "@/lib/forensics/field-sociology";
import { scanFieldPersonalityPsych } from "@/lib/forensics/field-personality-psych";
import { scanFieldPsychometricsCapstone } from "@/lib/forensics/field-psychometrics-capstone";
import { scanFieldOrgPsych } from "@/lib/forensics/field-org-psych";
import { scanFieldClinicalEpi } from "@/lib/forensics/field-clinical-epi";
import { scanFieldEcologyGenetics } from "@/lib/forensics/field-ecology-genetics";
import { scanFieldEarthEnv } from "@/lib/forensics/field-earth-env";
import { runLogicChecks } from "@/lib/forensics/logic-checks";
import {
  analyzeCsvText,
  analyzeXlsxBuffer,
  createSampleSourceDataCsv,
  type SpreadsheetReport,
} from "@/lib/forensics/xray-sheet";
import {
  buildSampleSpectraCurves,
  parseCsvCurves,
  type SpectrumCurve,
} from "@/lib/forensics/spectra";
import {
  unpackPdfFile,
  type ExtractedPdfPage,
} from "@/lib/forensics/pdf-extract";
import {
  sha256Hex,
  type ProofBundleInput,
} from "@/lib/forensics/proof-bundle";
import { ImageLens, type LabImageAsset } from "./lenses/ImageLens";
import { SpectraLens } from "./lenses/SpectraLens";
import { SpreadsheetLens } from "./lenses/SpreadsheetLens";
import { MathCodeLens } from "./lenses/MathCodeLens";
import { ProofBundleModal } from "./lenses/ProofBundleModal";
import styles from "./ForensicLab.module.css";

type LensTab = "images" | "spectra" | "sheet" | "math";

const LENS_META: Record<
  LensTab,
  {
    formatHint: string;
    title: string;
    capabilities: readonly string[];
    caption: string;
  }
> = {
  images: {
    formatHint: "PNG, JPEG, TIFF, or PDF",
    title: "Compare Western blots, gels, and micrographs",
    capabilities: [
      "Side-by-side",
      "Blink",
      "Overlay",
      "Pixel diff",
      "Gamma & Copy-Move",
    ],
    caption:
      "Drop image or PDF files anywhere on this stage. Processing runs locally in your browser.",
  },
  spectra: {
    formatHint: "CSV, TSV, XLSX, or PDF",
    title: "Compare spectra and extract vector curves",
    capabilities: [
      "Affine align",
      "2nd-diff noise r²",
      "Residuals",
      "Vector PDF extract",
      "SVG proof",
    ],
    caption:
      "Drop CSV, TSV, XLSX, or vector PDF files anywhere on this stage. Processing runs locally in your browser.",
  },
  sheet: {
    formatHint: "XLSX, CSV, or TSV",
    title: "X-ray Source Data workbooks",
    capabilities: [
      "Hidden tabs",
      "RAND() formulas",
      "Duplicate columns",
      "Cross-sheet splices",
      "PRNG seeds",
    ],
    caption:
      "Drop spreadsheets anywhere on this stage. Unpublished workbooks never leave your device.",
  },
  math: {
    formatHint: "DOI, arXiv, GitHub, or text",
    title: "Audit statistics, tables, and ML code",
    capabilities: [
      "GRIM & Statcheck",
      "ML metric bounds",
      "ANOVA η²",
      "OR/HR CI symmetry",
      "Data leakage",
    ],
    caption:
      "Paste a DOI, arXiv ID, GitHub repo, or text above, or drop a PDF anywhere on this stage.",
  },
};

interface QueuedFile {
  id: string;
  name: string;
  kind: "pdf" | "xlsx" | "csv" | "image" | "other";
  source: "local_folder" | "google_drive";
  file?: File;
  driveUrl?: string;
}

const SAMPLE_MATH_TEXT =
  "Table 2 reports Sensitivity = 88.1%, Specificity = 91.0%, Accuracy = 95.4%. Also Precision = 0.41, Recall = 0.87, F1 = 0.65. ANOVA showed F(1, 58) = 11.36, p < .001, partial eta-squared = 0.42. OR = 1.85 (95% CI 1.10 to 5.40).";

function classifyFileName(name: string): QueuedFile["kind"] {
  const lower = name.toLowerCase();
  if (lower.endsWith(".pdf")) return "pdf";
  if (lower.endsWith(".xlsx")) return "xlsx";
  if (lower.endsWith(".csv") || lower.endsWith(".tsv") || lower.endsWith(".txt"))
    return "csv";
  if (/\.(png|jpe?g|webp|gif|bmp)$/.test(lower)) return "image";
  return "other";
}

function isDriveLink(raw: string): boolean {
  return /drive\.google\.com|docs\.google\.com\/spreadsheets/i.test(raw.trim());
}

const LENS_TABS: readonly LensTab[] = ["images", "spectra", "sheet", "math"];
const LAB_TAB_KEY = "pubbug.lab.tab.v1";

function readStoredLabTab(): LensTab | null {
  try {
    const raw = localStorage.getItem(LAB_TAB_KEY);
    if (raw && (LENS_TABS as readonly string[]).includes(raw)) {
      return raw as LensTab;
    }
  } catch {}
  return null;
}

function writeStoredLabTab(tab: LensTab) {
  try {
    localStorage.setItem(LAB_TAB_KEY, tab);
  } catch {}
}

function isPublicIdentifier(raw: string): boolean {
  const trimmed = raw.trim();
  if (
    /^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)?10\.\d{4,9}\/[-._;()/:A-Za-z0-9]+$/i.test(
      trimmed,
    )
  ) {
    return true;
  }
  if (
    /^https?:\/\/arxiv\.org\/(?:abs|pdf|html)\/\d{4}\.\d{4,5}(?:v\d+)?/i.test(
      trimmed,
    )
  ) {
    return true;
  }
  if (/^(?:arxiv:)?\d{4}\.\d{4,5}(?:v\d+)?$/i.test(trimmed)) return true;
  if (
    /^(?:pmid[:\s]*|https?:\/\/pubmed\.ncbi\.nlm\.nih\.gov\/)?\d{5,9}\/?$/i.test(
      trimmed,
    )
  ) {
    return true;
  }
  return false;
}

function buildLocalTextAudit(
  title: string,
  text: string,
  sourceLabel: string,
): PaperAuditReport {
  const detectorErrors: string[] = [];
  let detectorsRun = 0;

  const runIsolated = <T,>(name: string, fn: () => T, fallback: T): T => {
    detectorsRun++;
    try {
      return fn();
    } catch {
      detectorErrors.push(name);
      return fallback;
    }
  };

  const { numberChecks, statChecks, grimChecks, calculationReview } = reviewCalculations(text, runIsolated);
  const phraseChecks = runIsolated("phrases", () => runPhraseScan(text), []);
  const mlChecks = runIsolated("ml_metrics", () => scanMlMetrics(text), []);
  const anovaChecks = runIsolated("anova_eta", () => scanAnovaEta(text), []);
  const regChecks = runIsolated(
    "regression_ci",
    () => scanRegressionCi(text),
    [],
  );
  const carlisleChecks = runIsolated(
    "carlisle_rct",
    () => scanCarlisleBaseline(text),
    [],
  );
  const clinicalResult = runIsolated(
    "clinical_tables",
    () => scanClinicalAndMatrixTables(text),
    { tablesParsed: 0, findings: [] },
  );
  const regTableResult = runIsolated(
    "regression_tables",
    () => scanRegressionTables(text),
    { tablesParsed: 0, findings: [] },
  );
  const semFitChecks = runIsolated(
    "sem_fit",
    () => scanSemFitIndices(text),
    [],
  );
  const semAdvancedChecks = runIsolated(
    "sem_advanced",
    () => scanSemAdvanced(text),
    [],
  );
  const psychometricChecks = runIsolated(
    "psychometrics",
    () => scanPsychometrics(text),
    [],
  );
  const psychometricWave2Checks = runIsolated(
    "psychometrics_wave2",
    () => scanPsychometricsWave2(text),
    [],
  );
  const psychWave3Checks = runIsolated(
    "psychometrics_wave3",
    () => scanPsychometricsWave3(text),
    [],
  );
  const psychWave4Checks = runIsolated(
    "psychometrics_wave4",
    () => scanPsychometricsWave4(text),
    [],
  );
  const psychWave5Checks = runIsolated(
    "psychometrics_wave5",
    () => scanPsychometricsWave5(text),
    [],
  );
  const psychWave6Checks = runIsolated(
    "psychometrics_wave6",
    () => scanPsychometricsWave6(text),
    [],
  );
  const psychWave7RevelleChecks = runIsolated(
    "psychometrics_wave7_revelle",
    () => scanPsychometricsWave7Revelle(text),
    [],
  );
  const psychWave8PreacherChecks = runIsolated(
    "psychometrics_wave8_preacher",
    () => scanPsychometricsWave8Preacher(text),
    [],
  );
  const psychWave9ReiseChecks = runIsolated(
    "psychometrics_wave9_reise",
    () => scanPsychometricsWave9Reise(text),
    [],
  );
  const psychWave10BorsboomChecks = runIsolated(
    "psychometrics_wave10_borsboom",
    () => scanPsychometricsWave10Borsboom(text),
    [],
  );
  const psychWave11ThissenChecks = runIsolated(
    "psychometrics_wave11_thissen",
    () => scanPsychometricsWave11Thissen(text),
    [],
  );
  const psychWave12EndersChecks = runIsolated(
    "psychometrics_wave12_enders",
    () => scanPsychometricsWave12Enders(text),
    [],
  );
  const psychWave13IccChecks = runIsolated(
    "psychometrics_wave13_icc",
    () => scanPsychometricsWave13Icc(text),
    [],
  );
  const psychWave14EffectsChecks = runIsolated(
    "psychometrics_wave14_effects",
    () => scanPsychometricsWave14Effects(text),
    [],
  );
  const psychWave15MixtureChecks = runIsolated(
    "psychometrics_wave15_mixture",
    () => scanPsychometricsWave15Mixture(text),
    [],
  );
  const psychWave16CorrChecks = runIsolated(
    "psychometrics_wave16_corr",
    () => scanPsychometricsWave16Corr(text),
    [],
  );
  const industrialEngChecks = runIsolated(
    "field_industrial_eng",
    () => scanIndustrialEngineering(text),
    [],
  );
  const fieldSociologyChecks = runIsolated(
    "field_sociology",
    () => scanFieldSociology(text),
    [],
  );
  const fieldPersonalityPsychChecks = runIsolated(
    "field_personality_psych",
    () => scanFieldPersonalityPsych(text),
    [],
  );
  const fieldPsychCapstoneChecks = runIsolated(
    "field_psychometrics_capstone",
    () => scanFieldPsychometricsCapstone(text),
    [],
  );
  const fieldOrgPsychChecks = runIsolated(
    "field_org_psych",
    () => scanFieldOrgPsych(text),
    [],
  );
  const fieldClinicalEpiChecks = runIsolated(
    "field_clinical_epi",
    () => scanFieldClinicalEpi(text),
    [],
  );
  const fieldEcologyGeneticsChecks = runIsolated(
    "field_ecology_genetics",
    () => scanFieldEcologyGenetics(text),
    [],
  );
  const fieldEarthEnvChecks = runIsolated(
    "field_earth_env",
    () => scanFieldEarthEnv(text),
    [],
  );
  const advancedChecks = [
    ...mlChecks,
    ...anovaChecks,
    ...regChecks,
    ...carlisleChecks,
    ...clinicalResult.findings,
    ...regTableResult.findings,
    ...semFitChecks,
    ...semAdvancedChecks,
    ...psychometricChecks,
    ...psychometricWave2Checks,
    ...psychWave3Checks,
    ...psychWave4Checks,
    ...psychWave5Checks,
    ...psychWave6Checks,
    ...psychWave7RevelleChecks,
    ...psychWave8PreacherChecks,
    ...psychWave9ReiseChecks,
    ...psychWave10BorsboomChecks,
    ...psychWave11ThissenChecks,
    ...psychWave12EndersChecks,
    ...psychWave13IccChecks,
    ...psychWave14EffectsChecks,
    ...psychWave15MixtureChecks,
    ...psychWave16CorrChecks,
    ...industrialEngChecks,
    ...fieldSociologyChecks,
    ...fieldPersonalityPsychChecks,
    ...fieldPsychCapstoneChecks,
    ...fieldOrgPsychChecks,
    ...fieldClinicalEpiChecks,
    ...fieldEcologyGeneticsChecks,
    ...fieldEarthEnvChecks,
  ];
  const logicChecks = runIsolated("logic_checks", () => runLogicChecks(text), []);
  const contextGuardrails = runIsolated(
    "context_guardrails",
    () => scanContextGuardrails(text),
    [],
  );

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
      tablesParsed: Math.max(
        clinicalResult.tablesParsed,
        regTableResult.tablesParsed,
      ),
      detectorsRun,
      detectorErrors,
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

function makeSampleBlotDataUrl(): string {
  const c = document.createElement("canvas");
  c.width = 640;
  c.height = 360;
  const ctx = c.getContext("2d");
  if (!ctx) return "";
  ctx.fillStyle = "#e6e8ec";
  ctx.fillRect(0, 0, c.width, c.height);

  let seed = 4242;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967295;
  };
  for (let i = 0; i < 4500; i++) {
    const v = Math.floor(215 + rand() * 32);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(rand() * c.width, rand() * c.height, 2, 2);
  }

  ctx.fillStyle = "#1f2430";
  ctx.font = "600 16px monospace";
  ctx.fillText("Panel A · Control (GAPDH)", 24, 34);
  ctx.fillText("Panel B · Treated 24h (β-actin)", 344, 34);

  const drawPanel = (ox: number, oy: number, laneIntensities: number[]) => {
    ctx.fillStyle = "#dcdfe6";
    ctx.fillRect(ox, oy, 268, 250);
    for (let i = 0; i < 6; i++) {
      const bx = ox + 16 + i * 41;
      const by = oy + 85 + (i % 3) * 14;
      const w = 28;
      const intensity = laneIntensities[i] ?? 0;
      const h = 14 + intensity * 6;
      const grad = ctx.createRadialGradient(
        bx + w / 2,
        by + h / 2,
        2,
        bx + w / 2,
        by + h / 2,
        w * 0.72,
      );
      const dark = Math.max(15, Math.floor(80 - intensity * 55));
      grad.addColorStop(0, `rgba(${dark},${dark},${dark + 5},0.94)`);
      grad.addColorStop(0.65, `rgba(${dark + 40},${dark + 40},${dark + 45},0.6)`);
      grad.addColorStop(1, "rgba(220,223,230,0)");
      ctx.fillStyle = grad;
      ctx.fillRect(bx - 6, by - 6, w + 12, h + 12);

      ctx.fillStyle = `rgba(${dark + 25},${dark + 25},${dark + 30},0.45)`;
      ctx.fillRect(bx + 2, by + 68, w - 4, 7);
    }
    ctx.fillStyle = "#565d6d";
    ctx.font = "12px monospace";
    for (let i = 0; i < 6; i++) {
      ctx.fillText(`L${i + 1}`, ox + 22 + i * 41, oy + 236);
    }
  };

  drawPanel(24, 54, [0.9, 0.55, 0.78, 0.35, 0.85, 0.62]);
  drawPanel(344, 54, [0.4, 0.82, 0.5, 0.91, 0.33, 0.74]);

  const patch = ctx.getImageData(36, 118, 128, 86);
  ctx.putImageData(patch, 452, 122);

  return c.toDataURL("image/png");
}

function parseInitialLens(raw?: string, initialQuery?: string): LensTab {
  if (raw && (LENS_TABS as readonly string[]).includes(raw)) return raw as LensTab;
  if (initialQuery && !isDriveLink(initialQuery)) return "math";
  return "images";
}

export function ForensicLab({
  initialQuery = "",
  initialLens,
}: {
  initialQuery?: string | undefined;
  initialLens?: string | undefined;
}) {
  const [fileQueue, setFileQueue] = useState<QueuedFile[]>([]);
  const [activeFileId, setActiveFileId] = useState<string>("");
  const [pendingRepoUrl, setPendingRepoUrl] = useState<string>("");

  const [intakeInput, setIntakeInput] = useState(initialQuery);
  const [statusMsg, setStatusMsg] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);

  const [activeTab, setActiveTabState] = useState<LensTab>(() =>
    parseInitialLens(initialLens, initialQuery),
  );
  const setActiveTab = useCallback((next: LensTab) => {
    setActiveTabState(next);
    writeStoredLabTab(next);
  }, []);
  const [auditReport, setAuditReport] = useState<PaperAuditReport | null>(null);
  const [pdfPages, setPdfPages] = useState<ExtractedPdfPage[]>([]);
  const [images, setImages] = useState<LabImageAsset[]>([]);
  const [curves, setCurves] = useState<SpectrumCurve[]>([]);
  const [sheetReport, setSheetReport] = useState<SpreadsheetReport | null>(null);
  const [sourceMeta, setSourceMeta] = useState<{
    name: string;
    hash: string;
  } | null>(null);
  const [proofBundle, setProofBundle] = useState<ProofBundleInput | null>(null);
  const [showAgentPanel, setShowAgentPanel] = useState(false);
  const [copiedPrompt, setCopiedPrompt] = useState(false);

  const folderInputRef = useRef<HTMLInputElement>(null);
  const ranInitial = useRef(false);

  const scanIdentifierOrText = useCallback(async (rawInput: string, extraText = "") => {
    setBusy(true);
    setErrorMsg("");
    setStatusMsg("Checking paper details, text, and statistics…");
    try {
      const res = await fetch("/api/audit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ input: rawInput.trim(), extraText }),
      });
      const data = (await res.json()) as PaperAuditReport & { error?: string };
      if (!res.ok) throw new Error(data.error || "Could not check paper.");
      setAuditReport(data);
      const digest = await sha256Hex(data.paper.fullTextExcerpt || rawInput);
      setSourceMeta({ name: data.paper.doi || "paper-text", hash: digest });
      setStatusMsg(
        `Scanned ${data.scannedCharCount.toLocaleString()} characters · ${data.totalFlags} automated lead(s).`,
      );
      return data;
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : "Scan failed.");
      setStatusMsg("");
      return null;
    } finally {
      setBusy(false);
    }
  }, []);

  const runLocalTextScan = useCallback(
    async (rawText: string, title: string, sourceLabel: string) => {
      const report = buildLocalTextAudit(title, rawText, sourceLabel);
      setAuditReport(report);
      setErrorMsg("");
      const digest = await sha256Hex(rawText);
      setSourceMeta({ name: title, hash: digest });
      setStatusMsg(
        `Scanned ${report.scannedCharCount.toLocaleString()} characters on your device · ${report.totalFlags} automated lead(s).`,
      );
      return report;
    },
    [],
  );

  const loadActiveSample = useCallback(() => {
    setErrorMsg("");
    if (activeTab === "images") {
      const url = makeSampleBlotDataUrl();
      if (!url) return;
      const sample: LabImageAsset = {
        id: "sample-blot-demo",
        name: "Sample Western Blot (Panel A & Panel B)",
        url,
        source: "Built-in demo with planted duplicated region",
      };
      setImages((prev) => [sample, ...prev.filter((p) => p.id !== sample.id)]);
      setStatusMsg("Loaded sample Western blot with a planted duplicated region.");
      return;
    }
    if (activeTab === "spectra") {
      const sample = buildSampleSpectraCurves();
      const ids = new Set(sample.map((s) => s.id));
      setCurves((prev) => [...sample, ...prev.filter((p) => !ids.has(p.id))]);
      setStatusMsg("Loaded sample Raman/XRD spectra pair.");
      return;
    }
    if (activeTab === "sheet") {
      const csv = createSampleSourceDataCsv();
      const parsed = analyzeCsvText(csv, "Sample_Source_Data_Fig2c.csv");
      setSheetReport(parsed);
      setStatusMsg(
        `Loaded sample workbook: ${parsed.summary.sheetCount} sheet(s), ${parsed.summary.anomalyCount} flag(s).`,
      );
      return;
    }
    setIntakeInput(SAMPLE_MATH_TEXT);
    void runLocalTextScan(SAMPLE_MATH_TEXT, "Sample stats text", "Local sample");
  }, [activeTab, runLocalTextScan]);

  const ingestFileBytes = useCallback(
    async (buffer: ArrayBuffer, filename: string, mime = "") => {
      const kind = classifyFileName(filename);
      const digest = await sha256Hex(buffer);
      setSourceMeta({ name: filename, hash: digest });

      if (kind === "pdf" || mime.includes("pdf")) {
        setStatusMsg(`Unpacking ${filename}: reading pages, curves, and text…`);
        const unpacked = await unpackPdfFile(buffer, filename);
        setPdfPages(unpacked.pages);
        if (unpacked.curves.length) {
          setCurves((prev) => [...unpacked.curves, ...prev.slice(0, 12)]);
        }
        let report: PaperAuditReport | null = null;
        if (unpacked.text.trim().length > 20) {
          report = buildLocalTextAudit(
            filename,
            unpacked.text.slice(0, 79000),
            "Local PDF (browser only)",
          );
          setAuditReport(report);
        }
        if (unpacked.pages.length > 0) {
          setActiveTab("images");
        } else if (unpacked.curves.length >= 2) {
          setActiveTab("spectra");
        } else if (report) {
          setActiveTab("math");
        }
        setStatusMsg(
          `Unpacked ${filename} on your device: ${unpacked.pages.length} figure page(s), ${unpacked.curves.length} vector curve(s)${report ? `, ${report.totalFlags} text/math lead(s)` : ""}.`,
        );
        return;
      }

      if (kind === "xlsx") {
        setStatusMsg(`Scanning ${filename} on your device…`);
        const report = await analyzeXlsxBuffer(buffer, filename);
        setSheetReport(report);
        setActiveTab("sheet");
        const firstSheet = report.sheets[0];
        if (firstSheet && firstSheet.colCount >= 3 && firstSheet.rowCount >= 8) {
          const csvLines = firstSheet.rows
            .slice(0, 500)
            .map((r) => r.map((c) => c.value).join(","))
            .join("\n");
          const parsedCurves = parseCsvCurves(csvLines, filename);
          if (parsedCurves.length >= 2) {
            setCurves((prev) => [...parsedCurves, ...prev.slice(0, 12)]);
          }
        }
        setStatusMsg(
          `Scanned ${filename}: ${report.summary.sheetCount} sheet(s), ${report.summary.anomalyCount} flag(s).`,
        );
        return;
      }

      if (kind === "csv") {
        const text = new TextDecoder("utf-8").decode(buffer);
        const report = analyzeCsvText(text, filename);
        setSheetReport(report);
        const parsedCurves = parseCsvCurves(text, filename);
        if (parsedCurves.length >= 2) {
          setCurves((prev) => [...parsedCurves, ...prev.slice(0, 12)]);
        }
        setActiveTab(report.anomalies.length > 0 ? "sheet" : "spectra");
        setStatusMsg(
          `Scanned ${filename}: ${report.summary.anomalyCount} spreadsheet flag(s), ${parsedCurves.length} curve(s).`,
        );
        return;
      }

      if (kind === "image" || mime.startsWith("image/")) {
        const blob = new Blob([buffer], { type: mime || "image/png" });
        const url = URL.createObjectURL(blob);
        setImages((prev) => [
          {
            id: `img-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            name: filename,
            url,
            source: "Loaded into Lab",
          },
          ...prev,
        ]);
        setActiveTab("images");
        setStatusMsg(`Loaded ${filename} into Images & Blots.`);
      }
    },
    [setActiveTab],
  );

  async function handleDroppedFiles(fileList: FileList | File[]) {
    const files = Array.from(fileList);
    if (!files.length) return;
    setBusy(true);
    setErrorMsg("");
    try {
      const queued: QueuedFile[] = files
        .filter((f) => classifyFileName(f.name) !== "other")
        .map((f, idx) => ({
          id: `local-${Date.now()}-${idx}-${f.name}`,
          name: (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name,
          kind: classifyFileName(f.name),
          source: "local_folder",
          file: f,
        }));

      const allImages = queued.length > 1 && queued.every((q) => q.kind === "image");
      if (allImages) {
        const added: LabImageAsset[] = [];
        for (const item of queued) {
          if (!item.file) continue;
          const url = URL.createObjectURL(item.file);
          added.push({
            id: `img-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            name: item.file.name,
            url,
            source: "Loaded into Lab",
          });
        }
        if (added.length) {
          setImages((prev) => [...added, ...prev]);
          setActiveTab("images");
          setStatusMsg(`Loaded ${added.length} figure images into Images & Blots.`);
        }
        return;
      }

      const firstQueued = queued[0];
      if (queued.length > 1 && firstQueued && firstQueued.file) {
        setFileQueue((prev) => [...queued, ...prev]);
        setActiveFileId(firstQueued.id);
        setStatusMsg(`Loaded ${queued.length} files. Opening ${firstQueued.name}…`);
        await ingestFileBytes(
          await firstQueued.file.arrayBuffer(),
          firstQueued.file.name,
          firstQueued.file.type,
        );
      } else {
        const f = files[0];
        if (f) {
          await ingestFileBytes(await f.arrayBuffer(), f.name, f.type);
        }
      }
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : "Could not read file.");
    } finally {
      setBusy(false);
    }
  }

  const pullGoogleDrive = useCallback(
    async (rawUrl: string) => {
      setBusy(true);
      setErrorMsg("");
      setStatusMsg("Loading from Google Drive…");
      try {
        const res = await fetch(`/api/drive?url=${encodeURIComponent(rawUrl.trim())}`);
        const ct = res.headers.get("content-type") || "";
        if (ct.includes("application/json")) {
          const json = (await res.json()) as {
            kind?: string;
            items?: Array<{ id: string; name: string; kind: QueuedFile["kind"]; url: string }>;
            hint?: string;
            error?: string;
          };
          if (!res.ok) throw new Error(json.error || "Could not load from Google Drive.");
          if (json.kind === "folder") {
            const items: QueuedFile[] = (json.items || []).map((item) => ({
              id: `gdrive-${item.id}`,
              name: item.name,
              kind: item.kind,
              source: "google_drive",
              driveUrl: item.url,
            }));
            if (items.length === 0) {
              setErrorMsg(
                json.hint ||
                  "No public files in that folder. Use Folder to open a synced copy on your device.",
              );
              setStatusMsg("");
            } else {
              setFileQueue(items);
              setStatusMsg(
                `Loaded ${items.length} file(s) from Google Drive. Pick a file to inspect.`,
              );
            }
            return;
          }
        }

        if (!res.ok) throw new Error("Could not load file from Google Drive.");
        const rawFilename = res.headers.get("x-pubbug-filename") || "google-drive-file";
        let filename = rawFilename;
        if (res.headers.get("x-pubbug-filename-encoding") === "uri") {
          try {
            filename = decodeURIComponent(rawFilename);
          } catch {
            filename = rawFilename;
          }
        }
        const buf = await res.arrayBuffer();
        await ingestFileBytes(buf, filename, ct);
      } catch (e) {
        setErrorMsg(e instanceof Error ? e.message : "Could not load from Google Drive.");
        setStatusMsg("");
      } finally {
        setBusy(false);
      }
    },
    [ingestFileBytes],
  );

  const openQueuedFile = useCallback(
    async (item: QueuedFile) => {
      setActiveFileId(item.id);
      setBusy(true);
      setErrorMsg("");
      try {
        if (item.file) {
          await ingestFileBytes(
            await item.file.arrayBuffer(),
            item.file.name,
            item.file.type,
          );
        } else if (item.driveUrl) {
          await pullGoogleDrive(item.driveUrl);
        }
      } catch (e) {
        setErrorMsg(e instanceof Error ? e.message : "Could not open file.");
      } finally {
        setBusy(false);
      }
    },
    [ingestFileBytes, pullGoogleDrive],
  );

  async function handleUniversalSubmit(e: React.FormEvent) {
    e.preventDefault();
    const q = intakeInput.trim();
    if (!q) return;
    if (isDriveLink(q)) {
      await pullGoogleDrive(q);
      return;
    }
    if (/^https?:\/\/github\.com\//i.test(q)) {
      setPendingRepoUrl(q);
      setActiveTab("math");
      setStatusMsg("Checking GitHub repo in Math & Code…");
      return;
    }
    setActiveTab("math");
    if (isPublicIdentifier(q)) {
      await scanIdentifierOrText(q);
    } else {
      await runLocalTextScan(q, "Pasted text", "Local browser scan");
    }
  }

  useEffect(() => {
    if (initialLens || initialQuery) return;
    const timer = setTimeout(() => {
      const urlLens = new URLSearchParams(window.location.search).get("lens");
      if (urlLens && (LENS_TABS as readonly string[]).includes(urlLens)) {
        setActiveTabState(urlLens as LensTab);
        return;
      }
      const stored = readStoredLabTab();
      if (stored) setActiveTabState(stored);
    }, 0);
    return () => clearTimeout(timer);
  }, [initialLens, initialQuery]);

  useEffect(() => {
    if (!initialQuery) return;
    const timer = setTimeout(() => {
      if (ranInitial.current) return;
      ranInitial.current = true;
      if (isDriveLink(initialQuery)) {
        void pullGoogleDrive(initialQuery);
      } else if (/^https?:\/\/github\.com\//i.test(initialQuery)) {
        setPendingRepoUrl(initialQuery);
        setActiveTab("math");
      } else {
        setActiveTab("math");
        if (isPublicIdentifier(initialQuery)) {
          void scanIdentifierOrText(initialQuery);
        } else {
          void runLocalTextScan(
            initialQuery,
            "Pasted text",
            "Local browser scan",
          );
        }
      }
    }, 0);
    return () => clearTimeout(timer);
  }, [initialQuery, pullGoogleDrive, scanIdentifierOrText, runLocalTextScan, setActiveTab]);

  useEffect(() => {
    if (fileQueue.length === 0) return;
    function onKey(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      const idx = fileQueue.findIndex((f) => f.id === activeFileId);
      if (e.key === "j" || e.key === "J") {
        const next = fileQueue[Math.min(fileQueue.length - 1, idx + 1)];
        if (next && next.id !== activeFileId) void openQueuedFile(next);
      } else if (e.key === "k" || e.key === "K") {
        const prev = fileQueue[Math.max(0, idx - 1)];
        if (prev && prev.id !== activeFileId) void openQueuedFile(prev);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [fileQueue, activeFileId, openQueuedFile]);

  const mathFlagCount = auditReport
    ? auditReport.numberChecks.length +
      auditReport.statChecks.length +
      auditReport.grimChecks.length +
      (auditReport.advancedChecks?.length || 0)
    : 0;
  const sheetFlagCount = sheetReport?.summary.anomalyCount || 0;
  const imageCount = images.length + pdfPages.length;
  const hasFolderTray = fileQueue.length > 0;

  function openProof(
    partial: Omit<ProofBundleInput, "doi" | "paperTitle" | "journal" | "year">,
  ) {
    setProofBundle({
      ...partial,
      doi: auditReport?.paper.source !== "raw" ? auditReport?.paper.doi : undefined,
      paperTitle: auditReport?.paper.title,
      journal: auditReport?.paper.journal,
      year: auditReport?.paper.publishedYear,
      sourceName: partial.sourceName || sourceMeta?.name,
      sourceHash: partial.sourceHash || sourceMeta?.hash,
      paperText: partial.paperText || auditReport?.paper.fullTextExcerpt,
    });
  }

  const agentPrompt = (() => {
    const target = intakeInput.trim() || sourceMeta?.name || "";
    if (activeTab === "images") {
      return target
        ? `Connect to PubBug MCP (https://pubbug.org/api/mcp or local npx -y https://pubbug.org/mcp.tgz) and run scan_image / scan_local_image on "${target}" to detect duplicated bands or flipped panels with 16-shift displaced controls, then verify any hit with preflight_anti_fp.`
        : `Connect to PubBug MCP (https://pubbug.org/api/mcp or local npx -y https://pubbug.org/mcp.tgz) and run scan_local_image (or audit_local_dossier on my paper folder) to scan all figures for copy-move duplication with 16-shift displaced controls.`;
    }
    if (activeTab === "spectra") {
      return target
        ? `Connect to PubBug MCP and run compare_spectra / compare_local_spectra (sweepAllPairs: true) on "${target}" to check second-difference noise correlation r2 against sibling controls, then run preflight_anti_fp on any outlier.`
        : `Connect to PubBug MCP and run compare_local_spectra on my CSV/XLSX spectra files to sweep all curve pairs for matching fluctuations calibrated against sibling controls.`;
    }
    if (activeTab === "sheet") {
      return target
        ? `Connect to PubBug MCP and call xray_spreadsheet (url or local xray_local_file) on "${target}" to scan every sheet for hidden tabs, RAND/scaled formulas, identical columns, cross-sheet splices, PRNG seeds, and identical spectra.`
        : `Connect to PubBug MCP and call xray_spreadsheet on the paper's Source Data .xlsx URL (or xray_local_file on disk) to automatically check all sheets for formulas, identical columns, splices, and PRNG seeds.`;
    }
    return target
      ? `Connect to PubBug MCP (https://pubbug.org/api/mcp) and audit "${target}" with audit_paper, scan_tables, and audit_code; check any linked Source Data .xlsx with xray_spreadsheet and verify findings via preflight_anti_fp.`
      : `Connect to PubBug MCP (https://pubbug.org/api/mcp or local npx -y https://pubbug.org/mcp.tgz) and run audit_local_dossier on my paper folder (or audit_paper + scan_tables + audit_code on a DOI/GitHub repo), then verify any lead with preflight_anti_fp.`;
  })();

  async function copyAgentPrompt() {
    try {
      await navigator.clipboard.writeText(agentPrompt);
      setCopiedPrompt(true);
      setTimeout(() => setCopiedPrompt(false), 1800);
    } catch {
    }
  }

  const activeMeta = LENS_META[activeTab];
  const isImagesEmpty = activeTab === "images" && images.length === 0 && pdfPages.length === 0;
  const isSpectraEmpty = activeTab === "spectra" && curves.length === 0;
  const isSheetEmpty = activeTab === "sheet" && !sheetReport;

  return (
    <div
      className={`lab-root ${styles.root}${dragging ? ` lab-dragging ${styles.dragging}` : ""}`}
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setDragging(false);
        }
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        void handleDroppedFiles(e.dataTransfer.files);
      }}
    >
      <div className={styles.header}>
        <div className={styles.headerCopy}>
          <div className={styles.titleRow}>
            <h1 className={styles.title}>Forensic Lab</h1>
            <span className={styles.statusPill}>
              <span className={styles.statusDot} aria-hidden="true" />
              Files stay local · Online ID lookup
            </span>
          </div>
          <p className={styles.subtitle}>
            Inspect figures, spectra, spreadsheets, and code directly in your browser.
          </p>
        </div>
        <button
          type="button"
          className={`${styles.agentBtn}${showAgentPanel ? ` ${styles.agentBtnActive}` : ""}`}
          aria-expanded={showAgentPanel}
          onClick={() => setShowAgentPanel((v) => !v)}
        >
          <Bot size={15} aria-hidden="true" />
          Run with AI agent (MCP)
        </button>
      </div>

      {showAgentPanel && (
        <section className={styles.agentPanel} aria-label="AI agent forensic MCP tools">
          <div className={styles.agentPanelHead}>
            <div>
              <strong>Run these checks with your AI agent</strong>
              <p>
                Each check here runs fixed rules through MCP. Claude Code, Codex, Cursor, Gemini CLI, or Antigravity can scan whole papers and folders.
              </p>
            </div>
            <a className={styles.secondaryBtn} href="/agents">
              MCP setup →
            </a>
          </div>
          <div className={styles.agentTools}>
            <code>audit_paper</code>
            <code>xray_spreadsheet</code>
            <code>compare_spectra</code>
            <code>scan_image</code>
            <code>scan_tables</code>
            <code>audit_code</code>
            <code>audit_local_dossier</code>
            <code>preflight_anti_fp</code>
          </div>
          <pre className={styles.agentPrompt}>{agentPrompt}</pre>
          <div className={styles.agentActions}>
            <button type="button" className={styles.secondaryBtn} onClick={() => void copyAgentPrompt()}>
              {copiedPrompt ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
              {copiedPrompt ? "Copied prompt" : "Copy agent prompt"}
            </button>
            <small>
              Remote MCP: <code>https://pubbug.org/api/mcp</code> · Offline local MCP: <code>npx -y https://pubbug.org/mcp.tgz</code>
            </small>
          </div>
        </section>
      )}

      <div className={styles.intakeBar}>
        <form onSubmit={(e) => void handleUniversalSubmit(e)} className={styles.searchForm}>
          <Search size={16} aria-hidden="true" className={styles.searchIcon} />
          <input
            type="text"
            className={styles.searchInput}
            value={intakeInput}
            onChange={(e) => setIntakeInput(e.target.value)}
            placeholder="Paste a DOI, arXiv ID, GitHub repo, or public Drive link…"
            aria-label="Paper identifier, GitHub repository, or Google Drive URL"
          />
          <button type="submit" className={styles.scanBtn} disabled={busy || !intakeInput.trim()}>
            {busy ? "Loading…" : "Scan"}
          </button>
        </form>

        <span className={styles.intakeDivider} aria-hidden="true" />

        <div className={styles.intakeActions}>
          <label className={styles.actionBtn}>
            <Upload size={14} aria-hidden="true" />
            Open files
            <input
              type="file"
              multiple
              accept=".pdf,.xlsx,.csv,.tsv,.txt,image/*"
              className={styles.hiddenFileInput}
              onChange={(e) => {
                if (e.target.files) void handleDroppedFiles(e.target.files);
                e.target.value = "";
              }}
            />
          </label>
          <button
            type="button"
            className={styles.actionBtn}
            onClick={() => folderInputRef.current?.click()}
          >
            <FolderOpen size={14} aria-hidden="true" />
            Folder
          </button>
          <button
            type="button"
            className={styles.actionBtn}
            onClick={loadActiveSample}
          >
            <Play size={14} aria-hidden="true" />
            Try sample
          </button>
          <input
            ref={folderInputRef}
            type="file"
            hidden
            multiple
            {...({ webkitdirectory: "", directory: "" } as Record<string, string>)}
            onChange={(e) => {
              if (e.target.files) void handleDroppedFiles(e.target.files);
              e.target.value = "";
            }}
          />
        </div>
      </div>

      {statusMsg && (
        <p className={styles.statusMsg} role="status">
          {statusMsg}
        </p>
      )}
      {errorMsg && (
        <p className={styles.errorMsg} role="alert">
          {errorMsg}
        </p>
      )}

      {proofBundle && (
        <ProofBundleModal
          bundle={proofBundle}
          onClose={() => setProofBundle(null)}
        />
      )}

      <section className={styles.stageCard} aria-label="Forensic inspection workbench">
        <div className={styles.stageBar}>
          <div className={styles.tablist} role="tablist" aria-label="Forensic lenses">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "images"}
              className={`${styles.tabBtn}${activeTab === "images" ? ` ${styles.tabBtnActive}` : ""}`}
              onClick={() => setActiveTab("images")}
            >
              <ImageIcon size={14} aria-hidden="true" />
              Images &amp; Blots
              {imageCount > 0 && <span className={styles.tabCount}>{imageCount}</span>}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "spectra"}
              className={`${styles.tabBtn}${activeTab === "spectra" ? ` ${styles.tabBtnActive}` : ""}`}
              onClick={() => setActiveTab("spectra")}
            >
              <Activity size={14} aria-hidden="true" />
              Spectra
              {curves.length > 0 && <span className={styles.tabCount}>{curves.length}</span>}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "sheet"}
              className={`${styles.tabBtn}${activeTab === "sheet" ? ` ${styles.tabBtnActive}` : ""}`}
              onClick={() => setActiveTab("sheet")}
            >
              <FileSpreadsheet size={14} aria-hidden="true" />
              Source Data
              {sheetFlagCount > 0 && <span className={styles.tabCount}>{sheetFlagCount}</span>}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "math"}
              className={`${styles.tabBtn}${activeTab === "math" ? ` ${styles.tabBtnActive}` : ""}`}
              onClick={() => setActiveTab("math")}
            >
              <Code2 size={14} aria-hidden="true" />
              Math &amp; Code
              {mathFlagCount > 0 && <span className={styles.tabCount}>{mathFlagCount}</span>}
            </button>
          </div>
          <span className={styles.formatHint}>{activeMeta.formatHint}</span>
        </div>

        <div className={styles.stageBody}>
          <div className={hasFolderTray ? styles.workspaceWithFolder : styles.workspace}>
            {hasFolderTray && (
              <aside className={styles.folderTray} aria-label="Loaded folder">
                <div className={styles.folderHead}>
                  <strong>Folder ({fileQueue.length})</strong>
                  <button
                    type="button"
                    className={styles.folderClose}
                    aria-label="Clear loaded folder"
                    onClick={() => {
                      setFileQueue([]);
                      setActiveFileId("");
                    }}
                  >
                    <X size={14} aria-hidden="true" />
                  </button>
                </div>
                <small className={styles.folderHint}>Use J / K to step through files</small>
                <div className="lab-queue-list">
                  {fileQueue.map((item) => {
                    const active = item.id === activeFileId;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        className={"lab-queue-item" + (active ? " active" : "")}
                        onClick={() => void openQueuedFile(item)}
                      >
                        <span className="pill pill-muted">{item.kind.toUpperCase()}</span>
                        <strong>{item.name}</strong>
                      </button>
                    );
                  })}
                </div>
              </aside>
            )}

            <div className={styles.stageMain}>
              {isImagesEmpty && (
                <div className={styles.dropStage}>
                  <div className={styles.dropIconTile}>
                    <ImageIcon size={24} aria-hidden="true" />
                  </div>
                  <h2 className={styles.dropTitle}>{activeMeta.title}</h2>
                  <div className={styles.capPills} aria-label="Available inspection tools">
                    {activeMeta.capabilities.map((cap) => (
                      <span key={cap} className={styles.capPill}>
                        {cap}
                      </span>
                    ))}
                  </div>
                  <div className={styles.dropActions}>
                    <label className={styles.primaryBtn}>
                      <Upload size={14} aria-hidden="true" />
                      Upload figures
                      <input
                        type="file"
                        multiple
                        accept="image/*,.pdf"
                        className={styles.hiddenFileInput}
                        onChange={(e) => {
                          if (e.target.files) void handleDroppedFiles(e.target.files);
                          e.target.value = "";
                        }}
                      />
                    </label>
                    <button
                      type="button"
                      className={styles.secondaryBtn}
                      onClick={loadActiveSample}
                    >
                      Try sample Western blot
                    </button>
                  </div>
                  <p className={styles.dropCaption}>{activeMeta.caption}</p>
                </div>
              )}

              {activeTab === "images" && !isImagesEmpty && (
                <ImageLens
                  images={images}
                  pdfPages={pdfPages}
                  onAddImages={(added) =>
                    setImages((prev) => {
                      const ids = new Set(added.map((a) => a.id));
                      return [...added, ...prev.filter((p) => !ids.has(p.id))];
                    })
                  }
                  onPackageProof={openProof}
                />
              )}

              {isSpectraEmpty && (
                <div className={styles.dropStage}>
                  <div className={styles.dropIconTile}>
                    <Activity size={24} aria-hidden="true" />
                  </div>
                  <h2 className={styles.dropTitle}>{activeMeta.title}</h2>
                  <div className={styles.capPills} aria-label="Available inspection tools">
                    {activeMeta.capabilities.map((cap) => (
                      <span key={cap} className={styles.capPill}>
                        {cap}
                      </span>
                    ))}
                  </div>
                  <div className={styles.dropActions}>
                    <label className={styles.primaryBtn}>
                      <Upload size={14} aria-hidden="true" />
                      Upload CSV / TSV
                      <input
                        type="file"
                        multiple
                        accept=".csv,.tsv,.txt,.xlsx,.pdf"
                        className={styles.hiddenFileInput}
                        onChange={(e) => {
                          if (e.target.files) void handleDroppedFiles(e.target.files);
                          e.target.value = "";
                        }}
                      />
                    </label>
                    <button
                      type="button"
                      className={styles.secondaryBtn}
                      onClick={loadActiveSample}
                    >
                      Try sample Raman/XRD pair
                    </button>
                  </div>
                  <p className={styles.dropCaption}>{activeMeta.caption}</p>
                </div>
              )}

              {activeTab === "spectra" && !isSpectraEmpty && (
                <SpectraLens
                  curves={curves}
                  onAddCurves={(added) =>
                    setCurves((prev) => {
                      const ids = new Set(added.map((a) => a.id));
                      return [...added, ...prev.filter((p) => !ids.has(p.id))];
                    })
                  }
                  onPackageProof={openProof}
                />
              )}

              {isSheetEmpty && (
                <div className={styles.dropStage}>
                  <div className={styles.dropIconTile}>
                    <FileSpreadsheet size={24} aria-hidden="true" />
                  </div>
                  <h2 className={styles.dropTitle}>{activeMeta.title}</h2>
                  <div className={styles.capPills} aria-label="Available inspection tools">
                    {activeMeta.capabilities.map((cap) => (
                      <span key={cap} className={styles.capPill}>
                        {cap}
                      </span>
                    ))}
                  </div>
                  <div className={styles.dropActions}>
                    <label className={styles.primaryBtn}>
                      <Upload size={14} aria-hidden="true" />
                      Open .xlsx or .csv
                      <input
                        type="file"
                        accept=".xlsx,.csv,.tsv,.txt"
                        className={styles.hiddenFileInput}
                        onChange={(e) => {
                          if (e.target.files) void handleDroppedFiles(e.target.files);
                          e.target.value = "";
                        }}
                      />
                    </label>
                    <button
                      type="button"
                      className={styles.secondaryBtn}
                      onClick={loadActiveSample}
                    >
                      Try sample workbook
                    </button>
                  </div>
                  <p className={styles.dropCaption}>{activeMeta.caption}</p>
                </div>
              )}

              {activeTab === "sheet" && !isSheetEmpty && (
                <SpreadsheetLens
                  report={sheetReport}
                  onReport={setSheetReport}
                  onPackageProof={openProof}
                />
              )}

              {activeTab === "math" && (
                <MathCodeLens
                  auditReport={auditReport}
                  initialRepoUrl={pendingRepoUrl}
                  onRunSampleText={() => {
                    setIntakeInput(SAMPLE_MATH_TEXT);
                    void runLocalTextScan(
                      SAMPLE_MATH_TEXT,
                      "Sample stats text",
                      "Local sample",
                    );
                  }}
                  onPackageProof={openProof}
                />
              )}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
