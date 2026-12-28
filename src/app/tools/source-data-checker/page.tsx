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
import s from "@/components/SourceDataChecker.module.css";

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
    <div className={s.page}>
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
      <nav className={s.breadcrumb} aria-label="Breadcrumb">
        <a href="/tools">Tools</a>
        <span aria-hidden="true">/</span>
        <span className={s.breadcrumbId}>Source Data</span>
      </nav>
      <div className={s.eyebrow}>
        <PrivacyBadge boundary="local-browser" />
        <span className={s.metaPill}>Up to 50,000 rows × 200 cols</span>
      </div>
      <h1 className={s.title}>Source data checker</h1>
      <p className={s.lead}>
        Drop a <code>.xlsx</code>, <code>.csv</code>, or <code>.tsv</code> file to check for duplicate columns, constant shifts, rescaled curves, and power-density (<code>P = J × V</code>) mismatches in your browser.
      </p>
      <SourceDataChecker initialDoi={initialDoi} />
      <h2 className={s.sectionHeading}>What this checks</h2>
      <ul className={s.infoList}>
        <li>
          <strong>Exact duplicates:</strong> non-monotonic columns with different headers, at least 10 distinct values, and 15 consecutive matching shared rows. Likely axis and summary headers are skipped.
        </li>
        <li>
          <strong>Constant offsets:</strong> differently labeled series shifted by a nearly fixed amount across their overlap. Inspect the largest residual before concluding a match.
        </li>
        <li>
          <strong>Rescaled curves:</strong> positive slopes over at least 25 shared points matching <code>y₂ ≈ a·y₁ + b</code> with <code>R² ≥ 0.99999</code> and second-difference correlation <code>r ≥ 0.9995</code>, excluding smooth theoretical curves.
        </li>
        <li>
          <strong>Power density (P = J × V):</strong> polarization sheets with at least 5 deviations above 2% and a maximum gap under 200% on the first matching column set. Confirm area units and current sign. Nonpositive power values and products below 0.000001 are skipped.
        </li>
      </ul>
      <p className={s.lead}><a href="/outcomes#workbooks">Try a published workbook</a> or <a href="/tools/duplicate-spectrum-checker">compare two spectra</a>.</p>
      <h2 className={s.sectionHeading}>Before you report a match</h2>
      <p className={s.lead}>
        Matching columns can reflect a shared baseline, normal scaling, plotting offsets, or an export slip. Check the figure legend, methods, and published corrections first.
      </p>
      <article className={s.promoCard}>
        <small>Open checks</small>
        <h3>
          <a href="/checks">
            Browse {checksData.length} open paper and source-data checks
          </a>
        </h3>
        <a href="/checks">Open checks</a>
      </article>
      <h2 className={s.sectionHeading}>Other tools</h2>
      <nav className={s.toolLinks} aria-label="Switch tool">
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
