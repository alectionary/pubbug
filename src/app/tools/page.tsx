import { ArrowUpRight, FileSearch, FolderSearch, Images, Sheet, Library, GitCompareArrows } from "lucide-react";
import { calculators } from "@/lib/tools";

export const metadata = {
  title: "Tools and statistical calculators",
  description: "Choose a paper checker, a figure or spreadsheet tool, or a statistical calculator with a worked example.",
  alternates: { canonical: "/tools" },
};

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
