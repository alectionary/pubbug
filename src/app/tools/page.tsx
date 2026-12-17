import { ArrowUpRight, FileSearch, FolderSearch, Images, Sheet, Library, GitCompareArrows } from "lucide-react";
import { calculators } from "@/lib/tools";
import { JsonLd } from "@/components/JsonLd";
import {
  breadcrumbJsonLd,
  buildMetadata,
  collectionListJsonLd,
} from "@/lib/seo";

export const metadata = buildMetadata({
  title: "Scientific Paper Forensics Tools & Statistical Calculators",
  description:
    "Free browser-local tools for checking scientific papers: GRIM test, p-value checker, 2×2 Fisher & OR, PPV/NPV, source data spreadsheets, and retraction screening.",
  path: "/tools",
  ogImage: {
    url: "/api/og/page-tools",
    width: 1200,
    height: 630,
    type: "image/png",
    alt: "PubBug Tools and Statistical Calculators",
  },
});

const tools = [
  ["/audit", FileSearch, "Check a paper", "Scan a DOI, PubMed ID or public results text for numerical inconsistencies."],
  ["/lab", Images, "Compare figures", "Inspect images, spectra and tables side by side in the Forensic Lab."],
  ["/supplements", Sheet, "Check a spreadsheet", "Inspect an XLSX or CSV file for repeated curves and unusual sequences."],
  ["/screen", Library, "Screen a library", "Look up reports and retraction notices for up to 100 references."],
  ["/workbench#PB-003", GitCompareArrows, "Test an assumption", "Change a published denominator and compare the two calculations."],
  ["/studio", FolderSearch, "Review a PDF", "Read a local PDF, pin evidence and optionally invite Codex or Claude to review."],
] as const;

export default function Tools() {
  return (
    <div className="tool-directory">
      <JsonLd
        data={[
          collectionListJsonLd({
            name: "PubBug Scientific Forensics Tools & Statistical Calculators",
            description:
              "Browser-local calculators and paper checking tools for verifying published research.",
            path: "/tools",
            items: [
              ...tools.map(([href, , name, description]) => ({
                name,
                path: href,
                description,
              })),
              {
                name: "Source Data Forensics Checker",
                path: "/tools/source-data-checker",
                description:
                  "Screen .xlsx, .csv, or .tsv Source Data workbooks locally for duplicated or shifted curves.",
              },
              ...calculators.map((t) => ({
                name: t.title,
                path: "/tools/" + t.slug,
                description: t.summary,
              })),
            ],
          }),
          breadcrumbJsonLd([
            { name: "PubBug", path: "/" },
            { name: "Tools", path: "/tools" },
          ]),
        ]}
      />
      <h1>What are you checking?</h1>
      <p className="page-lead">Choose a source below or <a href="#calculators">jump to a calculator</a>.</p>
      <div className="tool-grid">
        {tools.map(([href, Icon, title, detail]) => (
          <a href={href} key={href}>
            <Icon size={22} aria-hidden="true" />
            <strong>{title}</strong>
            <span>{detail}</span>
          </a>
        ))}
      </div>
      <p><a href="/notebook">Review a manuscript privately in this tab →</a></p>
      <h2 id="calculators">Statistical calculators</h2>
      <p>Each opens with a worked example. Edit the values to run the calculation in your browser.</p>
      <div className="calc-directory">
        {calculators.map(t => (
          <a href={"/tools/" + t.slug} key={t.slug}>
            <strong>{t.label}</strong>
            <span>{t.summary}</span>
            <ArrowUpRight size={17} aria-hidden="true" />
          </a>
        ))}
      </div>
      <p>Working with a publisher’s workbook? <a href="/tools/source-data-checker">Open the source data checker →</a></p>
    </div>
  );
}
