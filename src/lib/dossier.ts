import {
  analyzeCsvText,
  analyzeXlsxBuffer,
  type SpreadsheetReport,
} from "./forensics/xray-sheet";
import {
  parseCsvCurves,
  type SpectrumCurve,
} from "./forensics/spectra";
import {
  auditMlCodeFiles,
  type CodeAuditReport,
} from "./forensics/code-audit";
import {
  parseReferenceFile,
  type BibParseResult,
} from "./forensics/bibtex";

export type DossierImageAsset = {
  id: string;
  name: string;
  url: string;
  source: string;
};

export type DossierAssets = {
  sheetReport: SpreadsheetReport | null;
  images: DossierImageAsset[];
  curves: SpectrumCurve[];
  codeReport: CodeAuditReport | null;
  bibResult: BibParseResult | null;
  attachedNames: string[];
};

export type DossierIngestResult = {
  assets: DossierAssets;
  pdfFile?: File | undefined;
  textTitle?: string | undefined;
  textContent?: string | undefined;
  textCoverage?: string | undefined;
  defaultLens: "sheet" | "images" | "spectra" | "code" | "refs";
  notes: string[];
  errors: string[];
};

export function emptyDossierAssets(): DossierAssets {
  return {
    sheetReport: null,
    images: [],
    curves: [],
    codeReport: null,
    bibResult: null,
    attachedNames: [],
  };
}

export function countDossierAttachments(assets: DossierAssets | undefined): number {
  if (!assets) return 0;
  return (
    (assets.sheetReport ? 1 : 0) +
    assets.images.length +
    (assets.curves.length > 0 ? 1 : 0) +
    (assets.codeReport ? 1 : 0) +
    (assets.bibResult ? 1 : 0)
  );
}

export function buildDossierSummary(assets: DossierAssets): string {
  const lines: string[] = [];
  if (assets.sheetReport) {
    const s = assets.sheetReport.summary;
    lines.push(
      `Spreadsheet (${assets.sheetReport.filename}): ${s.sheetCount} sheet(s), ${s.formulaCount} formula cell(s), ${s.anomalyCount} anomaly flag(s) (hiddenSheets=${s.hiddenSheetCount}, partialReuse=${s.partialReuseCount}).`,
    );
    for (const a of assets.sheetReport.anomalies.slice(0, 6)) {
      lines.push(`- [${a.severity}] ${a.sheet} ${a.location}: ${a.title}. ${a.detail}`);
    }
  }
  if (assets.curves.length > 0) {
    lines.push(
      `Spectra / XY curves attached: ${assets.curves.length} traces (${assets.curves.slice(0, 5).map((c) => c.label).join(", ")}).`,
    );
  }
  if (assets.images.length > 0) {
    lines.push(
      `Figures attached for visual inspection: ${assets.images.length} image(s) (${assets.images.slice(0, 5).map((i) => i.name).join(", ")}).`,
    );
  }
  if (assets.codeReport) {
    lines.push(
      `Code audit (${assets.codeReport.source}): ${assets.codeReport.filesScanned} file(s) scanned, ${assets.codeReport.findings.length} leakage finding(s).`,
    );
    for (const f of assets.codeReport.findings.slice(0, 6)) {
      lines.push(`- [${f.severity}] ${f.file}:${f.line} (${f.rule}): ${f.title}. ${f.explanation}`);
    }
  }
  if (assets.bibResult) {
    lines.push(
      `Reference export (${assets.bibResult.format}): ${assets.bibResult.totalEntries} entries, ${assets.bibResult.identifiers.length} unique identifiers extracted.`,
    );
  }
  const summary = lines.join("\n");
  return summary.length <= 15000 ? summary : summary.slice(0,14900) + "\nPartial summary. Inspect the files for the remaining details.";
}

export async function ingestDossierFiles(
  files: FileList | File[],
  existing?: DossierAssets,
): Promise<DossierIngestResult> {
  const list = Array.from(files);
  const base = existing ? { ...existing } : emptyDossierAssets();
  let sheetReport = base.sheetReport;
  const images = [...base.images];
  const curves = [...base.curves];
  let codeReport = base.codeReport;
  let bibResult = base.bibResult;
  const attachedNames = [...base.attachedNames];
  const codeFiles: { name: string; content: string }[] = [];
  const notes: string[] = [];
  const errors: string[] = [];

  let pdfFile: File | undefined;
  let textTitle: string | undefined;
  let textContent: string | undefined;
  let textCoverage: string | undefined;
  let defaultLens: DossierIngestResult["defaultLens"] = "sheet";

  for (const file of list) {
    const lower = file.name.toLowerCase();
    try {
      if (existing && /\.(pdf|tex|md|txt)$/.test(lower)) {
        errors.push(file.name + " was skipped. Choose New audit to open a different manuscript.");
        continue;
      }
      if (codeReport && /\.(py|ipynb)$/.test(lower)) {
        errors.push(file.name + " was skipped. Code is already attached. Add related files together in a new audit.");
        continue;
      }
      if ((sheetReport && /\.(xlsx|csv|tsv)$/.test(lower)) || (bibResult && /\.(bib|ris)$/.test(lower))) {
        errors.push(file.name + " was skipped. Open a separate audit for another spreadsheet or reference list.");
        continue;
      }
      if (lower.endsWith(".pdf")) {
        if (pdfFile || textContent) {
          errors.push(file.name + " was skipped. Open each manuscript in its own audit.");
          continue;
        }
        pdfFile = file;
        notes.push(file.name);
      } else if (lower.endsWith(".tex") || lower.endsWith(".md") || lower.endsWith(".txt")) {
        const raw = (await file.text()).trim();
        if (pdfFile || textContent || !raw) {
          errors.push(file.name + (raw ? " was skipped. Open each manuscript in its own audit." : " contains no text."));
          continue;
        }
        textTitle = file.name;
        textContent = raw.slice(0, 150000);
        textCoverage = `Local ${lower.slice(lower.lastIndexOf("."))} manuscript (${Math.min(raw.length, 150000).toLocaleString()} characters).${raw.length > 150000 ? " Partial text. Only the first 150,000 characters are included." : ""}`;
        notes.push(file.name);
      } else if (lower.endsWith(".xlsx")) {
        const ab = await file.arrayBuffer();
        sheetReport = await analyzeXlsxBuffer(ab, file.name);
        defaultLens = "sheet";
        attachedNames.push(file.name);
        notes.push(`${file.name} (${sheetReport.summary.anomalyCount} flags)`);
      } else if (lower.endsWith(".csv") || lower.endsWith(".tsv")) {
        const text = await file.text();
        sheetReport = analyzeCsvText(text, file.name);
        const parsedCurves = parseCsvCurves(text, file.name);
        if (parsedCurves.length > 0) curves.push(...parsedCurves);
        defaultLens = "sheet";
        attachedNames.push(file.name);
        notes.push(`${file.name} (${sheetReport.summary.anomalyCount} flags)`);
      } else if (/\.(png|jpe?g|webp|gif|bmp)$/.test(lower)) {
        const url = typeof URL !== "undefined" && typeof URL.createObjectURL === "function"
          ? URL.createObjectURL(file)
          : "";
        images.push({
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          name: file.name,
          url,
          source: "Dossier attachment",
        });
        defaultLens = "images";
        attachedNames.push(file.name);
        notes.push(file.name);
      } else if (lower.endsWith(".py") || lower.endsWith(".ipynb")) {
        codeFiles.push({ name: file.name, content: await file.text() });
        defaultLens = "code";
        attachedNames.push(file.name);
        notes.push(file.name);
      } else if (lower.endsWith(".bib") || lower.endsWith(".ris")) {
        bibResult = parseReferenceFile(await file.text());
        defaultLens = "refs";
        attachedNames.push(file.name);
        notes.push(`${file.name} (${bibResult.identifiers.length} IDs)`);
      } else {
        errors.push("Unsupported file " + file.name + ". Check the accepted file types.");
      }
    } catch (e) {
      errors.push(e instanceof Error ? e.message : `Could not read ${file.name}.`);
    }
  }

  if (codeFiles.length > 0) {
    codeReport = auditMlCodeFiles(
      codeFiles,
      codeFiles.map((f) => f.name).join(", "),
    );
  }

  return {
    assets: {
      sheetReport,
      images,
      curves,
      codeReport,
      bibResult,
      attachedNames: [...new Set(attachedNames)],
    },
    ...(pdfFile ? { pdfFile } : {}),
    ...(textTitle ? { textTitle } : {}),
    ...(textContent ? { textContent } : {}),
    ...(textCoverage ? { textCoverage } : {}),
    defaultLens,
    notes,
    errors,
  };
}
