import { buildMetadata } from "@/lib/seo";
import s from "@/app/investigations/reading.module.css";

export const metadata = buildMetadata({
  title: "The right to check",
  description: "We built a calculator to check a paper. Someone needed to check the calculator too.",
  path: "/right-to-check",
});

export default function Essay() {
  return <article className={s.page}>
    <small>PubBug · An essay</small>
    <h1>The right to check</h1>
    <p>We built a calculator to check a paper. We had to take it down.</p>
    <p>The paper brought together studies of how well computers read medical images. We thought we could use two of its scores to say what the third score could possibly be. We could have, if the researchers had calculated all three from the same predictions.</p>
    <p>Open the <a href="https://pmc-oa-opendata.s3.amazonaws.com/PMC8027892.1/41746_2021_438_MOESM1_ESM.pdf#page=49">figures on pages 49 to 51</a>. Run your finger down the names on the left. Choi appears on the last page. Try to find that name on the other two.</p>
    <p>That’s all it takes to see why we owed readers <a href="/cases/PB-021#revision">a correction</a>. The rule in our calculator required something the paper never promised.</p>
    <h2>Who gets to ask?</h2>
    <p>In software, a stranger can show up with a bug report. A good one tells you what they tried, what happened and how to see it for yourself. Sometimes the stranger has misunderstood the program. Sometimes the people who wrote it have. You can learn something either way.</p>
    <p>We want to make that ordinary in science. Someone reading a newspaper story should be able to follow a number back to the paper, find the row it came from and ask why the researchers counted one group and left another out. A researcher should be able to answer once, where the next reader will see it.</p>
    <p>AI can help a reader write the few lines of code needed to repeat a calculation. It can also help someone generate a hundred persuasive complaints before a scientist has finished answering the first. The person raising the question owes the researcher some work. Show the source. Try the most plausible innocent explanation. Say what would change your mind.</p>
    <h2>What would earn your trust?</h2>
    <p>Suppose we publish ten mistakes. Did we check eleven papers or ten thousand? Did we choose them because a number already looked odd? How often did the authors have a good explanation? You need those answers to make sense of the ten.</p>
    <p>That’s why we’re keeping <a href="/reports/percentages">the calculations that agree</a> and opening <a href="/second-reading?study=1">a fixed sample of our own findings</a> to review. Bunsen publishes investigations and shares an editor with PubBug. We can correct ourselves. We can’t supply our own independent confirmation.</p>
    <p>We’d like the next paper to arrive with a little more than a number. Give readers <a href="/standard">the evidence, the steps and a way to challenge the result</a>. If the answer changes, keep the old version and show which conclusions changed with it.</p>
    <p>There’s a reward for the reader, too. You may finish a check more confident in the work than when you started. You’ll know exactly why.</p>
    <div className="actions"><a className="cta" href="/second-reading?study=1">Check one of our findings</a></div>
  </article>;
}
