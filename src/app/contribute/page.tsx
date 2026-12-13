import Link from "next/link";
import { Award, Chrome, GitPullRequest, Terminal, Bot, ArrowUpRight } from "lucide-react";
import { getRegistrySummary } from "@/lib/registry";

export const metadata = {
  title: "Contribute, CLI & Extension — PaperCVE",
  description:
    "Submit verified PaperCVEs via GitHub PRs, run the PaperCVE CLI on arXiv/DOIs, or install the open-source browser overlay.",
};

export default function ContributePage() {
  const { contributors } = getRegistrySummary();

  return (
    <div className="space-y-8">
      <section className="max-w-3xl space-y-3">
        <div className="inline-flex items-center gap-2 rounded-full border border-[#d6d3cd] bg-white px-3 py-1 font-mono-code text-[11px] font-medium text-[#44403c]">
          Open-Source Protocol · MIT Licensed · GitHub-Native Registry
        </div>
        <h1 className="font-serif-display text-4xl font-semibold text-[#111110]">
          Help build the open CVE database for science.
        </h1>
        <p className="text-sm leading-relaxed text-[#57534e] sm:text-base">
          Modeled on <code className="font-mono-code text-[#111110]">CVEProject/cvelistV5</code>,
          every verified entry lives as a plain JSON file under{" "}
          <code className="font-mono-code text-[#111110]">data/pcves/PCVE-YYYY-NNNN.json</code>.
          When you open a Pull Request, GitHub Actions validates the schema and executes your proof snippet automatically before merge.
        </p>
      </section>

      <section className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-[#d6d3cd] bg-white p-5">
          <Terminal className="h-5 w-5 text-[#111110]" />
          <h2 className="mt-3 font-serif-display text-xl font-semibold text-[#111110]">
            1. Audit from Terminal (CLI)
          </h2>
          <p className="mt-1.5 text-xs leading-relaxed text-[#57534e]">
            Scan any DOI, arXiv ID, or local paper text straight from your terminal or CI pipeline.
          </p>
          <pre className="mt-3 overflow-x-auto rounded-lg bg-[#141413] p-3 font-mono-code text-[11px] text-[#a6f4c5]">
{`git clone https://github.com/dnncha/papercve
node bin/papercve.mjs audit 10.1016/j.chemosphere.2024.143319
node bin/papercve.mjs audit 2307.12008`}
          </pre>
        </div>

        <div className="rounded-xl border border-[#d6d3cd] bg-white p-5">
          <Bot className="h-5 w-5 text-[#d92d20]" />
          <h2 className="mt-3 font-serif-display text-xl font-semibold text-[#111110]">
            2. Point Your AI Agent at arXiv
          </h2>
          <p className="mt-1.5 text-xs leading-relaxed text-[#57534e]">
            Running Claude Code, Codex, or a custom paper-auditing pipeline? Export findings in the{" "}
            <code className="font-mono-code">PaperCVE</code> JSON schema with a runnable{" "}
            <code className="font-mono-code">proof.code</code> block and open a PR.
          </p>
          <pre className="mt-3 overflow-x-auto rounded-lg bg-[#141413] p-3 font-mono-code text-[11px] text-[#e7e5e4]">
{`pnpm verify:registry
# Runs Zod validation + executes
# every proof.code in data/pcves/`}
          </pre>
        </div>

        <div className="rounded-xl border border-[#d6d3cd] bg-white p-5">
          <Chrome className="h-5 w-5 text-[#067647]" />
          <h2 className="mt-3 font-serif-display text-xl font-semibold text-[#111110]">
            3. Browser Overlay Extension
          </h2>
          <p className="mt-1.5 text-xs leading-relaxed text-[#57534e]">
            Load the included <code className="font-mono-code">extension/</code> folder unpacked in Chrome/Arc/Brave to surface live PaperCVE banners automatically on Nature, ScienceDirect, PubMed, and arXiv.
          </p>
          <div className="mt-3 rounded-lg border border-[#e4e2dc] bg-[#faf9f6] p-2.5 font-mono-code text-[11px] text-[#44403c]">
            chrome://extensions → Developer mode → Load unpacked → select <strong>extension/</strong>
          </div>
        </div>
      </section>

      <section className="rounded-xl border border-[#d6d3cd] bg-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Award className="h-5 w-5 text-[#b54708]" />
            <h2 className="font-serif-display text-2xl font-semibold text-[#111110]">
              Precision-Weighted Sleuth &amp; Pipeline Leaderboard
            </h2>
          </div>
          <Link
            href="/audit"
            className="inline-flex items-center gap-1 rounded-md bg-[#111110] px-3 py-1.5 font-mono-code text-xs font-semibold text-[#f8f7f4] hover:bg-[#d92d20]"
          >
            File a New PCVE
            <ArrowUpRight className="h-3.5 w-3.5" />
          </Link>
        </div>
        <p className="mt-1 text-xs text-[#57534e]">
          Unlike comment-count leaderboards, PaperCVE weights contributors and AI pipelines by confirmation precision — discouraging noisy mass-flagging.
        </p>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left font-mono-code text-xs">
            <thead>
              <tr className="border-b border-[#e4e2dc] text-[10px] uppercase tracking-wider text-[#78716c]">
                <th className="py-2 pr-4">Sleuth / Pipeline</th>
                <th className="py-2 pr-4">Mode</th>
                <th className="py-2 pr-4 text-right">Verified CVEs</th>
                <th className="py-2 pr-4 text-right">Confirmations</th>
                <th className="py-2 text-right">Precision</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#eceae3]">
              {contributors.map((c) => (
                <tr key={c.name} className="hover:bg-[#faf9f6]">
                  <td className="py-3 pr-4">
                    <div className="font-semibold text-[#111110]">{c.name}</div>
                    <div className="text-[11px] text-[#78716c]">{c.pipeline}</div>
                  </td>
                  <td className="py-3 pr-4">
                    <span className="rounded border border-[#e4e2dc] bg-[#f1efe9] px-2 py-0.5 text-[10px] text-[#44403c]">
                      {c.mode.replace(/_/g, " ")}
                    </span>
                  </td>
                  <td className="py-3 pr-4 text-right font-semibold text-[#111110]">
                    {c.findings}
                  </td>
                  <td className="py-3 pr-4 text-right text-[#067647]">{c.confirmations}</td>
                  <td className="py-3 text-right font-bold text-[#111110]">{c.precisionPct}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="rounded-xl border border-[#111110] bg-[#faf9f6] p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-serif-display text-xl font-semibold text-[#111110]">
              Open JSON API for Bots, Zotero &amp; Journals
            </h3>
            <p className="mt-1 font-mono-code text-xs text-[#57534e]">
              GET /api/pcves?doi=10.1016/j.chemosphere.2024.143319
            </p>
          </div>
          <a
            href="https://github.com/dnncha/papercve/pulls"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#111110] px-4 py-2 font-mono-code text-xs font-semibold text-[#f8f7f4]"
          >
            <GitPullRequest className="h-4 w-4" />
            Open Registry PR
          </a>
        </div>
      </section>
    </div>
  );
}
