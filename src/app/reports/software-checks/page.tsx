import { JsonLd } from "@/components/JsonLd";
import { articleJsonLd, breadcrumbJsonLd, buildMetadata } from "@/lib/seo";
import s from "../trust-in-science/report.module.css";

const reportTitle = "Four ways the same data gave different answers";
const reportDescription =
  "We changed how four Python packages received the same observations. See the calculations, proposed fixes and checks against published results.";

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
      <p className={s.deck}>One sample has nine individuals of each of two species. Another has seventeen of one and just one of the other. Which is more diverse?</p>
      <p>Pick two individuals at random without putting the first one back. In the evenly split sample, 81 of the 153 possible pairs belong to different species. In the other sample, only 17 do. Yet one setting in scikit-bio gave the uneven sample the higher score.</p>
      <p>We reproduced that reversal and three other errors in statistical software. We could not trace a published reversal to any of these four errors. Two results we could check against the papers held up.</p>

      <h2 id="simpson">When 272 becomes 16</h2>
      <p>In scikit-bio 0.7.4, asking for the finite sample correction makes the program count pairs from the same species first. For the larger group it multiplies 17 by 16. The answer, 272, exceeds the largest number an unsigned eight-bit integer can store, 255. The computer keeps 16.</p>
      <p>That makes the score for the uneven sample jump from 0.1111 to 0.9477, above the even sample’s 0.5294. Storing these counts as 64-bit integers restores the ranking. The default setting uses a different formula and gave the same answers with both storage types.</p>
      <p>We screened 84 full texts from 89 open-access records that mentioned the package and a relevant diversity measure. A <a href="https://doi.org/10.3390/foods15213902">study in Foods</a> named the same release. We matched 18 samples in its <a href="https://pmc-oa-opendata.s3.amazonaws.com/PMC13762766.1/foods-15-03902-s001.zip">supplementary tables</a> by ID. All 18 scores matched the default formula to six decimal places. None matched the finite correction.</p>
      <p>Each sample had the same total count, 39,988. Applying the correction correctly would multiply every score by the same factor, leaving their ranks unchanged. We recovered all 27 adjusted p-values in the comparison table, including 0.01350 for the Simpson comparison between the OVX and OF44 groups. That result survives this check.</p>
      <p><a href="https://github.com/scikit-bio/scikit-bio/pull/2821">Proposed fix for scikit-bio</a> · <a href="#evidence">Repeat the calculations</a></p>
      <p><a href="/cases/scikit-bio-simpson-pair-counts">Open the scikit-bio case and its evidence</a></p>

      <h2 id="page">An increasing trend read backwards</h2>
      <p>Page’s test asks whether measurements tend to rise in a specified order. Suppose a table has three columns labelled C, B and A, in that order. Each row reads 1, 2, 3. Alphabetical sorting would turn every rise into a fall.</p>
      <p>That is what scikit-posthocs 0.20.0 did when asked to sort a wide table whose columns carried an explicit category order. With ten such rows, the one-sided p-value was 0.999998. With the same order stored in a single categorical column, it was 0.00000649. Putting the columns in the intended order and turning sorting off also worked.</p>
      <p>We kept all 40 measurements in a <a href="https://itl.nist.gov/div898/software/dataplot/refman1/auxillar/page.htm">NIST reference example</a> and gave the five treatments reverse-alphabetical labels. Under the package’s own approximation the p-value changed from 0.99851 to 0.00187 when we restored the declared order. We introduced those labels for this test.</p>
      <p>We screened 77 of 81 recent records mentioning the package. A separate search found <a href="https://doi.org/10.1002/nbm.70447">a paper that used Page’s test</a>. The authors described an exact calculation. Only one of 13,824 possible arrangements reaches the maximum score of 90 for their three reported rankings. That agrees with their p-value below 0.001.</p>
      <p><a href="https://github.com/maximtrp/scikit-posthocs/pull/153">Proposed fix for scikit-posthocs</a></p>
      <p><a href="/cases/scikit-posthocs-page-category-order">Open the scikit-posthocs case and its evidence</a></p>

      <h2 id="auc">Six correct comparisons scored as zero</h2>
      <p>In a five-person example, two events happen by day two. Both people have a risk score of one. The other three have a score of zero and their events happen later. Every early case outranks every control. The area under the time-dependent receiver operating curve, or AUC, should be 1.</p>
      <p>With unsigned eight-bit scores, scikit-survival 0.28.0 returned 0. The routine negates the scores to sort them. In this format minus one becomes 255, so every zero comes first. Converting the scores to floating point or adding one to every score in this example restores all six comparisons.</p>
      <p>Eight Europe PMC records named the function and package. We checked code linked from two. <a href="https://github.com/paper-support-materials/llm-driven-survival-prediction/blob/9c4e1625d2630b0218b5357ca081d3ff3e958d41/evaluation/res_evaluation.py#L158-L161">One calculation uses division</a> and <a href="https://github.com/reznik-lab/cachexia/blob/5d63b83a7ca3915949d4a0131e8b0c7ec52f8903/figures/Fig5_nomogram_performance.py#L140-L153">another uses model predictions</a>. Neither call shows the unsigned scores that produced the reversal.</p>
      <p>The <a href="https://scikit-survival.readthedocs.io/en/stable/ai_policy.html">project requires human review before submission</a>. Our tested patch is in the download. We have not submitted it upstream.</p>
      <p><a href="/cases/scikit-survival-unsigned-auc">Open the scikit-survival case and its evidence</a></p>

      <h2 id="cox">When waiting zero days changes a prediction</h2>
      <p>In an example with eight observations, six events occur on day two and two on day four. No events happen by day zero. Asking how much longer someone will wait given that they reached day zero should leave the prediction unchanged.</p>
      <p>The default Cox model in lifelines 0.30.3 gave a median of two days. Explicitly conditioning at zero gave four. Before the first observation the software carried the first hazard increment backwards, then subtracted it when conditioning. An example with five distinct event times also changed, from three days to four.</p>
      <p>We found no Europe PMC record mentioning both lifelines and the exact option. That search misses code outside the indexed text. An event recorded at time zero is a different case, where conditioning can legitimately change the estimate.</p>
      <p><a href="https://github.com/CamDavidsonPilon/lifelines/pull/1770">Proposed fix for lifelines</a></p>
      <p><a href="/cases/lifelines-cox-before-first-observation">Open the lifelines case and its evidence</a></p>

      <h2 id="follow-up">What changed when we checked the papers?</h2>
      <p>In a <a href="/cases/adhikari-2026-stage-i-survival">liver cancer study</a>, the published age and sex figures matched a larger group that included other stages. Restricting the reconstruction to stage I changed the evidence for age. The original input file was unavailable.</p>
      <p>A <a href="/cases/dehghan-2025-transplant-survival">transplant study</a> recorded 17 deaths. At the reported effect sizes, neither of two comparisons could meet the paper’s significance threshold under the usual test for the model in the PDF. The web abstract describes a different model.</p>
      <p>In <a href="/cases/oncostat-brier-survival-sign">four survival notebooks</a>, a minus sign made a good forecast score worse than always predicting zero in our test. The article’s tables also identify a different leading model from the discussion. That ranking uses another measure, which the fix leaves unchanged.</p>
      <p><a href="https://github.com/Oncostat/Unmeasures_nnet/pull/1">Proposed notebook fix</a> · <a href="/reports/software-checks/survival-replays.zip" download>Repeat the scoring and table checks</a> · <a href="/reports/software-checks/survival-sha256.txt">Verify the download</a></p>

      <p>In a separate <a href="/cases/ocean-oxygen-forecast-smoothing">study of ocean oxygen forecasts</a>, seven of fifteen plots highlight a different setting from the one with the smallest error on the labeled measure. Correcting two counters in the forecasting code also reverses the order of two settings at the first site. All three errors favor setting 15 after the fix.</p>
      <p><a href="/reports/software-checks/ocean-replays.zip" download>Download the two patches and rerun the forecasts</a> · <a href="/reports/software-checks/ocean-sha256.txt">Verify the ocean study download</a></p>

      <section id="evidence">
        <h2>Check the four examples</h2>
        <p><a href="/reports/software-checks/replays.zip" download>Download the Python examples, patches and paper checks</a> · <a href="/reports/software-checks/sha256.txt">Verify the archive</a></p>
        <p>These are targeted tests of specific versions. The searches can miss undocumented settings, private code and inaccessible supplements. A package name alone cannot establish that an error affected a study. The proposed changes have not been verified in a new release.</p>
        <p>OpenAI Codex agents ran the tests, independently repeated the calculations and prepared this report. PubBug and Bunsen share an editor. No independent human review is recorded.</p>
      </section>
    </article>
  );
}
