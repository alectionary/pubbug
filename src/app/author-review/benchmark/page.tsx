import examples from "../../../../data/benchmark-regressions.json";
import { JsonLd } from "@/components/JsonLd";
import { articleJsonLd, breadcrumbJsonLd, buildMetadata } from "@/lib/seo";
import { inspect } from "../../notebook/check";
import s from "../../ci/page.module.css";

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
      <a href="/author-review">← Review a manuscript</a>
      <h1>Which mistakes can PubBug catch?</h1>
      <p>
        Two percentages can both be right while the headcount is wrong. In one
        study, 13 of 259 participants were in the first group. That leaves 246.
        An earlier version reported 244 for the remaining group.
      </p>
      <p>
        The percentage check accepted 244 out of 259 as 94.2%. We added a
        separate check that asks whether the two groups account for everyone.
      </p>
      <section>
        <h2>Try the published examples</h2>
        <p>
          These are short reconstructions. Open each pair to see the current
          local scanner’s numerical flags and the assumptions behind the
          example.
        </p>
        {examples.map((e) => (
          <details key={e.notice} className={s.workflow}>
            <summary>{e.location}</summary>
            <p>{e.basis}</p>
            {[e.before, e.after].map((text, n) => {
              const result = inspect([text], false);
              const flags = result.flags.filter((f) => f.label !== "Wording");
              return (
                <div key={text}>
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
            <a href={"https://pmc.ncbi.nlm.nih.gov/articles/" + e.notice + "/"}>
              Read the correction
            </a>
          </details>
        ))}
      </section>
      <section>
        <h2>What happened on 456 papers with corrections?</h2>
        <p>
          We replayed the local checks on published manuscript extracts. The
          first run flagged 89 papers. In five, a flag touched a passage or
          table cell that a journal later corrected.
        </p>
        <p>
          Adding Bunsen’s checks raised the number of flagged papers to 171. In
          61, a flag touched a corrected location. In 49 of those, at least one
          corresponding replacement passage or table drew no numerical flag when
          tested on its own.
        </p>
        <p>
          For example, one table reported a median age of 10 with the middle
          half of ages between 13 and 17. The{" "}
          <a href="https://pmc.ncbi.nlm.nih.gov/articles/PMC10393530/">
            correction
          </a>{" "}
          gave a median of 13 and an interval of 10 to 17.
        </p>
        <p>
          These are location matches. A flag can concern a different value in
          the same passage. Reviewing more flags also takes time. We haven’t
          measured how many were false alarms.
        </p>
        <p>
          Bunsen developed rules on these public examples. Some corrections
          concern things a numerical check cannot detect. This replay measures
          coverage on familiar material and excludes the AI review.
        </p>
        <a href="https://github.com/dnncha/pubbug/blob/main/data/benchmark-manuscripts.json">
          Inspect both runs
        </a>
        {" · "}
        <a href="https://bunsen.science/benchmark/natural/">
          Read how the papers were selected
        </a>
      </section>
      <section>
        <h2>What the first run missed</h2>
        <p>
          On 19 excerpts from PubBug investigations, the scanner flagged eight,
          missed one and returned no answer for ten. The excerpts can lack the
          context needed to test an assumption. A flag can also concern a
          different number in the passage.
        </p>
        <p>
          In a separate test, the scanner flagged all four reconstructed
          discrepancies and cleared their paired controls. One was a unit
          conversion that we simplified for the test. The scanner could not
          check the original formatting.
        </p>
        <p>
          It also distinguished 500 planted errors from their 500 controls
          across four templates. These examples test regressions. They cannot
          tell us how often PubBug will catch a serious error in your paper.
        </p>
        <p>
          The test covers local numerical checks only. The development team saw
          the examples. Independent reviewers have yet to test the full process
          on unseen papers.
        </p>
        <a href={source + "/docs/benchmark.md"}>
          Reproduce the first run or score another checker
        </a>
      </section>
    </article>
  );
}
