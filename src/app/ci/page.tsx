import { Copy } from "@/components/Submit";
import { manuscriptWorkflow } from "@/lib/manuscript-workflow";
import { Example } from "./Example";
import styles from "./page.module.css";

export const metadata = {
  title: "CI for science · Check every manuscript revision",
  description: "Catch mismatched percentages, p-values and means before you submit. Run PubBug on each push and pull request in your paper’s GitHub repository.",
  alternates: { canonical: "/ci" },
};

export default function Page() {
  const workflow = manuscriptWorkflow(process.env.PUBBUG_SHA || process.env.VERCEL_GIT_COMMIT_SHA || "");
  return <div className={styles.page}>
    <section className={styles.hero}>
      <div>
        <p className={styles.label}>CI for science</p>
        <h1>Check every manuscript revision</h1>
        <p className={styles.lead}>A coauthor changes a count. The old percentage stays in the abstract. PubBug flags the line on GitHub so you can fix it before you submit.</p>
        <a className={styles.start} href="#setup">Set up GitHub Actions</a>
        <p className={styles.alternative}>Working with a PDF? <a href="/notebook">Compare drafts privately</a></p>
      </div>
      <Example/>
    </section>
    <div className={styles.guide}>
      <section id="setup">
        <h2>Run PubBug on every push and pull request</h2>
        <p>PubBug checks arithmetic, reported p-values and some means against sample sizes. Each run shows which flags are new, which recur and which disappeared.</p>
        <ol>
          <li>Save the workflow as <code>.github/workflows/pubbug.yml</code> in your paper’s repository.</li>
          <li>Set <code>DRAFT</code> to the path of one Markdown, plain text or LaTeX file from the repository root. The default is <code>manuscript.md</code>.</li>
          <li>Commit and push. Open <strong>Actions → PubBug</strong> on GitHub and select the latest run.</li>
        </ol>
        <div className={styles.workflow}>
          <div className="actions">
            <Copy label="Copy workflow" value={workflow}/>
            <a download="pubbug.yml" href={"data:text/yaml;charset=utf-8," + encodeURIComponent(workflow)}>Download pubbug.yml</a>
          </div>
          <details>
            <summary>View workflow</summary>
            <pre><code>{workflow}</code></pre>
          </details>
        </div>
        <p className={styles.note}>The draft stays on your GitHub runner during the check. PubBug receives no manuscript text. Anyone who can view the run can see counts, check types and line numbers. GitHub’s usage limits and charges may apply.</p>
      </section>
      <section>
        <h2>Try it with two commits</h2>
        <p>Push “3 of 8 (75.0%) responded.” in a test file. Look for a new percentage flag. Change 75.0% to 37.5% and push again. You should see one matching calculation and one flag no longer detected.</p>
        <p>A green check means at least one calculation matched and none raised a flag. It can’t establish that the data or conclusions are sound. A failed run tells you whether a calculation needs review, no calculations were recognized, or the check couldn’t run.</p>
        <details>
          <summary>Which revisions and file formats does PubBug check?</summary>
          <p>Pushes compare with the previous tip of the branch. Pull requests compare the proposed merge with the base branch. Manual runs and runs without an earlier file show current results only.</p>
          <p>Use a UTF-8 .md, .txt or .tex file up to 200,000 characters. PubBug reads the source directly and won’t expand macros or included files. Rewording or deleting a passage can also make a flag disappear.</p>
          <a href="https://github.com/dnncha/pubbug#ci-for-science">Run locally for a detailed report</a>
        </details>
      </section>
      <section>
        <h2>After publication</h2>
        <p><a href="/?papers=1">Find the published paper</a> to follow reader checks, replies and corrections. Private checks stay separate from the public record.</p>
      </section>
    </div>
  </div>;
}
