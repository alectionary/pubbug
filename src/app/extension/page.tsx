import { Download } from "lucide-react";
import { repo } from "@/lib/proof";
import manifest from "../../../extension/manifest.json";
import { JsonLd } from "@/components/JsonLd";
import {
  breadcrumbJsonLd,
  buildMetadata,
  webApplicationJsonLd,
} from "@/lib/seo";
import { CopyUrlButton } from "./CopyUrlButton";
import styles from "./extension.module.css";

const askBookmark = String.raw`javascript:(()=>{
  const zotero = /^(www\.)?zotero\.org$/.test(location.hostname);
  const selector = zotero ? 'a[href^="https://doi.org/"]' : 'head meta[name="citation_doi" i], head meta[name="dc.identifier.doi" i], head meta[name="prism.doi" i]';
  const ids = new Set();
  for (const node of document.querySelectorAll(selector)) {
    const id = (zotero ? node.href : node.content).trim().toLowerCase().replace(/^(doi:\s*|https?:\/\/(dx\.)?doi\.org\/)/, "");
    if (/^10\.\d{4,9}\/[-._;()/:a-z0-9]+$/.test(id)) ids.add(id);
  }
  if (ids.size !== 1) return window.alert("No single DOI found. Open the paper on the journal site or paste its DOI at pubbug.org/screen.");
  window.open("https://pubbug.org/paper/" + encodeURIComponent([...ids][0]) + "?ask=1#compose-comment", "_blank", "noopener,noreferrer");
})()`.replace(/\n\s*/g, "");

export const metadata = buildMetadata({
  title: "PubBug for Zotero, PubMed and Google Scholar",
  description:
    "Ask about a paper from PubMed, Google Scholar, arXiv or a journal page. Read replies and see checks as you browse. Match your Zotero library locally.",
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
    <div className={styles.page}>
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
      <nav className={styles.breadcrumb} aria-label="Breadcrumb">
        <a href="/tools">Tools</a>
        <span aria-hidden="true">/</span>
        <span>Browser extension</span>
      </nav>
      <header className={styles.hero}>
        <h1 className={styles.title}>Ask about a paper as you read</h1>
        <p className={styles.lead}>
          See questions, replies, and checks inline on PubMed, Google Scholar, Europe PMC, bioRxiv, arXiv, and journal sites. On unchecked papers, click the PubBug icon to <b>Run live check here</b> for instant retraction and Statcheck screening or pick <b>Ask about this paper</b> to start a thread.
        </p>
        <p className={styles.eyebrowRow}>
          <span>Chrome &amp; Firefox v{manifest.version}</span>
          <span aria-hidden="true">·</span>
          <a href="#privacy">Local matching and private watchlist</a>
        </p>
        <div className={styles.actionBar}>
          <a className="cta" href="/pubbug-extension.zip" download>
            <Download size={15} aria-hidden="true" />
            Download for Chrome
          </a>
          <a className="run" href="/pubbug-firefox.xpi" download>
            <Download size={15} aria-hidden="true" />
            Download for Firefox (.xpi)
          </a>
          <a className="run" href="#install">
            Install steps
          </a>
          <a className={styles.subtleLink} href="/zotero">
            <span>Try PubBug for Zotero</span>
          </a>
          <a className={styles.subtleLink} href="/pubpeer-alternatives">
            <span>Compare with PubPeer</span>
          </a>
        </div>
      </header>

      <div className={styles.showcaseGrid}>
        <div className={styles.showcaseCard} aria-label="Extension popup preview">
          <div className={styles.browserFrame}>
            <div className={styles.browserBar}>
              <span className={styles.windowDots} aria-hidden="true">
                <span />
                <span />
                <span />
              </span>
              <span className={styles.urlBar}>pubmed.ncbi.nlm.nih.gov/42344379/</span>
            </div>
            <div className={styles.browserBody}>
              <div className={styles.mockArticleLines} aria-hidden="true">
                <span />
                <span />
                <span />
              </div>
              <div className={styles.popupCard}>
                <div className={styles.popupHead}>
                  <span className={styles.popupBrand}>
                    PubBug · 1 case
                  </span>
                  <span className={styles.popupUnread}>PB-003 · 1 unread</span>
                </div>
                <p className={styles.popupTitle}>
                  99.7% cannot be a whole-patient count out of 52
                </p>
                <div className={styles.popupFooter}>
                  <a className={styles.popupLink} href="/cases/PB-003">
                    Inspect calculation ↗
                  </a>
                  <a className={styles.watchPill} href="/paper/10.1055%2Fa-2870-7457?ask=1#compose-comment">Ask about this paper ↗</a>
                </div>
              </div>
            </div>
          </div>
        </div>

        <section className={styles.installCard} id="install" aria-labelledby="install-heading">
          <h2 id="install-heading" className={styles.cardTitle}>
            Install on desktop Chrome
          </h2>
          <ol className={styles.stepList}>
            <li className={styles.stepItem}>
              <span className={styles.stepNumber} aria-hidden="true">1</span>
              <span>Unzip into a permanent folder.</span>
            </li>
            <li className={styles.stepItem}>
              <span className={styles.stepNumber} aria-hidden="true">2</span>
              <span>
                Open{" "}
                <span className={styles.inlineChip}>
                  <code>chrome://extensions</code>
                  <CopyUrlButton value="chrome://extensions" label="Copy URL" />
                </span>{" "}
                and enable <b>Developer mode</b>.
              </span>
            </li>
            <li className={styles.stepItem}>
              <span className={styles.stepNumber} aria-hidden="true">3</span>
              <span>
                Click <b>Load unpacked</b> and select the folder containing{" "}
                <code>manifest.json</code>.
              </span>
            </li>
            <li className={styles.stepItem}>
              <span className={styles.stepNumber} aria-hidden="true">4</span>
              <span>
                Reload any article, e.g.{" "}
                <a
                  href="https://pubmed.ncbi.nlm.nih.gov/42344379/"
                  target="_blank"
                  rel="noreferrer"
                >
                  this PubMed paper ↗
                </a>
                , click the PubBug icon, and pick <b>Ask about this paper</b>. Nothing posts until you submit.
              </span>
            </li>
          </ol>
        </section>
      </div>

      <p className={styles.pinNote}>
        Pin PubBug in Chrome and click <b>Watch paper</b> for update alerts. Update by overwriting the folder and clicking Reload in{" "}
        <code>chrome://extensions</code>.
      </p>

      <div className={styles.infoGrid}>
        <section className={styles.infoCard} id="zotero" aria-labelledby="zotero-heading">
          <h2 id="zotero-heading">Check references in Zotero 11</h2>
          <p>Select papers and right-click <b>Check references with PubBug</b> to see indexed retractions, corrections and discussions.</p>
          <p><a href="/zotero">Try four real references before installing →</a></p>
          <p><a className="cta" href="/pubbug-zotero.xpi" download><Download size={15} aria-hidden="true"/> Download for Zotero</a></p>
          <p>Install via Tools → Plugins (gear menu), then right-click a column header to enable PubBug counts.</p>
          <p>Refreshes the public index at startup and hourly; matches stay local in Zotero until you open a paper.</p>
          <h3>Prefer a bookmark?</h3>
          <p>
            Copy the bookmarklet into a new <b>Ask PubBug</b> bookmark URL.
          </p>
          <div>
            <CopyUrlButton value={askBookmark} label="Copy bookmarklet" />
          </div>
          <p>
            Click <b>Ask PubBug</b> on any journal page or Zotero web item to draft a question. Sends one DOI only (no URL, history, or selection).
          </p>
          <details>
            <summary>Inspect or copy the bookmark code</summary>
            <code style={{ overflowWrap: "anywhere" }}>{askBookmark}</code>
          </details>
        </section>

        <section className={styles.infoCard} aria-labelledby="library-heading">
          <h2 id="library-heading">Discuss one paper from a Zotero export</h2>
          <p>
            Export BibTeX or RIS, drop it in the screener, and pick one ID. Your file stays in this browser; <b>Start discussion</b> sends only that ID, while <b>Screen papers</b> sends the full list.
          </p>
          <div className={styles.infoFooter}>
            <a className={styles.infoLink} href="/screen">
              Open reference screener
            </a>
          </div>
        </section>

        <section className={styles.infoCard} aria-labelledby="coverage-heading">
          <h2 id="coverage-heading">Which papers are covered?</h2>
          <p>
            Google Scholar, PubMed, Europe PMC, Semantic Scholar, PMC, arXiv,
            bioRxiv, medRxiv, Nature, Science, Cell, The Lancet, NEJM, JAMA, BMJ,
            Circulation, JACC, PLOS, Springer, Elsevier/ScienceDirect, Oxford,
            Wiley, Cambridge, Taylor &amp; Francis, SAGE, IEEE, ACS, MDPI, and
            eLife. Metadata gaps can miss papers; alerts cover one claim, never
            a whole paper.
          </p>
          <div className={styles.infoFooter}>
            <a className={styles.infoLink} href={repo + "/blob/main/extension/manifest.json"}>
              See all supported sites
            </a>
          </div>
        </section>

        <section className={styles.infoCard} id="privacy" aria-labelledby="privacy-heading">
          <h2 id="privacy-heading">Privacy and permissions</h2>
          <p>
            Matching runs locally with zero browsing history or automatic ID
            uploads. Watchlists, unread counts, and the public index live in
            Chrome storage.
          </p>
          <p>
            The index refreshes every 12 hours, on install, startup, and manual
            sync (exposing your IP to PubBug and its host). Only clicking{" "}
            <b>Ask about this paper</b> or <b>Run automated checks</b> sends a
            paper ID; selected text is never sent.
          </p>
          <div className={styles.infoFooter}>
            <a className={styles.infoLink} href={repo + "/tree/main/extension"}>
              Read the extension source
            </a>
          </div>
        </section>
      </div>
    </div>
  );
}
