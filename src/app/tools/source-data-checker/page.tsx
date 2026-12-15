import { calculators } from "@/lib/tools";
import { SourceDataChecker } from "@/components/SourceDataChecker";
import checksData from "../../../../data/checks.json";

export const metadata = {
  title: "Source Data Forensics Checker",
  description:
    "Screen a published .xlsx, .csv, or .tsv Source Data workbook in your browser for exact duplicate columns, constant offsets, affine-scaled noisy curves, and power density discrepancies.",
  alternates: { canonical: "/tools/source-data-checker" },
  openGraph: {
    title: "Source Data Forensics Checker · PubBug",
    description:
      "Drop a supported workbook to scan locally for identical columns, constant shifts, and linear curve scaling.",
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
        Drop a published <code>.xlsx</code>, <code>.csv</code>, or{" "}
        <code>.tsv</code> Source Data file to check for identical columns under
        different labels, approximate offsets, affine-scaled noisy curves
        (filtered by second-difference correlation), and fuel-cell{" "}
        <code>P = J × V</code> mismatches. Everything runs locally in your
        browser.
      </p>
      <p>Each sheet supports up to 50,000 rows and 200 columns. The checker shows up to 60 flags. It uses stored numeric values at browser precision and does not recalculate formulas. Large files can take longer. A screen with no flags cannot rule out errors.</p>
      <SourceDataChecker />
      <h2>What this checks</h2>
      <ul>
        <li>
          <strong>Exact duplicates:</strong> non-monotonic columns with
          different headers and at least ten distinct readings each, matching over at least 15 consecutive shared numeric rows. The comparison covers only the overlap. Header filters exclude likely axes and summaries.
        </li>
        <li>
          <strong>Approximate offsets:</strong> differently labeled series shifted
          by nearly the same amount over the compared range. Check the maximum residual before describing a match.
        </li>
        <li>
          <strong>Affine curve scaling:</strong> positive slopes over at least 25 shared points with{" "}
          <code>y₂ ≈ a·y₁ + b</code> with <code>R² ≥ 0.99999</code> and
          second-difference correlation <code>r ≥ 0.9995</code>, avoiding
          smooth theoretical lines.
        </li>
        <li>
          <strong>Power density (P = J × V):</strong> polarization sheets
          with at least five deviations above 2% and a maximum below 200%. Only the first recognized column set is checked. Confirm matching area units and the current sign. The calculation skips nonpositive power and products below 0.000001 in the reported power units.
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
