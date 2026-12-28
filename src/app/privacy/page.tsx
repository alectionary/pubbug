import { buildMetadata } from "@/lib/seo";
import s from "./privacy.module.css";

export const metadata = buildMetadata({
  title:"Privacy when contributing to PubBug",
  description:"What readers can see, what PubBug keeps and how to send evidence privately.",
  path:"/privacy",
});

export default function Page() {
  return <article className={s.page}>
    <span className={s.eyebrow}>Privacy</span>
    <h1>Before you post</h1>
    <p className={s.lead}>Comments are public. For editor-only evidence, use the private form on any finding.</p>
    <section className={s.section} id="preprints">
      <h2>Publishing a preprint</h2>
      <p>Draft text stays in this browser tab. When available, session storage keeps the text across reloads until you discard or publish the draft. Reattach files after a reload. Importing sends the public identifier to PubBug and source services. Each published version includes your handle, byline, text, revision note and any attached PDF, including its metadata. Only publish material you have permission to share. Any observations you include become public with the version. Never add identifiable or confidential data.</p>
      <p>If you request validation, PubBug looks up public DOIs with Crossref and Europe PMC and screens embedded images in any attached PDF. Two OpenAI models receive the public abstract, up to 96,000 manuscript characters, observations, source records and the image screen summary. The models do not receive the PDF. Findings appear publicly with that version. Each revision requires a new request.</p>
      <p>Withdrawal replaces every version with a notice. Stored records and copies others downloaded can persist. For rights or privacy issues, <a href="/accountability">contact PubBug</a> with the version link.</p>
    </section>
    <section className={s.section}>
      <h2>Recommendations</h2>
      <p>For you uses follows and findings you open in this browser. It gives more weight to stories you finish and evidence you explore, and shows fewer cards you’ve already seen. Your reading profile stays here. It uses up to 200 recent views and reading actions from the last 14 days. Do Not Track turns off recording these extra signals. Choose “Reset read history” below the findings to clear reads and views. Your follows stay saved.</p>
    </section>
    <section className={s.section}>
      <h2>Writing a draft</h2>
      <ul>
        <li>Drafts auto-save in this tab across reloads. Discard on shared devices. Previews never publish.</li>
        <li>Continuing from Bunsen copies your draft here; verify quotes and sources before posting.</li>
      </ul>
    </section>
    <section className={s.section} id="byline">
      <h2>Choosing your byline</h2>
      <ul>
        <li><strong>Pseudonyms:</strong> No email required. Save your login; there is no email reset.</li>
        <li><strong>Byline:</strong> Named posts link to your profile. <strong>Publish anonymously</strong> displays “Anonymous” while keeping the account link for moderation. Details, links, or repeated examples can still identify you.</li>
        <li><strong>Author replies:</strong> Self-declared and public.</li>
      </ul>
    </section>
    <section className={s.section}>
      <h2>What happens after posting</h2>
      <ul>
        <li>Posts publish immediately as unverified in search, citations, and feeds.</li>
        <li>Public evidence (your text, no account details) goes to OpenAI for review. <a href="/moderation">Moderation policy</a>.</li>
        <li>Posting can watch the paper on <a href="/me">/me</a> (browser and account). Watchlist and search RSS URLs include your IDs or terms, visible to your feed reader.</li>
      </ul>
    </section>
    <section className={s.callout} id="private">
      <h2>Private evidence and concerns</h2>
      <ul>
        <li>On any <a href="/cases">finding</a>, open “Respond to this finding”. Messages go to Donncha (PubBug’s operator). Paste a record link to flag a comment. Email optional; save your receipt.</li>
        <li>The inbox deletes messages after 30 days (backups may persist) and stays off public threads and AI reviews. Omit patient data, confidential files, and restricted links. <a href="/accountability#private-replies">Inbox access</a>.</li>
      </ul>
    </section>
    <section className={s.section}>
      <h2>Checking a draft paper</h2>
      <p>The free <a href="/author-review">manuscript check</a> runs locally in your browser; you choose any AI sharing. Lookups hit public indexes; send only published titles to Crossref.</p>
    </section>
  </article>;
}
