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
    "Browser-local forensic evidence inspector: compare Western blots and micrographs, align spectra, X-ray Source Data .xlsx workbooks, and audit ML code for leakage.",
  path: "/lab",
  ogTitle: "PubBug Forensic Lab · Blots, Spectra, Source Data & ML Code",
  ogDescription:
    "Drop a figure, PDF, spreadsheet, spectrum, or GitHub repo to inspect raw evidence locally across 4 forensic lenses.",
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
              "Scientific integrity workbench with image/blot microscope, spectra noise alignment, Source Data spreadsheet X-ray, statistical checks, and ML code leakage audit.",
            path: "/lab",
            featureList: [
              "Image and blot forensic microscope",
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
