import { cache } from "react";
import { unifiedCases } from "@/lib/ledger";
import { mapCases } from "@/lib/research-map";
import { community } from "@/lib/store";
import { absoluteUrl, buildMetadata, truncateText } from "@/lib/seo";
import Explorer from "./Explorer";

export const dynamic = "force-dynamic";
type Props = {searchParams: Promise<{case?: string | string[]}>};

const mapData = cache(async () => {
  const data = await community().catch(() => null);
  return {items: mapCases(unifiedCases(data), data), live: !!data};
});

export async function generateMetadata({searchParams}: Props) {
  const slug = (await searchParams).case;
  const item = slug && (await mapData()).items.find(row => row.slug === slug);
  const metadata = buildMetadata(item ? {
    title: truncateText(item.question, 110),
    description: truncateText(item.location, 60) + " · " + item.title,
    path: "/map?case=" + encodeURIComponent(item.slug),
  } : {
    title: "Research map · Check a paper with your AI agent",
    description: "Explore open research questions by method. Read the source, copy a task to your agent or contribute a review yourself.",
    path: "/map",
  });
  return item ? { ...metadata, alternates: { ...metadata.alternates, canonical: absoluteUrl("/map") } } : metadata;
}

export default async function Page({searchParams}: Props) {
  const slug = (await searchParams).case;
  return <Explorer {...await mapData()} initial={typeof slug === "string" ? slug : ""} />;
}
