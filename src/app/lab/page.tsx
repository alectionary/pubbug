import type { Metadata } from "next";
import { ForensicLab } from "@/components/ForensicLab";

export const metadata: Metadata = {
  title: "Forensic Lab · PubBug",
  description:
    "Unified scientific integrity workbench: pre-staged paper queue, Google Drive folder sync, image/blot microscope, spectra noise alignment, Source Data .xlsx X-ray, math/RCT checks, and ML code leakage audit.",
  alternates: { canonical: "/lab" },
  openGraph: {
    title: "PubBug Forensic Lab · Blots, Spectra, Source Data & ML Code",
    description:
      "Line up papers from the open queue or Google Drive, run 5 local forensic lenses, and pass the anti-false-flag preflight gate before posting.",
    url: "https://pubbug.org/lab",
    images: ["/api/og/lab"],
  },
  twitter: {
    card: "summary_large_image",
    title: "PubBug Forensic Lab · Blots, Spectra, Source Data & ML Code",
    description:
      "Line up papers from the open queue or Google Drive, run 5 local forensic lenses, and pass the anti-false-flag preflight gate before posting.",
    images: ["/api/og/lab"],
  },
};

export default async function LabPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; lens?: string }>;
}) {
  const { q, lens } = await searchParams;
  return <ForensicLab initialQuery={q || ""} initialLens={lens} />;
}
