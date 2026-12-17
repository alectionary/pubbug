import { notFound } from "next/navigation";
import { FirstAudit } from "@/components/FirstAudit";
import { feature, workbook } from "@/lib/challenge";
import { leads } from "@/lib/checks";
import { JsonLd } from "@/components/JsonLd";
import { breadcrumbJsonLd, buildMetadata } from "@/lib/seo";

export const metadata = buildMetadata({
  title: "Guided paper audit · Inspect Figure 1G spectra",
  description:
    "Walk through a real published Source Data audit: inspect the offset between two XPS spectra in Feng et al. (2024) Figure 1G and check the original workbook.",
  path: "/start",
  ogImage: {
    url: "/api/og/challenge",
    width: 1200,
    height: 630,
    type: "image/png",
    alt: "Guided Paper Audit on PubBug",
  },
});

export default function Page() {
  const check = leads.find(c => c.slug === feature);
  if (!check) notFound();
  return (
    <div className="narrow first-audit">
      <JsonLd
        data={breadcrumbJsonLd([
          { name: "PubBug", path: "/" },
          { name: "Guided audit", path: "/start" },
        ])}
      />
      <nav className="breadcrumb-bar" aria-label="Breadcrumb">
        <a href="/cases">Cases</a>
        <span aria-hidden="true">/</span>
        <span className="breadcrumb-id">2-minute guided audit</span>
      </nav>
      <div className="page-head">
        <div>
          <div className="eyebrow-row">
            <span className="pill pill-verified">Guided audit · 2 min</span>
            <span className="pill">Feng et al. · Nature Communications 2024</span>
          </div>
          <h1>What explains the offset between the two spectra?</h1>
          <p className="page-lead" style={{ marginBottom: 0 }}>
            Figure 1G compares La-Cu HS and Cu HS from the published spreadsheet. PubBug computes the exact row-by-row differences; the open question is how the traces were measured and displayed.
          </p>
        </div>
        <div className="actions">
          <a className="run" href="/notebook">
            Check your own paper →
          </a>
        </div>
      </div>
      <FirstAudit doi={check.doi} location={check.location} source={workbook} />
      <p>Source data from <a href={check.source} target="_blank" rel="noreferrer">Feng et al., Nature Communications (2024) ↗</a>. Figure 1G, columns C to F, rows 2 to 502. Adapted under <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>.</p>
      <div className="actions">
        <a href={"/cases/" + feature}>See the discussion →</a>
        <a href="/checks">Choose another question →</a>
      </div>
    </div>
  );
}
