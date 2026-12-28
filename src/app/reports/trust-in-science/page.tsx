import { JsonLd } from "@/components/JsonLd";
import { articleJsonLd, breadcrumbJsonLd, buildMetadata } from "@/lib/seo";
import styles from "./report.module.css";

const reportTitle = "Trust in science · Which findings hold up?";
const reportDescription =
  "We checked 6,192 reader predictions on 27 findings. Readers spotted the strongest results, yet stayed overconfident on the weakest.";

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
      <p className={styles.deck}>Can readers tell which findings will hold up on repeat?</p>
      <p>Cover a tennis player’s face right after a point. Can you tell from the body alone whether they won or lost? Now try another claim: people solve more logic problems in a hard-to-read font.</p>
      <p>Both made it into print. On repeat, body language held up; the difficult font fell short. Readers given brief summaries put tennis first out of 27 and the font near the bottom.</p>
      <p>We returned to <a href="https://osf.io/wg9s3/">the original survey files</a>, ranked all 27 by reader confidence, and split them into thirds. Eight of the top nine held up; one of the bottom nine did.</p>
      <figure>
        <h2>Readers could spot a difference</h2>
        <div className={styles.row}><span>Confidence</span><span>Mean score</span><span>Replicated</span></div>
        {groups.map(([name, score, count]) => (
          <div className={styles.row} key={name}>
            <strong>{name}</strong><span>{score}%</span>
            <span className={styles.dots}><span aria-hidden="true">{Array.from({ length: 9 }, (_, i) => <i key={i} data-hit={i < count} />)}</span>{count}/9</span>
          </div>
        ))}
        <figcaption>Filled dots mark replicated findings; scores blend yes/no calls with confidence. PubBug formed these thirds post hoc (with nine per group, one result shifts the rate 11 points).</figcaption>
      </figure>
      <p>The biggest miss sat at the bottom: 43% mean score, 11% replicated. At the top, the gap flipped: 74% predicted, 89% replicated. Blanket skepticism fixes the bottom third while pushing the top further off.</p>
      <h2>Where the 80% comes from</h2>
      <p>In <a href="https://doi.org/10.1177/2515245920919667">their 2020 paper</a>, Suzanne Hoogeveen and colleagues wrote that readers expected roughly one in five findings to fail. That sounds like an 80% replication forecast. We misread it that way at first.</p>
      <p>Suppose everyone gives every study a 51% chance. All 27 land on yes, even though nobody feels much surer than a coin toss.</p>
      <div className={styles.calloutList}>
        <ul>
          <li><strong>22 of 27 findings (81%)</strong> averaged above halfway, producing the rough 80% headline.</li>
          <li><strong>3,732 of 6,192 answers (60%)</strong> were yes across findings each reader understood.</li>
          <li><strong>58.6%</strong> was the mean confidence-weighted score. Treating converted certainty ratings as probabilities adds an assumption.</li>
        </ul>
      </div>
      <p><strong>14 of 27 findings (51.9%)</strong> replicated with a significant effect in the same direction. A miss can reflect a smaller effect, changed conditions, or chance; one miss does not prove a claim false.</p>
      <p>Scores beat replications by seven points; two more successes close the gap. Thousands of ratings describe these readers well, yet only 27 outcomes exist.</p>
      <h2>What if readers see the original abstract?</h2>
      <p>Hoogeveen’s team wrote clear summaries. Readers also shown how strongly the original numbers backed each claim got 67% right, versus 58% for summaries alone.</p>
      <p>In a <a href="https://arxiv.org/pdf/2211.03555#page=7">2022 exploratory preprint</a>, Juntao Wang and colleagues gave online workers excerpts from 89 psychology papers. Forecasts averaged 69%, 36 of 89 replicated (40%), even the lowest group averaged 58%, and readers lost their ability to rank winners from losers.</p>
      <p>Papers, readers, and questions all shifted. Workers judged whether an abstract’s claim would recur, while replications tested one specific experiment.</p>
      <h2>Researchers can get it wrong too</h2>
      <p><a href="https://doi.org/10.1371/journal.pone.0248780">Michael Gordon and colleagues</a> pooled four projects covering 103 findings: researcher surveys averaged 61%, betting markets 63%, and 49% replicated. Overlapping replications prevent adding these samples to the public studies.</p>
      <p>A <a href="https://www.nature.com/articles/s41562-024-01961-1">COVID-19 behavioural study</a> gives a counterexample. Rating early manuscripts before discussion, beginners averaged 66.8% and veterans 64.7%, matching the 19 of 29 replications (about 66%). Both groups nailed the overall rate yet barely distinguished which individual claims held up.</p>
      <h2>What would count as too little trust?</h2>
      <p>In a <a href="https://www.pewresearch.org/wp-content/uploads/sites/20/2026/01/PS_2026.1.15-trust-in-science_report.pdf#page=30">Pew survey</a>, 77% of Americans had at least fair confidence scientists act in the public interest. You can agree and still doubt the font claim: good-faith work still fails repeat tests.</p>
      <p>Testing whether public trust fell too low requires longitudinal tracking: give representative readers comparable new findings, record odds upfront, and fund independent repeats. Do 70% bets come back 70% of the time, and has that moved?</p>
      <p>For now, the practical rule from these 27 studies is simple. When a surprising finding lands, ask what happened next time someone tried it. The athlete and the typeface answered differently.</p>
      <section>
        <h2>Check our work</h2>
        <p>This focused review separates ranking from calibration on non-representative samples. We recalculated Hoogeveen’s files and cited published totals elsewhere.</p>
        <p>Our <a href="/reports/trust.py" download>Python script</a> fetches the <a href="https://osf.io/wg9s3/">archived data</a> and applies the <a href="https://osf.io/download/fw36k/">authors’ scoring rules</a>. Run <code>python3 trust.py</code> in an empty folder (with curl and internet) to verify hashes and print every study’s score and outcome.</p>
        <p>After familiarity and attention checks, 233 respondents remained, minus 99 misunderstood answers. Yes added half the confidence rating to 50; no subtracted it. We averaged within each finding, then weighted all 27 equally. Accuracy counts individual answers directly (the authors’ model estimates 59% and 67%).</p>
        <a href="/methodology">How PubBug checks published results</a>
      </section>
    </div>
  );
}
