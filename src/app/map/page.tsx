import { unifiedCases } from "@/lib/ledger";
import { mapCases } from "@/lib/research-map";
import { community } from "@/lib/store";
import { buildMetadata } from "@/lib/seo";
import Explorer from "./Explorer";

export const dynamic = "force-dynamic";
export const metadata = buildMetadata({
  title: "Research map · Check a paper with your AI agent",
  description: "Explore open research questions by method. Read the source, copy a task to your agent or contribute a review yourself.",
  path: "/map",
});

export default async function Page({searchParams}: {searchParams: Promise<{case?: string}>}) {
  const data = await community().catch(() => null);
  const items = mapCases(unifiedCases(data), data);
  return <Explorer items={items} live={!!data} initial={(await searchParams).case || ""} />;
}
