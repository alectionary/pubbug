import { Audit } from "@/components/Audit";
export const metadata = {
  title: "Free scientific paper checker for DOI, PubMed and arXiv",
  description:
    "Scan reported p-values, percentages and means, check references and inspect reproducible findings. Use a public DOI, PMID, arXiv ID or excerpt.",
  alternates: { canonical: "/audit" },
};
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const { q } = await searchParams;
  return <Audit query={typeof q === "string" ? q : ""} />;
}
