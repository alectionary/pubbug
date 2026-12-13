import { Download } from "lucide-react";
import { repo } from "@/lib/proof";
import manifest from "../../../extension/manifest.json";

export const metadata = {
  title: "PubBug for Chrome | Scientific paper alerts on PubMed and journals",
  description:
    "See published findings as you read papers on PubMed, PMC and supported journals. Open the calculation behind each finding. Paper matching runs locally.",
  alternates: { canonical: "/extension" },
};

export default function Page() {
  return (
    <div className="narrow">
      <h1>See findings &amp; discussions while you read</h1>
      <p>
        PubBug marks papers inline on Google Scholar and PubMed search results
        and displays a clean alert on matching articles across 35+ journal
        sites. Open the executable calculation, read post-publication comments,
        or jump straight into automated checks.
      </p>
      <div className="actions">
        <a className="cta" href="/pubbug-extension.zip" download>
          <Download size={18} />
          Download for Chrome
        </a>
        <a href="#install">Installation instructions</a>
      </div>
      <p>
        <small>
          Desktop Chrome · Version {manifest.version} · Manual installation · No
          account required
        </small>
      </p>
      <div
        style={{
          border: "1px solid #adcbc6",
          borderTop: "4px solid var(--green)",
          borderRadius: 12,
          padding: "18px 22px",
          maxWidth: 440,
          margin: "28px 0",
        }}
      >
        <b style={{ color: "var(--green)" }}>PubBug · 1 finding</b>
        <div>
          <small>PB-003</small>
        </div>
        <p style={{ font: "bold 22px/1.2 Georgia", margin: "8px 0" }}>
          99.7% cannot be a whole-patient count out of 52
        </p>
        <a href="/pcve/PB-003">Inspect calculation ↗</a>
      </div>
      <h2 id="install">Install on desktop Chrome</h2>
      <ol style={{ lineHeight: 1.75, paddingLeft: 22 }}>
        <li>Unzip the download into a folder you can keep.</li>
        <li>
          Open <code>chrome://extensions</code> in Chrome and turn on{" "}
          <b>Developer mode</b>.
        </li>
        <li>
          Choose <b>Load unpacked</b> and select the folder containing{" "}
          <code>manifest.json</code>.
        </li>
        <li>
          Reload any open article tabs. Try{" "}
          <a
            href="https://pubmed.ncbi.nlm.nih.gov/42344379/"
            target="_blank"
            rel="noreferrer"
          >
            this paper on PubMed
          </a>{" "}
          to see the example above.
        </li>
      </ol>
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
