import { JsonLd } from "@/components/JsonLd";
import {
  breadcrumbJsonLd,
  buildMetadata,
  webApplicationJsonLd,
} from "@/lib/seo";
import { Example } from "./Example";
import { WorkflowBuilder } from "./WorkflowBuilder";
import styles from "./page.module.css";

const ciTitle = "CI for science · Check every manuscript revision";
const ciDescription =
  "Catch mismatched percentages, p-values and means before you submit. Run PubBug on each push and pull request in your GitHub or GitLab repository.";

export const metadata = buildMetadata({
  title: ciTitle,
  description: ciDescription,
  path: "/ci",
  ogImage: "/api/og/page-ci",
});

export default function Page() {
  const revision = process.env.PUBBUG_SHA || process.env.VERCEL_GIT_COMMIT_SHA || "";
  return <div className={styles.page}>
    <JsonLd
      data={[
        webApplicationJsonLd({
          name: "PubBug CI for Science",
          description: ciDescription,
          path: "/ci",
          category: "DeveloperApplication",
          operatingSystem: "GitHub Actions, GitLab CI",
        }),
        breadcrumbJsonLd([
          { name: "PubBug", path: "/" },
          { name: "CI for science", path: "/ci" },
        ]),
      ]}
    />
    <section className={styles.hero}>
      <div>
        <p className={styles.label}>CI for science</p>
        <h1>Check every manuscript revision</h1>
        <p className={styles.lead}>A coauthor changes a count. The old percentage stays in the abstract. PubBug flags the line on GitHub or GitLab so you can fix it before you submit.</p>
        <a className={styles.start} href="#setup">Set up GitHub Actions or GitLab CI</a>
        <p className={styles.alternative}>Working with a PDF? <a href="/notebook">Compare drafts privately</a></p>
      </div>
      <Example/>
    </section>
    <div className={styles.guide}>
      <section id="setup">
        <h2>Check changes on GitHub or GitLab</h2>
        <p>Choose your repository host and enter the path to one draft. PubBug checks arithmetic, p-values, some means and study design issues such as overlap between training and test groups. Each run shows new, repeated and missing flags.</p>
        <WorkflowBuilder revision={revision} />
        <p className={styles.note}>The draft stays on your runner during the check. PubBug receives no manuscript text. Anyone who can view the run can see counts, check types and line numbers. Your host’s usage limits and charges may apply.</p>
      </section>
      <section>
        <h2>Try it with two commits</h2>
        <p>Push “3 of 8 (75.0%) responded.” in a test file. Look for a new percentage flag. Change 75.0% to 37.5% and push again. You should see one matching calculation and one flag no longer detected.</p>
        <p>A green check means at least one calculation matched and none raised a flag. It can’t establish that the data or conclusions are sound. A failed run tells you whether a calculation needs review, no calculations were recognized, or the check couldn’t run.</p>
        <details>
          <summary>Which revisions and file formats does PubBug check?</summary>
          <p>Pushes compare with the previous tip of the branch. Pull requests compare the proposed merge with the base branch. GitLab merge requests compare against the start of the merge request diff. Runs without an earlier file show current results only.</p>
          <p>Use a UTF-8 Markdown, text, LaTeX, Quarto (.qmd) or R Markdown (.Rmd) file up to 200,000 characters. For Jupyter (.ipynb), PubBug reads Markdown cells only, up to 200,000 characters in a notebook of at most 10 MB and 10,000 cells. It skips fenced blocks in Quarto, R Markdown and Jupyter. It never runs code or expands macros or included files. Rewording or deleting a passage can also make a flag disappear.</p>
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
