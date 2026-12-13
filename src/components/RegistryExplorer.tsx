"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Search, ArrowUpRight, Sparkles, CheckCircle2, ExternalLink } from "lucide-react";
import { CATEGORY_META, type ErrorCategory, type PaperCVE, type Severity } from "@/lib/schema";
import { CategoryBadge, SeverityBadge, StatusBadge } from "./Badges";
import { ProofTerminal } from "./ProofTerminal";

export function RegistryExplorer({ entries }: { entries: PaperCVE[] }) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<ErrorCategory | "ALL">("ALL");
  const [severity, setSeverity] = useState<Severity | "ALL">("ALL");
  const [quickAuditInput, setQuickAuditInput] = useState("");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return entries.filter((item) => {
      if (category !== "ALL" && item.category !== category) return false;
      if (severity !== "ALL" && item.severity !== severity) return false;
      if (!q) return true;
      return (
        item.id.toLowerCase().includes(q) ||
        item.title.toLowerCase().includes(q) ||
        item.paperTitle.toLowerCase().includes(q) ||
        item.doi.toLowerCase().includes(q) ||
        item.journal.toLowerCase().includes(q) ||
        item.field.toLowerCase().includes(q) ||
        item.authors.some((a) => a.toLowerCase().includes(q)) ||
        item.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [entries, query, category, severity]);

  const handleQuickAudit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = quickAuditInput.trim();
    if (!cleaned) {
      router.push("/audit");
      return;
    }
    router.push(`/audit?q=${encodeURIComponent(cleaned)}`);
  };

  return (
    <div className="space-y-8">
      <form
        onSubmit={handleQuickAudit}
        className="rounded-xl border border-[#111110] bg-white p-3 shadow-[4px_4px_0px_#111110] sm:p-4"
      >
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Sparkles className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#d92d20]" />
            <input
              type="text"
              value={quickAuditInput}
              onChange={(e) => setQuickAuditInput(e.target.value)}
              placeholder="Paste any DOI (10.1016/...), arXiv ID (2307.12008), or PubMed ID to audit live..."
              className="w-full rounded-lg border border-[#e4e2dc] bg-[#faf9f6] py-2.5 pl-9 pr-3 font-mono-code text-xs text-[#111110] placeholder:text-[#78716c] focus:border-[#111110] focus:bg-white focus:outline-none sm:text-sm"
            />
          </div>
          <button
            type="submit"
            className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg bg-[#111110] px-5 py-2.5 font-mono-code text-xs font-semibold text-[#f8f7f4] transition-colors hover:bg-[#d92d20] sm:text-sm"
          >
            Run Forensic Audit
            <ArrowUpRight className="h-4 w-4" />
          </button>
        </div>
        <div className="mt-2.5 flex flex-wrap items-center gap-2 text-[11px] text-[#57534e]">
          <span className="font-mono-code uppercase tracking-wider text-[#78716c]">Try live:</span>
          {[
            { label: "Black Plastic Spatula DOI", val: "10.1016/j.chemosphere.2024.143319" },
            { label: "LK-99 arXiv:2307.12008", val: "2307.12008" },
            { label: "Surgisphere Lancet DOI", val: "10.1016/S0140-6736(20)31180-6" },
            { label: "StatCheck + GRIM Demo", val: "DEMO_ERRORS" },
          ].map((preset) => (
            <button
              key={preset.val}
              type="button"
              onClick={() => router.push(`/audit?q=${encodeURIComponent(preset.val)}`)}
              className="rounded border border-[#e4e2dc] bg-[#f5f4f0] px-2 py-0.5 font-mono-code text-[11px] text-[#44403c] transition-colors hover:border-[#111110] hover:text-[#111110]"
            >
              {preset.label}
            </button>
          ))}
        </div>
      </form>

      <div className="space-y-3">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative flex-1 max-w-md">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#78716c]" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter verified PaperCVEs by ID, DOI, author, journal..."
              className="w-full rounded-lg border border-[#d6d3cd] bg-white py-2 pl-9 pr-3 text-sm text-[#111110] placeholder:text-[#78716c] focus:border-[#111110] focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(["ALL", "CRITICAL", "HIGH", "MEDIUM"] as const).map((sev) => (
              <button
                key={sev}
                type="button"
                onClick={() => setSeverity(sev)}
                className={`rounded-md border px-2.5 py-1 font-mono-code text-[11px] font-medium transition-colors ${
                  severity === sev
                    ? "border-[#111110] bg-[#111110] text-[#f8f7f4]"
                    : "border-[#e4e2dc] bg-white text-[#57534e] hover:border-[#111110]"
                }`}
              >
                {sev === "ALL" ? "All Severities" : sev}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setCategory("ALL")}
            className={`rounded-md border px-2.5 py-1 font-mono-code text-[11px] transition-colors ${
              category === "ALL"
                ? "border-[#111110] bg-[#eceae3] font-semibold text-[#111110]"
                : "border-transparent bg-transparent text-[#57534e] hover:bg-[#eceae3]"
            }`}
          >
            All Categories ({entries.length})
          </button>
          {(Object.keys(CATEGORY_META) as ErrorCategory[]).map((cat) => {
            const count = entries.filter((e) => e.category === cat).length;
            if (count === 0) return null;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className={`rounded-md border px-2.5 py-1 font-mono-code text-[11px] transition-colors ${
                  category === cat
                    ? "border-[#111110] bg-[#eceae3] font-semibold text-[#111110]"
                    : "border-transparent bg-transparent text-[#57534e] hover:bg-[#eceae3]"
                }`}
              >
                {CATEGORY_META[cat].short} ({count})
              </button>
            );
          })}
        </div>
      </div>

      <div className="space-y-5">
        {filtered.map((entry) => (
          <article
            key={entry.id}
            className="rounded-xl border border-[#d6d3cd] bg-white p-5 transition-colors hover:border-[#a8a29e]"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <Link
                  href={`/pcve/${entry.id}`}
                  className="rounded bg-[#111110] px-2 py-0.5 font-mono-code text-xs font-bold tracking-wide text-[#f8f7f4] hover:bg-[#d92d20]"
                >
                  {entry.id}
                </Link>
                <SeverityBadge severity={entry.severity} />
                <StatusBadge status={entry.status} />
                <CategoryBadge category={entry.category} />
              </div>
              <div className="flex items-center gap-3 font-mono-code text-xs text-[#57534e]">
                <span className="inline-flex items-center gap-1 text-[#067647]">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {entry.verifications.confirmed} verified
                </span>
                <span>{entry.citationsAtDiscovery.toLocaleString()} citations</span>
              </div>
            </div>

            <div className="mt-3">
              <Link href={`/pcve/${entry.id}`} className="group block">
                <h2 className="font-serif-display text-2xl font-semibold leading-snug text-[#111110] group-hover:underline decoration-[#d92d20] underline-offset-4">
                  {entry.title}
                </h2>
              </Link>
              <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#57534e]">
                <span className="font-medium text-[#111110]">{entry.paperTitle}</span>
                <span>·</span>
                <span>
                  {entry.journal} ({entry.publishedYear})
                </span>
                <span>·</span>
                <a
                  href={`https://doi.org/${entry.doi}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-0.5 font-mono-code text-[#44403c] underline decoration-[#d6d3cd] underline-offset-2 hover:text-[#111110]"
                >
                  {entry.doi}
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>
              <p className="mt-2.5 text-sm leading-relaxed text-[#44403c]">{entry.summary}</p>
            </div>

            <div className="mt-4">
              <ProofTerminal entry={entry} compact />
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 pt-1 text-xs text-[#57534e]">
              <span>
                Discovered by{" "}
                <strong className="font-medium text-[#111110]">
                  {entry.discoveryMethod.discoverer}
                </strong>{" "}
                ({entry.discoveryMethod.discoveredAt})
              </span>
              <Link
                href={`/pcve/${entry.id}`}
                className="inline-flex items-center gap-1 font-mono-code font-semibold text-[#111110] hover:text-[#d92d20]"
              >
                Full Advisory &amp; Share Card
                <ArrowUpRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          </article>
        ))}

        {filtered.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#d6d3cd] bg-white p-10 text-center">
            <p className="text-sm text-[#57534e]">
              No PaperCVEs match that filter yet. Found one?
            </p>
            <Link
              href="/audit"
              className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-[#111110] px-4 py-2 font-mono-code text-xs font-semibold text-[#f8f7f4]"
            >
              Audit a paper &amp; file the first PCVE
              <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        ) : null}
      </div>
    </div>
  );
}
