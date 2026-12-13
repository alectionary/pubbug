import Link from "next/link";
import { ArrowUpRight, ShieldCheck, Terminal, Zap } from "lucide-react";
import { getAllPaperCVEs, getRegistrySummary } from "@/lib/registry";
import { RegistryExplorer } from "@/components/RegistryExplorer";

export default function HomePage() {
  const entries = getAllPaperCVEs();
  const stats = getRegistrySummary();

  return (
    <div className="space-y-10">
      <section className="space-y-6">
        <div className="inline-flex items-center gap-2 rounded-full border border-[#d6d3cd] bg-white px-3 py-1 font-mono-code text-[11px] font-medium text-[#44403c]">
          <span className="h-2 w-2 rounded-full bg-[#d92d20]" />
          Open scientific bug registry · anti-AI-slop verification protocol
        </div>

        <div className="max-w-3xl space-y-3">
          <h1 className="font-serif-display text-4xl font-semibold leading-[1.08] tracking-tight text-[#111110] sm:text-6xl">
            CVEs for scientific papers.{" "}
            <span className="italic text-[#d92d20]">AI finds the errors.</span> Math proves them.
          </h1>
          <p className="text-base leading-relaxed text-[#57534e] sm:text-lg">
            PubPeer comment threads are drowning in unverifiable AI prose. PaperCVE turns scientific error hunting into a structured, GitHub-verified bug database: every public entry attaches a runnable proof, exact passage, and reproducible discrepancy.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-xl border border-[#e4e2dc] bg-white p-4">
            <div className="font-mono-code text-[10px] uppercase tracking-wider text-[#78716c]">
              Verified PaperCVEs
            </div>
            <div className="mt-1 font-mono-code text-2xl font-bold text-[#111110]">
              {stats.totalCVEs}
            </div>
            <div className="mt-0.5 text-[11px] text-[#57534e]">
              {stats.criticalCount} critical · {stats.retractedCount} retracted
            </div>
          </div>
          <div className="rounded-xl border border-[#e4e2dc] bg-white p-4">
            <div className="font-mono-code text-[10px] uppercase tracking-wider text-[#78716c]">
              Citations Impacted
            </div>
            <div className="mt-1 font-mono-code text-2xl font-bold text-[#111110]">
              {stats.totalCitationsImpacted.toLocaleString()}+
            </div>
            <div className="mt-0.5 text-[11px] text-[#57534e]">prior to public exposure</div>
          </div>
          <div className="rounded-xl border border-[#e4e2dc] bg-white p-4">
            <div className="font-mono-code text-[10px] uppercase tracking-wider text-[#78716c]">
              Proof Executions
            </div>
            <div className="mt-1 font-mono-code text-2xl font-bold text-[#067647]">
              {stats.totalReproducedRuns.toLocaleString()}
            </div>
            <div className="mt-0.5 text-[11px] text-[#57534e]">
              {stats.totalConfirmations.toLocaleString()} peer confirmations
            </div>
          </div>
          <div className="rounded-xl border border-[#e4e2dc] bg-white p-4">
            <div className="font-mono-code text-[10px] uppercase tracking-wider text-[#78716c]">
              Open Protocol
            </div>
            <div className="mt-1 font-mono-code text-2xl font-bold text-[#111110]">
              PR-Gated
            </div>
            <div className="mt-0.5 text-[11px] text-[#57534e]">
              CI auto-runs every proof
            </div>
          </div>
        </div>
      </section>

      <RegistryExplorer entries={entries} />

      <section className="grid gap-4 rounded-xl border border-[#111110] bg-[#111110] p-6 text-[#f8f7f4] sm:grid-cols-3">
        <div className="space-y-2">
          <div className="inline-flex h-8 w-8 items-center justify-center rounded bg-[#292524] text-[#fecdca]">
            <Zap className="h-4 w-4" />
          </div>
          <h3 className="font-serif-display text-xl font-semibold">1. Hunt with any AI</h3>
          <p className="text-xs leading-relaxed text-[#d6d3cd]">
            Use our live workbench, CLI, or your own Claude/Codex/Gemini agent to scan arXiv, PubMed, and DOIs privately for arithmetic, StatCheck, GRIM, or citation errors.
          </p>
        </div>
        <div className="space-y-2">
          <div className="inline-flex h-8 w-8 items-center justify-center rounded bg-[#292524] text-[#a6f4c5]">
            <ShieldCheck className="h-4 w-4" />
          </div>
          <h3 className="font-serif-display text-xl font-semibold">2. Prove deterministically</h3>
          <p className="text-xs leading-relaxed text-[#d6d3cd]">
            Zero vibes, zero hallucinated critiques. Every submission ships a runnable proof snippet that GitHub Actions and browser visitors execute directly.
          </p>
        </div>
        <div className="space-y-2">
          <div className="inline-flex h-8 w-8 items-center justify-center rounded bg-[#292524] text-[#fedf89]">
            <Terminal className="h-4 w-4" />
          </div>
          <h3 className="font-serif-display text-xl font-semibold">3. Overlay everywhere</h3>
          <p className="text-xs leading-relaxed text-[#d6d3cd]">
            Install the open-source Chrome extension or hit <code className="font-mono-code text-white">/api/pcves?doi=...</code> to surface verified advisories on Nature, arXiv, and PubMed.
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#292524] pt-4 sm:col-span-3">
          <p className="font-mono-code text-xs text-[#a8a29e]">
            Built for sleuths, meta-scientists, AI agent builders, and anyone tired of broken science.
          </p>
          <Link
            href="/contribute"
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#f8f7f4] px-4 py-2 font-mono-code text-xs font-bold text-[#111110] hover:bg-[#fef3f2]"
          >
            Get Involved (CLI · PRs · Extension)
            <ArrowUpRight className="h-4 w-4" />
          </Link>
        </div>
      </section>
    </div>
  );
}
