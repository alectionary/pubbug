import { Download } from "lucide-react";
import { PrivacyBadge } from "@/components/SurfaceChrome";
import { repo } from "@/lib/proof";
import manifest from "../../../extension/manifest.json";
import { JsonLd } from "@/components/JsonLd";
import {
  breadcrumbJsonLd,
  buildMetadata,
  webApplicationJsonLd,
} from "@/lib/seo";

export const metadata = buildMetadata({
  title: "Chrome Extension for PubMed, Google Scholar & Journals",
  description:
    "See reported paper bugs inline while browsing Google Scholar, PubMed, Europe PMC, arXiv, and 35+ journal sites. Matching runs locally.",
  path: "/extension",
  ogImage: {
    url: "/api/og/page-extension",
    width: 1200,
    height: 630,
    type: "image/png",
    alt: "PubBug Chrome Extension for PubMed and Google Scholar",
  },
});

export default function Page() {
  return (
    <div className="narrow">
      <JsonLd
        data={[
          webApplicationJsonLd({
            name: "PubBug for Chrome",
            description:
              "Browser extension that surfaces reproducible PubBug findings inline on Google Scholar, PubMed, PMC, arXiv, and 35+ scientific journal sites.",
            path: "/extension",
            category: "BrowserApplication",
            operatingSystem: "Chrome (Desktop)",
            softwareVersion: manifest.version,
            downloadUrl: "https://pubbug.org/pubbug-extension.zip",
          }),
          breadcrumbJsonLd([
            { name: "PubBug", path: "/" },
            { name: "Chrome extension", path: "/extension" },
          ]),
        ]}
      />
      <nav className="breadcrumb-bar" aria-label="Breadcrumb">
        <a href="/tools">Tools</a>
        <span aria-hidden="true">/</span>
        <span className="breadcrumb-id">Browser extension</span>
      </nav>
      <div className="page-head">
        <div>
          <div className="eyebrow-row">
            <PrivacyBadge boundary="local-browser" />
            <span className="pill">Chrome v{manifest.version} · No account</span>
          </div>
          <h1>See paper bugs right on PubMed and Google Scholar</h1>
          <p className="page-lead" style={{ marginBottom: 0 }}>
            Flagged papers show a quiet inline alert on Google Scholar, PubMed, arXiv, and 35+ journal sites. Matching runs locally against the bundled index.
          </p>
        </div>
        <div className="actions">
          <a className="run" href="#install">
            Install steps
          </a>
          <a className="cta" href="/pubbug-extension.zip" download>
            <Download size={16} aria-hidden="true" />
            Download for Chrome
          </a>
        </div>
      </div>

      <div className="comparison-grid">
        <div className="card" style={{ marginBottom: 0 }}>
          <span className="pill">Inline alert preview</span>
          <div className="ext-preview" style={{ marginTop: 12, marginBottom: 0, width: "100%" }}>
            <div className="ext-preview-head">
              <b>PubBug · 1 case</b>
              <span>PB-003</span>
            </div>
            <p className="ext-preview-title">
              99.7% cannot be a whole-patient count out of 52
            </p>
            <a href="/cases/PB-003">Inspect calculation ↗</a>
          </div>
        </div>
        <div className="card" style={{ marginBottom: 0 }} id="install">
          <span className="pill pill-verified">4-step setup</span>
          <h2 style={{ marginTop: 10, fontSize: 18 }}>Install on desktop Chrome</h2>
          <ol style={{ lineHeight: 1.65, paddingLeft: 20, margin: "8px 0 0", fontSize: 14 }}>
            <li>Unzip the download into a folder you can keep.</li>
            <li>
              Open <code>chrome://extensions</code> and turn on <b>Developer mode</b>.
            </li>
            <li>
              Choose <b>Load unpacked</b> and pick the folder with <code>manifest.json</code>.
            </li>
            <li>
              Reload an article tab, e.g.{" "}
              <a
                href="https://pubmed.ncbi.nlm.nih.gov/42344379/"
                target="_blank"
                rel="noreferrer"
              >
                this PubMed paper ↗
              </a>.
            </li>
          </ol>
        </div>
      </div>
      <p>
        Pin PubBug from Chrome’s Extensions menu to check a paper even when
        there’s no alert. To update the extension itself, replace the files in
        the same folder and click Reload in Chrome’s extension manager.
      </p>
      <h2>Which papers are covered?</h2>
      <p>
        PubBug runs inline on Google Scholar, PubMed, Europe PMC, Semantic
        Scholar, PMC, arXiv, bioRxiv, medRxiv, and major publisher domains
        including Nature, Science, Cell, The Lancet, NEJM, JAMA, BMJ, Circulation,
        JACC, PLOS, Springer, Elsevier/ScienceDirect, Oxford, Wiley, Cambridge,
        Taylor &amp; Francis, SAGE, IEEE, ACS, MDPI and eLife. Missing metadata
        or gaps in the index can mean no alert. A match flags a specific claim
        or discussion, not the entire paper.
      </p>
      <a href={repo + "/blob/main/extension/manifest.json"}>
        See all supported sites
      </a>
      <h2 id="privacy">Privacy and permissions</h2>
      <p>
        Matching happens in your browser. PubBug reads article identifiers on
        supported sites and adds links to matching findings. It keeps no
        browsing history and sends no paper identifiers during automatic checks.
      </p>
      <p>
        Chrome storage holds the public findings index and its last update time.
        An alarm refreshes the full index every 12 hours. The extension also
        checks on installation, browser startup and manual refresh. These
        requests expose your IP address to PubBug and its hosting provider.
      </p>
      <p>
        Opening a finding sends its link to PubBug. Choosing “Check this paper”
        sends the detected identifier to the <a href="/audit">paper checker</a>.
      </p>
      <a href={repo + "/tree/main/extension"}>Read the extension source</a>
    </div>
  );
}
