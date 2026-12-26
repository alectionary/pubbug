"use client";
import { useCallback, useEffect, useState } from "react";
import { Code2, FileCheck2, ShieldAlert, Table2 } from "lucide-react";
import { PaperChecks } from "../PassedChecks";
import type { PaperAuditReport } from "@/lib/forensics/audit";
import type { AdvancedFinding } from "@/lib/forensics/advanced";
import {
  SAMPLE_CLINICAL_TABLE_TEXT,
  scanClinicalAndMatrixTables,
} from "@/lib/forensics/clinical-tables";
import {
  auditMlCodeFiles,
  SAMPLE_LEAKY_PYTHON,
  type CodeAuditReport,
} from "@/lib/forensics/code-audit";
import type { ProofBundleInput } from "@/lib/forensics/proof-bundle";

export function MathCodeLens({
  auditReport,
  initialRepoUrl,
  onRunSampleText,
  onPackageProof,
}: {
  auditReport: PaperAuditReport | null;
  initialRepoUrl?: string | undefined;
  onRunSampleText?: () => void;
  onPackageProof: (bundle: Omit<ProofBundleInput, "doi" | "paperTitle" | "journal" | "year">) => void;
}) {
  const [repoUrl, setRepoUrl] = useState(initialRepoUrl || "");
  const [codeText, setCodeText] = useState("");
  const [codeReport, setCodeReport] = useState<CodeAuditReport | null>(null);
  const [tableText, setTableText] = useState("");
  const [tableResult, setTableResult] = useState<{
    tablesParsed: number;
    findings: AdvancedFinding[];
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const executeCodeAudit = useCallback(
    async (payload: { code: string; filename: string } | { repoUrl: string }) => {
      setBusy(true);
      setError("");
      try {
        setCodeReport(null);
        if ("code" in payload) {
          if (payload.code.length > 150000) throw new Error("Choose up to 150,000 characters of code.");
          const name = payload.code.trimStart().startsWith("{") ? "notebook.ipynb" : payload.filename;
          setCodeReport(auditMlCodeFiles([{ name, content: payload.code }], name));
          return;
        }
        const res = await fetch("/api/code-audit", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        const json = (await res.json()) as CodeAuditReport & { error?: string };
        if (!res.ok) throw new Error(json.error || "Code audit failed");
        setCodeReport(json);
      } catch (e) {
        setError(e instanceof Error ? e.message : "Code audit failed");
      } finally {
        setBusy(false);
      }
    },
    [],
  );

  useEffect(() => {
    const trimmed = initialRepoUrl?.trim();
    if (!trimmed) return;
    const timer = setTimeout(() => {
      setRepoUrl(trimmed);
      void executeCodeAudit({ repoUrl: trimmed });
    }, 0);
    return () => clearTimeout(timer);
  }, [initialRepoUrl, executeCodeAudit]);

  async function runCodeAudit(override?: { repoUrl?: string; code?: string }) {
    const payload =
      override?.code || (!override?.repoUrl && codeText.trim())
        ? { code: override?.code ?? codeText, filename: "pipeline.py" }
        : { repoUrl: (override?.repoUrl ?? repoUrl).trim() };
    await executeCodeAudit(payload);
  }

  const mathHitsCount = auditReport
    ? auditReport.numberChecks.length +
      auditReport.statChecks.length +
      auditReport.grimChecks.length +
      (auditReport.advancedChecks?.length || 0)
    : 0;

  return (
    <div className="lens-panel">
      <section className="card">
        <div className="page-head">
          <h2>Math, clinical tables, matrices, and RCT checks</h2>
          {auditReport && mathHitsCount > 0 && (
            <button
              type="button"
              className="run"
              onClick={() => {
                const firstProof =
                  auditReport.advancedChecks.find((a) => a.proof)?.proof ||
                  auditReport.numberChecks[0]?.proof;
                onPackageProof({
                  lens: "Math / Tables",
                  location: "Reported tables and inline statistics",
                  summary: `Automated recalculation flagged ${mathHitsCount} arithmetic/statistical lead(s) in the scanned text.`,
                  observations: [
                    ...auditReport.advancedChecks.map(
                      (a) => `${a.label}: reported ${a.reported}, computed ${a.computed} (${a.excerpt})`,
                    ),
                    ...auditReport.numberChecks.map(
                      (n) => `Arithmetic: "${n.excerpt}" recomputes to ${n.result}`,
                    ),
                    ...auditReport.statChecks.map(
                      (s) => `Statcheck: "${s.rawMatch}" -> ${s.explanation}`,
                    ),
                    ...auditReport.grimChecks.map(
                      (g) => `GRIM: "${g.rawMatch}" -> ${g.explanation}`,
                    ),
                  ],
                  caveats: [
                    ...(auditReport.contextGuardrails || []).map(
                      (c) => `${c.label}: ${c.advice}`,
                    ),
                    "Check rounding precision, sample exclusions, survey weights, and one- vs two-sided test specification.",
                  ],
                  contextChecks: (auditReport.contextGuardrails || []).map(
                    (c) => c.label,
                  ),
                  ...(firstProof ? { proof: firstProof } : {}),
                });
              }}
            >
              <FileCheck2 size={15} />
              Package proof
            </button>
          )}
        </div>

        {!auditReport ? (
          <div className="lens-inline-empty">
            <p>
              Paste a DOI or arXiv ID above, drop a PDF anywhere on this page, or run a sample to check averages (GRIM), p-values (Statcheck), machine learning score bounds, ANOVA effect sizes, and odds/hazard ratio confidence intervals.
            </p>
            {onRunSampleText && (
              <div className="actions">
                <button type="button" className="run" onClick={onRunSampleText}>
                  Try sample stats text
                </button>
              </div>
            )}
          </div>
        ) : (
          <>
            <div className="lab-paper-summary">
              <p className="lab-paper-meta">
                <strong>{auditReport.paper.title}</strong> · {auditReport.paper.fullTextSource} ·{" "}
                {auditReport.scannedCharCount.toLocaleString()} chars ·{" "}
                {auditReport.coverage?.tablesParsed ?? 0} table(s) ·{" "}
                {auditReport.paper.totalReferencesChecked} refs
              </p>

              <PaperChecks report={auditReport} />

              {auditReport.paper.isRetracted && (
                <div className="alert-retracted" role="alert">
                  <div>
                    <strong>Paper marked retracted in OpenAlex / Crossref</strong>
                    <p>Verify the publisher notice before filing duplicate reports.</p>
                  </div>
                </div>
              )}

              {auditReport.existingFindings.length > 0 && (
                <div className="notice">
                  <strong>Already on PubBug:</strong>{" "}
                  {auditReport.existingFindings.map((f) => (
                    <a
                      key={f.id}
                      href={f.canonicalPath || "/cases/" + encodeURIComponent(f.id)}
                      style={{ marginRight: 10 }}
                    >
                      {f.id} · {f.title}
                    </a>
                  ))}
                </div>
              )}

              {auditReport.coverage &&
                auditReport.coverage.scope !== "full_text" &&
                auditReport.coverage.scope !== "pasted_text" && (
                  <div className="notice">
                    <strong>
                      Partial scan coverage ({auditReport.coverage.scope.replace("_", " ")}):
                    </strong>{" "}
                    {auditReport.paper.fullTextFallbackReason ||
                      "Full article XML/tables were not available. Drop the PDF or paste tables below for full table coverage."}
                  </div>
                )}

              {(auditReport.contextGuardrails || []).length > 0 && (
                <div className="lens-hits">
                  <h3>
                    <ShieldAlert size={16} aria-hidden="true" /> Possible benign explanations found in the text
                  </h3>
                  {auditReport.contextGuardrails.map((g) => (
                    <div key={g.id} className="notice">
                      <strong>{g.label}</strong>
                      <p style={{ margin: "4px 0" }}>{g.advice}</p>
                      <small>"{g.snippet}"</small>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {mathHitsCount === 0 ? (
              <p>
                Open{" "}
                <a href="/tools/p-value-checker">dedicated calculators</a> for
                manual table entry.
              </p>
            ) : (
              <div className="lens-hits">
                {(auditReport.advancedChecks || []).map((a) => (
                  <article key={a.id} className="card compact-card">
                    <div className="meta">
                      <span
                        className={
                          a.severity === "CRITICAL"
                            ? "pill pill-retracted"
                            : "pill pill-challenge"
                        }
                      >
                        {a.label}
                      </span>
                      <span>
                        Reported: <strong>{a.reported}</strong> · Computed:{" "}
                        <strong>{a.computed}</strong>
                      </span>
                    </div>
                    <code>{a.excerpt}</code>
                    <p>{a.explanation}</p>
                    <small>{a.assumption}</small>
                  </article>
                ))}
                {auditReport.numberChecks.map((n) => (
                  <article key={`${n.excerpt}|${n.result}|${n.assumption}`} className="card compact-card">
                    <div className="meta">
                      <span className="pill pill-challenge">Arithmetic lead</span>
                      <span>Recomputed: {n.result}</span>
                    </div>
                    <code>{n.excerpt}</code>
                    <p>{n.assumption}</p>
                  </article>
                ))}
                {auditReport.statChecks.map((s) => (
                  <article key={s.id} className="card compact-card">
                    <div className="meta">
                      <span className="pill pill-challenge">P-value check (Statcheck)</span>
                      <span>{s.isDecisionError ? "Crosses the 0.05 threshold" : "No reversal at 0.05 established"}</span>
                    </div>
                    <code>{s.rawMatch}</code>
                    <p>{s.explanation}</p>
                  </article>
                ))}
                {auditReport.grimChecks.map((g) => (
                  <article key={g.id} className="card compact-card">
                    <div className="meta">
                      <span className="pill pill-challenge">Mean check (GRIM)</span>
                    </div>
                    <code>{g.rawMatch}</code>
                    <p>{g.explanation}</p>
                  </article>
                ))}
              </div>
            )}
          </>
        )}
      </section>

      <section className="card">
        <div className="page-head">
          <h2>
            <Table2 size={18} />
            Clinical Table &amp; Correlation Matrix Checker
          </h2>
          {tableResult && tableResult.findings.length > 0 && (
            <button
              type="button"
              className="run"
              onClick={() =>
                onPackageProof({
                  lens: "Math / Tables",
                  location: "Pasted clinical table / correlation matrix",
                  summary: `Local table check parsed ${tableResult.tablesParsed} table(s) and flagged ${tableResult.findings.length} mathematical contradiction(s).`,
                  observations: tableResult.findings.map(
                    (a) =>
                      `${a.label}: reported ${a.reported}, computed ${a.computed} (${a.excerpt})`,
                  ),
                  caveats: [
                    "Confirm arm denominators, unadjusted vs adjusted models, and missing-data handling in the original table footnotes.",
                  ],
                  contextChecks: [],
                  proof: tableResult.findings.find((a) => a.proof)?.proof,
                })
              }
            >
              <FileCheck2 size={15} />
              Package proof
            </button>
          )}
        </div>
        <p>
          Paste any tab-, pipe-, or space-aligned table from a paper to check
          Bayes Sens/Spec/PPV/NPV prevalence consistency, 95% CI vs p-value
          contradictions, 2×2 RCT event counts, exp(β) vs OR/HR, extreme
          meta-analysis SMDs, and correlation-matrix positive-semidefiniteness
          locally in your browser.
        </p>
        <textarea
          rows={5}
          value={tableText}
          onChange={(e) => { setTableText(e.target.value); setTableResult(null); }}
          placeholder="Paste a clinical table or correlation matrix (tab-, pipe-, or space-separated)…"
          aria-label="Clinical table or correlation matrix text"
          style={{ marginTop: 8 }}
        />
        <div className="actions" style={{ marginTop: 8 }}>
          <button
            type="button"
            disabled={!tableText.trim()}
            onClick={() => setTableResult(scanClinicalAndMatrixTables(tableText))}
          >
            Check pasted table
          </button>
          <button
            type="button"
            className="run"
            onClick={() => {
              setTableText(SAMPLE_CLINICAL_TABLE_TEXT);
              setTableResult(scanClinicalAndMatrixTables(SAMPLE_CLINICAL_TABLE_TEXT));
            }}
          >
            Load clinical &amp; matrix demo
          </button>
        </div>

        {tableResult && (
          <div className="lens-hits" style={{ marginTop: 14 }}>
            <small>
              Parsed {tableResult.tablesParsed} table(s) ·{" "}
              {tableResult.findings.length} finding(s)
            </small>
            {tableResult.findings.length === 0 ? (
              <p className="notice">
                {tableResult.tablesParsed === 0
                  ? "No structured multi-column table detected. Separate columns with tabs, pipes (|), or two+ spaces."
                  : "No diagnostic Bayes, CI-vs-p, 2×2, exp(β), extreme SMD, or correlation-matrix contradictions found in the parsed tables."}
              </p>
            ) : (
              tableResult.findings.map((a) => (
                <article key={a.id} className="card compact-card">
                  <div className="meta">
                    <span
                      className={
                        a.severity === "CRITICAL"
                          ? "pill pill-retracted"
                          : "pill pill-challenge"
                      }
                    >
                      {a.label}
                    </span>
                    <span>
                      Reported: <strong>{a.reported}</strong> · Computed:{" "}
                      <strong>{a.computed}</strong>
                    </span>
                  </div>
                  <code>{a.excerpt}</code>
                  <p>{a.explanation}</p>
                  <small>{a.assumption}</small>
                </article>
              ))
            )}
          </div>
        )}
      </section>

      <section className="card">
        <h2>
          <Code2 size={18} />
          Check code for data leakage
        </h2>
        <p>
          PubBug looks up public GitHub repositories on its server. Pasted code stays in this browser. Check Python scripts and Jupyter <code>.ipynb</code> notebooks
          for pre-split oversampling (<code>SMOTE</code>), pre-split scaling/PCA,
          pre-split supervised feature selection, training-set scoring, and
          test-set early stopping.
        </p>

        <div className="search" style={{ marginTop: 12 }}>
          <input
            type="url"
            value={repoUrl}
            onChange={(e) => setRepoUrl(e.target.value)}
            placeholder="https://github.com/owner/repo"
            aria-label="GitHub repository URL"
          />
          <button
            type="button"
            disabled={busy || !repoUrl.trim()}
            onClick={() => void runCodeAudit({ repoUrl })}
          >
            {busy ? "Scanning…" : "Scan repo"}
          </button>
        </div>

        <details style={{ marginTop: 12 }}>
          <summary>Or paste Python / .ipynb code directly</summary>
          <textarea
            rows={7}
            value={codeText}
            aria-label="Python or notebook code"
            onChange={(e) => { setCodeText(e.target.value); setCodeReport(null); }}
            placeholder="Paste Python training pipeline or Jupyter notebook JSON…"
            style={{ marginTop: 8 }}
          />
          <div className="actions" style={{ marginTop: 8 }}>
            <button
              type="button"
              disabled={busy || !codeText.trim()}
              onClick={() => void runCodeAudit({ code: codeText })}
            >
              Scan pasted code
            </button>
          </div>
        </details>

        <div className="actions" style={{ marginTop: 10 }}>
          <button
            type="button"
            className="run"
            disabled={busy}
            onClick={() => {
              setCodeText(SAMPLE_LEAKY_PYTHON);
              void runCodeAudit({ code: SAMPLE_LEAKY_PYTHON });
            }}
          >
            Try sample leaky ML script
          </button>
        </div>

        {error && <p role="alert">{error}</p>}

        {codeReport && (
          <div className="lens-hits" style={{ marginTop: 14 }}>
            <div className="page-head">
              <h3>
                {codeReport.source} · {codeReport.filesScanned} file(s) ·{" "}
                {codeReport.findings.length} leakage lead(s)
              </h3>
              {codeReport.findings.length > 0 && (
                <button
                  type="button"
                  className="run"
                  onClick={() =>
                    onPackageProof({
                      lens: "ML Code",
                      location: codeReport.source,
                      summary: `Static audit of ${codeReport.source} detected ${codeReport.findings.length} train/test data-leakage pattern(s).`,
                      observations: codeReport.findings.map(
                        (f) => `${f.file}:${f.line} - ${f.title}: ${f.snippet}`,
                      ),
                      caveats: [
                        "Verify whether an external unseen validation dataset was evaluated in a separate script not included in this repository.",
                      ],
                      contextChecks: [],
                      sourceName: codeReport.source,
                    })
                  }
                >
                  <FileCheck2 size={15} />
                  Package proof
                </button>
              )}
            </div>
            {codeReport.findings.map((f) => (
              <article key={f.id} className="card compact-card">
                <div className="meta">
                  <span
                    className={
                      f.severity === "CRITICAL"
                        ? "pill pill-retracted"
                        : "pill pill-challenge"
                    }
                  >
                    {f.severity}
                  </span>
                  <code>
                    {f.file}:{f.line}
                  </code>
                </div>
                <strong>{f.title}</strong>
                <code>{f.snippet}</code>
                <p>{f.explanation}</p>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
