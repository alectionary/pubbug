import examples from "../../../../data/benchmark-regressions.json";
import { JsonLd } from "@/components/JsonLd";
import { articleJsonLd, breadcrumbJsonLd, buildMetadata } from "@/lib/seo";
import { inspect } from "../../notebook/check";
import s from "./benchmark.module.css";

const benchmarkTitle = "How well does PubBug catch numerical errors?";
const benchmarkDescription =
  "Replay local manuscript checks on 456 corrected papers and published regression examples. See what matched and what was missed.";

export const metadata = buildMetadata({
  title: benchmarkTitle,
  description: benchmarkDescription,
  path: "/author-review/benchmark",
  ogType: "article",
  ogImage: "/api/og/page-author-review",
});
const source = "https://github.com/dnncha/pubbug/blob/6a38f86";
export default function Benchmark() {
  return (
    <article className={s.guide}>
      <JsonLd
        data={[
          articleJsonLd({
            headline: benchmarkTitle,
            description: benchmarkDescription,
            path: "/author-review/benchmark",
            imageUrl: "/api/og/page-author-review",
            section: "Benchmark",
          }),
          breadcrumbJsonLd([
            { name: "PubBug", path: "/" },
            { name: "Pre-submission review", path: "/author-review" },
            { name: "Benchmark", path: "/author-review/benchmark" },
          ]),
        ]}
      />
      <a className={s.backLink} href="/author-review">← Review a manuscript</a>
      <h1 className={s.title}>Which mistakes can PubBug catch?</h1>
      <p>
        Two percentages can be right while the headcount is wrong. In one study,
        13 of 259 participants were in the first group, leaving 246, yet an
        earlier version reported 244 for the remaining group.
      </p>
      <p>
        The percentage check accepted 244 of 259 as 94.2%. We added a group-sum
        check to verify that subgroups account for everyone.
      </p>
      <section className={s.section}>
        <h2>Try the published examples</h2>
        <p>
          Open each reconstructed pair to see the local scanner’s flags and the
          assumptions behind each example.
        </p>
        {examples.map((e) => (
          <details key={e.notice} className={s.workflow}>
            <summary>{e.location}</summary>
            <div className={s.workflowBody}>
              <p>{e.basis}</p>
              <div className={s.pairGrid}>
                {[e.before, e.after].map((text, n) => {
                  const result = inspect([text], false);
                  const flags = result.flags.filter((f) => f.label !== "Wording");
                  return (
                    <div key={text} className={s.pairCard}>
                      <strong>{n === 0 ? "Before" : "After"}</strong>
                      <blockquote>{text}</blockquote>
                      <p>
                        {flags.length
                          ? flags.map((f) => f.reason).join(" ")
                          : result.matches.length
                            ? "A calculation matched. No numerical flags."
                            : "No numerical check matched."}
                      </p>
                    </div>
                  );
                })}
              </div>
              <div className={s.links}>
                <a href={"https://pmc.ncbi.nlm.nih.gov/articles/" + e.notice + "/"}>
                  Read the correction
                </a>
              </div>
            </div>
          </details>
        ))}
      </section>
      <section className={s.section}>
        <h2>What happened on 456 papers with corrections?</h2>
        <div className={s.statRow}>
          <div className={s.statCell}>
            <strong>456</strong>
            <span>Corrected papers replayed</span>
          </div>
          <div className={s.statCell}>
            <strong>89 → 171</strong>
            <span>Papers flagged</span>
          </div>
          <div className={s.statCell}>
            <strong>5 → 61</strong>
            <span>Hit a corrected location</span>
          </div>
        </div>
        <p>
          Replaying the initial local checks on published extracts flagged 89
          papers, 5 of which hit a passage or cell a journal later corrected.
        </p>
        <p>
          Adding Bunsen’s checks raised flagged papers to 171, with 61 hitting a
          corrected location. In 49 of those 61, at least one corrected
          replacement passage or table drew no flag on its own.
        </p>
        <p>
          For example, one table listed a median age of 10 with an interquartile
          range of 13 to 17. The{" "}
          <a href="https://pmc.ncbi.nlm.nih.gov/articles/PMC10393530/">
            correction
          </a>{" "}
          changed that to a median of 13 and an interval of 10 to 17.
        </p>
        <p>
          These are location matches: a flag can point to another value in the
          same passage, and we have not measured the false-alarm rate.
        </p>
        <p>
          Bunsen built these rules on the public examples, and some corrections
          are non-numerical. This replay measures coverage on known material and
          excludes the AI review.
        </p>
        <div className={s.links}>
          <a href="https://github.com/dnncha/pubbug/blob/main/data/benchmark-manuscripts.json">
            Inspect both runs
          </a>
          <a href="https://bunsen.science/benchmark/natural/">
            Read how the papers were selected
          </a>
        </div>
      </section>
      <section className={s.section}>
        <h2>What the first run missed</h2>
        <p>
          Across 19 PubBug excerpts, the scanner flagged 8, missed 1, and
          returned no answer on 10. Short excerpts often omit the context needed
          to test an assumption, or flag a different number in the same passage.
        </p>
        <p>
          In a separate check, the scanner flagged all 4 reconstructed
          discrepancies and cleared their paired controls, though 1 simplified a
          unit conversion whose original formatting it could not parse.
        </p>
        <p>
          It also separated 500 planted errors from 500 controls across four
          templates. These regression tests do not predict how often PubBug will
          catch a serious error in an unseen manuscript.
        </p>
        <p>
          This test covers local numerical checks only, using examples seen by
          the developers. Independent reviewers have not yet tested the full
          workflow on unseen papers.
        </p>
        <div className={s.links}>
          <a href={source + "/docs/benchmark.md"}>
            Reproduce the first run or score another checker
          </a>
        </div>
      </section>
    </article>
  );
}
