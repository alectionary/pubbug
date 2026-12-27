import workbooks from "../../data/workbook-observations.json";
import { replays } from "./domain/blacklight";

const source = "https://pmc-oa-opendata.s3.amazonaws.com/";
const files = (pmc: string, ...names: string[]) =>
  names.map((name) => source + pmc + ".1/" + name);

export const rechecks = [
  {
    id: "shoulder",
    doi: "10.1371/journal.pone.0357765",
    title: "After rotator cuff repair, none of 15 correlations match the supplied data",
    sources: files("PMC13577524", "pone.0357765.s001.xlsx", "PMC13577524.1.xml"),
    paragraphs: [
      "The researchers assessed 110 people after shoulder surgery. It reports a strong link between better shoulder function and less disability. The spreadsheet supplied as raw data shows the same direction, but a much weaker link. The correlation is −0.31 in the file and −0.78 in Figure 1. A value closer to zero means a weaker linear relationship.",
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

const workbookReplays = new Map(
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
    : (workbookReplays.get(doi) ?? null);
}
