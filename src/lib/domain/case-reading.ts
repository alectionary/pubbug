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
    "The registry reports improvement in 86 of 128 patients and 45 of 62 patients. A two-sided Fisher exact test gives 0.506. The registry reports 0.001. The counts alone offer little evidence that the groups differ."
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
  ],
  "al-omari-2025-colon-image-duplication": [
    "27487fdc4da04139cad9cd6a943c3e7a5ea722b1fa931e64e5afa8c446867a1e",
    "The same glands appear in two groups of mice",
    "Figure 3B identifies the sample as treated with alpha-1 antitrypsin. Figure 4B calls it an untreated control and names a different marker. The pale glands and the purple nuclei between them line up in both panels."
  ],
  "ali-2016-nmnat2-hsp90-tau-source-data": [
    "1759f848f60e073f6d90e74f80f03b0ea8284200dcfd5f6880677bf1d000b911",
    "Repeated rows and runs of digits appear in ten charts",
    "The spreadsheets behind five assays contain repeated rows and sequences such as 0.112345. Comparing those cells with the original measurements would help establish how the values entered the analysis of tau proteins."
  ],
  "anilkumar-2020-tio2-fe2o3-cv-scaling": [
    "90e36791e9a6d260b239ce41523aa36fb9737e421283938dd1a07e69f0c3d451",
    "Four faster voltage scans trace the shape of the slowest scan",
    "Increasing the height of the slowest loop by roughly 15%, 30%, 45% and 60% brings it close to the other four. The fit depends on where the comparison starts along each curve."
  ],
  "armstead-2009-hippocampus-image-duplication": [
    "376a4e7d16e0f1b5544c73e185d6dc658173f5800bf288c88a89102b414550f3",
    "Two tissue panels share a group of cells",
    "Figure 5A shows a control. Figure 5I shows tissue after injury and treatment. Rotate one panel slightly and the cells on the left of A line up with those on the right of I."
  ],
  "atanasov-2021-fuel-cell-hfr-mirror-formula": [
    "833425c675be8585e8bc4bf6ab38287c0c3de880d353d960a4a9301ef32fe8bb",
    "Voltage predicts almost every change in eleven resistance curves",
    "Across 129,822 readings, a separate straight line for each curve explains at least 99.9% of the variation. The slopes differ, so the question is how the researchers derived resistance from voltage."
  ],
  "ayoub-2026-clinical-llm-source-data": [
    "ec6ef4e9e06061d1462f2fabbad6557467835924649171516a194610c22281c4",
    "Three records disagree about the same 50 patients",
    "The reported numbers of men and women vary across records. One subgroup also has a reported accuracy of 89% for three patients. Scoring each patient once would give 67% for two correct answers or 100% for three."
  ],
  "bahn-2023-cdk4-e2f3-muscle-source-data": [
    "db59b8b39b64911248672b20d063dd56c242553aca45ca584718d8574f27c9d6",
    "Unusual digit sequences appear in 19 muscle study spreadsheets",
    "Values such as 0.987654 and 1.098712 recur across eight assays. Nearly half of adjacent digit pairs sit next to each other on a keypad. The sheet for Figure 9C provides a comparison without that pattern."
  ],
  "bai-2021-double-atom-oer-exafs-duplication": [
    "8c3d9706e118c93d62259a809bb6ea2b0cfb71e7cc1cdfeb1e24615f230c0ac1",
    "Two spectra match at every nonzero reading an hour apart",
    "The two-hour and three-hour columns share 1,024 zeros. Excluding them leaves 1,024 pairs of readings, and every pair still matches."
  ],
  "barba-bon-2022-nature-boron-carrier-pyrene-shift": [
    "4751e1a9d74f32b350853fa9a548cb6cbfd873cbb8885aecad5b40ac79afdedd",
    "Two control curves stay about 0.0042 apart",
    "In Figure 2f, the acetylcholine and vecuronium controls rise and fall together across 336 readings. Subtracting one from the other leaves a gap close to 0.0042, with small differences in the stored values."
  ],
  "besarab-1998-dialysis-targets": [
    "b07f622cbfeb5b4cd36906565bafc8b35e5c42e49ad9a0af00859bc337e57004",
    "Both dialysis groups had the same physical function score after a year",
    "The guideline describes better physical function with a higher blood count target. The trial reports an average of 35.0 in both groups at one year. The discrepancy concerns that description. The guideline recommends a lower target."
  ],
  "chen-2019-nasicon-air-stable-xrd-clone": [
    "b8943b2f6856f73005162b4e9575f3af48915a2c5df0d925ffa9f096da3e9b87",
    "Fresh and three-month samples produce nearly overlapping diffraction curves",
    "In Figure 3a, all 1,431 points line up on the horizontal axis. Moving one curve vertically brings the two close together, although the gap varies slightly."
  ],
  "cherif-2020-senolytic-disc-sasp-source-data": [
    "b696be44d43ab34fa1787e9253478c94f36f935f27a47125ba10dad919fc9e9b",
    "Two inflammation measurements contain long runs of digits",
    "The spinal disc study lists values of 654.321789654321 and 98764.6654328765 for IL-6 and IL-8. The spreadsheets for Figures 3 and 5 also contain 102 cells with shorter patterns. The original donor records could clarify their origin."
  ],
  "choi-2022-solar-hydrogen-three-figure-scaling": [
    "d761dc9fd9391e345db7c1c3bf29b4eccca7ae785dc5eb54e745ac5af5b6f019",
    "Three pairs of optical curves keep their shape at different scales",
    "In one pair, the biomass reading stays close to 70% of the lignin reading across 1,201 wavelengths. Comparing the ratios across wavelengths shows how closely the two curves track each other."
  ],
  "cui-2025-nature-synthesis-chiral-photocatalyst-scaling": [
    "8613cf0a09d53312ac7ce5cb9367c60e39fc8e33ed0e608311a6030c3976655b",
    "One column predicts the next in two measurements of a photocatalyst",
    "In Figure 3c, multiply each RMCI reading in column X by 1.2 and subtract 0.012. The result comes within 0.000011 of the AMCI reading in column Y. Figure 2f shows a similar relationship."
  ],
  "dave-2021-tcmscs-growth-curve-source-data": [
    "02dbbc066bd1ddf2b8b04af24a3ccd6c9042742ba5ec2a9e4b82c9d9c619d77f",
    "Formulas supply two days of parasite growth data",
    "In the workbook for Figure 5C, 42 cells calculate values for days 5 and 6 by multiplying earlier entries by 1.35. The sheet also gives a Cas9 control the label used for the experimental group. The original counts would clarify both issues."
  ],
  "dixon-2026-decentralised-hiv-care": [
    "90fba3d3bffb99207c57cbdf8d885bd047aaf61e8bd5d13ddb2d32eb0163219c",
    "The two hospitals’ percentages imply at most 127 patients",
    "The paper says 201 people went to their nearest hospital. Converting the percentages for the two sites back to counts gives a combined total of 124 to 127, even allowing for rounding."
  ],
  "falsey-2021-azd1222-icu": [
    "746bc39445f576d15418a6e535ebd58f2fb64d3777050a7f8052a5bea96a8d85",
    "One intensive care admission leaves the size of the benefit uncertain",
    "The vaccine trial recorded a single intensive care admission, in the placebo group. The paper describes a significant reduction, but its own interval leaves open the possibility of no benefit for this outcome. The primary efficacy result is a separate question."
  ],
  "fan-2023-co-hsac-rrde-potential-shift": [
    "9d96adda348ddc7bdbdc7f1680c2f517706610273a5a3b9fd7540adff03fd6c2",
    "Three catalysts share the same 893 pairs of current readings",
    "The voltage labels differ, but the currents in columns H, P and T match from rows 5 through 897. The adjacent columns I, Q and U also match throughout."
  ],
  "fan-2024-seawater-splitting-raman-duplication": [
    "c0cf5de79b6013c18bb4f751f9fff0159ee88d3ec53eec2a771a87e1c4237f77",
    "Two voltage settings give identical Raman readings",
    "Figure 3a labels column J as 1.7 V and column K as 1.8 V. Compare rows 3 through 355 and every one of the 353 readings matches."
  ],
  "feng-2025-plos-genetics-asna1-heart-source-data": [
    "cb1f4b98ca991dd49bc3eb8076cf6ac3404ff4d2d20aa00a302c8a4b72a7eb40",
    "Two protein measurements share a full set of values in Figure 6",
    "The study lists the same values for UBL4A and BAG6. In Figure 6B, a factor of 0.98 also links two sets of 18 control readings. The source measurements could show how those columns were prepared."
  ],
  "gao-2025-nature-energy-sargent-raman-scaling": [
    "d0504f4daf18b35ec6c3a08e612cf697d4bddbbafc59c4a0e777ceb7232439e3",
    "A simple calculation links two Raman curves",
    "Halve the readings at one voltage and add 20,000. Across 328 points, even the fine fluctuations follow the other curve. The largest remaining difference is about 0.000005."
  ],
  "gao-jia-2020-endometrial-patient-ages": [
    "7c549bd299f1c9eb81be89f173dc56eeee6aa8121757f52054adf11af6bcee48",
    "The patients’ ages vary more than either hospital reports",
    "Two studies of endometrial cancer give the same age range, average and standard deviation for different patients. In each study, the numbers of patients in the age groups rule out a standard deviation as small as 4.9 years."
  ],
  "giamarellos-bourboulis-2020-bcg-interim": [
    "9d7e67e9dee04cce9451f194f5670187cad28b0cb1ae4bcfdd2a3a7cdf8d977c",
    "The BCG trial used a stricter threshold for its early analysis",
    "By the interim check, 18 of 72 vaccine recipients and 33 of 78 placebo recipients had an infection. The paper calls the difference in time to first infection significant. Its p-value of 0.039 exceeds the trial’s interim limit of 0.0054."
  ],
  "gold-2024-smartdelay": [
    "3ab07239f1d63e47ac9edce40d2b83180ea8433751ddc8877d317f2d9f6bc5bb",
    "Did SmartDelay double the chance of a response?",
    "The figure of 2.3 compares the odds of a change on a heart scan. The paper describes a doubling in probability. Comparing response rates directly gives a ratio below 1.92, even allowing for rounding."
  ],
  "han-2023-nise2-sulfur-raman-duplication": [
    "107655c2a1b937eda2681f850e4ed6222f4c6e5f574f1686a13954e69c145ff9",
    "Figure 2k gives identical readings at two voltages",
    "The Raman data label column T as 2.472 V and column V as 2.592 V. All 456 intensity values match, from row 3 to row 458."
  ],
  "han-2023-nitrate-ammonia-xrd-splice": [
    "6659c52c554a2e47ceb20457940f055d3acea2537c0c9b5608a4f78e02c22c19",
    "Two diffraction scans agree up to 30 degrees",
    "In Figure 4d, the first 1,000 readings match from 20.00 through 29.99 degrees. At 30.00 degrees the traces start to differ. The change occurs at a precise point in the scan."
  ],
  "he-2021-pt-surface-strain-cv-scaling": [
    "e96a43035f41d8ac9a3f61b91bf82754e2c24316f073050f8520ec81384ec588",
    "The compression and tension curves share a pattern",
    "Each trace in Figure 4 contains 985 readings. In two comparisons, multiplying one trace by a fixed factor brings every value within about 0.00001 of the other."
  ],
  "he-2022-nature-materials-cage-xrd-348k-clone": [
    "0105ee6ff49d4595bba15e53f6a5e18493dc8afe24f236ee102e539634130871",
    "Two temperature scans stay 35,000 units apart",
    "Subtract the diffraction readings at 338 K from those at 348 K and compare the size of the gap. Across 22,509 angles, it varies from 35,000 by at most about 0.00001."
  ],
  "herrera-perez-2019-medical-reversals": [
    "196bca9004dfacb654d1ed46ba23c85c472737ab0474423b12c217bb497762be",
    "A bypass review reverses the five-year event rates",
    "Three entries in the review follow the same 4,752 patients. At five years the review gives each group the other group’s event rate. Switching the labels reverses which group had fewer events. The trial still found no clear winner."
  ],
  "hong-2024-aqueous-battery-operando-ftir-scaling": [
    "166115a41f2c46e4c235657dadf63b6573940663e4b1605b98d7e90147aa7b80",
    "One infrared trace predicts another across 6,950 points",
    "In Figure 3c, multiply slice 4 by 1.5625 and subtract 47.1875. Every result comes within 0.000008 of the corresponding reading for slice 7."
  ],
  "hu-2024-electrolyzer-hfr-voltage-formula": [
    "5cc67f779fad756f66e5aee35e497c7df0805c4a89cdd1cde4340a225b295214",
    "Four numbers account for almost the entire resistance pattern",
    "In two electrolyser tests, subtract one tenth of the voltage from the resistance. In 2,500 of 2,501 rows the result is one of just four values, even before rounding."
  ],
  "huang-2021-oer-isotope-effect-scaling": [
    "9e2e119d4d124f29966e83fd9120eb9f0566d494eac47f146bd8b6891ac8363e",
    "The heavy water readings follow a scaled water curve",
    "Divide each water reading by 1.10. Of 176 results, 158 match the heavy water measurements to five decimal places. The largest difference before rounding is about 0.0000091."
  ],
  "imai-2008-lung-image-overlap": [
    "53a59649553f4f7e38a18471c9b15647c917c01a953fb457308ce561d2e6b0c2",
    "A patch of lung tissue appears in two mouse experiments",
    "The air spaces at the top of Figure 1F recur near the bottom of Figure 2E. The panels illustrate different comparisons. The original slides could help identify the sample in each image."
  ],
  "jiang-2020-pancreatic-cell-images": [
    "1e188a5c00c5f010e945b5e3e1ad7dd61391975efe3b74d164e7541545908cdb",
    "The same purple cell clusters appear under two treatment labels",
    "In Figure 6A, the first panel shows untreated cells. The third shows cells after researchers reduced TrkA activity. Compare the positions and shapes of the purple clusters across the two panels."
  ],
  "jolley-2014-vaccine-conspiracy-mediation": [
    "cbd79fc6747fa1221f4e96e7a5b5adb154f01c452cd1956a4b3b2d796e0e7349",
    "Three of nine proposed links to vaccination intentions held up",
    "All three involved perceived danger. The reanalysis found less support for explanations involving trust, disillusionment or powerlessness. People who read conspiracy claims still reported lower intentions to vaccinate than those who read a rebuttal."
  ],
  "kim-2024-oect-giwaxs-linear-scaling": [
    "adccbcc4c86d55915cb50bbd86d726bfa8f39a6b0796290afd65ea0eb45365da",
    "One scattering curve predicts the other two electron beam doses",
    "Start with the 300-dose readings in Figure 3a. Taking half of each value and adding 15 closely predicts the 500-dose curve. Taking 40% and adding 15 does the same for the 1,000-dose curve."
  ],
  "kim-2025-lis-battery-operando-xrd-scaling": [
    "87562c1aebd3388af5781d06069886b50db418d75d423ba8dfa2c5dc3d65f652",
    "Consecutive diffraction scans agree at 245 of 301 positions",
    "Scans 20 and 21 differ at 56 positions. The two sheets also contain six scaled versions of scan 20. Comparing those columns helps distinguish exact repeats from proportional values."
  ],
  "kim-2025-nature-materials-ecl-neuron-scaling": [
    "239cc41dc9a25add7302df9baf342dffc687625eaa9335509b5d9ae71802dc43",
    "A single scale factor predicts brightness to within one unit",
    "After rounding, 85 of the 126 predictions match the recorded brightness exactly. Each of the remaining 41 misses by just one unit. The calibration method could explain how the two traces relate."
  ],
  "lee-2024-fuel-cell-joule-inflation": [
    "49ee5a431057fd7003f0bc22068bdb1e4fe3cbde5de2ae266c49f9cc0f8d9a58",
    "Four fuel cell series report about 5% more power than expected",
    "Multiplying current by voltage gives a reference value for power. In each series, the median reported power is about 1.05 times that value. The ratio varies between readings, and two panels share a series."
  ],
  "li-2022-lipid-histograms": [
    "629262802931fe9c2c06e1edf6cffcdd77dcf9031ee8b1d2d7dcd1e45bb3abbf",
    "Empty particles and particles carrying RNA have the same distribution",
    "The source columns agree in all 100 bins. Shared zeros explain only part of the match. The other 51 bins have identical positive frequencies."
  ],
  "li-2023-perovskite-hbp-tga-duplication": [
    "19ee85234412fab5125a88aea9598ae31dbb5209e7f3ba769478ec4958b101ae",
    "Two material labels share an entire thermal analysis",
    "Figure S6 names the samples BDA-HBPs and HDA-HBPs. Columns F and J share all 4,651 weight readings. Columns G and K also share all 4,651 rates of change."
  ],
  "li-2024-upconversion-nanoparticle-scaling": [
    "7e6b810ba372f47d4866c3d32426a6f685fac987edede68309a6a43dc904514a",
    "Three emission spectra have almost the same shape",
    "Rescaling the three curves in Figure 6b brings them close together. A separate check found that the green-to-red ratios in Figure 6d agree with the quantum yields in Figure 6e."
  ],
  "li-2025-hpda-cross-paper-tensile-clone": [
    "c527f02b0381abd730bb419e8acc6f7461e93bd76646775c96c2a5c056256727",
    "Two papers give identical load and displacement data for differently named materials",
    "The 2023 and 2025 files share 94 displacement readings and 94 load readings. The sample names differ. A description of the samples’ origins could explain whether the authors used a common reference."
  ],
  "li-2025-transgenerational-hormesis-source-data": [
    "c9cac492bfada840d42242d44e85a70b3165eec3e15dfbba32dd81b74be974da",
    "A fixed multiplier links worm measurements across seven figures",
    "In 24 fluorescence columns, scaling measurements from another experiment reproduces the readings for individual worms. Some columns use factors such as 1.10 or 1.32. Another follows the original values multiplied by 3.5 and reduced by 7."
  ],
  "li-2026-plos-biology-lysosome-source-data": [
    "18108c45910bfa98099721b477c6e400fe2a8b8b0401385b501fdd3ac88c5255",
    "Two numbers recur in 58 of 60 control measurements",
    "In Figure 2E of the roundworm study, control sizes cycle through 1.23456 and 1.98765. A separate sequence in row 102 affects the result of the rescue experiment in Figure 7C."
  ],
  "liu-2022-metal-transfer-raman-cu-pt-clone": [
    "85fccea4d2b7a711d2add54c82520cb468cc1717178479898dd1f46c1771a0e3",
    "Copper and platinum have identical Raman data in the workbook",
    "The headers identify two metals, but every reading in column B equals its counterpart in column E. The match spans 1,009 rows."
  ],
  "liu-2024-bivo4-esr-lsv-scaling": [
    "09c2782dd90a5bf7110200226dbfbe61be8f4b9d7f7dd3cd92a6db1c6af318ac",
    "The five-minute and seven-minute spectra agree point for point",
    "All 1,024 readings in the two Figure 3c columns match. The current curves elsewhere in the paper show a different pattern. They agree only approximately, after rescaling."
  ],
  "long-2023-nanocrystal-uvvis-aliquot-scaling": [
    "88de47139f4c1d58b01a23e4fb018a69472a84520068bbccacae2d013311f595",
    "Later spectra follow earlier readings with a change in scale",
    "In Figure S8, increasing the 30-second readings by 2% closely predicts the one-minute spectrum. Increasing the ten-second readings by 15% does the same for the two-minute spectrum."
  ],
  "lu-2023-ru-electrolyzer-durability-clone": [
    "a0afcabed8a6cd77ec6ad7a3720a304c8f07d14e9de80f9e2851de5abe73080f",
    "Two traces from a 100-hour test move almost in lockstep",
    "Figure 6e compares tests at 1,000 and 2,000 mA/cm² at the same times. Multiplying one series by a constant and adding a fixed amount puts every prediction within about 0.00000723 of the second series."
  ],
  "luo-2025-pil13-rice-drought-source-data": [
    "a50a826e8f878cf93fda21a886a3a31312ba7295b7d36ea07c504b423a282d81",
    "Thirty drought readings change by whole numbers while all five decimal places stay the same",
    "The rice and soybean study reports new measurements on days 10 and 20. Subtract the earlier values and each difference is a whole number. In Figure 6H, ten values also fall exactly halfway between the comparison values."
  ],
  "lv-2024-organic-waveguide-pl-affine-shift": [
    "734754c642c8819d2557ef52d63b69d137dd9051ebd063df9d5fff4c5dec7157",
    "Two emission curves in Figure S29 nearly overlap",
    "Changing the scale and height of the trace at position 4 brings it close to the trace at position 5. The published formula still leaves small differences in intensity, so the match is approximate."
  ],
  "ma-2023-zeolite-pt-xrd-scalar-shift": [
    "29c10668d239f1b7e76b30c1d4cd5f45ace40b7551dc31c67ae68c04405cfc1c",
    "A shift of 0.01 degrees aligns two diffraction curves",
    "Move the angles by one hundredth of a degree and multiply one intensity series by 1.0206. The curves then agree to four decimal places across 2,251 rows."
  ],
  "mangiarotti-2023-max-planck-vesicle-frap-duplication": [
    "93c87ff13aecbc1fc1df9f64dc37ade02c14ba3adb951ff5cce2a174df8cf54a",
    "Two vesicles show nearly the same recovery pattern",
    "Figure 7d follows vesicles 02 and 04 for 160 frames. Multiplying one trace by about 0.9714 brings the two recovery curves into close agreement."
  ],
  "maschalidi-2022-slc7a11-efferocytosis-duplication": [
    "e40027961188ff77dd9d6ba18d539e908f38970cdbf8e07bd9e5657eae0496cd",
    "Fourteen control columns contain seven different traces",
    "Each control trace in Figure 1h appears twice. In Extended Data Figure 6b, two groups with different labels also share an entire trace. The workbook shows which values repeat but cannot explain why."
  ],
  "maurya-2023-ppef-topoisomerase-source-data": [
    "1fa813c8391921ccd4bae1b03f6b58b0fa37ea9103e27c9a0a8c988783bc0da6",
    "Spreadsheet formulas generate values described as independent growth measurements",
    "The antibiotic study describes three independent experiments. In Figure 5A, 232 formulas calculate values by multiplying another cell by 0.9 or 1.2. The lab records could show which columns contain direct measurements."
  ],
  "mitchell-2016-bjpsych-phq9-phq2": [
    "662b73241c5e3998d2d9e93704a8a605278f0d5664f29b3c366e6f2b52963ff7",
    "The PHQ-2 screening figures give very different likelihood ratios",
    "Table 4 reports a positive likelihood ratio of 0.922. Dividing the sensitivity by the false-positive rate in the same row gives about 37.8. The two values lead to very different interpretations of a positive screen."
  ],
  "mo-2025-piezo1-image-duplication": [
    "123a9356e46f7aff6b6f3eddf81cc6b858af79fb5d326ab300fa39378608cf35",
    "Two figures show the same dots for different gene experiments",
    "Figure 3A plots changes across thousands of genes. The caption for Figure 4A describes the activity of one gene. The red and blue dots occupy the same positions in both plots."
  ],
  "mochizuki-2007-jikei-heart": [
    "6b65b48680efb6ed791e8e0c5c7cdb1eac94de9e6aa6b1f6546f88902730bed1",
    "One doctor’s records account for the difference between trial groups",
    "Jikei University found 9 events in one group and 90 in the other among patients recorded by one doctor. All other doctors together recorded 84 events in each group. Investigators also reported changes to blood pressure data."
  ],
  "mukherjee-2024-trf2-il1r1-source-data": [
    "913c8b034c40d7a00ad3a550c683ee69862d10faf70f69fe91ae98b960b58086",
    "Five digits dominate eleven spreadsheets in a cancer study",
    "The digits 3, 4, 7, 8 and 9 account for 85.2% of the digits examined in eleven sheets, compared with 49.7% in nine others. Two blocks of 24 measurements also differ only by whole numbers."
  ],
  "nam-2019-stoddart-mirkin-mof-xps-xrd-clone": [
    "43651bebfe9303a0d71a9b6b0608a8944784065abd0b9ec2b3f63a48b403638f",
    "Battery curves overlap after a vertical shift",
    "The paper labels the samples as pristine and charged once. Shifting the plotted lines brings their features close together. This comparison uses coordinates from the published PDF, which limits the precision of the match."
  ],
  "nguyen-2021-iapp-amyloid-spectra-source-data": [
    "ea45596d7be0d44d6acb0756ae39365fe7278c84385732d87066ad516468c03b",
    "Repeated numerical patterns span 36 sheets in a diabetes study",
    "The patterns occur in spectra, cell survival data and measurements of membrane damage. In 21 cell survival wells the readings differ by exact multiples of ten while retaining all five decimal places."
  ],
  "ortel-2020-d-dimer-baseline": [
    "8f4bb59f0e46063d6d7f78132874564af462e5b408ae5771e99c8f9153ebdf7e",
    "The guideline reports 9 fewer clots per 1,000 people. The trial counts imply 115 fewer.",
    "The trial recorded deep vein clots in 15 of 120 people who stopped treatment and 1 of 103 who resumed it. Using the lower risk among those who resumed treatment as the baseline reproduces the guideline’s smaller estimate."
  ],
  "patel-2011-rocket-af-bleeding": [
    "e3a6cd2999061dcebc7c4b470d353989713bb6c0c8337782a4ed63e4a10523ec",
    "A guideline labels whole-trial bleeding percentages as annual rates",
    "Two numbers in the atrial fibrillation guideline match the proportion of patients who bled during the entire trial. Treating them as yearly rates doubles the apparent difference between rivaroxaban and warfarin. The trial reports both measures separately."
  ],
  "petris-2020-rgo-afm-topography-duplication": [
    "788ffe3b3b5443c8c97cdcc9b397a042961a44734cda2f151f4fb9ff03eb3b76",
    "Two film images share surface features and raise a question about scale",
    "Figures 7a and 9a show matching details under different film labels. The axes span 5 micrometres, while Table 3 describes squares 20 micrometres across. The original scans could clarify which areas the table covers."
  ],
  "pfeffer-2009-treat-coronary-count": [
    "cce73ed2b4d247f806e54f2b661d319345f8213208c0ab468f2d67af6e63b3fc",
    "The guideline counts 100 more coronary events than the trials account for",
    "The published trial data reproduce the pooled hazard ratio in the anaemia guideline. They leave 100 events in the comparison group unexplained. Those extra events make the higher blood count target look more protective."
  ],
  "poise-2008-surgery-beta-blockers": [
    "593fd5d6fa6794d8a7ced989673cb9694d12122a2fc334d7e338d59754329651",
    "The answer changes when the surgical trial counts deaths and strokes together",
    "Metoprolol looked protective on the trial’s main cardiac outcome. Counting patients who died or survived a stroke gives 45 more such outcomes in the metoprolol group. The trial examined treatment started around surgery."
  ],
  "qiao-2021-anode-free-battery-gaussian-raman-maps": [
    "6128f0751dc3d6f50d0d033942545f85773fcf22815de901716a84a3aa146479",
    "Two Raman maps have identical values in all 900 squares",
    "The C1 and C5 sheets each contain a 30-by-30 grid for Figure 3c. Every square matches its counterpart. The workbook leaves open whether the two labels refer to the same measurement."
  ],
  "reinhart-rogoff-2010-debt-growth": [
    "5a362b2e044dccb34819794a1f6728ef9d222f73d09c02608f7631241c879954",
    "Restoring five countries turns a small contraction into growth",
    "A spreadsheet formula left five countries out of the average for high-debt economies. Including them changes the sign of the estimate. That correction alone does not explain the full revised growth figure of 2.2%."
  ],
  "rocchi-2022-mouse-fmri-brain-region-duplication": [
    "38470dee43ebc90dd909da81ea477e6ee4aebe80dffca1e8f71da711283e7312",
    "One brain connection has 208 more measurements than the study design allows",
    "The spreadsheet reports 4,144 readings from nine mice for one connection. The excess complicates the proposed explanation involving slow electrical rhythms. The scans still showed stronger connections after the intervention."
  ],
  "ruddox-2017-atrial-fibrillation": [
    "d283557f6385da6152210c633064802c00d068f16146532d331f97aa644fd11e",
    "A heart review’s count differs by the size of one control group",
    "The gap is 12,468 entries, exactly the size of a control group. Another group appears twice. Removing the repeat still leaves an association between atrial fibrillation and heart attack."
  ],
  "ryu-2023-nature-energy-cathode-li1s-xps-scaling": [
    "f328c626fd948040e7865deec1e599567d7a7da2229cdca3441376109501914e",
    "An increase of 10% brings two lithium spectra together",
    "Multiply the 90 readings in column T of Figure 2c by 1.10. The results track column S so closely that the largest difference is about 0.000005."
  ],
  "saeed-2022-ethical-leadership-cohort-ring": [
    "bbc33fa1804abb370ce296401a9a624c81791a4b356ad96176a115ec4c7e153f",
    "An employee survey and a tourist survey share nine statistics",
    "The two reports give the same three averages, three measures of spread and three correlations for demographic characteristics. The underlying responses would help explain why two different groups have identical summaries."
  ],
  "shangguan-2022-gold-co2-drifts-shift": [
    "e17bcc1330b1d8386f9050f5db96c976c0c1e077d28cd2b5acc5790633a769de",
    "Two infrared traces stay almost the same distance apart",
    "Subtract the five-minute reading from the ten-minute reading at each of 80 points. The resulting difference stays close to 0.305 across the spectrum."
  ],
  "shi-2022-znin2s4-raman-shift": [
    "17db7d0585b21685f00146807beb164db33899fea75e6f61762ab98fef7838c3",
    "Every Raman reading differs by exactly 6,500 counts",
    "In Supplementary Figure 4b, the intensities rise and fall together. Subtracting one column from the other gives 6,500 at each of the 250 points."
  ],
  "shi-2025-nature-pd-xps-ga2o3-niox-clone": [
    "45aceb597902c1d6878ab11bea0d4337aa862a815b848666e6cf3167947cb05c",
    "Two palladium spectra share an energy scale and a nearly constant gap",
    "Figure 1g uses the same 145 energy values for both spectra. At each energy, the intensities differ by about 68.52."
  ],
  "shu-2012-insurance-mileage": [
    "e74a05d3e0959a419ef516ddfa1e117dc8011affd79f2d8df5475acd76bee7ad",
    "The drivers differed by 15,342 miles before signing anything",
    "In a study PNAS later retracted, drivers who signed an honesty pledge at the top of a form reported 2,428 more miles on average. The two groups began with a much larger mileage difference in the opposite direction."
  ],
  "smith-2021-galectin9-bcell-source-data": [
    "7b1822067d366b77aa01f7bfb4eeeff8b4f0160558e33be8fd39c78496d7e43f",
    "How did three mouse measurements become ten entries?",
    "In a study of immune cells, spreadsheet formulas generate additional values from earlier cells. One formula multiplies a reading by 0.973. To establish how many mice contributed independent observations, readers need the original sample records."
  ],
  "su-2025-taf1-kctd9-image-duplication": [
    "ceec465e2f18af41b3b4d5c5dc07451bf48a55f8b016313db94d0104d1976101",
    "Two labels point to the same tissue features",
    "The first image in Case 1 carries the label TAF1. The third carries KCTD9-K129bhb. A pale diagonal band, the brown nuclei above it and the cluster below it line up after a small shift."
  ],
  "tan-2018-hat1-drought-source-data": [
    "11f10df899e1ea890052052a660b382d0482a1955de482baa13bb11e26c2d7aa",
    "Plant study spreadsheets work backwards from the results",
    "Formulas in the supplement calculate individual gene activity and assay readings from final values. In Figure 3B the sheet also works backwards to obtain all 98 fresh weights. Original instrument readings would allow an independent check."
  ],
  "tayyebi-2024-perovskite-ammonia-day3-scaling": [
    "6060e10670e87278546b0e187ac19f70d57b2c36831eb9d027c711c5e031e3b0",
    "Two current density curves match after scaling and rounding",
    "Multiply the day 1 readings by 79 and the day 3 readings by 82. Round each result to the nearest whole number. All 341 pairs agree at that precision."
  ],
  "van-doremalen-2021-intranasal-chadox1-swab-source-data": [
    "1499841b2f398ed55590a0cfda63efbbcf09afc3bccaa51c2c992b861c6ab83b",
    "A spreadsheet formula puts 37.2 trillion copies in one throat swab",
    "In Figure 1D of the nasal vaccine study, a formula links a day 3 value to a day 1 reading about 45,918 times smaller. The check concerns the spreadsheet calculation. It found no corresponding problem in the monkey data or transmission study."
  ],
  "van-gelder-2024-apixaban-kidney": [
    "33225cdd07ae91cc9002ad168c2d17c707ed82572cd44acd8cfc8f3d2f05159a",
    "A dosing table omits a kidney function criterion",
    "For some adults with severe kidney impairment, the European guideline table and the product information give different apixaban doses. The table omits a criterion that applies on its own. The surrounding text does discuss lower doses."
  ],
  "virani-2021-aha-years-of-life-lost": [
    "f10496d314f86808750a9826482c6e6f0643dd6ca9bb50bba505a8418be92745",
    "Two figures for years of life lost differ by about two million",
    "The American Heart Association’s 2021 table lists 286,800 years of life lost to opioid use disorders in 2019. Working backwards from the reported increase gives about 2.29 million. The discrepancy recurs in later editions."
  ],
  "vlaar-2008-clot-aspiration": [
    "d118ba1d1ae2346b534fc826b3855c4285f4311b4e10a0b6fe440943864c1aa6",
    "Larger trials changed the evidence on clot suction after a heart attack",
    "An early trial reported 17 fewer cardiac deaths with suction. Larger trials found no clear benefit from routine use. In the largest, 60 patients assigned to suction had a stroke, compared with 36 controls."
  ],
  "wang-2019-catalyst-spectra": [
    "5b39da1051fff9ec6c64fcfe8bee753681056f36cc9680fcfbb81a7c7ab84323",
    "Cobalt and nickel catalysts share one complete spectrum",
    "At the first absorption edge, all 321 energy and intensity pairs agree for both catalysts. At the second edge the spectra differ. The match is specific to one part of the workbook."
  ],
  "wang-2020-distress-direction": [
    "5fbf49713a3f268b6816fe85c43ba611969a83b5415c1d218e943b1600ecc727",
    "The abstract reverses the results for stress, anxiety and depression",
    "The abstract and conclusion say women scored higher on all four measures. Table 1 and the Results section give men higher scores on three. Only the reported impact of the event was higher among women."
  ],
  "wang-2020-mask-coefficients": [
    "ac357ecbddff422598107925cb98b04677278942c56b53b010ad61e270ad38ce",
    "Three pairs of signs point in opposite directions",
    "The paper links mask use to lower depression scores. In the second survey, three positive coefficients have negative test statistics. The table leaves readers unable to tell which direction the analysis supports for those groups."
  ],
  "wang-2021-interfacial-water-raman-sculpting": [
    "597fc3fa15e8c14c7376121fcb1c7510b3d9663d2a58a59f15ede0002a3f58d6",
    "Two Raman curves move together over part of Figure 2a",
    "Across much of the plot of the two O–H spectra, the gap between the curves changes at a nearly constant rate. How much of the figure counts as a match depends on how large a difference the comparison allows."
  ],
  "wang-2025-bivo4-xps-depth-scaling": [
    "468aaee30bcaa6f181ddfdaa1359d43a627f6cff8cc6f4fcf6a3e6ad467d6e46",
    "Five depth profiles share features across 171 positions",
    "The peaks and dips in Figure 2d follow closely related patterns. Three calculations that change the scale and starting level reproduce the shapes in the five columns."
  ],
  "watson-2021-treg-lactic-acid-seahorse-duplication": [
    "ed9d3357ad9a2d51711bb7098da773641cec7f37fdf63356d263adc8b9f451a4",
    "The lab confirmed a spreadsheet copying error. How much could it change the mean?",
    "Removing one value from each matching pair raises the average for one measure of cell metabolism from 30.37 to 32.24. That illustrates the effect of excluding duplicates. The corrected average depends on the replacement readings."
  ],
  "wu-2023-carbon-electrocatalyst-spectra": [
    "ca224fdb07f0fd90fe524caeb1e1714b015f49eaee4e43dfce8c3e865070cf9a",
    "Two pairs of spectra match despite different voltage labels",
    "The Raman pair shares all 3,071 readings. A separate pair in the infrared data shares all 6,977. In both figures the labels indicate different voltages."
  ],
  "xin-2023-hydrovoltaic-scalar-scaling": [
    "c9191b50b1c628298a03b7afd8359b91d93eadeba569da2f83014202558d5243",
    "A scale factor of 0.6716 brings the curves in Figure 5b close together",
    "Scaling one curve by 0.6716 closely predicts the other in Figure 5b. Figure 5g requires a different multiplier. Small differences remain in both pairs."
  ],
  "xiong-2020-risk-factor-review": [
    "d10ccee11a93a27fee4cdd4c503a3a54ba4522196694a999d235e9533123086b",
    "Two of five reported risk categories appear across all four outcomes",
    "The review lists five categories shared across the survey outcomes. Using the source tables’ 95% intervals, only poor self-rated health and the group of three physical symptoms consistently accompany higher scores."
  ],
  "xu-2020-colorectal-rescue": [
    "2df1ed7c7691c6f1270d3cb0d0ceebfd669e94defb07f77cb50a42a74f628887",
    "Photos with and without an inhibitor share cell clusters",
    "The researchers studied whether an inhibitor helped colorectal cancer cells cross a barrier. In two cell lines, parts of the images overlap across treatment labels. Those areas cannot show how the cells responded to treatment."
  ],
  "xu-2020-ornl-pd-hefo-used-xrd-scaling": [
    "c29d6d4bfb39ed0783df6084330758e4951f005b0a800b54e08b4d3df5060ed9",
    "A calculation links diffraction readings before and after catalyst use",
    "Multiply the fresh catalyst intensity by 0.80 and add 15,262.2575. The result closely follows the used catalyst reading across 1,524 rows."
  ],
  "xu-2022-cancer-pdt-abda-scalar-scaling": [
    "7a865eb9c9fc7c213d054b157d6606209055c1a58959022d0b0edff9941e5ece",
    "Three spectra track a reference curve at different scales",
    "The match for the 95% water samples is approximate. A separate sheet in the same study contains an exact match between the readings at zero and four minutes. These comparisons show different degrees of agreement."
  ],
  "xu-2022-hip-fracture-delirium-rct": [
    "92305f823a6cde1295d142f0a05f18279d94e869e8729370060f72cf7d120cac",
    "The hip fracture trial recorded two cases of delirium versus six",
    "The paper reports a p-value below 0.05 for the difference between 2 of 35 patients and 6 of 33. A two-sided Fisher exact test gives about 0.145. The smaller count alone leaves considerable uncertainty about the effect."
  ],
  "xue-2024-pt-fuel-cell-joule-inflation": [
    "861554bb433a34bc6b7ee61678b5913dd017ad5b3003e26ccafc06d2d8d95416",
    "Power density differs from the product of current density and voltage in seven series",
    "For each fuel cell reading, divide current density times voltage by the reported power density. The average ratio is close to one in three series. In the other seven it ranges from about 1.05 to 1.122."
  ],
  "yang-2019-membrane-diffraction": [
    "ca185519749f4f7d8ae6508361b7f352889aa510ad0470cec00c36239739a875",
    "A membrane’s readings match before and after 15 days in ethanol",
    "The black curve represents a fresh membrane and the red curve represents the soaked sample. Align the curves and all 2,351 readings coincide."
  ],
  "yang-2022-artificial-antioxidase-uvvis-scaling": [
    "7dae530c878a53bb6e47b2f06d39d28a2776f4b8b45f711c2f8a2601f0c5f810",
    "The curve after 50 cycles follows 98% of the starting values",
    "Across 3,000 wavelengths, reducing each initial reading by 2% predicts the later measurement to within about 0.000005."
  ],
  "yang-2024-crop-rotation-soil-carbon-source-data": [
    "07903f5f7d2822eabbd82eb736cdca402ff1eab1b869cd2b3a25415b2b2f7ac4",
    "Soil carbon splits into the same four proportions every year",
    "Across crops and years, the four soil layers account for 67%, 13%, 15% and 5% of the total. All 12 error bars also equal 3% of their means. The field measurements could show how much variation the reported estimates capture."
  ],
  "yang-2024-mecp2-quiescence-source-data": [
    "dd6342994a7bc3720c9f5dabfab5dfeeac291284b3710f3b8adca427127e4054",
    "All 18 values in one liver experiment equal 60% of another set",
    "The workbook for Figure 2I reports a rescue experiment. Multiplying each corresponding value in Figure 2E by 0.6 gives the entries in 2I exactly. The sample records could clarify whether the experiments share data."
  ],
  "yang-2024-mir802-adipose-source-data": [
    "bd0cfac3de7a223b5799c82c5cbf66d1c4f4557bc5bd2ec2edab5a848a4d4824",
    "A formula links most of the blot measurements in a mouse study",
    "Of 573 sets of three readings, 513 follow exact formulas to eleven decimal places. In one pattern, multiplying the first reading by 1.03 and subtracting 342 gives the second. The original blot images would help check the measurements."
  ],
  "yeh-2022-doppler-image-duplication": [
    "84abe1ea611183c1525619e39b39fdb9694533f72f8e9922981b23c786161d48",
    "Two groups share features in a scan taken before treatment",
    "Figures 6A and 6E label the scans as groups 1 and 5. The same small red patches and scattered blue dots appear between the hind legs in both images. Both panels show day zero."
  ],
  "yu-2022-lithium-pouch-cell-replicate-duplication": [
    "7f6aea4e5cedaccd14e9ab327c4a342010b9991c81875d31ec9efa1f5fd93a24",
    "One battery series repeats the first 101 readings of another",
    "Every value in the shorter column of Figure 5j agrees with the start of the longer column. The original cycling records could show which battery cell supplied each series."
  ],
  "zeng-2023-fenc-cross-paper-fuel-cell-duplication": [
    "0de4254eacc386c8892969cc55ac5bec94f692faba4cab1460c820b4c02da10e",
    "Two fuel cell papers share 64 pairs of readings",
    "After converting units, current and power agree to five decimal places at four cycle counts. The voltage readings at 30,000 cycles require a separate step. They line up only after shifting one series by a row."
  ],
  "zeng-2024-mn-nitride-fuel-cell-joule-law": [
    "1bafafb583046d1ce2fc4620a7a3ebd34ed0c53d83a478c2951599031e31bef0",
    "Changing the current units leaves 17 of 19 power readings unexplained",
    "With the printed units, all 19 nonzero power densities differ by more than 2% from current density times voltage. Reading the current as amperes instead of milliamperes brings only two within 2%."
  ],
  "zeng-2025-ferroelectric-capacitor-fatigue-source-data": [
    "e9b819371210aea49d8939e365631c646fbc1e291de76d3769932850b318f36d",
    "Four later capacitor tests repeat the outlines of earlier runs",
    "After 50,000 cycles, each of the four remaining tests shares all 401 electric field readings with an earlier run. A constant factor links the polarisation values. The original runs matter because the study reports durability over a million cycles."
  ],
  "zhang-2019-raman-tags-scaled-replicates": [
    "ee515334d97e5bc59ffb6e6f56d229bc8f8562fa5ff635b2a5e45c9c5593a221",
    "Raman spectra at different exposure times follow the same shape",
    "In the 785 nm sheet, multiplying one column by 2.12 closely predicts another. Small differences remain at the precision stored in the file. Exposure settings could help explain the relationship."
  ],
  "zhang-2019-rapamycin-trpml1-source-data": [
    "6467f7fd2c4f0001b66f56668b779e57a39ba44c119da1a4c147be9afc2e5242",
    "The same set of multipliers links measurements across six charts",
    "The spreadsheets list 40 cells per group. Applying a list of 20 multipliers to the first half predicts 868 of 880 entries examined in the second half. The check concerns the cell measurements behind Figure 4 and its supplement."
  ],
  "zhang-2021-sgb-sah-brain-injury-rct": [
    "005a646a906f41b9539baa0145f7e910ee4084dcbb4ef0eda130a49ea2f52510",
    "The trial lists 110 patients but the allocation sheet stops at 100",
    "The published file leaves ten assignments unaccounted for. A separate calculation using Table 2 also finds weaker evidence for differences in paralysis and recovery than the paper reports."
  ],
  "zhang-2022-pancreatic-migration": [
    "91e3da008e011bb4ebc03e38abacb4159426ff64f62541ce70806e76cc054d1a",
    "The same pancreatic cancer cells appear in two migration tests",
    "One set of photographs illustrates a genetic experiment, the other a drug experiment. The overlapping clusters of cells cannot independently document both results. The original image fields could establish which experiment each photograph shows."
  ],
  "zhang-2023-catalyst-curves": [
    "2270f3cad16abcb08f27813e8878345ca6cd0db16a8b7037ef8a5dc74db1aa8d",
    "A peak in Figure 6b exceeds the range of the source data",
    "At the scale printed on the graph, one peak is more than five times as high as the spreadsheet allows. The peak concerns hydroxylamine, a proposed intermediate in the reaction. The study measured ammonia output separately."
  ],
  "zhang-2023-ni-carbon-nitride-raman": [
    "c07bf269042703899f5fa32c5cc77922da0821f49e77565e0de2c9e38000c726",
    "Two Raman traces share small fluctuations on both sides of a peak",
    "The paths in Figure 5h have 408 horizontal positions in common when the comparison includes the start and end points of curved segments. Those positions allow a closer look at the small variations around the main peak."
  ],
  "zhang-2026-covid-chemokine-plasma-mixing-source-data": [
    "ee11f7b140ea44d7eddfb3017f9a95dfc1e135a3a1dc9e5e96dfefd47e73ac10",
    "Ten control profiles can be reconstructed from three donors",
    "Figure 5 compares blood markers in 16 patients and 13 controls. Ten control profiles are exact combinations of the other three. Using only those three as independent controls changes the number of comparisons meeting the adjusted threshold from eight of 33 to zero."
  ],
  "zhou-2023-hydrogel-ftir-paam-vh5-shift": [
    "90448125a469c796b751c0495cf872b7a80903f13b56e1636674372e72755b84",
    "Two infrared curves stay about 14 units apart",
    "Subtract the PAAm readings from the VH5 readings in Figure 1d. Across 7,468 points the result stays near −14, even as the intensities change."
  ],
  "zhou-2025-micelle-sirna-source-data": [
    "12be7b398d01a4ec7d59f5cbf3404476e95d18dcb28c523d6d0f8faee7536948",
    "Two mouse weight series stay exactly 1% apart for 83 days",
    "All 85 weights in the comparison group equal 99% of the corresponding values for the study treatment. Fixed ratios also recur in two other assays. The original animal records could establish which readings came from separate weighings."
  ],
  "zhu-2019-copper-auger-cross-paper-duplication": [
    "2fa1e586c94eb72279efee229486e685f61fc6a41949792997469ec2deb6c92b",
    "Two catalyst papers share a 601-point copper scan",
    "The studies use the scans to identify copper in different materials. Reverse the order of one series and all 601 readings match, down to small bumps in the curves. A shared reference scan is one possibility to check."
  ],
  "zhu-2019-perovskite-stern-volmer-geometric-scaling": [
    "859663ca1d3adbded95be5bc8b3bc10d6de47d6725e2fae34130f2760032e1b2",
    "Five emission curves follow a repeated drop in intensity",
    "The readings in air are about 96% of the readings in nitrogen. Each of the next four curves follows roughly 90% of the one before it. The ratios describe an approximate pattern across the series."
  ],
  "zhu-2025-oral-cancer-image-duplication": [
    "7ab46e46022d50920f07dc7a75ef512dd5b6cbf28658647a0d611ace163b72c7",
    "A figure caption promises a chart but the panel shows tissue photographs",
    "The caption for Figure 4A describes a database analysis of CDCA8 and signalling pathways. The panel repeats the tissue photographs in Figure 1A. A second pair of figures also shares images."
  ],
  "wei-2022-tpvb-elderly-delirium-rct": [
    "a23b3e6f05b9b0ae825d5246041f595b9275d371538b31e0bdf67683181fc894",
    "The lung surgery trial’s counts give weaker evidence for three reported benefits",
    "Recalculating the comparisons from the tables puts three delirium and recovery results above the usual significance threshold. One group also totals 180 patients where the trial lists 170. The analysis needs a consistent set of counts."
  ],
  "gong-2020-lma-thyroid-sore-throat-rct": [
    "6d67fcf837380e51af1524563fe065532912f27e0410602389341b584b3bd3a6",
    "Sore throat counts give different p-values at one and 24 hours",
    "After thyroid surgery, the trial reports p-values below 0.001 at one hour and 0.012 at 24 hours. Two-sided Fisher tests on the published counts give 0.086 and 0.289. Neither comparison meets the 0.05 threshold in that analysis."
  ],
  "liang-2015-mof-biomineralization-pxrd-duplication": [
    "070090ce563272a710df98ad1459be3a04286ad9be357aeca8efce6e9cd4d93f",
    "Four samples share two pairs of diffraction patterns",
    "In Figure 3a the DNA trace follows the albumin trace after a shift. Insulin and lipase also share small fluctuations until the insulin trace flattens. These comparisons use the lines drawn in the published figure."
  ],
  "shep-2019-curcumin-diclofenac-knee-oa-rct": [
    "586b7367a74de06e4d478cd771e5167ddbe6f52891720cdf7ff60a1b10571905",
    "The reported white blood cell percentages leave 13% to 15% unaccounted for",
    "Across Table 7 of the knee arthritis trial, the listed cell types fall short of the total. A separate check found that the red blood cell measurements also disagree with one another. The lab reports could clarify the table."
  ],
  "wang-2023-esketamine-cesarean-ppd-rct": [
    "bbc42a134fd8b43674cbab58b479dc58a2b848ad0887973fa852b48c1dc55847",
    "A caesarean trial shares ten baseline averages with an earlier study",
    "All ten averages match a 2021 trial. Eight outcome counts also match a separate study of vaginal births. The participant records and analysis tables could help establish how the three reports relate to each other."
  ],
  "raeissadat-2021-prp-prgf-ha-ozone-knee-oa-rct": [
    "787ea506c741e0c800f8a633f2ed404080b1ab6b821bf7b0142b81e3bae901f3",
    "The knee trial’s function scores repeat stiffness values",
    "Twelve cells in Table 3 appear to put stiffness measurements in rows for physical function. The distinction changes the direction of one comparison between ozone and platelet-rich plasma. The underlying scores would clarify which treatment the row favours."
  ],
  "tangjitgamol-2019-actlacc-cervical-cancer-rct": [
    "884a09c3b3747551cefd483d51416696065834884808031ae129a940c52a0fe9",
    "The cervical cancer trial’s recurrence counts give a p-value of 0.157",
    "The paper reports 0.029 for the difference in systemic recurrence after extra chemotherapy. Applying the trial’s stated chi-square test to the counts gives 0.157. A separate comparison of complete tumour response also differs from the published result."
  ],
  "cao-2020-student-anxiety-precision": [
    "7095aba20124ab1e5f351bc090b7277669d47b51511cc3730017a7e5e7dd4355",
    "Can 39 students support such a precise anxiety estimate?",
    "Of 7,143 students, 39 reported knowing someone who had been infected. The paper gives a standard error of 0.120 for the estimated association with anxiety. Under the usual ordered logistic model, the smallest possible value is about 0.265."
  ],
  "gao-2020-social-media-odds": [
    "08f5e5b39d6f8dc933b092214e1877935324133406d3df62ca83758f8996dfa8",
    "The survey counts and the reported 91% increase do not fit together",
    "Figure 3 links frequent social media exposure to higher odds of screening positive for both anxiety and depression. Keeping the other estimates within their rounding ranges puts the increase below 80% in the same model."
  ],
  "huang-zhao-2020-survey-odds": [
    "efce56dea83dd30e046b74c51f5c7a6254776c607153269c8b5077cf60113878",
    "Thirteen odds ratios differ from the survey counts",
    "Among people under 35, 1,199 of 3,155 met the anxiety screening threshold. Among older respondents, 1,341 of 4,081 did. Comparing the younger group with the older one gives an unadjusted odds ratio of 1.25. Table 5 gives 1.77."
  ],
  "heidarzadeh-rad-2020-probiotic-depression-bdnf-rct": [
    "0145d9571db8efffa01865d11ce66fb388057a60d968acbd2e2fd2e703f4ce68",
    "The placebo estimate falls outside its own confidence interval",
    "The probiotic trial reports a small rise of 0.009 in the placebo group’s BDNF measurement. Both ends of the accompanying interval show a fall, from −0.047 to −0.039."
  ],
  "rahimlou-2016-ginger-nafld-rct": [
    "7fe012730e6cb0b02898c4178a6f45c957aec45a8b056d75a175656ae9994a5a",
    "A ginger trial’s liver enzyme result depends on how the table reports variation",
    "The study describes the spread of its measurements as standard deviations. Reading them as standard errors resolves one discrepancy, but the recalculated comparison for the liver enzyme ALT then gives a p-value of 0.058."
  ],
  "seo-2017-ptz-ertapenem-esbl-uti-rct": [
    "ec1719017e93fc6ffb73a225c6ad76b3012a5704692b91735482f27f4766b04f",
    "Two antibiotic groups share the same sequence of 33 health scores",
    "Tables 4B and 4C list the same comorbidity scores in the same order. Of 23 uncommon gene pairs examined in the two groups, 22 also match."
  ],
  "serrat-2020-nat-fm-fibromyalgia-rct": [
    "78bc09db2b1eb2847e595e6244be2384a4319b9e8e563b7b082b42fe32950345",
    "The fibromyalgia trial’s pain scores tell a different story from its effect sizes",
    "A nature-based treatment trial reports a pain difference of 5.62 standard deviations. The published group results do not support an effect that large. Other scores still favor the treatment."
  ],
  "yang-2017-anthocyanins-prediabetes-rct": [
    "f7323dfc6cc679ac2c661f99181bf3a242a1cb608a5cf22dc6167dc84467d6bb",
    "Sixteen subgroup comparisons fall short of the trial’s reported threshold",
    "A prediabetes trial reports 17 unusually strong differences in how groups responded to anthocyanins. Recalculating the comparisons supports a p-value below 0.001 for just one of them."
  ],
  "akrami-2021-colchicine-acs-mace-rct": [
    "79b3fb905522dcbb12dfd9f4e833c118c87e9c16db38a5760f0dc95da2deed7b",
    "Fewer heart events and better survival are different claims",
    "In the colchicine trial, eight of 120 patients on treatment and 28 of 129 on placebo had a major cardiovascular event. The death counts ran in the other direction, four on treatment and two on placebo."
  ],
  "doaei-2021-omega3-covid19-icu-rct": [
    "59c6ce58242786bf94512b3ba58376cc832ff93455a21a7b5058f12c6096f133",
    "Two ICU trial columns share 22 of 25 lab results",
    "The control group’s results at admission match the omega-3 group’s results after treatment for 22 of 25 measures. The tables describe different patients at different times."
  ],
  "majeed-2016-lactospore-ibs-probiotic-rct": [
    "38c31ed42eb93b040a0da34b62f683ca610c351cd9b79bccb532a6df2758dd84",
    "A six-point limit rules out eleven reported symptom summaries",
    "The irritable bowel syndrome trial asked patients to rate symptoms from zero to six. In 11 of the 20 entries checked in Table 4, the scores could not vary as widely as the paper reports at the given average."
  ],
  "sangouni-2022-curcumin-coq10-mets-rct": [
    "162d2258f42058f7c5ede65e28297789f018dec8c269dccb6069d7cc1948f4b1",
    "Three triglyceride measurements imply a correlation above one",
    "In the coenzyme Q10 group, the reported variation in triglyceride levels before treatment, after treatment and in the change between visits cannot all describe the same paired observations."
  ]
};

export function caseReading(c: UnifiedCase) {
  const reading = c.origin === "community" ? undefined : readings[c.pbId || c.slug];
  if (reading && reading[0] === c.claimRevisionHash) return { title: reading[1], lead: reading[2], articleId: c.pbId || c.slug };
  return { title: c.title || c.question, lead: c.summary || c.excerpt };
}
