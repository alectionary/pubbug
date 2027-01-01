import { buildMetadata } from "@/lib/seo";
import "../library.css";

export const metadata = buildMetadata({
  title: "PubBug library support, privacy and terms",
  description: "How the PubBug plugin reads published papers, handles searches and credits original authors.",
  path: "/library/help",
});

export default function Page() {
  return <article className="pb-library">
    <nav className="pb-library-crumb" aria-label="Breadcrumb">
      <a href="/library">← Open paper library</a>
    </nav>
    <h1>PubBug library support</h1>
    <p>Donncha O’Toole operates PubBug. The free library plugin for ChatGPT and Codex reads public papers without an account. It cannot post comments, upload documents or edit records.</p>
    <h2 id="connect">Connect a reader</h2>
    <p>For a read-only MCP connection, use <code>https://pubbug.org/api/mcp/library</code> with Streamable HTTP and no authentication. The only tool is <code>read_library</code>.</p>
    <p>To install the <a href="https://github.com/dnncha/pubbug/tree/main/plugins/pubbug">PubBug plugin</a> in Codex, run these commands in order, then start a new session.</p>
    <ol>
      <li><code>codex plugin marketplace add https://github.com/dnncha/pubbug.git --sparse .agents/plugins --sparse plugins/pubbug</code></li>
      <li><code>codex plugin add pubbug@pubbug-tools</code></li>
    </ol>
    <h2>Find a source</h2>
    <p>Try “What does Table 2, row 5 of PMC6059460.1 report?” Compare the answer with <a href="/library/PMC6059460.1#table-2-r5">the archived row</a>. A copy may have text only. If the library lacks an article, check the DOI at the publisher, or you might find it on <a href="https://manycopies.org/?view=articles" target="_blank" rel="nofollow noopener noreferrer">Many Copies ↗</a>.</p>
    <p>For help, <a href="https://github.com/dnncha/pubbug/issues/new">open a public support issue</a> with a public paper ID and what went wrong. Leave out personal details. For private concerns, use the <a href="/accountability#private-replies">private reply process</a>.</p>
    <h2 id="privacy">Plugin privacy policy</h2>
    <p>The plugin sends public keywords, paper IDs, phrases, page cursors and section or table references to PubBug when you request a lookup. PubBug’s hosting infrastructure processes network details such as IP addresses to deliver the response. Keep confidential text, patient details and unpublished work out of searches.</p>
    <p>The library endpoint reads PubBug’s own archive. It sends results to your client and saves no copy of your query or conversation after responding. It uses no account, tracking cookie or advertising service. Your client controls chat retention. Remove the plugin to stop future requests and use your client’s history controls to remove saved chats.</p>
    <p>Opening external links or contacting support is separate. GitHub issues are public. PubBug removes private replies from its inbox after 30 days. See <a href="/privacy">site privacy</a> for contributions and backups.</p>
    <h2 id="terms">Terms of use</h2>
    <p>Use the plugin to read published research. Credit the authors and source, link the <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0 licence</a> and identify changes when reusing library text. Check the source’s own terms for material outside the archived copy.</p>
    <p>Copies can change or be withdrawn. They may omit tables, figures, equations or corrections. Verify a claim against the current publication before relying on it. A search result makes no judgment about a paper or its authors.</p>
  </article>;
}
