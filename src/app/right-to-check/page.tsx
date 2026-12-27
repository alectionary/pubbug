import { buildMetadata } from "@/lib/seo";
import s from "./essay.module.css";

export const metadata = buildMetadata({
  title: "The right to check",
  description: "We built a calculator to check a paper. Someone needed to check the calculator too.",
  path: "/right-to-check",
});

export default function Essay() {
  return <article className={s.essay}>
    <span className={s.eyebrow}>PubBug · An essay</span>
    <h1>The right to check</h1>
    <p>We built a calculator to check a paper, then had to take it down.</p>
    <p>The paper pooled medical-imaging studies. We assumed two metrics bounded a third; they would have, had all three used the same predictions.</p>
    <p>Open the <a href="https://pmc-oa-opendata.s3.amazonaws.com/PMC8027892.1/41746_2021_438_MOESM1_ESM.pdf#page=49">figures on pages 49 to 51</a> and scan the names on the left. Choi sits on page 51, absent from the first two.</p>
    <p>That cost us <a href="/cases/PB-021#revision">a correction</a>: our calculator assumed something the paper never promised.</p>
    <h2>Who gets to ask?</h2>
    <p>In software, any stranger can file a bug report showing what they ran, what broke, and how to reproduce it. Whether the user or the authors misread the code, everyone learns.</p>
    <p>Science should work the same way. Any reader should trace a headline figure back to its table row and ask why a group was excluded; authors should answer once, where every future reader sees it.</p>
    <p>AI can write five lines of code to replay a table, or flood a scientist with a hundred slick complaints before they answer the first. Critics owe real homework: cite the source, test the strongest benign explanation, and state what would change your mind.</p>
    <h2>What would earn your trust?</h2>
    <p>Suppose we publish ten errors. Did we check eleven papers or ten thousand? Did we pick odd-looking figures? How often did authors have a sound reply? Without those answers, ten means nothing.</p>
    <p>So we publish <a href="/reports/percentages">the calculations that agree</a> and open <a href="/second-reading?study=1">a fixed sample of our own findings</a> to review. Bunsen and PubBug share an editor: we can correct ourselves, yet cannot certify ourselves.</p>
    <p>The next paper should arrive with more than a number: <a href="/standard">evidence, steps, and a way to challenge it</a>. When an answer shifts, preserve the old version and flag every downstream claim.</p>
    <p>Readers gain too: you may finish a check trusting the paper more than when you began, and knowing why.</p>
    <div className={s.ctaRow}><a className="cta" href="/second-reading?study=1">Check one of our findings</a></div>
  </article>;
}
