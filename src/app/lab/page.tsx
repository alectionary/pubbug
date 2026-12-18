import { PaperContext } from "@/components/PaperContext";
import { ForensicLab } from "@/components/ForensicLab";
import { JsonLd } from "@/components/JsonLd";
import {
  breadcrumbJsonLd,
  buildMetadata,
  webApplicationJsonLd,
} from "@/lib/seo";

export const metadata = buildMetadata({
  title: "Forensic Lab · Blots, spectra, source data, and ML code",
  description:
    "Inspect raw evidence: compare Western blots and micrographs, align spectra, check Source Data .xlsx workbooks in your browser, and scan ML code for data leakage.",
  path: "/lab",
  ogTitle: "PubBug Forensic Lab · Blots, Spectra, Source Data & ML Code",
  ogDescription:
    "Drop a figure, PDF, spreadsheet, or spectrum to inspect it in your browser, or check a GitHub repo for ML leakage.",
  ogImage: {
    url: "/api/og/lab",
    width: 1200,
    height: 630,
    type: "image/png",
    alt: "PubBug Forensic Lab",
  },
});

export default async function LabPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; lens?: string }>;
}) {
  const { q, lens } = await searchParams;
  return (
    <>
      <JsonLd
        data={[
          webApplicationJsonLd({
            name: "PubBug Forensic Lab",
            description:
              "Inspect Western blots, spectra noise alignment, Source Data .xlsx files, statistics, and ML code for data leakage.",
            path: "/lab",
            featureList: [
              "Image and blot microscope",
              "Spectra second-difference noise alignment",
              "Source Data .xlsx formula and curve X-ray",
              "Statistical consistency and RCT checks",
              "Machine learning train/test code leakage audit",
            ],
          }),
          breadcrumbJsonLd([
            { name: "PubBug", path: "/" },
            { name: "Forensic Lab", path: "/lab" },
          ]),
        ]}
      />
      <PaperContext query={q} task="Inspect figures and data" />
      <ForensicLab initialQuery={q || ""} initialLens={lens} />
    </>
  );
}
