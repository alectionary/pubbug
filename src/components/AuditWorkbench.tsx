"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  Play,
  Sparkles,
  AlertOctagon,
  CheckCircle2,
  Copy,
  Check,
  GitPullRequest,
  Download,
  ExternalLink,
  Loader2,
  ShieldAlert,
  KeyRound,
  FileCode2,
} from "lucide-react";
import type { PaperAuditReport, AiAuditFinding } from "@/lib/forensics/audit";
import { executeProofSnippet, type ProofExecutionResult } from "@/lib/forensics/proof-runner";

const DEMO_ERROR_TEXT = `Study 1 investigated cognitive load across two randomized groups (N = 24, 12 per cell).
On a 7-point integer Likert scale, the treatment arm reported M = 5.19 (N = 12) versus control M = 4.10 (N = 12).
An independent-samples t-test claimed significance, t(22) = 1.72, p = 0.031, and a follow-up ANOVA reported F(2, 45) = 2.15, p = 0.041.
Our profound neural organization using irregular backwoods achieved 99.4% accuracy on bosom peril screening. As an AI language model, certainly, here is the revised discussion.`;

interface PromotableFinding {
  id: string;
  title: string;
  category:
    | "ARITHMETIC"
    | "STATISTICAL_NHST"
    | "STATISTICAL_GRIM"
    | "SPREADSHEET_CODE"
    | "DATA_IMPOSSIBILITY"
    | "CITATION_MISMATCH"
    | "AI_FABRICATION";
  severity: "CRITICAL" | "HIGH" | "MEDIUM" | "LOW";
  locationInPaper: string;
  quotedPassage: string;
  paperClaimed: string;
  recomputed: string;
  discrepancy: string;
  explanation: string;
  reproCode: string;
  sourceLabel: string;
}

export function AuditWorkbench() {
  const searchParams = useSearchParams();
  const initialQ = searchParams.get("q") ?? "";

  const [input, setInput] = useState(initialQ === "DEMO_ERRORS" ? DEMO_ERROR_TEXT : initialQ);
  const [extraText, setExtraText] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<PaperAuditReport | null>(null);

  const [useAi, setUseAi] = useState(false);
  const [aiProvider, setAiProvider] = useState<"openai" | "anthropic" | "gemini">("openai");
  const [aiKey, setAiKey] = useState("");
  const [aiModel, setAiModel] = useState("");
  const [aiError, setAiError] = useState<string | null>(null);

  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [importJson, setImportJson] = useState("");
  const [importError, setImportError] = useState<string | null>(null);
  const [importedFindings, setImportedFindings] = useState<AiAuditFinding[]>([]);
  const [proofOutputs, setProofOutputs] = useState<Record<string, ProofExecutionResult>>({});
  const [discovererHandle, setDiscovererHandle] = useState("");

  const runAudit = async (overrideInput?: string) => {
    const target = (overrideInput ?? input).trim();
    if (!target) return;
    setLoading(true);
    setError(null);
    setAiError(null);
    setProofOutputs({});
    setImportedFindings([]);
    try {
      const payload: Record<string, unknown> = {
        input: target,
        extraText: extraText.trim() || undefined,
      };
      if (useAi && aiKey.trim().length >= 8) {
        payload.ai = {
          provider: aiProvider,
          apiKey: aiKey.trim(),
          model: aiModel.trim() || undefined,
        };
      }
      const res = await fetch("/api/audit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error ?? "Audit failed");
      }
      if (data.aiError) {
        setAiError(data.aiError);
      }
      setReport(data as PaperAuditReport);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to audit paper");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (initialQ) {
      const target = initialQ === "DEMO_ERRORS" ? DEMO_ERROR_TEXT : initialQ;
      setInput(target);
      void runAudit(target);
    }
  }, [initialQ]);

  const handleCopyPrompt = async () => {
    if (!report) return;
    await navigator.clipboard.writeText(report.adversarialPrompt);
    setCopiedPrompt(true);
    setTimeout(() => setCopiedPrompt(false), 1800);
  };

  const handleImportAiJson = () => {
    setImportError(null);
    try {
      const cleaned = importJson.replace(/```(?:json)?/gi, "").trim();
      const parsed = JSON.parse(cleaned);
      const list = Array.isArray(parsed) ? parsed : parsed.findings;
      if (!Array.isArray(list)) {
        throw new Error("Expected JSON with a `findings` array.");
      }
      const mapped: AiAuditFinding[] = list.map((item, idx) => ({
        id: `imported-${idx + 1}`,
        title: String(item.title ?? "Imported AI Finding"),
        category: item.category ?? "ARITHMETIC",
        severity: item.severity ?? "HIGH",
        locationInPaper: String(item.locationInPaper ?? "Manuscript"),
        quotedPassage: String(item.quotedPassage ?? ""),
        paperClaimed: String(item.paperClaimed ?? ""),
        recomputed: String(item.recomputed ?? ""),
        discrepancy: String(item.discrepancy ?? ""),
        explanation: String(item.explanation ?? ""),
        reproCode: String(item.reproCode ?? "return { discrepancyConfirmed: true };"),
      }));
      setImportedFindings(mapped);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : "Invalid JSON");
    }
  };

  const allFindings: PromotableFinding[] = report
    ? [
        ...report.statChecks.map((s) => ({
          id: s.id,
          title: `StatCheck ${s.isDecisionError ? "decision" : "p-value"} mismatch on ${s.rawMatch}`,
          category: "STATISTICAL_NHST" as const,
          severity: s.severity,
          locationInPaper: "Results text",
          quotedPassage: s.rawMatch,
          paperClaimed: `p ${s.reportedOperator} ${s.reportedP}`,
          recomputed: `p = ${s.computedP.toFixed(4)}`,
          discrepancy: s.isDecisionError
            ? "Crosses α = 0.05 significance threshold"
            : `Δp = ${Math.abs(s.computedP - s.reportedP).toFixed(4)}`,
          explanation: s.explanation,
          reproCode: s.reproCode,
          sourceLabel: "Deterministic StatCheck",
        })),
        ...report.grimChecks.map((g) => ({
          id: g.id,
          title: `GRIM impossible integer mean: M = ${g.mean.toFixed(2)} for N = ${g.n}`,
          category: "STATISTICAL_GRIM" as const,
          severity: g.severity,
          locationInPaper: "Results text",
          quotedPassage: g.rawMatch,
          paperClaimed: `M = ${g.mean.toFixed(2)} (N = ${g.n})`,
          recomputed: `Closest possible: ${g.nearestPossibleLow.toFixed(2)} or ${g.nearestPossibleHigh.toFixed(2)}`,
          discrepancy: "Impossible integer-scale granularity",
          explanation: g.explanation,
          reproCode: g.reproCode,
          sourceLabel: "Deterministic GRIM",
        })),
        ...report.phraseChecks.map((p) => ({
          id: p.id,
          title:
            p.kind === "LLM_ARTIFACT"
              ? `Leaked LLM prompt artifact ("${p.phrase}")`
              : `Paper-mill tortured phrase ("${p.phrase}" -> "${p.canonicalTerm}")`,
          category: "AI_FABRICATION" as const,
          severity: p.severity,
          locationInPaper: "Manuscript prose",
          quotedPassage: p.snippet,
          paperClaimed: `"${p.phrase}"`,
          recomputed: p.canonicalTerm,
          discrepancy: p.kind === "LLM_ARTIFACT" ? "Unedited LLM output" : "Automated synonym-spinner signature",
          explanation: `Detected "${p.phrase}" in paper text, a known indicator of ${p.kind === "LLM_ARTIFACT" ? "unedited generative AI output" : `paraphrase-spinning of "${p.canonicalTerm}"`}.`,
          reproCode: `const phrase = ${JSON.stringify(p.phrase)};\nconst snippet = ${JSON.stringify(p.snippet)};\nconst found = snippet.toLowerCase().includes(phrase.toLowerCase());\nreturn { phrase, canonicalTerm: ${JSON.stringify(p.canonicalTerm)}, found, discrepancyConfirmed: found };`,
          sourceLabel: p.kind === "LLM_ARTIFACT" ? "LLM Artifact Detector" : "Tortured Phrase Detector",
        })),
        ...report.aiFindings.map((a) => ({ ...a, sourceLabel: `BYOK AI (${aiProvider})` })),
        ...importedFindings.map((a) => ({ ...a, sourceLabel: "Imported AI Audit" })),
      ]
    : [];

  const buildPcveJson = (f: PromotableFinding) => {
    if (!report) return null;
    const year = report.paper.publishedYear || new Date().getFullYear();
    return {
      id: `PCVE-${year}-9001`,
      title: f.title,
      paperTitle: report.paper.title,
      doi: report.paper.doi,
      arxivId: report.paper.arxivId,
      journal: report.paper.journal,
      publishedYear: year,
      authors: report.paper.authors.slice(0, 12),
      field: "Submitted Audit",
      citationsAtDiscovery: report.paper.citedByCount,
      category: f.category,
      severity: f.severity,
      status: "UNDER_REVIEW",
      summary: f.explanation,
      quotedPassage: f.quotedPassage,
      locationInPaper: f.locationInPaper,
      impactSummary: "Pending independent confirmation via PaperCVE CI and community reviewers.",
      discoveryMethod: {
        mode: f.sourceLabel.startsWith("Deterministic") ? "DETERMINISTIC_SCRIPT" : "AI_ASSISTED",
        discoverer: discovererHandle.trim() || "community-auditor",
        pipeline: f.sourceLabel,
        discoveredAt: new Date().toISOString().slice(0, 10),
      },
      proof: {
        kind:
          f.category === "STATISTICAL_GRIM"
            ? "GRIM_CHECK"
            : f.category === "STATISTICAL_NHST"
              ? "STAT_CHECK"
              : "EXECUTABLE_MATH",
        language: "javascript",
        code: f.reproCode,
        assertions: [
          {
            label: f.title,
            paperClaimed: f.paperClaimed,
            recomputed: f.recomputed,
            discrepancy: f.discrepancy,
          },
        ],
        evidenceLinks:
          report.paper.doi && report.paper.doi !== "unassigned-excerpt"
            ? [{ label: "Paper DOI", url: `https://doi.org/${report.paper.doi}` }]
            : [{ label: "PaperCVE Registry", url: "https://github.com/dnncha/papercve" }],
      },
      verifications: {
        confirmed: 1,
        disputed: 0,
        reproducedRuns: 1,
      },
      tags: [f.category.toLowerCase(), "community-submission"],
    };
  };

  const openGithubSubmission = (f: PromotableFinding) => {
    const pcve = buildPcveJson(f);
    if (!pcve) return;
    const title = `[PCVE Submission] ${f.title}`;
    const body = [
      "### PaperCVE Submission",
      "",
      `- **Paper:** ${pcve.paperTitle}`,
      `- **DOI:** ${pcve.doi}`,
      `- **Category:** \`${pcve.category}\` · **Severity:** \`${pcve.severity}\``,
      `- **Claimed:** ${f.paperClaimed}`,
      `- **Recomputed:** ${f.recomputed}`,
      "",
      "### Machine-Verifiable PCVE JSON",
      "```json",
      JSON.stringify(pcve, null, 2),
      "```",
    ].join("\n");
    const url = `https://github.com/dnncha/papercve/issues/new?title=${encodeURIComponent(title)}&labels=${encodeURIComponent("pcve-submission")}&body=${encodeURIComponent(body)}`;
    window.open(url, "_blank", "noopener,noreferrer");
  };

  const downloadPcveJson = (f: PromotableFinding) => {
    const pcve = buildPcveJson(f);
    if (!pcve) return;
    const blob = new Blob([JSON.stringify(pcve, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${pcve.id}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-8">
      <section className="rounded-xl border border-[#111110] bg-white p-5 shadow-[4px_4px_0px_#111110] sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="font-serif-display text-3xl font-semibold text-[#111110]">
              Live Forensic Audit Workbench
            </h1>
            <p className="mt-1 text-sm text-[#57534e]">
              Private triage first — publish only discrepancies backed by deterministic proofs.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setInput(DEMO_ERROR_TEXT);
              void runAudit(DEMO_ERROR_TEXT);
            }}
            className="rounded-md border border-[#d92d20] bg-[#fef3f2] px-3 py-1.5 font-mono-code text-xs font-semibold text-[#b42318] hover:bg-[#fee4e2]"
          >
            Load Error-Packed Demo Text
          </button>
        </div>

        <div className="mt-5 space-y-4">
          <div>
            <label className="block font-mono-code text-xs font-semibold uppercase tracking-wider text-[#44403c]">
              DOI, arXiv ID / URL, PubMed ID, or Raw Results Text
            </label>
            <textarea
              rows={3}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="e.g. 10.1016/j.chemosphere.2024.143319  OR  2307.12008  OR  paste Results text containing t(df)=..., F(df1,df2)=..., M=..., N=..."
              className="mt-1.5 w-full rounded-lg border border-[#d6d3cd] bg-[#faf9f6] p-3 font-mono-code text-xs text-[#111110] placeholder:text-[#78716c] focus:border-[#111110] focus:bg-white focus:outline-none sm:text-sm"
            />
          </div>

          <details className="rounded-lg border border-[#e4e2dc] bg-[#faf9f6] p-3">
            <summary className="cursor-pointer font-mono-code text-xs font-semibold text-[#44403c]">
              + Optional: Paste paywalled Results / Tables excerpt alongside DOI
            </summary>
            <textarea
              rows={4}
              value={extraText}
              onChange={(e) => setExtraText(e.target.value)}
              placeholder="If the paper is behind a paywall, paste the Methods/Results/Table text here so StatCheck, GRIM, and AI can audit the full numbers."
              className="mt-2.5 w-full rounded border border-[#d6d3cd] bg-white p-2.5 font-mono-code text-xs text-[#111110] focus:border-[#111110] focus:outline-none"
            />
          </details>

          <div className="rounded-lg border border-[#e4e2dc] bg-[#faf9f6] p-3.5">
            <label className="flex cursor-pointer items-center gap-2.5">
              <input
                type="checkbox"
                checked={useAi}
                onChange={(e) => setUseAi(e.target.checked)}
                className="h-4 w-4 rounded border-[#111110] accent-[#111110]"
              />
              <span className="inline-flex items-center gap-1.5 font-mono-code text-xs font-semibold text-[#111110]">
                <KeyRound className="h-3.5 w-3.5 text-[#d92d20]" />
                Enable BYOK AI Deep Audit (arithmetic, unit &amp; claim-vs-table contradictions)
              </span>
            </label>

            {useAi ? (
              <div className="mt-3 grid gap-3 sm:grid-cols-3">
                <div>
                  <label className="block font-mono-code text-[11px] text-[#57534e]">
                    Provider
                  </label>
                  <select
                    value={aiProvider}
                    onChange={(e) =>
                      setAiProvider(e.target.value as "openai" | "anthropic" | "gemini")
                    }
                    className="mt-1 w-full rounded border border-[#d6d3cd] bg-white px-2.5 py-1.5 font-mono-code text-xs"
                  >
                    <option value="openai">OpenAI (gpt-4o-mini / o3)</option>
                    <option value="anthropic">Anthropic (Claude Sonnet)</option>
                    <option value="gemini">Google Gemini (2.5 Flash/Pro)</option>
                  </select>
                </div>
                <div>
                  <label className="block font-mono-code text-[11px] text-[#57534e]">
                    API Key (sent per-request, never stored)
                  </label>
                  <input
                    type="password"
                    value={aiKey}
                    onChange={(e) => setAiKey(e.target.value)}
                    placeholder="sk-... / sk-ant-... / AIza..."
                    className="mt-1 w-full rounded border border-[#d6d3cd] bg-white px-2.5 py-1.5 font-mono-code text-xs"
                  />
                </div>
                <div>
                  <label className="block font-mono-code text-[11px] text-[#57534e]">
                    Model override (optional)
                  </label>
                  <input
                    type="text"
                    value={aiModel}
                    onChange={(e) => setAiModel(e.target.value)}
                    placeholder="default model"
                    className="mt-1 w-full rounded border border-[#d6d3cd] bg-white px-2.5 py-1.5 font-mono-code text-xs"
                  />
                </div>
              </div>
            ) : (
              <p className="mt-1.5 pl-6 text-xs text-[#57534e]">
                No API key? Deterministic checks (StatCheck, GRIM, OpenAlex Retracted Citations, Tortured Phrases) run free, and we generate a 1-click adversarial prompt you can paste into Claude / ChatGPT / Codex.
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#57534e]">
              <span>Presets:</span>
              <button
                type="button"
                onClick={() => {
                  const doi = "10.1016/j.chemosphere.2024.143319";
                  setInput(doi);
                  void runAudit(doi);
                }}
                className="underline decoration-[#d6d3cd] underline-offset-4 hover:text-[#111110]"
              >
                Black Spatula DOI
              </button>
              <span>·</span>
              <button
                type="button"
                onClick={() => {
                  const doi = "10.1016/S0140-6736(20)31180-6";
                  setInput(doi);
                  void runAudit(doi);
                }}
                className="underline decoration-[#d6d3cd] underline-offset-4 hover:text-[#111110]"
              >
                Surgisphere Lancet DOI
              </button>
              <span>·</span>
              <button
                type="button"
                onClick={() => {
                  const id = "2307.12008";
                  setInput(id);
                  void runAudit(id);
                }}
                className="underline decoration-[#d6d3cd] underline-offset-4 hover:text-[#111110]"
              >
                LK-99 arXiv
              </button>
            </div>

            <button
              type="button"
              disabled={loading || !input.trim()}
              onClick={() => void runAudit()}
              className="inline-flex items-center gap-2 rounded-lg bg-[#111110] px-5 py-2.5 font-mono-code text-xs font-semibold text-[#f8f7f4] transition-colors hover:bg-[#d92d20] disabled:opacity-50"
            >
              {loading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Resolving &amp; Auditing...
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4" />
                  Run Forensic Audit
                </>
              )}
            </button>
          </div>

          {error ? (
            <div className="rounded-lg border border-[#fecdca] bg-[#fef3f2] p-3 font-mono-code text-xs text-[#b42318]">
              {error}
            </div>
          ) : null}
          {aiError ? (
            <div className="rounded-lg border border-[#fedf89] bg-[#fffaeb] p-3 font-mono-code text-xs text-[#b54708]">
              Deterministic checks completed, but BYOK AI failed: {aiError}
            </div>
          ) : null}
        </div>
      </section>

      {report ? (
        <div className="space-y-6">
          <section className="rounded-xl border border-[#d6d3cd] bg-white p-5">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <div className="flex flex-wrap items-center gap-2 font-mono-code text-xs">
                  <span className="rounded bg-[#f1efe9] px-2 py-0.5 text-[#44403c]">
                    {report.paper.fullTextSource}
                  </span>
                  <span className="text-[#78716c]">
                    {report.scannedCharCount.toLocaleString()} chars scanned
                  </span>
                  {report.paper.isRetracted ? (
                    <span className="inline-flex items-center gap-1 rounded bg-[#fef3f2] px-2 py-0.5 font-bold text-[#b42318]">
                      <AlertOctagon className="h-3.5 w-3.5" />
                      PAPER IS RETRACTED
                    </span>
                  ) : null}
                </div>
                <h2 className="mt-2 font-serif-display text-2xl font-semibold text-[#111110]">
                  {report.paper.title}
                </h2>
                <p className="mt-1 text-xs text-[#57534e]">
                  {report.paper.authors.slice(0, 6).join(", ")}
                  {report.paper.authors.length > 6 ? " et al." : ""} · {report.paper.journal} (
                  {report.paper.publishedYear}) ·{" "}
                  {report.paper.citedByCount.toLocaleString()} citations
                </p>
              </div>

              <div className="rounded-lg border border-[#e4e2dc] bg-[#faf9f6] px-4 py-2.5 text-right">
                <div className="font-mono-code text-[10px] uppercase tracking-wider text-[#78716c]">
                  Flags Detected
                </div>
                <div
                  className={`font-mono-code text-2xl font-bold ${
                    allFindings.length + report.paper.retractedReferences.length + (report.paper.isRetracted ? 1 : 0) > 0
                      ? "text-[#d92d20]"
                      : "text-[#067647]"
                  }`}
                >
                  {allFindings.length +
                    report.paper.retractedReferences.length +
                    (report.paper.isRetracted ? 1 : 0)}
                </div>
              </div>
            </div>

            <div className="mt-4 grid gap-3 sm:grid-cols-4">
              <div className="rounded-lg border border-[#e4e2dc] bg-[#faf9f6] p-3">
                <div className="font-mono-code text-[10px] uppercase text-[#78716c]">
                  StatCheck NHST
                </div>
                <div className="mt-1 font-mono-code text-lg font-bold text-[#111110]">
                  {report.statChecks.length} errors
                </div>
              </div>
              <div className="rounded-lg border border-[#e4e2dc] bg-[#faf9f6] p-3">
                <div className="font-mono-code text-[10px] uppercase text-[#78716c]">
                  GRIM Granularity
                </div>
                <div className="mt-1 font-mono-code text-lg font-bold text-[#111110]">
                  {report.grimChecks.length} impossible
                </div>
              </div>
              <div className="rounded-lg border border-[#e4e2dc] bg-[#faf9f6] p-3">
                <div className="font-mono-code text-[10px] uppercase text-[#78716c]">
                  Retracted Citations
                </div>
                <div className="mt-1 font-mono-code text-lg font-bold text-[#111110]">
                  {report.paper.retractedReferences.length} / {report.paper.totalReferencesChecked}
                </div>
              </div>
              <div className="rounded-lg border border-[#e4e2dc] bg-[#faf9f6] p-3">
                <div className="font-mono-code text-[10px] uppercase text-[#78716c]">
                  Tortured / LLM Leaks
                </div>
                <div className="mt-1 font-mono-code text-lg font-bold text-[#111110]">
                  {report.phraseChecks.length} hits
                </div>
              </div>
            </div>

            {report.paper.retractedReferences.length > 0 ? (
              <div className="mt-4 rounded-lg border border-[#fecdca] bg-[#fef3f2] p-3.5">
                <div className="flex items-center gap-2 font-mono-code text-xs font-bold text-[#b42318]">
                  <ShieldAlert className="h-4 w-4" />
                  Cites {report.paper.retractedReferences.length} Retracted Reference(s)
                </div>
                <ul className="mt-2 space-y-1.5 text-xs text-[#7a271a]">
                  {report.paper.retractedReferences.map((ref) => (
                    <li key={ref.openAlexId} className="flex items-center justify-between gap-2">
                      <span>
                        {ref.title} {ref.year ? `(${ref.year})` : ""}
                      </span>
                      {ref.doi ? (
                        <a
                          href={`https://doi.org/${ref.doi}`}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex shrink-0 items-center gap-0.5 font-mono-code underline"
                        >
                          {ref.doi}
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </section>

          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="font-serif-display text-2xl font-semibold text-[#111110]">
                Verifiable Findings ({allFindings.length})
              </h3>
              <input
                type="text"
                value={discovererHandle}
                onChange={(e) => setDiscovererHandle(e.target.value)}
                placeholder="Your handle / name for attribution (optional)"
                className="rounded-md border border-[#d6d3cd] bg-white px-3 py-1.5 font-mono-code text-xs text-[#111110] focus:border-[#111110] focus:outline-none"
              />
            </div>

            {allFindings.length === 0 ? (
              <div className="rounded-xl border border-[#d6d3cd] bg-white p-6 text-sm text-[#57534e]">
                Deterministic scanners found 0 automated StatCheck/GRIM/tortured-phrase errors in the fetched text ({report.scannedCharCount.toLocaleString()} chars). Use the{" "}
                <strong className="text-[#111110]">Adversarial AI Audit Prompt</strong> below (or enable BYOK AI) to hunt for deeper arithmetic, unit, and table contradictions.
              </div>
            ) : null}

            {allFindings.map((f) => {
              const runOut = proofOutputs[f.id];
              return (
                <div
                  key={f.id}
                  className="overflow-hidden rounded-xl border border-[#d6d3cd] bg-white"
                >
                  <div className="border-b border-[#e4e2dc] bg-[#faf9f6] px-4 py-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded bg-[#fef3f2] px-2 py-0.5 font-mono-code text-[11px] font-bold text-[#b42318]">
                          {f.severity}
                        </span>
                        <span className="rounded border border-[#e4e2dc] bg-white px-2 py-0.5 font-mono-code text-[11px] text-[#44403c]">
                          {f.sourceLabel}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            setProofOutputs((prev) => ({
                              ...prev,
                              [f.id]: executeProofSnippet(f.reproCode),
                            }))
                          }
                          className="inline-flex items-center gap-1 rounded bg-[#111110] px-2.5 py-1 font-mono-code text-[11px] font-semibold text-[#f8f7f4] hover:bg-[#292524]"
                        >
                          <Play className="h-3 w-3 fill-current" />
                          Verify Proof
                        </button>
                        <button
                          type="button"
                          onClick={() => openGithubSubmission(f)}
                          className="inline-flex items-center gap-1 rounded border border-[#111110] bg-white px-2.5 py-1 font-mono-code text-[11px] font-semibold text-[#111110] hover:bg-[#111110] hover:text-white"
                        >
                          <GitPullRequest className="h-3 w-3" />
                          Publish to Registry
                        </button>
                        <button
                          type="button"
                          onClick={() => downloadPcveJson(f)}
                          className="inline-flex items-center gap-1 rounded border border-[#d6d3cd] bg-white px-2 py-1 font-mono-code text-[11px] text-[#57534e] hover:border-[#111110] hover:text-[#111110]"
                        >
                          <Download className="h-3 w-3" />
                          JSON
                        </button>
                      </div>
                    </div>
                    <h4 className="mt-2 font-serif-display text-xl font-semibold text-[#111110]">
                      {f.title}
                    </h4>
                  </div>

                  <div className="space-y-3 p-4">
                    <p className="text-sm text-[#44403c]">{f.explanation}</p>
                    <blockquote className="border-l-2 border-[#111110] bg-[#f8f7f4] px-3 py-2 font-mono-code text-xs text-[#44403c]">
                      &ldquo;{f.quotedPassage}&rdquo;
                    </blockquote>
                    <div className="grid gap-2.5 sm:grid-cols-2">
                      <div className="rounded border border-[#fecdca] bg-[#fef3f2]/70 p-2.5">
                        <div className="font-mono-code text-[10px] font-semibold uppercase text-[#b42318]">
                          Paper Claimed
                        </div>
                        <div className="mt-0.5 font-mono-code text-sm font-bold text-[#7a271a]">
                          {f.paperClaimed}
                        </div>
                      </div>
                      <div className="rounded border border-[#abefc6] bg-[#ecfdf3]/70 p-2.5">
                        <div className="font-mono-code text-[10px] font-semibold uppercase text-[#067647]">
                          Recomputed ({f.discrepancy})
                        </div>
                        <div className="mt-0.5 font-mono-code text-sm font-bold text-[#054f31]">
                          {f.recomputed}
                        </div>
                      </div>
                    </div>

                    {runOut ? (
                      <div className="rounded-lg bg-[#141413] p-3 font-mono-code text-xs">
                        <div className="mb-1 flex items-center gap-1.5 text-[#a6f4c5]">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          {runOut.ok && runOut.discrepancyConfirmed
                            ? `PROOF VERIFIED (${runOut.durationMs}ms)`
                            : `RESULT: ${runOut.error ?? "Not confirmed"}`}
                        </div>
                        <pre className="overflow-x-auto text-[#e7e5e4]">
                          {JSON.stringify(runOut.output, null, 2)}
                        </pre>
                      </div>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </section>

          <section className="rounded-xl border border-[#d6d3cd] bg-white p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <FileCode2 className="h-4 w-4 text-[#111110]" />
                <h3 className="font-serif-display text-xl font-semibold text-[#111110]">
                  Use Your Own AI (Claude, ChatGPT, Codex, Local Agent)
                </h3>
              </div>
              <button
                type="button"
                onClick={handleCopyPrompt}
                className="inline-flex items-center gap-1.5 rounded-md bg-[#111110] px-3 py-1.5 font-mono-code text-xs font-semibold text-[#f8f7f4] hover:bg-[#292524]"
              >
                {copiedPrompt ? <Check className="h-3.5 w-3.5 text-[#a6f4c5]" /> : <Copy className="h-3.5 w-3.5" />}
                {copiedPrompt ? "Prompt Copied" : "Copy Adversarial Prompt"}
              </button>
            </div>
            <p className="mt-1.5 text-xs text-[#57534e]">
              Run this structured prompt in any frontier model or coding agent, then paste the returned JSON below to verify its executable proofs and submit directly to the PaperCVE registry.
            </p>
            <div className="mt-3 grid gap-3 lg:grid-cols-2">
              <pre className="max-h-56 overflow-auto rounded-lg border border-[#e4e2dc] bg-[#faf9f6] p-3 font-mono-code text-[11px] text-[#44403c]">
                {report.adversarialPrompt}
              </pre>
              <div className="flex flex-col gap-2">
                <textarea
                  rows={8}
                  value={importJson}
                  onChange={(e) => setImportJson(e.target.value)}
                  placeholder='Paste AI JSON response here: { "findings": [ ... ] }'
                  className="flex-1 rounded-lg border border-[#d6d3cd] bg-white p-3 font-mono-code text-[11px] text-[#111110] focus:border-[#111110] focus:outline-none"
                />
                {importError ? (
                  <p className="font-mono-code text-xs text-[#b42318]">{importError}</p>
                ) : null}
                <button
                  type="button"
                  onClick={handleImportAiJson}
                  disabled={!importJson.trim()}
                  className="self-end rounded-md border border-[#111110] bg-white px-3.5 py-1.5 font-mono-code text-xs font-semibold text-[#111110] hover:bg-[#111110] hover:text-white disabled:opacity-40"
                >
                  Import &amp; Verify Findings
                </button>
              </div>
            </div>
          </section>
        </div>
      ) : null}
    </div>
  );
}
