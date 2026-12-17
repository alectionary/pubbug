import type { UnifiedCase } from "../ledger";

const readings: Record<string, [string | undefined, string, string]> = {
  "PB-001": [
    undefined,
    "A missing zero changed the reference dose tenfold",
    "The paper multiplied 7,000 nanograms per kilogram per day by 60 kilograms. That gives 420,000 nanograms per day. The original comparison used 42,000. The error affects the benchmark used to interpret exposure."
  ],
  "PB-002": [
    "9ea39f96328f18f593ea37b5d94389b84bfcc4c6c5114b59ef888d5898c8e36c",
    "The reported F statistic gives a p-value above 0.001",
    "The paper reports a p-value below 0.001. Using its F statistic of 11.36 and 1 and 58 degrees of freedom gives a value just above that threshold. Check which test the authors used for this comparison."
  ],
  "PB-003": [
    "857c1c089af47674dde8409736070cf7a2949967b49000b6803bb30555cbe088",
    "Can 99.7% represent a count out of 52 patients?",
    "The paper reports a comfort score of 0 or 1 for 99.7% of patients. If each patient counted once, 51 of 52 would give 98.1% and 52 of 52 would give 100%. A weighted score or a different group size could explain it."
  ],
  "PB-004": [
    "66cebe970f77b5cc07e899f01f43a52a073aac8890e8aaa93e0b01e64064aecc",
    "Two answers add up to 402 for a group of 302 workers",
    "The table lists 234 part-time workers as likely to get vaccinated and 168 as unlikely. Together they exceed the group total by 100. The percentages offer a way to check which entry may be wrong."
  ],
  "PB-005": [
    "63e3a40955050f650aee95b41cdd9ad747018557c82c73dd324bbd31d5964f7b",
    "The ICU table lists 5 of 14 patients as 38%",
    "Five of 14 patients is 35.7%. Five of 13 rounds to 38%. A missing observation could explain the percentage if the authors used a smaller group for this row."
  ],
  "PB-006": [
    "8fd385ad8be708a66fa08ec63ba58d334d1172c3f599d4b329e41d136c76b091",
    "The reported mean square is ten times the calculated value",
    "Divide the sum of squares, 10.552, by its two degrees of freedom. The result is 5.276. The table gives 52.76. The other entries can help locate the misplaced decimal."
  ],
  "PB-007": [
    "8caf3f54796beb339b311a7192051112a0f04851caee9962cebb22989ff7a6b0",
    "The four placebo groups add up to one case. The table lists five.",
    "Table 5 lists 0, 0, 1 and 0 placebo recipients with grade 3 adverse events. The total column lists five. The counts conflict if each group and the total count people in the same time period."
  ],
  "PB-008": [
    "1fd156d786d1da4d6448b29e065f284d710ccab021b6abd9fb3673219f40aa54",
    "Can precision of 0.41 and recall of 0.87 give an F1 score of 0.65?",
    "For one set of predictions, those values give an F1 score of about 0.56. The paper reports averages. Check whether each average covers the same classes and gives them the same weight."
  ],
  "PB-009": [
    "9ba9ce5fb66f042413798f04fab00da27c70e05934e589c06e1bcc533222a2bc",
    "The F1 score exceeds both precision and recall",
    "The table gives 0.615 for precision and 0.674 for recall. Their harmonic mean is about 0.643. The reported F1 score of 0.719 matches the accuracy column. The averaging method could help explain the difference."
  ],
  "PB-010": [
    "8bc38eed9fa8b1d82d687d18fb6019f441f595476d22db93e6cd39f6deb39848",
    "ProTox reports higher accuracy overall than in either class",
    "The model correctly classified 97.89% of positives and 98% of negatives. On the same sample at the same threshold, overall accuracy must fall between those rates. The paper reports 99.70%."
  ],
  "PB-011": [
    "91f9df72d3f7cff731b72b418a04a957eb5565db5a21f0fe8ea046313006bf97",
    "Both groups scored 79%. How did overall accuracy reach 82%?",
    "If a classifier gets 79% of positives and 79% of negatives right, it gets 79% right overall, whatever the group sizes. Check whether the paper used different samples or thresholds for the three estimates."
  ],
  "PB-012": [
    "e7db3265df52f529b2762ba32fcd7129292da02778f55959923f5f6b8cb59fba",
    "The odds ratio falls outside its reported confidence interval",
    "The study reports an odds ratio of 2.24. The 95% confidence interval runs from 0.88 to 1.53. The interval ends below the estimate, so readers need the original model output to identify the correct figures."
  ],
  "PB-013": [
    "a007e6f8933f8cf82c5c0d4127e6ebe9de955aa7ce25ffea1608a215f9e269ca",
    "The guideline gives a hazard ratio below its confidence interval",
    "The atrial fibrillation guideline lists a hazard ratio of 1.27 for diabetes. The interval starts at 1.64 and ends at 2.48. Compare the row with the original risk model to see which figures belong together."
  ],
  "PB-014": [
    "c48ff0ee8e6534180400c2c903bdd0fdd249b36f2c20db9f002037caa67b2f66",
    "The vaccine survey counts point in the opposite direction",
    "The high group had fewer yes responses proportionally than the low group, 68.4% versus 71.5%. Comparing high with low gives an unadjusted odds ratio of 0.864. The table reports 1.43. Check the reference group and any adjustments."
  ],
  "PB-015": [
    "1bf28d17b2ed4be913391ee8be2b22bacd82ca8051d6ff83878e23849429c500",
    "The heart-pacing registry counts give a p-value of 0.506",
    "The registry reports improvement in 86 of 128 patients and 45 of 62 patients. A two-sided Fisher exact test gives 0.506. The paper reports 0.001. The counts alone offer little evidence that the groups differ."
  ],
  "PB-016": [
    "7ebbbb45ea2443d295aba0a2adbc3123a18e2d3bc2f12956dfc53777fe91a28c",
    "The delirium counts give weaker evidence of a difference than reported",
    "Delirium affected 3 of 20 patients in one group and 9 of 25 in the other. The paper gives a p-value of 0.001. A two-sided Fisher exact test gives about 0.177. The observed difference remains, but its statistical interpretation changes."
  ],
  "PB-017": [
    "4a349b55d7ea72241975162c6669245b82d99014d5d55fbec2f213bc4f6da148",
    "How many positive TyG tests were true positives?",
    "The paper reports that 81.1% of positive tests were true positives. Its sensitivity, specificity and sample prevalence imply about 42%. The calculation assumes all three inputs describe the same group."
  ],
  "PB-018": [
    "0f84e3f5cdf2e2f8cfc8f2162c21b7fb5ff721eed58ae98499460721ced410e0",
    "The liver fibrosis study reports two rates that are hard to reconcile",
    "At exactly 100% sensitivity, the test misses no cases. Every negative result would then be a true negative. The study reports that only 51.2% were true negatives. Check whether the figures refer to the same threshold and sample."
  ],
  "PB-019": [
    "d00b57e626968db4c08b72c8c4ddde190fbc285e2db3cf8cd5c84a405b46aa66",
    "The swallowing test’s reported negative predictive value depends on prevalence",
    "The paper reports that 84.7% of negative tests were true negatives. Using the study group’s 87% prevalence gives about 45%. Assuming 50% prevalence instead gives about 84.5%. The choice of population matters."
  ],
  "PB-020": [
    "2e5fc8b57da038b0c85f28afcdb2ae87e8c36fe3a9ef921f559ec03f21113563",
    "Two rates of 79% and 78% give a balanced accuracy of 78.5%",
    "Balanced accuracy gives equal weight to sensitivity and specificity. Averaging the two rates in the ProTox-II table gives 78.5%. The table reports 83.3%. Check whether all three figures came from the same evaluation."
  ],
  "PB-021": [
    "af4a8956577d5eb08e6a28eb98dbeea98bed5617553118cb4239f91950eb2aa5",
    "Why is pooled accuracy below both sensitivity and specificity?",
    "The review reports 79.7% accuracy, 97.3% sensitivity and 92.4% specificity. That combination cannot describe one set of predictions. A review can pool each rate separately, so the first question is how the authors combined studies."
  ],
  "williams-2019-cephalopod-pigment-ph-duplication": [
    "50e86827819f65be4ddea3a2c5d7ba395c054b5c469379db5311c2a6716b3718",
    "All 51 absorbance readings match at two different pH levels",
    "The workbook lists the same 51 values for pH 10.1 and 10.27. For comparison, only 15 of 51 match at pH 9.88 and 10.1. The workbook alone cannot tell us why the two columns agree."
  ],
  "feng-2024-lacu-xps-shift": [
    "100b403a93c13ecc0c0a36f68de23ee1fd5f520303ccce01aca5eb644740c8c7",
    "Two spectra line up after shifting both axes",
    "Across all 501 rows in Figure 1G, the energy readings differ by 0.05 eV and the intensity readings by 255,000 counts. The original instrument files could show how the authors processed the curves."
  ],
  "xia-2021-bbibp-schedule-safety": [
    "2cfed878a0491adcbe984ac18634ad876ef1ec3a8c6a601de5cb155000f8ea35",
    "Injection-site pain ranged from 7% to 30% across four vaccine schedules",
    "The trial discussion reports no significant group difference in pain or fever. Across the four active vaccine schedules, 6 to 25 of 84 participants reported pain. All reports were grade 1. Fever showed no clear difference."
  ]
};

export function caseReading(c: UnifiedCase) {
  const reading = c.origin === "community" ? undefined : readings[c.pbId || c.slug];
  if (reading && reading[0] === c.claimRevisionHash) return { title: reading[1], lead: reading[2] };
  return { title: c.title || c.question, lead: c.summary || c.excerpt };
}
