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
        <h1 className={styles.title}>See research checks while you read</h1>
        <p className={styles.lead}>
          See questions, corrections and replies on Google Scholar, PubMed, arXiv and journal pages. Your watchlist stays in this browser. Choosing “Check this paper” sends the paper ID to PubBug.
        </p>
        <div className={styles.actionBar}>
          <a className="cta" href="/pubbug-extension.zip" download>
            <Download size={15} aria-hidden="true" />
            Download for Chrome
          </a>
          <a className="run" href="#install">
            Install steps
          </a>
          <a className={styles.subtleLink} href="/screen">
            <span>Screen Zotero without installing</span>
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
                  <span className={styles.watchPill}>Watch paper</span>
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
                . Click <b>Watch paper</b> in the popup to track updates locally.
              </span>
            </li>
          </ol>
        </section>
      </div>

      <p className={styles.pinNote}>
        Pin PubBug in Chrome’s Extensions menu to spot the ambient unread badge when a watched paper changes and to check any paper even without an alert. To update, overwrite the files in that folder and click Reload on{" "}
        <code>chrome://extensions</code>.
      </p>

      <div className={styles.infoGrid}>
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
