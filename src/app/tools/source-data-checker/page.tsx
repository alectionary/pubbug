import { calculators } from "@/lib/tools";
import { SourceDataChecker } from "@/components/SourceDataChecker";
import { PrivacyBadge } from "@/components/SurfaceChrome";
import { JsonLd } from "@/components/JsonLd";
import {
  breadcrumbJsonLd,
  buildMetadata,
  webApplicationJsonLd,
} from "@/lib/seo";
import checksData from "../../../../data/checks.json";

export const metadata = buildMetadata({
  title: "Source data forensics checker (.xlsx, .csv, .tsv)",
  description:
    "Screen published .xlsx, .csv, or .tsv Source Data workbooks locally in your browser for duplicate columns, constant offsets, affine-scaled curves, and P = J × V errors.",
  path: "/tools/source-data-checker",
  ogTitle: "Source Data Forensics Checker · PubBug",
  ogDescription:
    "Drop a supported workbook to scan locally for identical columns, constant shifts, and linear curve scaling.",
  ogImage: {
    url: "/api/og/tool-source-data-checker",
    width: 1200,
    height: 630,
    type: "image/png",
    alt: "Source Data Forensics Checker on PubBug",
  },
});

export default function Page() {
  return (
    <div className="narrow">
      <JsonLd
        data={[
          webApplicationJsonLd({
            name: "PubBug Source Data Forensics Checker",
            description:
              "Browser-local forensics checker for published .xlsx, .csv, and .tsv Source Data workbooks.",
            path: "/tools/source-data-checker",
            featureList: [
              "Exact duplicate column detection",
              "Approximate constant offset detection",
              "Affine-scaled noisy curve screening",
              "Fuel-cell power density (P = J × V) verification",
            ],
          }),
          breadcrumbJsonLd([
            { name: "PubBug", path: "/" },
            { name: "Tools", path: "/tools" },
            { name: "Source Data Checker", path: "/tools/source-data-checker" },
          ]),
        ]}
      />
      <nav className="breadcrumb-bar" aria-label="Breadcrumb">
        <a href="/tools">Tools</a>
        <span aria-hidden="true">/</span>
        <span className="breadcrumb-id">Source Data Forensics</span>
      </nav>
      <div className="eyebrow-row">
        <PrivacyBadge boundary="local-browser" />
        <span className="pill">Up to 50,000 rows × 200 cols</span>
      </div>
      <h1>Source data forensics checker</h1>
      <p className="page-lead">
        Drop a published <code>.xlsx</code>, <code>.csv</code>, or{" "}
        <code>.tsv</code> Source Data file to detect duplicate columns, constant offsets, affine-scaled noisy curves, and fuel-cell{" "}
        <code>P = J × V</code> mismatches locally in your browser.
      </p>
      <div className="tool-links" aria-label="Switch tool">
        <a aria-current="page" href="/tools/source-data-checker">
          Source Data
        </a>
        {calculators.map((c) => (
          <a key={c.slug} href={"/tools/" + c.slug}>
            {c.label}
          </a>
        ))}
      </div>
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
      <p><a href="/outcomes#workbooks">Run a comparison from a published workbook</a> or <a href="/tools/duplicate-spectrum-checker">compare two spectra</a>.</p>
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
            Browse {checksData.length} open Source Data &amp; paper checks
          </a>
        </h3>
        <a href="/checks">Review published source data</a>
      </article>
    </div>
  );
}
