import { caseReading } from "@/lib/domain/case-reading";
import { STATUS_LABELS } from "@/lib/ledger";
import { community } from "@/lib/store";
import { redirect } from "next/navigation";
import { PaperDirectory } from "@/components/PaperDirectory";
import { paperDirectory } from "@/lib/domain/paper-directory";
import { unifiedCases } from "@/lib/ledger";
import { buildMetadata } from "@/lib/seo";

export const metadata = buildMetadata({
  title: "PubBug · Check a paper and review the evidence",
  absoluteTitle: true,
  description:
    "Find a paper, repeat a calculation and see what other readers found. Share your result or explain why you got a different answer.",
  path: "/",
});

export default async function Page({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const filters = new URLSearchParams();
  for (const key of ["q", "group", "journal", "status", "impact", "sort", "preset"]) {
    const value = params[key];
    if (typeof value === "string" && value) filters.set(key, value);
  }
  if (filters.size && !(filters.size === 1 && filters.has("q"))) redirect("/cases?" + filters);
  const snapshot = await community().catch(() => null);
  const cases = unifiedCases(snapshot);
  const picks = ["PB-007", "PB-003", "PB-001"];
  const rank = (id: string) => picks.includes(id) ? picks.indexOf(id) : picks.length;
  const findings = cases.map(c => ({
    ...caseReading(c), path: c.canonicalPath, paper: c.paperTitle, doi: c.doi,
    journal: c.journal, year: c.year, location: c.location, source: c.source,
    proof: c.proof, status: !snapshot && c.status === "open" ? "Review unavailable" : STATUS_LABELS[c.status],
    id: c.pbId || c.caseId, response: c.response
  })).sort((a,b) => rank(a.id) - rank(b.id) || b.year - a.year);
  return <PaperDirectory findings={findings} rows={paperDirectory(cases, snapshot)} live={Boolean(snapshot)} initial={filters.get("q") || ""} />;
}
