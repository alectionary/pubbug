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
    "Look up a paper, check a result or examine the evidence behind a public case. Reproduce a finding or share an alternative explanation.",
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
  return <PaperDirectory rows={paperDirectory(unifiedCases(snapshot), snapshot)} live={Boolean(snapshot)} initial={filters.get("q") || ""} />;
}
