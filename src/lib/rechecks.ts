import { readFileSync } from "node:fs";
import { join } from "node:path";
import { readFallbackDataText } from "./data-file";
import { replays } from "./domain/blacklight";

const source = "https://pmc-oa-opendata.s3.amazonaws.com/";
const files = (pmc: string, ...names: string[]) =>
  names.map((name) => source + pmc + ".1/" + name);

export const rechecks = [
  {
    id: "vitamin-d",
    doi: "10.1371/journal.pone.0337523",
    title: "Two tables count 176 and 167 carriers in the same 250 people",
    sources: files("PMC12633872", "pone.0337523.s002.xlsx", "PMC12633872.1.xml"),
    script: "/recheck-eight.py",
    paragraphs: [
      "The researchers compared a vitamin D receptor gene variant in people with and without obesity. Table 3 gives enough information to count everyone who carries the A version of rs7975232. That count is 176. Table 4 lists 167.",
      "The paper counts people with one or two copies as carriers. Among the 124 people with obesity, 57 had one copy and 25 had two. Among the 126 controls, the counts were 84 and 10. Add those four numbers to get 176 carriers, leaving 74 people with no copies. Table 4 divides the same total into 167 and 83.",
      "Counting copies gives another check. Each person has two. The first group has 57 + 2 × 25 = 107 A copies out of 248, or 43.15%. The controls have 104 out of 252, or 41.27%. Table 3 prints 38.3% and 36.9%.",
      "Blacklight and the Metascience Observatory reported patterns in the laboratory spreadsheet. These counts come from the paper alone. The discrepancy leaves it unclear which grouping underlies the comparisons in Table 4. A breakdown by genotype and carrier status for each group would settle that question.",
    ],
  },
  {
    id: "gait",
    doi: "10.1371/journal.pone.0318963",
    title: "A walking study reports an effect size of 0.86. Its averages give 1.60.",
    sources: files("PMC12091795", "pone.0318963.s001.xlsx", "PMC12091795.1.xml"),
    script: "/recheck-eight.py",
    paragraphs: [
      "While walking and doing a second task, participants with neck pain answered 73.4% correctly. Those without neck pain scored 85.7%. The 12.3 percentage point gap in Table 7 is clear. Its size relative to the variation within the groups is harder to reconcile.",
      "The researchers used Cohen’s d, which divides the gap by the typical spread within groups. Each group had 45 people. Square the two standard deviations, 8.9 and 6.2, average the squares and take the square root. That gives about 7.67. Dividing 12.3 by 7.67 gives 1.60 in magnitude. Even allowing every input to round to one decimal gives 1.58 to 1.63.",
      "The sample plan raises a separate question. For two independent groups, an assumed d of 0.5 and a two-sided 5% test, 40 people per group give about a 60% chance of detecting that effect. Reaching the stated 80% takes 64 per group under those assumptions.",
      "The Metascience Observatory explicitly left Table 7 unchecked because the task scores were absent from the workbook. The printed averages still favor the group without neck pain. The task scores and the denominator used for d would show how the authors obtained 0.86.",
    ],
  },
  {
    id: "baijiu",
    doi: "10.1371/journal.pone.0344656",
    title: "Equal parts of five- and ten-year liquor have a weighted age of 7.5 years",
    sources: files("PMC13132190", "pone.0344656.s001.xlsx", "PMC13132190.1.xml"),
    script: "/recheck-eight.py",
    paragraphs: [
      "The study compares the chemistry of baijiu at different ages. Section 2.1 calls one blend ten years old by weighted average. Its recipe uses equal volumes of five-year and ten-year liquor. Their average is 7.5 years.",
      "The same problem appears in the blend labelled five years. Seven tenths of a year plus three tenths of ten years gives 3.7 years. The third recipe averages 15.5 years, so the following upper bound leaves room for its 15-year label.",
      "The researchers also give a formula for equivalent age in Equation 2. For a positive maturation rate, their curve rises more slowly as liquor gets older. For the equal blend, the gain from 7.5 to 10 years is smaller than the gain from 5 to 7.5. Mathematically the curve is concave, so the equivalent age of a mixture cannot exceed its ordinary weighted average.",
      "The Metascience Observatory checked the spreadsheets for Figures 2 and 3. This question concerns the recipes themselves. The labels might describe target categories. The original blending records and the rate used in Equation 2 would distinguish a label from an age calculated from the stated volumes.",
    ],
  },
  {
    id: "cardiomyopathy",
    doi: "10.1021/acs.jproteome.4c00522",
    title: "Only one of 96 heart-study correlations matches the supplementary table",
    sources: files("PMC11385702", "pr4c00522_si_003.xlsx", "PMC11385702.1.xml"),
    script: "/recheck-eight.py",
    paragraphs: [
      "The researchers compared blood proteins with clinical measurements in a study of heart failure. Table 2 and the linked Table S3 give the same direction for all 96 pairs we could compare. Only one correlation agrees to the three decimals printed in the paper.",
      "For example, the correlation between the protein SPP1 and heart rate is 0.123 in Table 2 and 0.160 in the workbook. For SPP1 and LDL cholesterol the values are 0.499 and 0.764. A correlation closer to one indicates a stronger positive linear relationship.",
      "We matched 12 proteins to eight measurements. We left out ambiguous BNP labels and total cholesterol, which has no matching row in Table 2. Even dropping the 12 comparisons that pair LDL with LDL-C leaves just one match in 84. The one match is CCL15 and C-reactive protein.",
      "The authors used a correlation threshold of 0.3 alongside a statistical test. None of the 96 differences moves the absolute correlation across 0.3. Readers choosing links by that rule alone would pick the same pairs. Readers using the numbers to estimate strength would get different answers.",
      "Blacklight and the Metascience Observatory examined the validation data in Table S5. This comparison concerns Table S3. The list of participants and any transformations used for each table would help distinguish different analyses from different versions of the same output.",
    ],
  },
  {
    id: "cervical",
    doi: "10.1186/s13018-025-05572-y",
    title: "The arthritis study calls for 82 people per group and 84 in total",
    sources: files("PMC11829552", "13018_2025_5572_MOESM1_ESM.xlsx", "PMC11829552.1.xml"),
    script: "/recheck-eight.py",
    paragraphs: [
      "The researchers compared neck position sense in people with rheumatoid arthritis and a group without symptoms. Table 1 lists 82 people in each group, or 164 in all. The sample size paragraph says 82 per group and then gives a total of 84.",
      "Correcting the addition still leaves a question about statistical power, the chance of detecting the difference assumed in advance. The paper specifies a difference of 0.4 standard deviations, a two-sided test of two independent groups and a 5% significance level.",
      "With 82 people per group those settings give 72.1% power. The first equal group size that reaches 80% is 100. A test looking in only one direction would give 81.7% at 82 per group, which could explain the choice if the setting differed from the description.",
      "Blacklight and the Metascience Observatory checked the supporting data. We used the printed design here. The original G*Power output would show the tail setting and sample size. The calculation does not change how many people Table 1 describes.",
    ],
  },
  {
    id: "acl",
    doi: "10.3389/fbioe.2026.1762965",
    title: "The knee study planned for 72 participants. Its stated test needs 90",
    sources: files("PMC13212489", "Table1.xlsx", "PMC13212489.1.xml"),
    script: "/recheck-eight.py",
    paragraphs: [
      "Researchers studying return to sport after knee ligament surgery planned for 72 participants and enrolled 86. For the difference they wanted to detect, their stated test first reaches 80% power at 90 participants.",
      "The plan splits participants equally between those who returned to sport and those who did not. It specifies a two-sided test, a 5% significance level and an expected gap of 0.60 standard deviations. With 36 per group, the chance of detecting that gap is 70.9%. Testing in only one direction gives 80.9%.",
      "The final groups of 43 bring the two-sided figure to 78.5%, close to the target. These numbers describe the design. They cannot tell us whether any particular result is correct.",
      "Table 4 links time spent in the stance phase of walking to the timed hop test. With 86 complete pairs, its correlation of 0.44 gives a two-sided p value of about 0.000022 under the usual Pearson test. The paper gives 0.003. Both are below 0.05. Fewer pairs or an adjustment could affect that comparison.",
      "The Metascience Observatory checked the hop scores in the spreadsheet. The G*Power settings, number of complete pairs and any adjustment used for Table 4 would resolve these separate questions.",
    ],
  },
  {
    id: "bmi",
    doi: "10.1371/journal.pone.0323457",
    title: "A BMI spread of 2.8 cannot fit the stated range and average",
    sources: files("PMC12161550", "pone.0323457.s001.xlsx", "PMC12161550.1.xml"),
    script: "/recheck-eight.py",
    paragraphs: [
      "The paper says participants had a body mass index between 18 and 24. Table 1 gives the 30 people in the diabetes group an average of 23.6 and a standard deviation of 2.8. If these were the measurements used for eligibility, the standard deviation could be at most 1.61.",
      "The mean is close to the upper limit. Each low value has to be balanced by higher values, and no one can go above 24. For any allowed value x, both x − 18 and 24 − x are nonnegative. Averaging their product gives an upper limit on the variance, the square of the standard deviation.",
      "Even a mean of 23.55 could round to 23.6. Using that most generous value, the sample variance cannot exceed (30 ÷ 29) × (24 − 23.55) × (23.55 − 18). The square root is about 1.607. A standard deviation printed as 2.8 would need to reach at least 2.75.",
      "The Metascience Observatory asked how a bell-shaped distribution would fit the range. This limit applies to any distribution. Blacklight also reported spreadsheet patterns. The journal’s correction covers an affiliation and an acknowledgement. Screening dates and the measurements used in Table 1 would show whether the range and the summary describe the same occasion.",
    ],
  },
  {
    id: "colorectal",
    doi: "10.7717/peerj.21449",
    title: "Regrouping the smoking categories cannot reproduce the cancer study’s counts",
    sources: files("PMC13282942", "peerj-14-21449-s001.xlsx", "PMC13282942.1.xml"),
    script: "/recheck-eight.py",
    paragraphs: [
      "The study of 419 people with colorectal cancer reports 112 smokers in the early stage group and 92 in the advanced group. The spreadsheet has more categories than the paper. We tried every way of grouping whole categories and could recover neither count.",
      "The 245 early stage records include 62 marked Yes, 64 Occasionally, 70 Unclear and 49 No. Combining Yes and Occasionally gives 126. Even if we allow any combination, the closest totals to 112 are 111 and 113. For the 174 advanced cases the four counts are 44, 47, 42 and 41 in the same order. No combination adds to 92.",
      "Table 2 gives the same 112 and 92 for symptoms. The early stage symptom counts are 77, 88 and 80 across Yes, Unclear and No. The advanced counts are 64, 55 and 55. Those groups also cannot produce the printed totals.",
      "The Metascience Observatory noted the extra categories. We tested whether combining them explains Table 2, even allowing different rules by stage. The stage totals agree. Individual decisions about uncertain records or a change during anonymization could affect the counts. A cross-tabulation of the released and analyzed categories would show where they diverge.",
    ],
  },
  {
    id: "shoulder",
    doi: "10.1371/journal.pone.0357765",
    title: "After rotator cuff repair, none of 15 correlations match the supplied data",
    sources: files("PMC13577524", "pone.0357765.s001.xlsx", "PMC13577524.1.xml"),
    paragraphs: [
      "The researchers assessed 110 people after shoulder surgery. They report a strong link between better shoulder function and less disability. The spreadsheet supplied as raw data shows the same direction, but a much weaker link. The correlation is −0.31 in the file and −0.78 in Figure 1. A value closer to zero means a weaker linear relationship.",
      "Blacklight traced several columns to a random number generator. We reproduced its result for all 110 body mass index values. Then we calculated the 15 Pearson correlations between the six measures in Figure 1, using rows 2–111 of columns B through G on the Raw_Data sheet. All 15 signs agree. None of the numbers agree to the two decimals shown, even if we first round the inputs to whole numbers. For example, the correlation between endurance and shoulder function is 0.12 in the file and 0.48 in the figure.",
      "The researchers describe counting complete touches in one recorded trial. Every count in column F has a fractional part. Three pain scores fall below the scale’s minimum of zero, in cells E32, E41 and E56. The paper says surgery took place 6 to 18 months before enrolment. Column K lists six intervals under 6 months and four over 18. A later assessment could explain longer intervals.",
      "Two comparisons use only the paper. Table 2 gives average shoulder function scores of 81.60 for 64 people and 67.80 for 46. Multiply each average by its group size, add the results and divide by 110. That gives 75.83, where Table 1 gives 75.20. The same calculation for disability gives 28.14 against 28.40. Rounding cannot account for either gap if both tables use ordinary means for the same people.",
      "Table 4 reports 92% statistical power, the chance of detecting the assumed effect under the study’s model. Using its stated F test with 7 and 102 degrees of freedom, a 5% significance threshold and a noncentrality parameter of 16.50 gives 83.3%. Using the printed critical value of 2.10 also gives 83.3%. This checks the calculation alone.",
      "A different spreadsheet used for analysis could explain the figure. That would leave the two tables of averages and the power calculation to reconcile. The analysis file, group totals, any adjustments to the means and the original power output would help establish which estimates to use. The discrepancies alone cannot tell us how the supplied file was prepared.",
    ],
  },
  {
    id: "engineering",
    doi: "10.1038/s41598-026-56297-9",
    title: "All 1,538 grades match. The survey means fall short of Table 3.",
    sources: files(
      "PMC13385652",
      "41598_2026_56297_MOESM3_ESM.xlsx",
      "41598_2026_56297_MOESM2_ESM.xlsx",
      "PMC13385652.1.xml",
    ),
    paragraphs: [
      "The paper describes university records and a survey of 312 people. Audit Science reported a generator match in both files. The account @academia_ethic also reported the grade pattern on X. We checked the two workbooks supplied with the paper.",
      "We started NumPy’s RandomState at seed 42, consumed 1,538 uniform draws, then took 1,538 normal draws with a mean of 3.2 and a standard deviation of 0.4. Rounding to two decimal places and restricting the result to 2 through 4 reproduced every grade in column E of Supplementary Material 3. Starting the same procedure at seeds 40, 41, 43 and 44 gave 9, 18, 12 and 10 matches respectively.",
      "Restarting at 42 and converting uniform draws into ratings from one to five, one question at a time, reproduced all 4,056 answers in Supplementary Material 2. As Audit Science noted, the first four questions average 3.64 in the file. Table 3 reports 4.17.",
      "Could a different weighting of the questions explain the gap? Across all 13 questions the highest average is 3.712 to three decimals. Even assigning all the weight to that question leaves the result below the lowest of the three reported means, 3.76. That bound assumes the same 312 responses and ordinary nonnegative weights on the unmodified questions.",
      "Different respondent weights, a separate survey export or recoded answers could change that comparison. The scoring instructions and the file used for Table 3 would distinguish those possibilities. The matches do not establish how the workbooks were prepared.",
    ],
  },
  {
    id: "physiotherapy",
    doi: "10.3389/fpubh.2024.1415882",
    title:
      "Seven columns match the generator, and Table 2 percentages imply different denominators",
    sources: files("PMC11416960", "Table_1.XLSX", "PMC11416960.1.xml"),
    paragraphs: [
      "The study describes interviews with 384 older adults. Blacklight and the Metascience Observatory traced seven columns of the accompanying spreadsheet to the same sequence of random numbers. We reproduced all 2,688 values in A2:G385 to within a trillionth.",
      "We started NumPy’s RandomState at seed 0, used the seven means and standard deviations in Table 1 and raised 43 ages below 65 to 65. Moving the predictions down one row, wrapping the last to the top, left just four matches. All four were at that age limit.",
      "We also checked the counts in Table 2. For balance exercises, 58 weekly participants at 22.0% implies a denominator of 264. But 65 monthly at 24.8% implies 262. Those are the only whole numbers that work under rounding to the nearest tenth. The table gives 261 participants for that intervention.",
      "The Other row gives 284 participants and 73.9%. Dividing by 384 gives 73.96%, which rounds to 74.0%. Truncation could explain that entry. Different response groups could also change denominators. A count of eligible respondents per question and the original interview totals would help separate those possibilities. The spreadsheet match alone cannot tell us whether the file was an illustration or the input to the analysis.",
    ],
  },
  {
    id: "music",
    doi: "10.3389/fneur.2024.1387060",
    title: "The music therapy table shows 4.44% for 20 of 45 children",
    sources: files(
      "PMC11188925",
      "Data_Sheet_1.XLSX",
      "Data_Sheet_3.XLSX",
      "PMC11188925.1.xml",
    ),
    paragraphs: [
      "Blacklight reported that scores in two worksheets follow a common random sequence. We checked the six baseline columns C–H in Data Sheet 1 and ten six-month columns Y–AH in Data Sheet 3. We kept each group in file order and restarted NumPy’s RandomState at seed 0 for each group.",
      "In 31 of 32 comparisons, the correlation between the scores and the normal draws was at least 0.88. The exception was 0.57. Rotating the draws by one row brought every absolute correlation below 0.16. Correlation measures how closely two series move together. It does not mean the numbers are identical. All 93 baseline totals equal the sums of their five components, so those comparisons are related.",
      "Separately, Table 1 lists 10, 20 and 15 children in the control group’s three household income categories. They add to 45. The middle count gives 44.44%, ten times the printed 4.44% to the displayed precision. In the other group, 45 of 48 children without perinatal asphyxia gives 93.75%, where the table says 93.5%.",
      "A missing digit could account for each percentage. Neither changes the counts or by itself changes a treatment comparison. The original scoring sheets and the order used to export them could help explain why so many columns follow the same sequence.",
    ],
  },
  {
    id: "wood",
    doi: "10.1038/s41467-024-55782-x",
    title: "Forty draws reproduce 80 wood strength values",
    sources: files("PMC11718251", "41467_2024_55782_MOESM3_ESM.xlsx"),
    paragraphs: [
      "Figure 6 compares how much tension different wood samples withstand. We checked the recipe reported by Audit Science, Blacklight and the Metascience Observatory against rows 3–22 of the Fig.6 sheet.",
      "Starting NumPy’s RandomState at seed 834 gives 20 normal draws. Multiply each by 30 and add 402 for column G. For H use 60 and 289, and for I use 13 and 67. The three columns therefore put the samples in exactly the same rank order.",
      "The next 20 draws, multiplied by five with 19 added, reproduce column B. All 80 values agreed to eight decimal places. Rotating the predictions by one row left no matches.",
      "The three columns reuse one sequence, so they provide 20 distinct draws between them. The calculation cannot tell us which measurements underlie the graph. The testing machine’s individual force records and the mapping from samples to spreadsheet rows could resolve that.",
    ],
  },
  {
    id: "flies",
    doi: "10.1038/s41467-024-48851-8",
    title: "Twelve readings repeat, but the median stays the same",
    sources: files("PMC11116528", "41467_2024_48851_MOESM9_ESM.xlsx"),
    paragraphs: [
      "The caption for Figure 4b assigns each point to one insulin-producing cell. The Metascience Observatory identified a repeated block among the 47 readings for fasted control flies. We found all 12 numbers in B18:B29 again in B30:B41, in the same order.",
      "Those 47 entries contain 35 distinct numbers. We checked the other seven groups in columns C through I. No value repeats within any of those groups.",
      "The line in the figure marks the median, the middle reading after sorting. With all 47 entries it is 102.033597. Leaving out one copy of the block gives exactly the same median. That sensitivity check does not tell us which rows belong or whether the statistical test would change.",
      "A copy during spreadsheet preparation could leave the original analysis untouched. Matching the 47 rows to the cell measurements and the file used for the test would distinguish that from a repeat in the analysis itself.",
    ],
  },
];

type WorkbookObservation = {
  doi: string;
  notes: { text: string; reports?: unknown[] }[];
};

let workbookReplaysCache: Map<string, { title: string; url: string }> | undefined;

function getWorkbookReplays() {
  if (workbookReplaysCache) return workbookReplaysCache;
  let raw: string;
  try {
    raw = readFileSync(join(process.cwd(), "data", "workbook-observations.json"), "utf8");
  } catch (error) {
    raw = readFallbackDataText("workbook-observations.json", error);
  }
  const workbooks = JSON.parse(raw) as WorkbookObservation[];
  workbookReplaysCache = new Map(
    workbooks.flatMap((p) => {
      const note = p.notes.find((n) => "reports" in n && n.reports?.length);
      return note
        ? [
            [
              p.doi.toLowerCase(),
              {
                title: note.text,
                url:
                  "https://pubbug.org/paper/" +
                  encodeURIComponent(p.doi) +
                  "#observations",
              },
            ] as const,
          ]
        : [];
    }),
  );
  return workbookReplaysCache;
}

export function replayFor(doi: string) {
  const item = rechecks.find((r) => r.doi === doi);
  if (item)
    return {
      title: item.title,
      url: "https://pubbug.org/investigations/rechecks#" + item.id,
    };
  const old = replays.find((r) => r.doi === doi);
  return old
    ? {
        title: old.result,
        url: "https://pubbug.org/investigations/blacklight#" + old.id,
      }
    : (getWorkbookReplays().get(doi) ?? null);
}
