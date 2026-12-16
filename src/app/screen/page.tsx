import { Screener } from "@/components/Screener";

export const metadata = {
  title: "Bulk Reference & Library Screener",
  description:
    "Screen up to 100 DOIs, PMIDs, BibTeX or RIS exports, or a paper’s reference list for PubBug findings, comments and retractions for free.",
  alternates: { canonical: "/screen" },
};

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ source?: string; ids?: string }>;
}) {
  const { source, ids } = await searchParams;
  return <Screener initialSource={source || ""} initialIds={ids || ""} />;
}
