import examples from "../../../../data/benchmark-regressions.json";
import { inspect } from "../../notebook/check";
import s from "../../ci/page.module.css";

export const metadata = {
  title: "How well does PubBug catch numerical errors?",
};
const source = "https://github.com/dnncha/pubbug/blob/6a38f86";
export default function Benchmark() {
  return (
    <article className={s.guide}>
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
