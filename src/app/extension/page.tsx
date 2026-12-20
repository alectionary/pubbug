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
import { CopyUrlButton } from "./CopyUrlButton";

export const metadata = buildMetadata({
  title: "Chrome extension for PubMed and Google Scholar",
  description:
    "See PubBug findings inline on Google Scholar, PubMed, Europe PMC, arXiv and 35+ journal sites, with a local watchlist and unread badge. Matching stays in your browser.",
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
              "Browser extension that shows reproducible PubBug findings inline on Google Scholar, PubMed, PMC, arXiv, and 35+ scientific journal sites, with a private local watchlist and ambient unread badge.",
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
            <span className="pill">Chrome v{manifest.version}</span>
          </div>
          <h1>See research checks while you read</h1>
          <p className="page-lead" style={{ marginBottom: 0 }}>
            See questions, corrections and replies on Google Scholar, PubMed, arXiv and journal pages. Watch any paper locally with an ambient unread badge in the toolbar — stored only in your browser.
          </p>
        </div>
        <div className="actions">
          <a href="/screen">Check a Zotero library without installing anything</a>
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
          <div className="ext-preview" style={{ marginBottom: 0, width: "100%" }}>
            <div className="ext-preview-head">
              <b>PubBug · 1 case</b>
              <span>PB-003 · 1 unread</span>
            </div>
            <p className="ext-preview-title">
              99.7% cannot be a whole-patient count out of 52
            </p>
            <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "center" }}>
              <a href="/cases/PB-003">Inspect calculation ↗</a>
              <span className="pill">Watch paper</span>
            </div>
          </div>
        </div>
        <div className="card" style={{ marginBottom: 0 }} id="install">
          <h2 style={{ marginTop: 0, fontSize: 18 }}>Install on desktop Chrome</h2>
          <ol style={{ lineHeight: 1.65, paddingLeft: 20, margin: "8px 0 0", fontSize: 14 }}>
            <li>Unzip the download into a folder you can keep.</li>
            <li>
              Open <code>chrome://extensions</code>{" "}
              <CopyUrlButton value="chrome://extensions" label="Copy URL" /> and turn on{" "}
              <b>Developer mode</b>.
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
              </a>. Click <b>Watch paper</b> in the popup to track updates locally.
            </li>
          </ol>
        </div>
      </div>
      <p>
        Pin PubBug in Chrome’s Extensions menu to spot the ambient unread badge when a watched paper changes and to check any paper even without an alert. To update, overwrite the files in that folder and click Reload on{" "}
        <code>chrome://extensions</code>.
      </p>
      <h2>Which papers are covered?</h2>
      <p>
        Works on Google Scholar, PubMed, Europe PMC, Semantic Scholar, PMC,
        arXiv, bioRxiv, medRxiv and major publishers including Nature, Science,
        Cell, The Lancet, NEJM, JAMA, BMJ, Circulation, JACC, PLOS, Springer,
        Elsevier/ScienceDirect, Oxford, Wiley, Cambridge, Taylor &amp; Francis,
        SAGE, IEEE, ACS, MDPI and eLife. Missing metadata or index gaps can hide
        a match. An alert flags one claim or discussion, not the whole paper.
      </p>
      <a href={repo + "/blob/main/extension/manifest.json"}>
        See all supported sites
      </a>
      <h2 id="privacy">Privacy and permissions</h2>
      <p>
        Matching stays in your browser. PubBug reads article IDs on supported
        sites and adds links to matching findings. It keeps no browsing history
        and sends no paper IDs during automatic checks.
      </p>
      <p>
        Your <b>Watch paper</b> list, snapshots, and unread badge updates stay strictly in{" "}
        <code>chrome.storage.local</code> inside your browser. Watched DOIs are never uploaded to PubBug servers; each 12-hour refresh downloads the public index and compares it locally on your device.
      </p>
      <p>
        Chrome stores the public index and its update time. It refreshes every
        12 hours, plus on install, browser startup and manual refresh. Those
        downloads reveal your IP address to PubBug and its host.
      </p>
      <p>
        Clicking a finding opens its page on PubBug. Clicking “Check this paper”
        sends that paper’s ID to the <a href="/audit">paper checker</a>.
      </p>
      <a href={repo + "/tree/main/extension"}>Read the extension source</a>
    </div>
  );
}
