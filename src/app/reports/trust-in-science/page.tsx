import { JsonLd } from "@/components/JsonLd";
import { articleJsonLd, breadcrumbJsonLd, buildMetadata } from "@/lib/seo";
import styles from "./report.module.css";

const reportTitle = "Trust in science · Which findings hold up?";
const reportDescription =
  "We checked 6,192 predictions about 27 findings. Readers picked out many of the strongest results, but the weakest ones drew too much confidence.";

export const metadata = buildMetadata({
  title: reportTitle,
  description: reportDescription,
  path: "/reports/trust-in-science",
  ogType: "article",
  ogImage: "/api/og/page-reports-trust-in-science",
});

const groups = [
  ["Highest", 74, 8],
  ["Middle", 59, 5],
  ["Lowest", 43, 1],
] as const;

export default function TrustReport() {
  return (
    <div className={styles.report}>
      <JsonLd
        data={[
          articleJsonLd({
            headline: reportTitle,
            description: reportDescription,
            path: "/reports/trust-in-science",
            imageUrl: "/api/og/page-reports-trust-in-science",
            datePublished: "2026-12-20",
            section: "Reports",
          }),
          breadcrumbJsonLd([
            { name: "PubBug", path: "/" },
            { name: "Reports", path: "/directory" },
            { name: "Trust in science", path: "/reports/trust-in-science" },
          ]),
        ]}
      />
      <div className={styles.byline}>PubBug report · 20 December 2026</div>
      <h1>Trust in science</h1>
      <p className={styles.deck}>Can readers tell which findings will hold up when someone repeats the experiment?</p>
      <p>Cover the face of a tennis player just after a point. Can you tell from the body alone whether the player won or lost? Now try a second claim. People solve more logic problems correctly when the questions are printed in a font that is hard to read.</p>
      <p>Both findings made it into print. When researchers tried again, the body language result held up. The difficult font result fell short. Readers who saw short accounts of the experiments put the first finding at the very top of a list of 27 and the second near the bottom.</p>
      <p>We went back to <a href="https://osf.io/wg9s3/">the original survey files</a> to see how much credit those readers deserved. We ranked the findings by the confidence readers placed in them, then split the list into equal thirds. Eight of the top nine held up. Just one of the bottom nine did.</p>
      <figure>
        <h2>Readers could spot a difference</h2>
        <div className={styles.row}><span>Confidence</span><span>Mean score</span><span>Replicated</span></div>
        {groups.map(([name, score, count]) => (
          <div className={styles.row} key={name}>
            <strong>{name}</strong><span>{score}%</span>
            <span className={styles.dots}><span aria-hidden="true">{Array.from({ length: 9 }, (_, i) => <i key={i} data-hit={i < count} />)}</span>{count}/9</span>
          </div>
        ))}
        <figcaption>Each filled dot marks one finding that replicated. The score combines a yes or no answer with the reader’s confidence. PubBug grouped the findings after seeing the results. With nine per group, a single result moves the rate by 11 percentage points.</figcaption>
      </figure>
      <p>The biggest miss came at the bottom. Even the weakest third averaged a score of 43%, yet only 11% replicated. At the top the surprise ran the other way. The strongest third scored 74% and 89% replicated. More scepticism would have brought the bottom group closer to its observed rate and pushed the top group further away.</p>
      <h2>Where the 80% comes from</h2>
      <p>In <a href="https://doi.org/10.1177/2515245920919667">their 2020 paper</a>, Suzanne Hoogeveen and colleagues describe readers as expecting about one in five findings to fail. It is tempting to conclude that readers gave the average finding an 80% chance of success. We made that mistake on our first reading.</p>
      <p>Imagine everyone gives each finding a 51% chance. Every finding ends up on the yes side, even though nobody feels much more confident than a coin toss. The same distinction matters here.</p>
      <ul>
        <li><strong>22 of 27 findings (81%)</strong> had an average score above halfway. That is one way to get roughly 80%.</li>
        <li><strong>3,732 of 6,192 answers (60%)</strong> were yes. Each reader made a separate call on each finding they understood.</li>
        <li><strong>58.6%</strong> was the average score across findings after accounting for confidence. The researchers asked people how sure they were of their answer. They converted that rating to a score, so treating it as a probability requires an assumption.</li>
      </ul>
      <p>In the end, <strong>14 of 27 findings (51.9%)</strong> passed the replication test. The repeat experiment had to find a statistically significant effect in the same direction. A miss can happen because an effect is smaller than expected, conditions changed or chance intervened. One miss cannot settle whether a claim is false.</p>
      <p>The average score exceeded the observed rate by about seven percentage points. Two more successes would have erased that gap. Thousands of answers give us a good look at these readers, but we still have only 27 outcomes.</p>
      <h2>What happens when readers read the original abstract?</h2>
      <p>The Amsterdam team gave readers unusually clear summaries. One group also saw an explanation of how strongly the original numbers supported each finding. That group got 67% of its calls right, compared with 58% in our count for summaries alone.</p>
      <p>In a <a href="https://arxiv.org/pdf/2211.03555#page=7">2022 exploratory preprint</a>, Juntao Wang and colleagues gave online workers material from the papers themselves. Across 89 psychology studies, the average forecast was 69%. Only 36 of 89 replicated (40%). Even the lowest group forecast was 58%. This time the readers showed no clear ability to rank the findings.</p>
      <p>That is a much bigger gap. It is hard to say why. The papers, readers and questions all changed. The workers judged whether findings described in an abstract would recur, while the replication project tested a particular experiment. Those can be different bets.</p>
      <h2>Researchers can get it wrong too</h2>
      <p><a href="https://doi.org/10.1371/journal.pone.0248780">Michael Gordon and colleagues</a> combined four forecasting projects covering 103 findings. Researchers’ survey predictions averaged 61%. In markets where people could bet on the results, prices implied 63%. The observed rate was 49%. These projects draw on some of the same replication work as the reader studies, so adding up the samples would count some evidence twice.</p>
      <p>There is a useful counterexample. In a <a href="https://www.nature.com/articles/s41562-024-01961-1">study of social and behavioural research about COVID-19</a>, teams assessed claims from early manuscripts. Before discussion, beginners forecast 66.8% and experienced participants forecast 64.7%. Researchers successfully repeated 19 of the 29 claims they tested, about 66%. Both groups came close overall, yet their forecasts were only weakly related to which individual claims held up.</p>
      <h2>What would count as too little trust?</h2>
      <p>When <a href="https://www.pewresearch.org/wp-content/uploads/sites/20/2026/01/PS_2026.1.15-trust-in-science_report.pdf#page=30">Pew asked Americans</a> whether scientists act in the public interest, 77% expressed at least a fair amount of confidence. Someone can give that answer and still doubt the claim about the font. A scientist acting in good faith can publish a result that fails the next test.</p>
      <p>To find out whether public confidence has fallen too far, we would need to follow both sides over time. Give representative samples of readers comparable sets of new findings, record their odds before the results are known and fund independent repeats. Among claims given a 70% chance, how often does the result come back? Has that changed?</p>
      <p>For now, the clearest lesson from those 27 findings is practical. When someone reports a surprising result, ask what happened the next time someone tried it. The answer was very different for the athlete and the typeface.</p>
      <section>
        <h2>Check our work</h2>
        <p>This is a focused review of forecasts matched to replication outcomes. We chose studies that help distinguish ranking from getting the average right. The samples do not represent all readers or all fields. We recalculated the Hoogeveen results and used the other teams’ published figures.</p>
        <p>Our <a href="/reports/trust.py" download>Python script</a> reads the <a href="https://osf.io/wg9s3/">archived data</a> and follows the <a href="https://osf.io/download/fw36k/">authors’ scoring rules</a>. Run <code>python3 trust.py</code> in an empty folder with internet access and curl installed. The script checks each file against the copy we used. It prints each study, score and outcome.</p>
        <p>After the familiarity and attention checks, 233 people remained. We excluded 99 answers marked as misunderstood. For a yes we added half the confidence rating to 50. For a no we subtracted it. We averaged within each finding first, then gave all 27 findings equal weight. The accuracy figures above count individual correct answers directly. The original paper’s model estimates 59% and 67%.</p>
        <a href="/methodology">How PubBug checks published results</a>
      </section>
    </div>
  );
}
