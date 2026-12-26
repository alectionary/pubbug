import { buildMetadata } from "@/lib/seo";

export const metadata = buildMetadata({
  title:"Privacy when contributing to PubBug",
  description:"What readers can see, what PubBug keeps and how to send evidence privately.",
  path:"/privacy",
});

export default function Page() {
  return <article className="narrow">
    <h1>Before you post</h1>
    <p className="page-lead">Comments are public. For editor-only evidence, use the private form on any finding.</p>
    <h2>Writing a draft</h2>
    <ul>
      <li>Drafts auto-save in this tab across reloads. Discard on shared devices. Previews never publish.</li>
      <li>Continuing from Bunsen copies your draft here; verify quotes and sources before posting.</li>
    </ul>
    <h2 id="byline">Choosing your byline</h2>
    <ul>
      <li><strong>Pseudonyms:</strong> No email required. Save your login; there is no email reset.</li>
      <li><strong>Byline:</strong> Named posts link to your profile. <strong>Publish anonymously</strong> displays “Anonymous” while keeping the account link for moderation. Details, links, or repeated examples can still identify you.</li>
      <li><strong>Author replies:</strong> Self-declared and public.</li>
    </ul>
    <h2>What happens after posting</h2>
    <ul>
      <li>Posts publish immediately as unverified in search, citations, and feeds.</li>
      <li>Public evidence (your text, no account details) goes to OpenAI for review. <a href="/moderation">Moderation policy</a>.</li>
      <li>Posting can watch the paper on <a href="/me">/me</a> (browser and account). Watchlist and search RSS URLs include your IDs or terms, visible to your feed reader.</li>
    </ul>
    <h2 id="private">Private evidence and concerns</h2>
    <ul>
      <li>On any <a href="/cases">finding</a>, open “Respond to this finding”. Messages go to Donncha (PubBug’s operator). Paste a record link to flag a comment. Email optional; save your receipt.</li>
      <li>The inbox deletes messages after 30 days (backups may persist) and stays off public threads and AI reviews. Omit patient data, confidential files, and restricted links. <a href="/accountability#private-replies">Inbox access</a>.</li>
    </ul>
    <h2>Checking a draft paper</h2>
    <p>The free <a href="/author-review">manuscript check</a> runs locally in your browser; you choose any AI sharing. Lookups hit public indexes; send only published titles to Crossref.</p>
  </article>;
}
