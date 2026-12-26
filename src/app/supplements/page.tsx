import { SupplementCheck } from "@/components/SupplementCheck";
import { JsonLd } from "@/components/JsonLd";
import {
  breadcrumbJsonLd,
  buildMetadata,
  webApplicationJsonLd,
} from "@/lib/seo";

export const metadata = buildMetadata({
  title: "Supplement and PRNG seed screener (.xlsx, .csv, .tsv)",
  description:
    "Screen .xlsx, .csv, and .tsv source data 100% locally in your browser for NumPy/Python PRNG seeds, identical or constant-shifted columns, live RAND() formulas, and hidden sheets.",
  path: "/supplements",
  ogTitle: "Screen source spreadsheets & PRNG seeds locally · PubBug",
  ogDescription:
    "Check .xlsx or .csv source data locally for NumPy/Python PRNG seeds, identical curves, and live RAND() formulas. Nothing leaves your browser.",
  ogImage: {
    url: "/api/og/supplements",
    width: 1200,
    height: 630,
    type: "image/png",
    alt: "PubBug Supplement and PRNG Seed Screener",
  },
});

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ q?: string | string[] }>;
}) {
  const params = await searchParams;
  const rawQ = Array.isArray(params.q) ? params.q[0] : params.q;
  const initialDoi = rawQ ? rawQ.trim().slice(0, 240) : "";
  return (
    <>
      <JsonLd
        data={[
          webApplicationJsonLd({
            name: "PubBug Supplement & PRNG Seed Screener",
            description:
              "Browser-local forensic screener for .xlsx, .csv, and .tsv scientific supplement spreadsheets.",
            path: "/supplements",
            featureList: [
              "NumPy and Python PRNG seed detection",
              "Identical and constant-shifted column screening",
              "Live RAND() and RANDBETWEEN() formula detection",
              "Hidden sheet inspection without uploading files",
            ],
          }),
          breadcrumbJsonLd([
            { name: "PubBug", path: "/" },
            { name: "Supplement screener", path: "/supplements" },
          ]),
        ]}
      />
      <SupplementCheck initialDoi={initialDoi} />
    </>
  );
}
