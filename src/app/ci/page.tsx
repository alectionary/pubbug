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
  "Catch mismatched percentages, p-values, and means on every GitHub or GitLab push before submission.";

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
        <p className={styles.lead}>A coauthor updates a count; the old percentage stays in the abstract. PubBug flags the mismatch on GitHub or GitLab before you submit.</p>
        <a className={styles.start} href="#setup">Set up GitHub Actions or GitLab CI</a>
        <p className={styles.alternative}>Working with a PDF? <a href="/notebook">Compare drafts privately</a></p>
      </div>
      <Example/>
    </section>
    <div className={styles.guide}>
      <section id="setup">
        <h2>Check changes on GitHub or GitLab</h2>
        <p>Pick your host and draft path. PubBug checks arithmetic, p-values, means, and train/test overlap, reporting new, repeated, and cleared flags per commit.</p>
        <WorkflowBuilder revision={revision} />
        <p className={styles.note}>Drafts stay on your runner; PubBug receives zero manuscript text. Logs show flag counts, check types, and line numbers. Host runner quotas apply.</p>
      </section>
      <section>
        <h2>Try it with two commits</h2>
        <p>Commit “3 of 8 (75.0%) responded.” to trigger a percentage flag, then change 75.0% to 37.5% to clear it.</p>
        <p>Green means at least one calculation passed with zero flags (never proof that underlying data or conclusions hold). Failed runs report review flags, unrecognized calculations, or runner errors.</p>
        <details>
          <summary>Which revisions and file formats does PubBug check?</summary>
          <p>Pushes diff the previous commit, PRs diff the base branch, and GitLab MRs diff the MR start. First runs check current text only.</p>
          <p>Supports UTF-8 Markdown, text, LaTeX, Quarto (.qmd), and R Markdown (.Rmd) up to 200,000 characters, plus Jupyter (.ipynb) Markdown cells (200,000 characters, 10 MB, 10,000 cells). Skips fenced code blocks; never runs code or expands macros/includes. Editing or deleting text can also clear flags.</p>
          <a href="https://github.com/dnncha/pubbug#ci-for-science">Run locally for a detailed report</a>
        </details>
      </section>
      <section>
        <h2>After publication</h2>
        <p><a href="/?papers=1">Find the published paper</a> to follow reader checks, replies, and corrections. Private CI runs stay off the public record.</p>
      </section>
    </div>
  </div>;
}
