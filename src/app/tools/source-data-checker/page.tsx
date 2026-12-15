import { calculators } from "@/lib/tools";
import { SourceDataChecker } from "@/components/SourceDataChecker";
import checksData from "../../../../data/checks.json";

export const metadata = {
  title: "Source Data Forensics Checker",
  description:
    "Check any published .xlsx, .csv, or .tsv Source Data workbook in your browser for exact duplicate columns, constant offsets, affine-scaled noisy curves, and Joule's Law mismatches.",
  alternates: { canonical: "/tools/source-data-checker" },
  openGraph: {
    title: "Source Data Forensics Checker · PubBug",
    description:
      "Drop any Nature, Science, or Cell Source Data workbook to scan locally for identical columns, constant shifts, and linear curve scaling.",
    url: "/tools/source-data-checker",
  },
};

export default function Page() {
  return (
    <div className="narrow">
      <div className="tool-links">
        <a aria-current="page" href="/tools/source-data-checker">
          Source Data checker
        </a>
        {calculators.map((c) => (
          <a key={c.slug} href={"/tools/" + c.slug}>
            {c.label}
          </a>
        ))}
      </div>
      <h1>Source Data Forensics Checker</h1>
      <p>
        Drop any published <code>.xlsx</code>, <code>.csv</code>, or{" "}
        <code>.tsv</code> Source Data file to check for identical columns under
        different labels, exact constant shifts, affine-scaled noisy curves
        (filtered by second-difference correlation), and fuel-cell{" "}
        <code>P = J × V</code> mismatches. Everything runs locally in your
        browser.
      </p>
      <SourceDataChecker />
      <h2>What this checks</h2>
      <ul>
        <li>
          <strong>Exact duplicates:</strong> non-monotonic columns with
          different headers matching to zero error across 15+ points.
        </li>
        <li>
          <strong>Constant offsets:</strong> differently labeled series shifted
          by a single constant (<code>y₂ = y₁ + c</code>) across every row.
        </li>
        <li>
          <strong>Affine curve scaling:</strong> series satisfying{" "}
          <code>y₂ = a·y₁ + b</code> with <code>R² &gt; 0.99999</code> and
          second-difference correlation <code>r &gt; 0.999</code>, avoiding
          smooth theoretical lines.
        </li>
        <li>
          <strong>Joule&apos;s Law (P = J × V):</strong> polarization sheets
          where reported power density deviates from current density times
          voltage by more than 2%.
        </li>
      </ul>
      <h2>What to check before reporting</h2>
      <p>
        Matching columns can reflect shared reference baselines, deliberate
        normalization, plotting offsets, or export mistakes. Always compare
        flagged columns against the figure legend, methods section, and any
        published corrections before drawing conclusions.
      </p>
      <article>
        <small>Live open checks</small>
        <h3>
          <a href="/checks">
            Browse {checksData.length} open Source Data &amp; paper checks →
          </a>
        </h3>
        <a href="/challenge">Join the 100-check community challenge →</a>
      </article>
    </div>
  );
}
