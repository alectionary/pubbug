import type { Metadata } from "next";
import { ForensicLab } from "@/components/ForensicLab";

export const metadata: Metadata = {
  title: "Forensic Lab · PubBug",
  description:
    "Unified scientific integrity workbench: pre-staged paper queue, Google Drive folder sync, image/blot microscope, spectra noise alignment, Source Data .xlsx X-ray, math/RCT checks, and ML code leakage audit.",
};

export default async function LabPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const { q } = await searchParams;
  return <ForensicLab initialQuery={q || ""} />;
}
