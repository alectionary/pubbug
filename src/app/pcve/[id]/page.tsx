import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ExternalLink, FileText, GitPullRequest, ShieldAlert } from "lucide-react";
import { getAllPaperCVEs, getPaperCVEById } from "@/lib/registry";
import { CATEGORY_META } from "@/lib/schema";
import { CategoryBadge, SeverityBadge, StatusBadge } from "@/components/Badges";
import { ProofTerminal } from "@/components/ProofTerminal";

export async function generateStaticParams() {
  return getAllPaperCVEs().map((entry) => ({ id: entry.id }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const entry = getPaperCVEById(id);
  if (!entry) {
    return { title: "Not Found — PaperCVE" };
  }
  const ogUrl = `/api/og/${entry.id}`;
  return {
    title: `${entry.id}: ${entry.title} — PaperCVE`,
    description: `${entry.summary} (${entry.journal}, ${entry.publishedYear})`,
    openGraph: {
      title: `${entry.id} [${entry.severity}] — ${entry.title}`,
      description: entry.summary,
      images: [{ url: ogUrl, width: 1200, height: 630 }],
    },
    twitter: {
      card: "summary_large_image",
      title: `${entry.id} [${entry.severity}] — ${entry.title}`,
      description: entry.summary,
      images: [ogUrl],
    },
  };
}

export default async function PaperCVEDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const entry = getPaperCVEById(id);
  if (!entry) notFound();

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-2">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 font-mono-code text-xs text-[#57534e] hover:text-[#111110]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to PaperCVE Registry
        </Link>
        <a
          href={`https://github.com/dnncha/papercve/blob/main/data/pcves/${entry.id}.json`}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1.5 font-mono-code text-xs text-[#57534e] underline decoration-[#d6d3cd] underline-offset-4 hover:text-[#111110]"
        >
          View Raw Registry JSON
          <ExternalLink className="h-3 w-3" />
        </a>
      </div>

      <article className="rounded-xl border border-[#111110] bg-white p-6 shadow-[4px_4px_0px_#111110] sm:p-8">
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded bg-[#111110] px-2.5 py-1 font-mono-code text-sm font-bold tracking-wide text-[#f8f7f4]">
            {entry.id}
          </span>
          <SeverityBadge severity={entry.severity} />
          <StatusBadge status={entry.status} />
          <CategoryBadge category={entry.category} />
        </div>

        <h1 className="mt-4 font-serif-display text-3xl font-semibold leading-tight text-[#111110] sm:text-4xl">
          {entry.title}
        </h1>

        <div className="mt-4 grid gap-3 rounded-lg border border-[#e4e2dc] bg-[#faf9f6] p-4 text-xs sm:grid-cols-2">
          <div>
            <div className="font-mono-code text-[10px] uppercase tracking-wider text-[#78716c]">
              Target Publication
            </div>
            <div className="mt-1 font-medium text-[#111110]">{entry.paperTitle}</div>
            <div className="mt-0.5 text-[#57534e]">
              {entry.authors.join(", ")}
            </div>
          </div>
          <div className="space-y-1 font-mono-code">
            <div>
              <span className="text-[#78716c]">Journal: </span>
              <span className="text-[#111110]">
                {entry.journal} ({entry.publishedYear})
              </span>
            </div>
            <div>
              <span className="text-[#78716c]">DOI: </span>
              <a
                href={`https://doi.org/${entry.doi}`}
                target="_blank"
                rel="noreferrer"
                className="text-[#111110] underline"
              >
                {entry.doi}
              </a>
            </div>
            <div>
              <span className="text-[#78716c]">Field: </span>
              <span className="text-[#111110]">{entry.field}</span>
              <span className="text-[#78716c]"> · Citations at discovery: </span>
              <span className="text-[#111110]">{entry.citationsAtDiscovery.toLocaleString()}</span>
            </div>
          </div>
        </div>

        <div className="mt-6 space-y-5">
          <div>
            <h2 className="font-mono-code text-xs font-bold uppercase tracking-wider text-[#57534e]">
              Technical Discrepancy Summary
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-[#292524]">{entry.summary}</p>
          </div>

          <div>
            <h2 className="font-mono-code text-xs font-bold uppercase tracking-wider text-[#57534e]">
              Verbatim Passage · {entry.locationInPaper}
            </h2>
            <blockquote className="mt-2 border-l-4 border-[#d92d20] bg-[#fef3f2]/50 px-4 py-3 font-serif-display text-base italic text-[#111110]">
              &ldquo;{entry.quotedPassage}&rdquo;
            </blockquote>
          </div>

          <ProofTerminal entry={entry} />

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="rounded-lg border border-[#e4e2dc] bg-[#faf9f6] p-4">
              <div className="flex items-center gap-1.5 font-mono-code text-xs font-bold uppercase tracking-wider text-[#57534e]">
                <ShieldAlert className="h-3.5 w-3.5 text-[#d92d20]" />
                Real-World Impact
              </div>
              <p className="mt-2 text-xs leading-relaxed text-[#44403c]">{entry.impactSummary}</p>
            </div>

            <div className="rounded-lg border border-[#e4e2dc] bg-[#faf9f6] p-4">
              <div className="flex items-center gap-1.5 font-mono-code text-xs font-bold uppercase tracking-wider text-[#57534e]">
                <FileText className="h-3.5 w-3.5 text-[#111110]" />
                Discovery &amp; Evidence
              </div>
              <div className="mt-2 space-y-1 text-xs text-[#44403c]">
                <div>
                  <strong>Discoverer:</strong> {entry.discoveryMethod.discoverer}
                </div>
                <div>
                  <strong>Method:</strong> {entry.discoveryMethod.pipeline ?? entry.discoveryMethod.mode}
                </div>
                <div>
                  <strong>Class:</strong> {CATEGORY_META[entry.category].label}
                </div>
                <div className="flex flex-wrap gap-2 pt-2">
                  {entry.proof.evidenceLinks.map((link) => (
                    <a
                      key={link.url}
                      href={link.url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded border border-[#d6d3cd] bg-white px-2 py-1 font-mono-code text-[11px] font-medium text-[#111110] hover:border-[#111110]"
                    >
                      {link.label}
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  ))}
                </div>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#e4e2dc] pt-4 text-xs">
            <span className="text-[#57534e]">
              Author reply, erratum update, or counter-proof? Every advisory accepts structured PR updates.
            </span>
            <a
              href={`https://github.com/dnncha/papercve/issues/new?title=${encodeURIComponent(
                `[Update / Author Reply] ${entry.id}`
              )}&body=${encodeURIComponent(
                `Updating status or adding author response / counter-proof for ${entry.id} (DOI: ${entry.doi}):\n\n`
              )}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-md border border-[#111110] px-3 py-1.5 font-mono-code text-xs font-semibold text-[#111110] hover:bg-[#111110] hover:text-white"
            >
              <GitPullRequest className="h-3.5 w-3.5" />
              Submit Author Reply / Update
            </a>
          </div>
        </div>
      </article>
    </div>
  );
}
