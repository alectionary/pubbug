import { ArrowRight, Download } from "lucide-react";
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
        <div className={styles.eyebrowRow}>
          <span className={styles.eyebrowPill}>Chrome v{manifest.version}</span>
          <a className={styles.eyebrowPillMuted} href="#privacy">
            Local matching · Private watchlist
          </a>
        </div>
        <h1 className={styles.title}>Ask about a paper as you read</h1>
        <p className={styles.lead}>
          Read questions, replies and checks on PubMed, Google Scholar, arXiv and journal pages. Even if nobody has checked a paper, you can open the PubBug icon and choose <b>Ask about this paper</b> to draft a question.
        </p>
        <div className={styles.actionBar}>
          <a className="cta" href="/pubbug-extension.zip" download>
            <Download size={15} aria-hidden="true" />
            Download for Chrome
          </a>
          <a className="run" href="#install">
            Install steps
          </a>
          <a className={styles.subtleLink} href="#zotero">
            <span>Get PubBug for Zotero</span>
            <ArrowRight size={14} aria-hidden="true" />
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
                    <span className={styles.popupDot} aria-hidden="true" />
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
              <span>Unzip the download into a folder you can keep.</span>
            </li>
            <li className={styles.stepItem}>
              <span className={styles.stepNumber} aria-hidden="true">2</span>
              <span>
                Open{" "}
                <span className={styles.inlineChip}>
                  <code>chrome://extensions</code>
                  <CopyUrlButton value="chrome://extensions" label="Copy URL" />
                </span>{" "}
                and turn on <b>Developer mode</b>.
              </span>
            </li>
            <li className={styles.stepItem}>
              <span className={styles.stepNumber} aria-hidden="true">3</span>
              <span>
                Choose <b>Load unpacked</b> and pick the folder with{" "}
                <code>manifest.json</code>.
              </span>
            </li>
            <li className={styles.stepItem}>
              <span className={styles.stepNumber} aria-hidden="true">4</span>
              <span>
                Reload an article tab, e.g.{" "}
                <a
                  href="https://pubmed.ncbi.nlm.nih.gov/42344379/"
                  target="_blank"
                  rel="noreferrer"
                >
                  this PubMed paper ↗
                </a>
                . Click the PubBug icon and choose <b>Ask about this paper</b>. Nothing is posted until you submit.
              </span>
            </li>
          </ol>
        </section>
      </div>

      <p className={styles.pinNote}>
        Pin PubBug in Chrome’s Extensions menu for quick access. Choose <b>Watch paper</b> to see updates in your browser. To update the extension, replace the files in its folder and click Reload on{" "}
        <code>chrome://extensions</code>.
      </p>

      <div className={styles.infoGrid}>
        <section className={styles.infoCard} id="zotero" aria-labelledby="zotero-heading">
          <h2 id="zotero-heading">See discussions in Zotero 11</h2>
          <p>Find papers with questions, replies or checks across your library. Open the PubBug section of an item to read recent posts or ask a question.</p>
          <p><a className="cta" href="/pubbug-zotero.xpi" download><Download size={15} aria-hidden="true"/> Download for Zotero</a></p>
          <p>In Zotero, open Tools → Plugins. Use the gear menu to install the downloaded file. Right-click a column heading and select PubBug to see counts in the items list.</p>
          <p>The plugin downloads the public index at startup and once an hour. It matches identifiers on your device. Your library stays in Zotero. Opening a paper or post sends that ID to PubBug.</p>
          <h3>Prefer a bookmark?</h3>
          <p>
            Copy the bookmarklet below. Create a browser bookmark called <b>Ask PubBug</b> on your bookmarks bar and paste the code into its URL field.
          </p>
          <div>
            <CopyUrlButton value={askBookmark} label="Copy bookmarklet" />
          </div>
          <p>
            Open the paper’s journal page from Zotero, or open a single item in the Zotero web library. Click <b>Ask PubBug</b> to draft a question in a new tab.
          </p>
          <p>
            The bookmark looks for a single DOI in the article metadata or Zotero’s DOI links. It sends only that ID, with no page address, browsing history or selected text.
          </p>
          <details>
            <summary>Inspect or copy the bookmark code</summary>
            <code style={{ overflowWrap: "anywhere" }}>{askBookmark}</code>
          </details>
        </section>

        <section className={styles.infoCard} aria-labelledby="library-heading">
          <h2 id="library-heading">Discuss one paper from a Zotero export</h2>
          <p>
            If the page blocks bookmarklets or you have several papers, export the items as BibTeX or RIS. Drop the file into the reference screener and choose one ID.
          </p>
          <p>
            Select <b>Start discussion</b> to open just that paper. The file stays in your browser. Choose <b>Screen papers</b> only if you want to send the full list of IDs for checks.
          </p>
          <div className={styles.infoFooter}>
            <a className={styles.infoLink} href="/screen">
              Open reference screener
              <ArrowRight size={14} aria-hidden="true" />
            </a>
          </div>
        </section>

        <section className={styles.infoCard} aria-labelledby="coverage-heading">
          <h2 id="coverage-heading">Which papers are covered?</h2>
          <p>
            Works on Google Scholar, PubMed, Europe PMC, Semantic Scholar, PMC,
            arXiv, bioRxiv, medRxiv and major publishers including Nature, Science,
            Cell, The Lancet, NEJM, JAMA, BMJ, Circulation, JACC, PLOS, Springer,
            Elsevier/ScienceDirect, Oxford, Wiley, Cambridge, Taylor &amp; Francis,
            SAGE, IEEE, ACS, MDPI and eLife. Missing metadata or index gaps can hide
            a match. An alert flags one claim or discussion, not the whole paper.
          </p>
          <div className={styles.infoFooter}>
            <a className={styles.infoLink} href={repo + "/blob/main/extension/manifest.json"}>
              See all supported sites
              <ArrowRight size={14} aria-hidden="true" />
            </a>
          </div>
        </section>

        <section className={styles.infoCard} id="privacy" aria-labelledby="privacy-heading">
          <h2 id="privacy-heading">Privacy and permissions</h2>
          <p>
            Matching stays in your browser. PubBug reads article IDs on supported
            sites and adds links to matching findings. It keeps no browsing history
            and sends no paper IDs during automatic checks.
          </p>
          <p>
            Chrome saves your watchlist and unread updates in this browser. The extension compares the list with a public index on your device.
          </p>
          <p>
            Chrome stores the public index and its update time. It refreshes every
            12 hours, plus on install, browser startup and manual refresh. Those
            downloads reveal your IP address to PubBug and its host.
          </p>
          <p>
            Choosing <b>Ask about this paper</b> or <b>Run automated checks</b> sends that paper’s ID to PubBug. The extension never includes your selected text in a link.
          </p>
          <div className={styles.infoFooter}>
            <a className={styles.infoLink} href={repo + "/tree/main/extension"}>
              Read the extension source
              <ArrowRight size={14} aria-hidden="true" />
            </a>
          </div>
        </section>
      </div>
    </div>
  );
}
