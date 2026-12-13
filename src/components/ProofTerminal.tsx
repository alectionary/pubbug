"use client";

import { useState } from "react";
import { Play, CheckCircle2, AlertTriangle, Copy, Check, Share2, Code2 } from "lucide-react";
import { executeProofSnippet, type ProofExecutionResult } from "@/lib/forensics/proof-runner";
import type { PaperCVE } from "@/lib/schema";

export function ProofTerminal({
  entry,
  compact = false,
}: {
  entry: PaperCVE;
  compact?: boolean;
}) {
  const [result, setResult] = useState<ProofExecutionResult | null>(null);
  const [showCode, setShowCode] = useState(!compact);
  const [copied, setCopied] = useState(false);
  const [vote, setVote] = useState<"confirm" | "dispute" | null>(null);

  const handleRun = () => {
    const out = executeProofSnippet(entry.proof.code);
    setResult(out);
  };

  const handleCopyShare = async () => {
    const primary = entry.proof.assertions[0];
    const origin = typeof window !== "undefined" ? window.location.origin : "https://papercve.org";
    const lines = [
      `${entry.id} [${entry.severity}] — ${entry.title}`,
      `Paper: "${entry.paperTitle}" (${entry.journal}, ${entry.publishedYear})`,
      `DOI: https://doi.org/${entry.doi}`,
      primary
        ? `Claimed: ${primary.paperClaimed} → Recomputed: ${primary.recomputed} (${primary.discrepancy})`
        : "",
      `Verify proof live: ${origin}/pcve/${entry.id}`,
    ]
      .filter(Boolean)
      .join("\n");
    await navigator.clipboard.writeText(lines);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const confirmCount = entry.verifications.confirmed + (vote === "confirm" ? 1 : 0);
  const disputeCount = entry.verifications.disputed + (vote === "dispute" ? 1 : 0);

  return (
    <div className="overflow-hidden rounded-lg border border-[#d6d3cd] bg-white">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e4e2dc] bg-[#f5f4f0] px-3.5 py-2.5">
        <div className="flex items-center gap-2">
          <span className="font-mono-code text-[11px] font-semibold uppercase tracking-wider text-[#44403c]">
            Deterministic Proof · {entry.proof.kind.replace(/_/g, " ")}
          </span>
          {result ? (
            result.ok && result.discrepancyConfirmed ? (
              <span className="inline-flex items-center gap-1 rounded bg-[#ecfdf3] px-2 py-0.5 font-mono-code text-[11px] font-semibold text-[#067647]">
                <CheckCircle2 className="h-3 w-3" />
                DISCREPANCY REPRODUCED ({result.durationMs}ms)
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded bg-[#fef3f2] px-2 py-0.5 font-mono-code text-[11px] font-semibold text-[#b42318]">
                <AlertTriangle className="h-3 w-3" />
                {result.error ?? "Not confirmed"}
              </span>
            )
          ) : null}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowCode((v) => !v)}
            className="inline-flex items-center gap-1 rounded border border-[#d6d3cd] bg-white px-2 py-1 font-mono-code text-[11px] font-medium text-[#44403c] hover:border-[#111110] hover:text-[#111110]"
          >
            <Code2 className="h-3 w-3" />
            {showCode ? "Hide Code" : "View Code"}
          </button>
          <button
            type="button"
            onClick={handleRun}
            className="inline-flex items-center gap-1.5 rounded bg-[#111110] px-3 py-1 font-mono-code text-[11px] font-semibold text-[#f8f7f4] transition-colors hover:bg-[#292524]"
          >
            <Play className="h-3 w-3 fill-current" />
            Run Proof
          </button>
        </div>
      </div>

      <div className="divide-y divide-[#eceae3]">
        {entry.proof.assertions.map((a, idx) => (
          <div key={idx} className="grid gap-2 p-3.5 sm:grid-cols-2">
            <div className="rounded border border-[#fecdca] bg-[#fef3f2]/70 p-2.5">
              <div className="font-mono-code text-[10px] font-semibold uppercase tracking-wider text-[#b42318]">
                Paper Claimed · {a.label}
              </div>
              <div className="mt-1 font-mono-code text-sm font-bold text-[#7a271a]">
                {a.paperClaimed}
              </div>
            </div>
            <div className="rounded border border-[#abefc6] bg-[#ecfdf3]/70 p-2.5">
              <div className="font-mono-code text-[10px] font-semibold uppercase tracking-wider text-[#067647]">
                Recomputed Proof · {a.discrepancy}
              </div>
              <div className="mt-1 font-mono-code text-sm font-bold text-[#054f31]">
                {a.recomputed}
              </div>
            </div>
          </div>
        ))}
      </div>

      {showCode ? (
        <div className="border-t border-[#e4e2dc] bg-[#141413] p-3.5 text-[#f5f5f4]">
          <pre className="overflow-x-auto font-mono-code text-xs leading-relaxed text-[#e7e5e4]">
            <code>{entry.proof.code}</code>
          </pre>
        </div>
      ) : null}

      {result ? (
        <div className="border-t border-[#292524] bg-[#1c1b1a] px-3.5 py-3 font-mono-code text-xs text-[#a6f4c5]">
          <div className="mb-1 text-[10px] uppercase tracking-wider text-[#a8a29e]">
            Sandbox Output ({result.durationMs}ms)
          </div>
          <pre className="overflow-x-auto whitespace-pre-wrap">
            {result.ok ? JSON.stringify(result.output, null, 2) : result.error}
          </pre>
        </div>
      ) : null}

      {!compact ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#e4e2dc] bg-[#faf9f6] px-3.5 py-2.5 text-xs">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setVote(vote === "confirm" ? null : "confirm")}
              className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1 font-mono-code text-[11px] font-medium transition-colors ${
                vote === "confirm"
                  ? "border-[#067647] bg-[#ecfdf3] text-[#067647]"
                  : "border-[#d6d3cd] bg-white text-[#44403c] hover:border-[#067647]"
              }`}
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              Confirm Proof ({confirmCount})
            </button>
            <button
              type="button"
              onClick={() => setVote(vote === "dispute" ? null : "dispute")}
              className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1 font-mono-code text-[11px] font-medium transition-colors ${
                vote === "dispute"
                  ? "border-[#d92d20] bg-[#fef3f2] text-[#b42318]"
                  : "border-[#d6d3cd] bg-white text-[#44403c] hover:border-[#d92d20]"
              }`}
            >
              <AlertTriangle className="h-3.5 w-3.5" />
              Dispute ({disputeCount})
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCopyShare}
              className="inline-flex items-center gap-1.5 rounded border border-[#d6d3cd] bg-white px-2.5 py-1 font-mono-code text-[11px] font-medium text-[#111110] hover:border-[#111110]"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-[#067647]" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? "Copied Card" : "Copy X / HN Summary"}
            </button>
            <a
              href={`https://twitter.com/intent/tweet?text=${encodeURIComponent(
                `${entry.id} [${entry.severity}]: ${entry.title}\n\nVerify the reproducible proof live on PaperCVE:`
              )}&url=${encodeURIComponent(
                (typeof window !== "undefined" ? window.location.origin : "https://papercve.org") +
                  `/pcve/${entry.id}`
              )}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded bg-[#111110] px-2.5 py-1 font-mono-code text-[11px] font-medium text-[#f8f7f4] hover:bg-[#292524]"
            >
              <Share2 className="h-3.5 w-3.5" />
              Post on X
            </a>
          </div>
        </div>
      ) : null}
    </div>
  );
}
