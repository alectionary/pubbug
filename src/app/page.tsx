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
  return <PaperDirectory rows={paperDirectory(unifiedCases(snapshot), snapshot)} live={Boolean(snapshot)} initial={filters.get("q") || ""} />;
}
