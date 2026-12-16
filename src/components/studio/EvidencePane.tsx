"use client";
import { useEffect, useState } from "react";
import {
  Activity,
  BookOpen,
  Code2,
  FileSpreadsheet,
  Image as ImageIcon,
  MessageSquare,
  Upload,
} from "lucide-react";
import {
  analyzeCsvText,
  analyzeXlsxBuffer,
  type SpreadsheetReport,
} from "@/lib/forensics/xray-sheet";
import {
  parseCsvCurves,
  type SpectrumCurve,
} from "@/lib/forensics/spectra";
import {
  auditMlCodeFiles,
  type CodeAuditReport,
} from "@/lib/forensics/code-audit";
import {
  parseReferenceFile,
  type BibParseResult,
} from "@/lib/forensics/bibtex";
import type { ProofBundleInput } from "@/lib/forensics/proof-bundle";
import type { Session } from "@/lib/studio";
import { ImageLens, type LabImageAsset } from "../lenses/ImageLens";
import { SpectraLens } from "../lenses/SpectraLens";
import { SpreadsheetLens } from "../lenses/SpreadsheetLens";
import { MathCodeLens } from "../lenses/MathCodeLens";
import { ProofBundleModal } from "../lenses/ProofBundleModal";

type SubLens = "sheet" | "images" | "spectra" | "code" | "refs";

function buildDossierSummary(parts: {
  sheetReport: SpreadsheetReport | null;
  images: LabImageAsset[];
  curves: SpectrumCurve[];
  codeReport: CodeAuditReport | null;
  bibResult: BibParseResult | null;
}): string {
  const lines: string[] = [];
  if (parts.sheetReport) {
    const s = parts.sheetReport.summary;
    lines.push(
      `Spreadsheet (${parts.sheetReport.filename}): ${s.sheetCount} sheet(s), ${s.formulaCount} formula cell(s), ${s.anomalyCount} anomaly flag(s) (hiddenSheets=${s.hiddenSheetCount}, partialReuse=${s.partialReuseCount}).`,
    );
    for (const a of parts.sheetReport.anomalies.slice(0, 6)) {
      lines.push(`- [${a.severity}] ${a.sheet} ${a.location}: ${a.title} — ${a.detail}`);
    }
  }
  if (parts.curves.length > 0) {
    lines.push(
      `Spectra / XY curves attached: ${parts.curves.length} traces (${parts.curves.slice(0, 5).map((c) => c.label).join(", ")}).`,
    );
  }
  if (parts.images.length > 0) {
    lines.push(
      `Figures attached for visual inspection: ${parts.images.length} image(s) (${parts.images.slice(0, 5).map((i) => i.name).join(", ")}).`,
    );
  }
  if (parts.codeReport) {
    lines.push(
      `Code audit (${parts.codeReport.source}): ${parts.codeReport.filesScanned} file(s) scanned, ${parts.codeReport.findings.length} leakage finding(s).`,
    );
    for (const f of parts.codeReport.findings.slice(0, 6)) {
      lines.push(`- [${f.severity}] ${f.file}:${f.line} (${f.rule}): ${f.title} — ${f.explanation}`);
    }
  }
  if (parts.bibResult) {
    lines.push(
      `Reference export (${parts.bibResult.format}): ${parts.bibResult.totalEntries} entries, ${parts.bibResult.identifiers.length} unique identifiers extracted.`,
    );
  }
  return lines.join("\n");
}

export function EvidencePane({
  session,
  onSummaryChange,
  onAskAbout,
}: {
  session: Session;
  onSummaryChange: (summary: string) => void;
  onAskAbout: (promptText: string, excerpt?: string) => void;
}) {
  const [subLens, setSubLens] = useState<SubLens>("sheet");
  const [sheetReport, setSheetReport] = useState<SpreadsheetReport | null>(null);
  const [images, setImages] = useState<LabImageAsset[]>([]);
  const [curves, setCurves] = useState<SpectrumCurve[]>([]);
  const [codeReport, setCodeReport] = useState<CodeAuditReport | null>(null);
  const [bibResult, setBibResult] = useState<BibParseResult | null>(null);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [proofBundle, setProofBundle] = useState<ProofBundleInput | null>(null);

  useEffect(() => {
    const summary = buildDossierSummary({
      sheetReport,
      images,
      curves,
      codeReport,
      bibResult,
    });
    if (summary && summary !== (session.dossierSummary || "")) {
      onSummaryChange(summary);
    }
  }, [sheetReport, images, curves, codeReport, bibResult, session.dossierSummary, onSummaryChange]);

  async function ingestFiles(files: FileList | File[]) {
    setError("");
    const list = Array.from(files);
    if (!list.length) return;
    const notes: string[] = [];
    const addedImages: LabImageAsset[] = [];
    const addedCurves: SpectrumCurve[] = [];
    const codeFiles: { name: string; content: string }[] = [];

    for (const file of list) {
      const lower = file.name.toLowerCase();
      try {
        if (lower.endsWith(".xlsx")) {
          const ab = await file.arrayBuffer();
          const parsed = await analyzeXlsxBuffer(ab, file.name);
          setSheetReport(parsed);
          setSubLens("sheet");
          notes.push(`${file.name} (${parsed.summary.anomalyCount} flags)`);
        } else if (lower.endsWith(".csv") || lower.endsWith(".tsv")) {
          const text = await file.text();
          const parsed = analyzeCsvText(text, file.name);
          setSheetReport(parsed);
          const parsedCurves = parseCsvCurves(text, file.name);
          if (parsedCurves.length > 0) addedCurves.push(...parsedCurves);
          setSubLens("sheet");
          notes.push(`${file.name} (${parsed.summary.anomalyCount} flags)`);
        } else if (/\.(png|jpe?g|webp|gif|bmp)$/.test(lower)) {
          const url = URL.createObjectURL(file);
          addedImages.push({
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
            name: file.name,
            url,
            source: "Dossier attachment",
          });
          setSubLens("images");
          notes.push(file.name);
        } else if (lower.endsWith(".py") || lower.endsWith(".ipynb")) {
          codeFiles.push({ name: file.name, content: await file.text() });
          setSubLens("code");
          notes.push(file.name);
        } else if (lower.endsWith(".bib") || lower.endsWith(".ris")) {
          const parsed = parseReferenceFile(await file.text());
          setBibResult(parsed);
          setSubLens("refs");
          notes.push(`${file.name} (${parsed.identifiers.length} IDs)`);
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : `Could not read ${file.name}.`);
      }
    }

    if (addedImages.length > 0) setImages((prev) => [...prev, ...addedImages]);
    if (addedCurves.length > 0) setCurves((prev) => [...prev, ...addedCurves]);
    if (codeFiles.length > 0) {
      setCodeReport(auditMlCodeFiles(codeFiles, codeFiles.map((f) => f.name).join(", ")));
    }
    if (notes.length > 0) {
      setStatus(`Attached locally: ${notes.join(" · ")}`);
    }
  }

  function handlePackageProof(
    bundle: Omit<ProofBundleInput, "doi" | "paperTitle" | "journal" | "year">,
  ) {
    setProofBundle({
      ...bundle,
      doi: session.doi || undefined,
      paperTitle: session.title,
      journal: session.journal || undefined,
      year: session.year || undefined,
    });
  }

  const summary = buildDossierSummary({
    sheetReport,
    images,
    curves,
    codeReport,
    bibResult,
  });

  return (
    <div className="inspector-pane evidence-pane">
      <div className="inspector-lead-bar">
        <small>
          Attach supplementary files locally (.xlsx, .csv, figures, .py/.ipynb, .bib/.ris). Nothing leaves your browser unless you share it.
        </small>
        <div className="forensic-actions">
          <label className="chip-btn evidence-upload-btn">
            <Upload size={12} />
            <span>Attach dossier files</span>
            <input
              type="file"
              multiple
              accept=".xlsx,.csv,.tsv,.png,.jpg,.jpeg,.webp,.py,.ipynb,.bib,.ris"
              onChange={(e) => {
                if (e.target.files?.length) void ingestFiles(e.target.files);
                e.target.value = "";
              }}
            />
          </label>
          {summary && (
            <button
              type="button"
              className="chip-btn active"
              onClick={() =>
                onAskAbout(
                  "Review the attached supplementary evidence summary alongside the paper text. Test benign explanations first and flag only verifiable inconsistencies.",
                  summary,
                )
              }
            >
              <MessageSquare size={12} />
              Ask agent about evidence
            </button>
          )}
        </div>
        {status && <small role="status">{status}</small>}
        {error && <small role="alert">{error}</small>}
      </div>

      <div className="inspector-filter-row" role="tablist" aria-label="Evidence lens">
        <button
          type="button"
          role="tab"
          aria-selected={subLens === "sheet"}
          className={subLens === "sheet" ? "chip-btn active" : "chip-btn"}
          onClick={() => setSubLens("sheet")}
        >
          <FileSpreadsheet size={12} />
          Source Data{sheetReport ? ` (${sheetReport.summary.anomalyCount})` : ""}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subLens === "images"}
          className={subLens === "images" ? "chip-btn active" : "chip-btn"}
          onClick={() => setSubLens("images")}
        >
          <ImageIcon size={12} />
          Figures{images.length ? ` (${images.length})` : ""}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subLens === "spectra"}
          className={subLens === "spectra" ? "chip-btn active" : "chip-btn"}
          onClick={() => setSubLens("spectra")}
        >
          <Activity size={12} />
          Spectra{curves.length ? ` (${curves.length})` : ""}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subLens === "code"}
          className={subLens === "code" ? "chip-btn active" : "chip-btn"}
          onClick={() => setSubLens("code")}
        >
          <Code2 size={12} />
          Code{codeReport ? ` (${codeReport.findings.length})` : ""}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subLens === "refs"}
          className={subLens === "refs" ? "chip-btn active" : "chip-btn"}
          onClick={() => setSubLens("refs")}
        >
          <BookOpen size={12} />
          Refs{bibResult ? ` (${bibResult.identifiers.length})` : ""}
        </button>
      </div>

      <div className="evidence-lens-host">
        {subLens === "sheet" && (
          <SpreadsheetLens
            report={sheetReport}
            onReport={setSheetReport}
            onPackageProof={handlePackageProof}
          />
        )}
        {subLens === "images" && (
          <ImageLens
            images={images}
            pdfPages={[]}
            onAddImages={(added) => setImages((prev) => [...prev, ...added])}
            onPackageProof={handlePackageProof}
          />
        )}
        {subLens === "spectra" && (
          <SpectraLens
            curves={curves}
            onAddCurves={(added) => setCurves((prev) => [...prev, ...added])}
            onPackageProof={handlePackageProof}
          />
        )}
        {subLens === "code" && (
          <div className="evidence-code-wrap">
            {codeReport && (
              <div className="forensic-list" style={{ marginBottom: 12 }}>
                <div className="forensic-card">
                  <strong>
                    Local code scan · {codeReport.filesScanned} file(s) · {codeReport.findings.length} finding(s)
                  </strong>
                  {codeReport.findings.length === 0 ? (
                    <small>No static ML train/test leakage patterns detected.</small>
                  ) : (
                    codeReport.findings.map((f) => (
                      <div key={f.id} style={{ marginTop: 6 }}>
                        <span className="pill pill-challenge">{f.rule}</span>{" "}
                        <strong>{f.file}:{f.line}</strong> — {f.explanation}
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
            <MathCodeLens
              auditReport={null}
              onPackageProof={handlePackageProof}
            />
          </div>
        )}
        {subLens === "refs" && (
          <div className="evidence-refs-wrap">
            {!bibResult ? (
              <div className="inspector-empty">
                <BookOpen size={20} />
                <strong>Drop a Zotero .bib or .ris file</strong>
                <p>
                  Extract DOIs, PMIDs, and arXiv IDs locally to screen your bibliography for retractions or known PubBug findings.
                </p>
                <a className="run" href="/screen">
                  Open bulk reference screener →
                </a>
              </div>
            ) : (
              <div className="forensic-list">
                <div className="forensic-card">
                  <div className="forensic-card-head">
                    <span className="pill">{bibResult.format.toUpperCase()}</span>
                    <strong>
                      {bibResult.totalEntries} entries · {bibResult.identifiers.length} identifiers
                    </strong>
                  </div>
                  <p style={{ margin: "6px 0" }}>
                    Identifiers extracted locally. Open the reference screener to check them against OpenAlex retractions and PubBug findings.
                  </p>
                  <div className="forensic-actions">
                    <a
                      className="chip-btn active"
                      href={`/screen?ids=${encodeURIComponent(bibResult.identifiers.slice(0, 60).join("\n"))}`}
                    >
                      Screen {Math.min(60, bibResult.identifiers.length)} IDs →
                    </a>
                  </div>
                  <ul className="evidence-ref-list">
                    {bibResult.references.slice(0, 12).map((ref) => (
                      <li key={ref.key}>
                        <span>{ref.title}</span>
                        {ref.doi && <code>{ref.doi}</code>}
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {proofBundle && (
        <ProofBundleModal
          bundle={proofBundle}
          onClose={() => setProofBundle(null)}
        />
      )}
    </div>
  );
}
