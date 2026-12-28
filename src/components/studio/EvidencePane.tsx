"use client";
import dynamic from "next/dynamic";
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
import type { DossierAssets } from "@/lib/dossier";
import type { ProofBundleInput } from "@/lib/forensics/proof-bundle";
import type { Session } from "@/lib/studio";
import { moveBetweenTabs } from "./tabNavigation";

const ImageLens = dynamic(() => import("../lenses/ImageLens").then((m) => m.ImageLens), { ssr: false });
const SpectraLens = dynamic(() => import("../lenses/SpectraLens").then((m) => m.SpectraLens), { ssr: false });
const SpreadsheetLens = dynamic(() => import("../lenses/SpreadsheetLens").then((m) => m.SpreadsheetLens), { ssr: false });
const MathCodeLens = dynamic(() => import("../lenses/MathCodeLens").then((m) => m.MathCodeLens), { ssr: false });
const ProofBundleModal = dynamic(() => import("../lenses/ProofBundleModal").then((m) => m.ProofBundleModal), { ssr: false });

export type SubLens = "sheet" | "images" | "spectra" | "code" | "refs";

export function EvidencePane({
  session,
  assets,
  initialSubLens = "sheet",
  onAssetsChange,
  onAskAbout,
}: {
  session: Session;
  assets: DossierAssets;
  initialSubLens?: SubLens | undefined;
  onAssetsChange: (next: DossierAssets, summary: string) => void;
  onAskAbout: (promptText: string, excerpt?: string) => void;
}) {
  const [subLens, setSubLens] = useState<SubLens>(initialSubLens);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [proofBundle, setProofBundle] = useState<ProofBundleInput | null>(null);
  const [computedSummary, setComputedSummary] = useState<{
    assets: DossierAssets;
    text: string;
  } | null>(null);
  const hasAny =
    Boolean(assets.sheetReport) ||
    assets.images.length > 0 ||
    assets.curves.length > 0 ||
    Boolean(assets.codeReport) ||
    Boolean(assets.bibResult);
  const summary =
    hasAny && computedSummary?.assets === assets
      ? computedSummary.text
      : (session.dossierSummary ?? "");

  useEffect(() => {
    if (!hasAny) return;
    let active = true;
    void (async () => {
      const { buildDossierSummary } = await import("@/lib/dossier");
      if (active) setComputedSummary({ assets, text: buildDossierSummary(assets) });
    })();
    return () => {
      active = false;
    };
  }, [assets, hasAny]);

  async function commit(next: DossierAssets) {
    const { buildDossierSummary } = await import("@/lib/dossier");
    const nextSummary = buildDossierSummary(next);
    setComputedSummary({ assets: next, text: nextSummary });
    onAssetsChange(next, nextSummary);
  }

  async function ingestFiles(files: FileList | File[]) {
    setError("");
    setStatus("");
    const { ingestDossierFiles } = await import("@/lib/dossier");
    const result = await ingestDossierFiles(files, assets);
    if (result.errors.length > 0) setError(result.errors.join(" "));
    if (result.notes.length > 0) {
      setStatus(`Attached locally: ${result.notes.join(" · ")}`);
      setSubLens(result.defaultLens);
    }
    if (result.notes.length) await commit(result.assets);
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

  return (
    <div className="inspector-pane evidence-pane">
      <div className="inspector-lead-bar">
        <small>
          Attach spreadsheets, figures, code, or references. Only a summary persists across reloads; reattach files to inspect them again.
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
          {summary && session.text.trim() && (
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

      <div className="inspector-filter-row" role="tablist" tabIndex={-1} aria-label="Evidence lens" onKeyDown={moveBetweenTabs}>
        <button
          type="button"
          role="tab"
          aria-selected={subLens === "sheet"}
          tabIndex={subLens === "sheet" ? 0 : -1}
          className={subLens === "sheet" ? "chip-btn active" : "chip-btn"}
          onClick={() => setSubLens("sheet")}
        >
          <FileSpreadsheet size={12} />
          Source Data{assets.sheetReport ? ` (${assets.sheetReport.summary.anomalyCount})` : ""}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subLens === "images"}
          tabIndex={subLens === "images" ? 0 : -1}
          className={subLens === "images" ? "chip-btn active" : "chip-btn"}
          onClick={() => setSubLens("images")}
        >
          <ImageIcon size={12} />
          Figures{assets.images.length ? ` (${assets.images.length})` : ""}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subLens === "spectra"}
          tabIndex={subLens === "spectra" ? 0 : -1}
          className={subLens === "spectra" ? "chip-btn active" : "chip-btn"}
          onClick={() => setSubLens("spectra")}
        >
          <Activity size={12} />
          Spectra{assets.curves.length ? ` (${assets.curves.length})` : ""}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subLens === "code"}
          tabIndex={subLens === "code" ? 0 : -1}
          className={subLens === "code" ? "chip-btn active" : "chip-btn"}
          onClick={() => setSubLens("code")}
        >
          <Code2 size={12} />
          Code{assets.codeReport ? ` (${assets.codeReport.findings.length})` : ""}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subLens === "refs"}
          tabIndex={subLens === "refs" ? 0 : -1}
          className={subLens === "refs" ? "chip-btn active" : "chip-btn"}
          onClick={() => setSubLens("refs")}
        >
          <BookOpen size={12} />
          Refs{assets.bibResult ? ` (${assets.bibResult.identifiers.length})` : ""}
        </button>
      </div>

      <div className="evidence-lens-host">
        {subLens === "sheet" && (
          <SpreadsheetLens
            report={assets.sheetReport}
            onReport={(nextReport) => commit({ ...assets, sheetReport: nextReport })}
            onPackageProof={handlePackageProof}
          />
        )}
        {subLens === "images" && (
          <ImageLens
            images={assets.images}
            pdfPages={[]}
            onAddImages={(added) => commit({ ...assets, images: [...assets.images, ...added] })}
            onPackageProof={handlePackageProof}
          />
        )}
        {subLens === "spectra" && (
          <SpectraLens
            curves={assets.curves}
            onAddCurves={(added) => commit({ ...assets, curves: [...assets.curves, ...added] })}
            onPackageProof={handlePackageProof}
          />
        )}
        {subLens === "code" && (
          <div className="evidence-code-wrap">
            {assets.codeReport && (
              <div className="forensic-list" style={{ marginBottom: 12 }}>
                <div className="forensic-card">
                  <strong>
                    Local code scan · {assets.codeReport.filesScanned} file(s) · {assets.codeReport.findings.length} finding(s)
                  </strong>
                  {assets.codeReport.findings.length === 0 ? (
                    <small>No static ML train/test leakage patterns detected.</small>
                  ) : (
                    assets.codeReport.findings.map((f) => (
                      <div key={f.id} style={{ marginTop: 6 }}>
                        <span className="pill pill-challenge">{f.rule}</span>{" "}
                        <strong>{f.file}:{f.line}</strong>: {f.explanation}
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
            {!assets.bibResult ? (
              <div className="inspector-empty">
                <BookOpen size={20} />
                <strong>Drop a Zotero .bib or .ris file</strong>
                <p>
                  Extract DOIs, PMIDs, and arXiv IDs locally to check for retractions or PubBug findings.
                </p>
                <a className="run" href="/screen">
                  Open bulk reference screener
                </a>
              </div>
            ) : (
              <div className="forensic-list">
                <div className="forensic-card">
                  <div className="forensic-card-head">
                    <span className="pill">{assets.bibResult.format.toUpperCase()}</span>
                    <strong>
                      {assets.bibResult.totalEntries} entries · {assets.bibResult.identifiers.length} identifiers
                    </strong>
                  </div>
                  <p style={{ margin: "6px 0" }}>
                    Extracted locally. Open the screener to check OpenAlex retractions and PubBug findings.
                  </p>
                  <div className="forensic-actions">
                    <button
                      type="button"
                      className="chip-btn active"
                      onClick={() => {
                        const ids = assets.bibResult?.identifiers;
                        if (!ids?.length) return;
                        try {
                          sessionStorage.setItem("pubbug_screen_handoff", ids.join("\n"));
                          window.location.assign("/screen");
                        } catch {
                          setError("Browser storage is unavailable. Copy the identifiers manually into /screen.");
                        }
                      }}
                    >
                      Screen {assets.bibResult.identifiers.length} IDs
                    </button>
                  </div>
                  <ul className="evidence-ref-list">
                    {assets.bibResult.references.slice(0, 12).map((ref) => (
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
