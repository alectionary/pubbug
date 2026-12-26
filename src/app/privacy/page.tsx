import { buildMetadata } from "@/lib/seo";

export const metadata = buildMetadata({
  title:"Privacy when contributing to PubBug",
  description:"What readers can see, what PubBug keeps and how to send evidence privately.",
  path:"/privacy",
});

export default function Page() {
  return <article className="narrow">
    <h1>Before you post</h1>
    <p className="page-lead">A comment is public. If only the editor should read your evidence, use the private form on the finding.</p>
    <h2>Writing a draft</h2>
    <p>The editor can restore a draft in this tab after a reload. Anyone with access to this tab could read it. On a shared computer, discard your draft before leaving. A preview doesn’t publish anything.</p>
    <p>On Bunsen, continuing to PubBug transfers the draft to the PubBug editor for review. Check the quote and source there before posting.</p>
    <h2 id="byline">Choosing your byline</h2>
    <p>Choose a pseudonym when creating an account. No email is required. Save the name and password somewhere safe. There’s no email reset.</p>
    <p>With your name selected, readers can follow your byline to your public profile. Choose <strong>Publish anonymously</strong> to display “Anonymous” instead. PubBug keeps the link to your account for review. This does not guarantee anonymity. Details in your text, source links or repeated examples can identify you.</p>
    <p>An author response is self-declared. Anyone who can read the thread can see the response and any details you include.</p>
    <h2>What happens after posting</h2>
    <p>Posts appear immediately as unverified. People can search, cite and save them in feeds. PubBug sends public evidence to OpenAI for automated review without your account details. The text itself is part of that evidence. <a href="/moderation">Read how moderation works</a>.</p>
    <p>Posting can add the paper to your <a href="/me">watchlist</a> in this browser and in your account. RSS links for watched papers and searches contain the identifiers or search terms you chose. Your feed reader can see them.</p>
    <h2 id="private">Private evidence and concerns</h2>
    <p>Open a <a href="/cases">finding</a> and choose “Respond to this finding”. The private form goes to Donncha, who runs PubBug. For a concern about a comment, paste its record link. Email is optional. Keep the receipt.</p>
    <p>The inbox keeps messages for 30 days. Backups may last longer. Private messages stay separate from public replies and automated reviews. Leave out patient details, confidential files and links that grant access to restricted data. <a href="/accountability#private-replies">Who reads the inbox</a>.</p>
    <h2>Checking a draft paper</h2>
    <p>The free <a href="/author-review">manuscript check</a> runs in your browser. You decide whether to send text to an AI provider. Online paper lookups contact public indexes. Only send published titles to Crossref.</p>
  </article>;
}
