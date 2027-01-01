import { Download } from "lucide-react";
import { JsonLd } from "@/components/JsonLd";
import { buildMetadata, webApplicationJsonLd } from "@/lib/seo";
import { extensionCaseId } from "@/lib/domain/extension-case";
import { unifiedCases } from "@/lib/ledger";
import manifest from "../../../zotero/manifest.json";
import { LibraryDemo } from "./library";
import { Walkthrough } from "./walkthrough";
import { examples } from "./examples";
import s from "./zotero.module.css";

const title = "Check your Zotero references before you cite";
const description = "Try four real papers or use your own bibliography. Match references to PubBug findings, corrections and retractions on your device.";
export const metadata = buildMetadata({ title, description, path: "/zotero" });

export default function ZoteroPage() {
  const cases = unifiedCases(null);
  const records = examples.flatMap(({doi})=>cases.filter(c=>c.doi.toLowerCase()===doi).map(c=>({
    id:extensionCaseId(c), keys:[doi], doi, title:c.title, status:c.status, paperTitle:c.paperTitle
  })));
  return <div className={s.page}>
    <JsonLd data={webApplicationJsonLd({
      name:manifest.name, path:"/zotero", description, softwareVersion:manifest.version,
      downloadUrl:"https://pubbug.org/pubbug-zotero.xpi", operatingSystem:"Zotero 11"
    })}/>
    <div className={s.intro}>
      <div>
        <div className={s.kicker}>PubBug for Zotero 11</div>
        <h1>Before you cite</h1>
        <p>One study reports 99.7% of 52 patients. Could that be right? Try the numbers, then check your own references.</p>
        <Walkthrough/>
      </div>
      <div className={s.install}>
        <a className="cta" href="/pubbug-zotero.xpi" download><Download size={16} aria-hidden="true"/> Download for Zotero</a>
        <a href="#install">Install version {manifest.version}</a>
      </div>
    </div>
    <LibraryDemo records={records}/>
    <section className={s.guide} id="install">
      <div>
        <div className={s.kicker}>In Zotero 11</div>
        <h2>Check a collection in place</h2>
        <a className="run" href="/pubbug-zotero.xpi" download><Download size={15} aria-hidden="true"/> Get the plugin (.xpi)</a>
      </div>
      <ol>
        <li>In Zotero, open <b>Tools → Plugins</b>. Use the gear menu to install the downloaded .xpi file.</li>
        <li>Select papers in your collection. Right-click and choose <b>Check references with PubBug</b>. Open a result to inspect the evidence. Use <b>Copy public matches</b> to share the titles and links with a coauthor.</li>
        <li>For ongoing checks, right-click a column heading and enable <b>PubBug</b>. Select a paper to see its checks and reader discussion in the item pane.</li>
      </ol>
    </section>
    <p className={s.note}>The plugin fetches the public index at startup and hourly. If refresh fails it uses the last available index or a limited bundled copy. Matching stays in Zotero. Opening a record sends its ID to PubBug. <a href="/extension#zotero">Using Zotero on the web?</a> <a href="/compare/pubpeer">Compare with PubPeer’s Zotero plugin</a>.</p>
  </div>;
}
