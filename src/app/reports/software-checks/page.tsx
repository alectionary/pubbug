import { JsonLd } from "@/components/JsonLd";
import { articleJsonLd, breadcrumbJsonLd, buildMetadata } from "@/lib/seo";
import s from "../trust-in-science/report.module.css";

const reportTitle = "Four ways the same data gave different answers";
const reportDescription =
  "Four Python packages gave reversed answers on identical inputs. Inspect the calculations, proposed fixes, and checks against published papers.";

export const metadata = buildMetadata({
  title: reportTitle,
  description: reportDescription,
  path: "/reports/software-checks",
  ogType: "article",
  ogImage: "/api/og/page-reports-software-checks",
});

export default function Report() {
  return (
    <article className={s.report}>
      <JsonLd
        data={[
          articleJsonLd({
            headline: reportTitle,
            description: reportDescription,
            path: "/reports/software-checks",
            imageUrl: "/api/og/page-reports-software-checks",
            datePublished: "2026-12-26",
            section: "Reports",
          }),
          breadcrumbJsonLd([
            { name: "PubBug", path: "/" },
            { name: "Reports", path: "/directory" },
            { name: "Software checks", path: "/reports/software-checks" },
          ]),
        ]}
      />
      <div className={s.byline}>PubBug · Software checks · 26 December 2026</div>
      <h1>Four ways the same data gave different answers</h1>
      <p className={s.deck}>Sample A has nine of each of two species. Sample B has 17 of one and 1 of the other. Which is more diverse?</p>
      <p>Draw two without replacement: 81 of 153 pairs differ in Sample A versus 17 in Sample B. Yet one scikit-bio option ranked Sample B higher.</p>
      <p>We reproduced that reversal and three other package bugs. None caused a known published reversal, and two paper checks held up.</p>

      <div className={s.tableWrap}>
        <table className={s.comparisonTable}>
          <caption>Summary of reproduced package bugs</caption>
          <thead>
            <tr>
              <th scope="col">Package</th>
              <th scope="col">Version</th>
              <th scope="col">Expected</th>
              <th scope="col">Returned</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row"><a href="#simpson">scikit-bio</a></th>
              <td><code>0.7.4</code></td>
              <td><span className={s.goodVal}>0.1111</span></td>
              <td><span className={s.badVal}>0.9477</span></td>
            </tr>
            <tr>
              <th scope="row"><a href="#page">scikit-posthocs</a></th>
              <td><code>0.20.0</code></td>
              <td><span className={s.goodVal}>p = 0.00000649</span></td>
              <td><span className={s.badVal}>p = 0.999998</span></td>
            </tr>
            <tr>
              <th scope="row"><a href="#auc">scikit-survival</a></th>
              <td><code>0.28.0</code></td>
              <td><span className={s.goodVal}>AUC 1</span></td>
              <td><span className={s.badVal}>AUC 0</span></td>
            </tr>
            <tr>
              <th scope="row"><a href="#cox">lifelines</a></th>
              <td><code>0.30.3</code></td>
              <td><span className={s.goodVal}>2 days</span></td>
              <td><span className={s.badVal}>4 days</span></td>
            </tr>
          </tbody>
        </table>
      </div>

      <h2 id="simpson">When 272 becomes 16</h2>
      <p>Under its finite-sample correction, scikit-bio 0.7.4 counts same-species pairs first: 17 × 16 = 272 overflows an unsigned 8-bit integer (max 255) to 16.</p>
      <p>Sample B leaps from 0.1111 to 0.9477, above Sample A’s 0.5294. Using 64-bit integers fixes the rank; the default formula stays unaffected.</p>
      <p>We screened 84 of 89 open-access papers citing the package and index. In a <a href="https://doi.org/10.3390/foods15213902">Foods study</a> using the same release, all 18 matched samples in its <a href="https://pmc-oa-opendata.s3.amazonaws.com/PMC13762766.1/foods-15-03902-s001.zip">supplementary tables</a> matched the default formula to six decimals (none used the finite correction).</p>
      <p>Every sample totaled 39,988, so the correction scales all scores equally without changing ranks. All 27 adjusted p-values reproduced, including 0.01350 (OVX vs. OF44).</p>
      <p><a href="https://github.com/scikit-bio/scikit-bio/pull/2821">Proposed fix for scikit-bio</a> · <a href="#evidence">Repeat the calculations</a></p>
      <p><a className={s.caseLinkCard} href="/cases/scikit-bio-simpson-pair-counts">Open the scikit-bio case →</a></p>

      <h2 id="page">An increasing trend read backwards</h2>
      <p>Page’s test checks whether values rise across ordered groups. Put columns in order C, B, A, each row reading 1, 2, 3; sorting alphabetically flips every rise into a fall.</p>
      <p>scikit-posthocs 0.20.0 did that when sorting a wide table with an explicit category order. Across 10 rows, one-sided p was 0.999998 versus 0.00000649 in a single categorical column (or unsorted).</p>
      <p>On 40 measurements from a <a href="https://itl.nist.gov/div898/software/dataplot/refman1/auxillar/page.htm">NIST reference dataset</a>, relabeling five treatments reverse-alphabetically (added for this test) shifted approximate p from 0.99851 to 0.00187 once declared order returned.</p>
      <p>We screened 77 of 81 recent papers citing the package. A separate search found <a href="https://doi.org/10.1002/nbm.70447">a study using exact Page’s test</a>: 1 of 13,824 arrangements hits score 90 across three rankings, matching reported p &lt; 0.001.</p>
      <p><a href="https://github.com/maximtrp/scikit-posthocs/pull/153">Proposed fix for scikit-posthocs</a></p>
      <p><a className={s.caseLinkCard} href="/cases/scikit-posthocs-page-category-order">Open the scikit-posthocs case →</a></p>

      <h2 id="auc">Six correct comparisons scored as zero</h2>
      <p>In five patients, two events occur by day two (risk score 1) and three occur later (score 0). Every early case outranks every control, so time-dependent AUC should be 1.</p>
      <p>With unsigned 8-bit scores, scikit-survival 0.28.0 returned 0: negating scores to sort wraps -1 to 255, placing zeros first. Casting to float or adding 1 restores all six pairs.</p>
      <p>Eight Europe PMC records named the package and function. Two linked code (<a href="https://github.com/paper-support-materials/llm-driven-survival-prediction/blob/9c4e1625d2630b0218b5357ca081d3ff3e958d41/evaluation/res_evaluation.py#L158-L161">division</a> and <a href="https://github.com/reznik-lab/cachexia/blob/5d63b83a7ca3915949d4a0131e8b0c7ec52f8903/figures/Fig5_nomogram_performance.py#L140-L153">model outputs</a>), both using floats.</p>
      <p>The <a href="https://scikit-survival.readthedocs.io/en/stable/ai_policy.html">project requires human review before PR submission</a>; our tested patch sits in the download, unsubmitted upstream.</p>
      <p><a className={s.caseLinkCard} href="/cases/scikit-survival-unsigned-auc">Open the scikit-survival case →</a></p>

      <h2 id="cox">When waiting zero days changes a prediction</h2>
      <p>In eight observations (six events day two, two day four, zero by day zero), conditioning on surviving to day zero should leave the median unchanged.</p>
      <p>Default Cox regression in lifelines 0.30.3 gave 2 days, versus 4 days conditioned at zero: it carried the first hazard jump backward before day two, then subtracted it. A five-event case shifted 3 days to 4.</p>
      <p>Zero Europe PMC records named both lifelines and this option (text search misses unindexed code). True time-zero events differ and can legitimately shift conditioned estimates.</p>
      <p><a href="https://github.com/CamDavidsonPilon/lifelines/pull/1770">Proposed fix for lifelines</a></p>
      <p><a className={s.caseLinkCard} href="/cases/lifelines-cox-before-first-observation">Open the lifelines case →</a></p>

      <h2 id="follow-up">What changed when we checked the papers?</h2>
      <p>In a <a href="/cases/adhikari-2026-stage-i-survival">liver cancer study</a>, printed age and sex numbers matched a multi-stage cohort; restricting to stage I changed the age result (raw input unavailable).</p>
      <p>A <a href="/cases/dehghan-2025-transplant-survival">transplant study</a> had 17 deaths. Neither comparison could reach significance at reported effects under the PDF model’s usual test; the web abstract names another model.</p>
      <p>In <a href="/cases/oncostat-brier-survival-sign">four survival notebooks</a>, a sign flip scored strong forecasts worse than predicting zero. Tables and discussion also pick different top models on a separate metric unaffected by the fix.</p>
      <p><a href="https://github.com/Oncostat/Unmeasures_nnet/pull/1">Proposed notebook fix</a> · <a href="/reports/software-checks/survival-replays.zip" download>Repeat checks</a> · <a href="/reports/software-checks/survival-sha256.txt">SHA-256</a></p>

      <p>In an <a href="/cases/ocean-oxygen-forecast-smoothing">ocean oxygen forecast study</a>, 7 of 15 plots highlight a non-minimum setting on the labeled metric. Fixing two code counters flips two settings at site 1, leaving all three metrics favoring setting 15.</p>
      <p><a href="/reports/software-checks/ocean-replays.zip" download>Download patches and rerun</a> · <a href="/reports/software-checks/ocean-sha256.txt">SHA-256</a></p>

      <section id="evidence">
        <h2>Check the four examples</h2>
        <p><a href="/reports/software-checks/replays.zip" download>Download examples, patches, and paper checks</a> · <a href="/reports/software-checks/sha256.txt">SHA-256</a></p>
        <p>Tests target specific releases. Text searches miss private code, undocumented options, and missing supplements; citing a package never proves a bug affected a paper. Proposed fixes await release verification.</p>
        <p>OpenAI Codex agents ran tests, repeated checks, and drafted this report. PubBug and Bunsen share an editor; no independent human review is recorded.</p>
      </section>
    </article>
  );
}
