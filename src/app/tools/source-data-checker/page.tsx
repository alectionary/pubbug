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
  title: "Source data spreadsheet checker (.xlsx, .csv, .tsv)",
  description:
    "Check published .xlsx, .csv, or .tsv Source Data files in your browser for duplicate columns, constant shifts, rescaled curves, and P = J × V errors.",
  path: "/tools/source-data-checker",
  ogTitle: "Source Data Checker · PubBug",
  ogDescription:
    "Drop a spreadsheet to scan in your browser for duplicate columns, constant shifts, and rescaled curves.",
  ogImage: {
    url: "/api/og/tool-source-data-checker",
    width: 1200,
    height: 630,
    type: "image/png",
    alt: "Source Data Forensics Checker on PubBug",
  },
});

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ q?: string | string[] }>;
}) {
  const params = await searchParams;
  const rawQ = Array.isArray(params.q) ? params.q[0] : params.q;
  const initialDoi = rawQ ? rawQ.trim().slice(0, 240) : "";
  return (
    <div className="narrow tool-page">
      <JsonLd
        data={[
          webApplicationJsonLd({
            name: "PubBug Source Data Checker",
            description:
              "Check published .xlsx, .csv, and .tsv Source Data spreadsheets in your browser.",
            path: "/tools/source-data-checker",
            featureList: [
              "Duplicate column detection",
              "Constant offset detection",
              "Rescaled noisy curve screening",
              "Fuel-cell power density (P = J × V) check",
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
        <span className="breadcrumb-id">Source Data</span>
      </nav>
      <div className="eyebrow-row">
        <PrivacyBadge boundary="local-browser" />
        <span className="pill">Up to 50,000 rows × 200 cols</span>
      </div>
      <h1>Source data checker</h1>
      <p className="page-lead">
        This tool focuses on duplicate, shifted, or rescaled curves and power-density (<code>P = J × V</code>) checks in supplementary spreadsheets.
      </p>
      <SourceDataChecker initialDoi={initialDoi} />
      <h2>What this checks</h2>
      <ul>
        <li>
          <strong>Exact duplicates:</strong> non-monotonic columns with different headers and at least 10 distinct values that match across at least 15 shared rows in a row. Only the overlap is compared. Header filters skip likely axes and summary columns.
        </li>
        <li>
          <strong>Constant offsets:</strong> differently labeled series shifted by nearly the same amount across the shared range. Check the largest residual before calling two columns a match.
        </li>
        <li>
          <strong>Rescaled curves (affine scaling):</strong> positive slopes over at least 25 shared points matching <code>y₂ ≈ a·y₁ + b</code> with <code>R² ≥ 0.99999</code> and second-difference correlation <code>r ≥ 0.9995</code>. This filter avoids smooth theoretical curves.
        </li>
        <li>
          <strong>Power density (P = J × V):</strong> polarization sheets with at least 5 deviations over 2% and a largest gap under 200%. Only the first matching column set is checked. Check that area units and current sign match. Nonpositive power values and products below 0.000001 (in reported power units) are skipped.
        </li>
      </ul>
      <p><a href="/outcomes#workbooks">Try a published workbook</a> or <a href="/tools/duplicate-spectrum-checker">compare two spectra</a>.</p>
      <h2>Before you report a match</h2>
      <p>
        Matching columns can come from a shared baseline, normal scaling, plotting offsets, or an export slip. Check the figure legend, methods, and any corrections before you draw a conclusion.
      </p>
      <article>
        <small>Open checks</small>
        <h3>
          <a href="/checks">
            Browse {checksData.length} open paper and source-data checks
          </a>
        </h3>
        <a href="/checks">Open checks</a>
      </article>
      <h2>Other tools</h2>
      <nav className="tool-links" aria-label="Switch tool">
        <a aria-current="page" href="/tools/source-data-checker">
          Source Data
        </a>
        {calculators.map((c) => (
          <a key={c.slug} href={"/tools/" + c.slug}>
            {c.label}
          </a>
        ))}
      </nav>
    </div>
  );
}
