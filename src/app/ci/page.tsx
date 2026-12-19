import { Copy } from "@/components/Submit";
import { manuscriptWorkflow } from "@/lib/manuscript-workflow";

export const metadata = {
  title: "CI for science · Check every manuscript revision",
  description: "Run PubBug on GitHub to catch calculation discrepancies as your manuscript changes.",
  alternates: { canonical: "/ci" },
};

export default function Page() {
  const workflow = manuscriptWorkflow(process.env.PUBBUG_SHA || process.env.VERCEL_GIT_COMMIT_SHA || "");
  return <div className="narrow">
    <p>CI for science</p>
    <h1>Check every manuscript revision</h1>
    <p className="page-lead">A coauthor updates a count but leaves the old percentage in the abstract. PubBug flags the discrepancy on GitHub while you’re still editing.</p>
    <p>Working with a PDF or a passage? <a href="/notebook">Compare drafts privately in your browser</a>.</p>
    <h2>Set up GitHub Actions</h2>
    <ol>
      <li>Save the workflow below as <code>.github/workflows/pubbug.yml</code> in your paper’s repository.</li>
      <li>Replace <code>manuscript.md</code> with the path from your repository root to one UTF-8 Markdown, plain text or LaTeX file, up to 200,000 characters. PubBug reads the source directly and won’t expand macros or included files.</li>
      <li>Commit the workflow. Open the PubBug run under Actions to see the summary. Each push compares against the previous commit at the tip of that branch. Pull requests compare the proposed merge with the base branch.</li>
    </ol>
    <p>GitHub runs the check on its runner. PubBug receives no draft. People with access to the run can see counts, check types and line numbers. GitHub’s usage limits and charges may apply.</p>
    <div className="actions"><Copy label="Copy workflow" value={workflow}/></div>
    <pre style={{overflowX:"auto", whiteSpace:"pre", padding:"1rem", background:"var(--surface)", border:"1px solid var(--line)"}}><code>{workflow}</code></pre>
    <h2>Try two revisions</h2>
    <p>In a test file, commit “3 of 8 (75.0%) responded.” Then change 75.0% to 37.5% and push again. The second run should show one matching calculation and one flag no longer detected.</p>
    <p>PubBug checks recognized arithmetic, reported p-values and some means against sample sizes. A green check says one or more calculations matched and none raised a flag. It can’t establish that the data or conclusions are sound.</p>
    <p>A failed run tells you whether a calculation needs review, no calculations were recognized, or the check couldn’t run. Compare flagged lines with the analysis. Rewording or deleting a passage can also make a flag disappear.</p>
    <p>The first run without an earlier file and manual runs show current results only. For a detailed local report, see the <a href="https://github.com/dnncha/pubbug#ci-for-science">command-line instructions</a>.</p>
    <h2>After publication</h2>
    <p><a href="/?papers=1">Find the published paper</a> to follow reader checks, replies and corrections. Private checks stay separate from the public record.</p>
  </div>;
}
