import { SupplementCheck } from "@/components/SupplementCheck";

export const metadata = {
  title: "Supplement & PRNG seed screener",
  description:
    "Screen .xlsx, .csv, and .tsv source data 100% locally in your browser for NumPy/Python PRNG seeds, cloned or constant-shifted columns, live RAND() formulas, and hidden sheets.",
  alternates: { canonical: "/supplements" },
  openGraph: {
    title: "Screen source spreadsheets & PRNG seeds locally · PubBug",
    description:
      "Check any .xlsx or .csv source data in seconds for NumPy/Python PRNG seeds, cloned curves, and live RAND() formulas — nothing leaves your browser.",
    url: "https://pubbug.org/supplements",
    images: ["/api/og/supplements"],
  },
  twitter: {
    card: "summary_large_image",
    title: "Screen source spreadsheets & PRNG seeds locally · PubBug",
    description:
      "Check any .xlsx or .csv source data in seconds for NumPy/Python PRNG seeds, cloned curves, and live RAND() formulas — nothing leaves your browser.",
    images: ["/api/og/supplements"],
  },
};

export default function Page() {
  return <SupplementCheck />;
}
