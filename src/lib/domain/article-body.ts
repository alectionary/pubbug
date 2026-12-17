const articles: Record<string, readonly [string | undefined, ...string[]]> = {
  "PB-001": [
    undefined,
    "The dose is a rate for each kilogram of body weight. At 60 kilograms, the kilograms cancel out and the answer is a daily amount. Converting that amount to micrograms gives 420 a day. The number used in the comparison corresponds to just 42 micrograms.",
    "That distinction matters whenever the paper expresses an exposure as a share of the reference dose. Divide the same exposure by a benchmark ten times as large and the share falls to a tenth of its former value. The measured exposure itself stays the same.",
    "The authors corrected the arithmetic in a corrigendum. The calculation changes the benchmark in the original comparison. Assessing health risks from flame retardants in household items would require evidence about actual exposure."
  ],
  "PB-002": [
    "9ea39f96328f18f593ea37b5d94389b84bfcc4c6c5114b59ef888d5898c8e36c",
    "The F test asks how often a difference at least this large would arise under the model if the groups had the same underlying mean. The relevant area lies to the right of 11.36 on the F distribution. With the degrees of freedom printed after Table 2, that area is about 0.0013.",
    "The difference matters for the inequality printed in the paper. The result still clears the usual 0.05 threshold. Rounding the answer to three decimal places would give 0.001, which is a different claim from saying it fell below 0.001.",
    "There is a second reason to ask for the analysis output. With 30 people per group measured twice, the published means also leave discrepancies in the sums of squares. The original model would show how the authors handled repeated measurements."
  ],
  "PB-003": [
    "857c1c089af47674dde8409736070cf7a2949967b49000b6803bb30555cbe088",
    "The authors grouped two answers together, no discomfort and minimal discomfort. A patient who gave either answer belongs in the numerator once. Moving one patient out of that group changes the rate by nearly two percentage points.",
    "A rate of 99.7% leaves 0.3% outside the group. Applied to 52 people, that works out to about one sixth of a person. Rounding a whole patient count to one decimal place cannot bridge the gap.",
    "Several observations per patient could produce finer increments. In that case the result would describe ratings. The number of patients who gave each score would tell readers how many people actually felt comfortable."
  ],
  "PB-004": [
    "66cebe970f77b5cc07e899f01f43a52a073aac8890e8aaa93e0b01e64064aecc",
    "Start with the part-time row in Table 1. If 234 of the 302 workers said they were likely to get vaccinated, 68 places remain for the other answer. If 168 is correct instead, the first count would have to be 134. Comparing each pair with the printed percentages can help locate the error.",
    "The difficulty extends beyond that row. In three rows the answers outnumber the respondents. In two others the percentages total 110% and 90%. The overall split still adds up, so a reader can use it without assuming every subgroup has the same problem.",
    "The adjusted results need a separate check. Three odds ratios disagree with the corresponding model coefficients. A corrected table of counts and the original regression output would let readers distinguish transcription errors from changes to the analysis."
  ],
  "PB-005": [
    "63e3a40955050f650aee95b41cdd9ad747018557c82c73dd324bbd31d5964f7b",
    "The neighboring entry in the dialysis column helps identify the likely denominator. Nine of 14 patients gives 64% after rounding. The table gives 69%, the result of dividing nine by 13.",
    "Both percentages therefore work with 13 patients. That coincidence offers a concrete question for the authors. Did the two rows draw on the same 13 records, or did a formula divide both counts by the wrong group size?",
    "A row-by-row tally of patients with available information would resolve the choice. Until then, the table leaves the frequency of chronic kidney disease in this small group uncertain."
  ],
  "PB-006": [
    "8fd385ad8be708a66fa08ec63ba58d334d1172c3f599d4b329e41d136c76b091",
    "A mean square spreads the variation attributed to a factor over its degrees of freedom. In the resilience analysis the age comparison has three groups, so there are two independent differences to account for. The reported sum of squares splits into two parts of 5.276 each.",
    "The next calculation uses that number again. Dividing it by the residual mean square should give the F statistic. Repeating the division with 52.76 would make F ten times larger. The original analysis output would show which value went into the test.",
    "The group sizes also deserve attention. They account for 1,427 of the study’s 1,653 participants. The number included in the model matters when checking the reported effect sizes."
  ],
  "PB-007": [
    "8caf3f54796beb339b311a7192051112a0f04851caee9962cebb22989ff7a6b0",
    "Follow the placebo row across the four schedules in Table 5. Only the third column records anyone with a grade 3 event during the first 28 days. Adding the columns leaves four of the five people in the total unaccounted for.",
    "Counting events and counting people can give different answers. One participant can have several events. A reader needs to know whether each cell counts people with at least one event, separate episodes, or the highest grade each person experienced.",
    "A tally by schedule using the same definition and follow-up window would settle the discrepancy. These are placebo counts. The comparison of injection-site pain among vaccine recipients is a separate question."
  ],
  "PB-008": [
    "1fd156d786d1da4d6448b29e065f284d710ccab021b6abd9fb3673219f40aa54",
    "For the injury class, precision describes how often an injury prediction was right. Recall describes how many actual injuries the model caught. The random forest caught most injuries, but fewer than half of its injury predictions were right.",
    "F1 gives the smaller of those two rates considerable weight. Multiply 0.41 by 0.87, double the product and divide by their sum. That gives 0.557, well short of the published 0.65.",
    "Calculating F1 separately for each run and then averaging can change the answer. With the same weights throughout, however, the average F1 cannot exceed the harmonic mean of the average rates. The scores for each run and the averaging weights would show what the row represents."
  ],
  "PB-009": [
    "9ba9ce5fb66f042413798f04fab00da27c70e05934e589c06e1bcc533222a2bc",
    "Accuracy counts every correct prediction. F1 uses the true positives and the two kinds of mistakes, leaving out true negatives. Two models can therefore have the same accuracy and quite different F1 scores.",
    "In the logistic regression row, doubling the product of precision and recall and dividing by their sum gives 0.643. The repeated 0.719 is a reason to check the column labels against the evaluation output. It does not establish that someone copied the wrong cell.",
    "The paper’s 98.1% result raises a separate question about which records entered the evaluation. The authors selected 514 correctly clustered records. Readers need results on the full sample to judge how the method handles cases that selection removed."
  ],
  "PB-010": [
    "8bc38eed9fa8b1d82d687d18fb6019f441f595476d22db93e6cd39f6deb39848",
    "Imagine sorting the validation records into two piles by their true status. The classifier misses about two in every hundred in each pile. Combining the piles can move the error rate toward either group’s rate, depending on which pile is larger.",
    "An accuracy of 99.70% would mean just three mistakes per thousand. Even a sample drawn entirely from the better-performing pile would produce about 20 per thousand at the published rate.",
    "For the NIS row, the decisive evidence would be the four counts of correct and incorrect calls in the two groups. Separate evaluation runs or a different decision threshold could give each figure a meaning of its own."
  ],
  "PB-011": [
    "91f9df72d3f7cff731b72b418a04a957eb5565db5a21f0fe8ea046313006bf97",
    "In the qCSI row, changing the proportion of positive cases cannot raise accuracy to 82%. At either extreme, a sample containing only positives or only negatives would still have 79% correct. Three of the five accuracy estimates in the table sit above both of their component rates.",
    "The authors used bootstrap samples. Each resample can contain a different mix of patients. If the mix shifts alongside the model’s performance, the average accuracy need not lie between the two average rates.",
    "The way to check is to calculate all three measures within each resample, then repeat the authors’ averaging procedure. The published averages alone cannot tell us whether the discrepancy arose there."
  ],
  "PB-012": [
    "e7db3265df52f529b2762ba32fcd7129292da02778f55959923f5f6b8cb59fba",
    "An odds ratio of one means the two groups have equal odds. The interval printed for immediate orthostatic hypotension in the cardiovascular disease subgroup extends across that point. Taken alone, it allows for a small decrease as well as an increase.",
    "The estimate of 2.24 tells a very different story. It puts the odds at more than double those in the comparison group, well beyond even the upper end of the printed interval.",
    "Choosing whichever number looks more plausible would change how readers interpret the subgroup. The model coefficient and its uncertainty, both from the same row of output, would let the authors reconstruct the pair."
  ],
  "PB-013": [
    "a007e6f8933f8cf82c5c0d4127e6ebe9de955aa7ce25ffea1608a215f9e269ca",
    "The CHARGE-AF score lists several predictors of atrial fibrillation together. Following the interval back to the original model leads to a different predictor. The limits 1.64 and 2.48 belong to heart failure.",
    "Both versions of the guideline carry the same pairing in the diabetes row. Finding it twice might look like confirmation, but both tables point back to the same underlying model.",
    "For a reader quoting the risk associated with diabetes, the relevant source is the diabetes row in that model. The mismatch concerns how the guideline presents the estimate. It gives no reason by itself to change the model’s predictions."
  ],
  "PB-014": [
    "c48ff0ee8e6534180400c2c903bdd0fdd249b36f2c20db9f002037caa67b2f66",
    "For each mortality group, divide the number willing to take a vaccine by the number unwilling. Then divide the high group’s odds by the low group’s odds. The result falls below one, consistent with the smaller share of yes answers in the high group.",
    "Reversing the comparison would give about 1.16. That still leaves a gap to 1.43 in the corrected paper. An adjusted model could change both the size and direction of the association, so the model terms and reference category matter.",
    "The distinction is local to the comparison between mortality groups. The survey’s overall acceptance rate and the pooled association with trust both reproduce from the published results."
  ],
  "PB-015": [
    "1bf28d17b2ed4be913391ee8be2b22bacd82ca8051d6ff83878e23849429c500",
    "At one year, about 67% of one group and 73% of the other had improved. The remaining counts are 42 and 17. Those four numbers supply everything needed for a two-sided Fisher test of the registry table.",
    "The registry lists 0.001. The journal article includes one more patient and gives 0.506, the same value obtained from the registry counts. Readers comparing the records could easily draw opposite conclusions about the strength of the evidence.",
    "The calculation supports the paper’s conclusion that the comparison showed no clear difference. Reconciling the two records requires the analysis population and test used for the registry entry."
  ],
  "PB-016": [
    "7ebbbb45ea2443d295aba0a2adbc3123a18e2d3bc2f12956dfc53777fe91a28c",
    "The subgroup consisted of patients who needed a balloon pump. Delirium occurred in 15% of those on dexmedetomidine and 36% of those on morphine. That is a difference of 21 percentage points, based on just 12 cases.",
    "The two-sided test compares the observed split of those 12 cases with other possible splits between groups of 20 and 25. With so few cases, a difference this large is quite compatible with chance under the equal-risk assumption.",
    "An adjusted analysis could answer a different question. To interpret the much smaller published p-value, readers need to know which analysis it describes and whether it covered this subgroup alone."
  ],
  "PB-017": [
    "4a349b55d7ea72241975162c6669245b82d99014d5d55fbec2f213bc4f6da148",
    "Of the 748 people in the study, 241 had insulin resistance and 507 did not. The TyG test can produce positive results in both groups. The larger second group makes even a modest false-positive rate important.",
    "Apply sensitivity to the 241 cases. Then multiply 507 by one minus specificity to estimate the false positives. Dividing the first count by the sum of both gives the chance that someone with a positive result had insulin resistance in this cohort.",
    "The abstract offers two different answers to that question. A table of test results against insulin resistance at the chosen cutoff would show whether either used a different population."
  ],
  "PB-018": [
    "0f84e3f5cdf2e2f8cfc8f2162c21b7fb5ff721eed58ae98499460721ced410e0",
    "A negative test can be wrong only if the test missed someone with disease. In the training group, the five-image model reportedly found every patient with significant fibrosis. On that reading, there is no one to put in the false-negative cell.",
    "The advanced fibrosis results provide another way to check the table. The counts imply 110 correct negative results and four missed cases. That makes 110 of 114 negative results correct, or 96.5%. The tables give 71.9%.",
    "The two disease thresholds need separate counts. Knowing whether the authors classified each image or each patient would also help explain which observations went into the denominators."
  ],
  "PB-019": [
    "d00b57e626968db4c08b72c8c4ddde190fbc285e2db3cf8cd5c84a405b46aa66",
    "A negative EAT-10 screen is reassuring only to the extent that it rules out swallowing difficulty in the people being tested. In this study, the reference examination found dysphagia in roughly 87 of every 100 participants. That leaves only 13 who could receive a true negative.",
    "Even if the screen misses a small fraction of the 87 cases, those missed cases can make up a large share of all negative screens. Starting with 50 cases and 50 people without dysphagia changes that balance considerably.",
    "The published percentage closely matches the equal-sized example. A stated reference prevalence or the actual counts at the cutoff of three would tell readers which population the estimate describes."
  ],
  "PB-020": [
    "2e5fc8b57da038b0c85f28afcdb2ae87e8c36fe3a9ef921f559ec03f21113563",
    "Ordinary accuracy gives more influence to the larger class. Balanced accuracy asks how the model would perform if each class counted equally. For carcinogenicity, that means giving the rate for known carcinogens and the rate for other compounds half the weight each.",
    "The difference between that calculation and the table is 4.8 percentage points. Rounding the inputs to one decimal place cannot account for it. Across the results examined, 18 of 34 rows give a balanced accuracy above the mean of the printed rates.",
    "The evaluation code could show whether the authors used a different definition or combined results from different samples. That matters when comparing models trained on very unequal numbers of positive and negative examples."
  ],
  "PB-021": [
    "af4a8956577d5eb08e6a28eb98dbeea98bed5617553118cb4239f91950eb2aa5",
    "For one collection of retinal photographs, the overall success rate depends on how many images show macular degeneration. Even if every image belonged to the harder group, the reported rates would still imply at least 92.4% correct.",
    "A review can combine accuracy estimates from one set of studies and sensitivity and specificity from others. Even with the same studies, different weights can change which results dominate each estimate. The study list and weights for each calculation would tell readers how to compare the three figures.",
    "One interval in Table 1 also reaches 1.133. A statistical method that allows the interval to extend past one can produce that limit. It does not mean a test can correctly classify more than 100% of images."
  ],
  "williams-2019-cephalopod-pigment-ph-duplication": [
    "50e86827819f65be4ddea3a2c5d7ba395c054b5c469379db5311c2a6716b3718",
    "Each row in the Figure 7A workbook records how much light the pigment absorbed at a particular wavelength. Compare columns W and X at the same wavelength and subtract one reading from the other. The difference stays at zero from the first row to the last.",
    "The neighboring pH step gives a useful comparison. It contains some equal readings too, as rounded measurements often do. Across most of that step, however, the values change. At the final step even those differences disappear.",
    "The distinction matters for anyone trying to locate the pH at which the pigment stopped changing. The original scans would show whether the two solutions gave the same recorded spectrum or whether one series entered the workbook twice."
  ],
  "feng-2024-lacu-xps-shift": [
    "100b403a93c13ecc0c0a36f68de23ee1fd5f520303ccce01aca5eb644740c8c7",
    "A shift along the energy axis moves a peak left or right. Adding a constant to the intensity moves the trace up or down. Neither operation changes the small fluctuations around the peak. Removing both offsets in Figure 1G brings those fluctuations into alignment too.",
    "The workbook offers another comparison in Figure 2G. There, two columns have 3,727 intensity values in common without any adjustment. The two figures therefore raise different questions about how the plots were assembled.",
    "Calibration can shift an energy scale, and authors often separate traces vertically for display. The scan identifiers and processing steps would show which curves came from separate acquisitions and which represent different views of one scan."
  ],
  "xia-2021-bbibp-schedule-safety": [
    "2cfed878a0491adcbe984ac18634ad876ef1ec3a8c6a601de5cb155000f8ea35",
    "Each active schedule had 84 participants, so the numbers can be compared directly. At one end, six people reported injection-site pain. At the other, 25 did. That works out to 19 additional reports for the same number vaccinated.",
    "The discussion groups pain and fever together. Separating them changes the reading of Table 5. Pain varied across schedules, while the fever counts gave little evidence of a difference. All the pain reports fell in the mildest grade.",
    "The distinction is between how often people felt pain and how severe it was. These counts describe short-term tolerability. They cannot tell us which schedule offered better protection."
  ],
  "al-omari-2025-colon-image-duplication": [
    "27487fdc4da04139cad9cd6a943c3e7a5ea722b1fa931e64e5afa8c446867a1e",
    "The labels ask readers to compare two things at once. The mice received different treatments, and the panels identify different markers. Either way, the reader needs to know which tissue each picture shows.",
    "Start with the outlines of the glands. Similar tissue can produce similar shapes, so follow the narrower spaces between those outlines as well. The clusters of dark nuclei occupy the same positions around the glands in both pictures.",
    "The slide numbers and uncropped fields could distinguish neighboring sections from two uses of a single image. Until the panels can be traced to their slides, the pictures alone cannot establish the contrast between treated and untreated tissue."
  ],
  "ali-2016-nmnat2-hsp90-tau-source-data": [
    "1759f848f60e073f6d90e74f80f03b0ea8284200dcfd5f6880677bf1d000b911",
    "Open the supplementary workbook and follow the measurements for the tau experiments across the figure sheets. A number like 0.112345 may catch the eye, but a repeated row carries more information. It preserves the order of several observations as well as their values.",
    "That order matters when the observations represent separate experiments. Counting a row twice would give the measurements in it extra weight. Reusing the same control for two comparisons could also produce a repeated row without adding an experiment.",
    "The assay exports and sample labels would let a reader count the distinct observations behind each graph. Only then could one recalculate how precisely the experiments estimate the effect of NMNAT2 on tau."
  ],
  "anilkumar-2020-tio2-fe2o3-cv-scaling": [
    "90e36791e9a6d260b239ce41523aa36fb9737e421283938dd1a07e69f0c3d451",
    "In Figure 12d, each loop follows the current as the instrument sweeps the voltage forward and back. A given voltage can therefore occur twice. Pairing points by voltage alone risks matching the outward trip to the return trip.",
    "Start each loop at the same turning point and keep the two directions separate. Compare the height of each faster sweep with the slowest one at the corresponding positions. The fitted factors rise in regular steps as the scan rate increases.",
    "Faster sweeps can change the current. The interesting question is how much of each loop’s detailed shape survives a simple change in height. Comparing the acquisition times would remove the uncertainty about where to align the loops."
  ],
  "armstead-2009-hippocampus-image-duplication": [
    "376a4e7d16e0f1b5544c73e185d6dc658173f5800bf288c88a89102b414550f3",
    "The overlap sits at opposite edges of the two pictures. Aligning the full rectangles would miss it. Use the arrangement of cells near the left edge of the sham image as a guide, then turn the other image until the same group comes into view.",
    "Once that first group lines up, follow the surrounding cells into the field. Their positions provide a check on the alignment independent of the cells used to set the angle.",
    "The two labels describe different experimental histories. A wider view of each section, linked to the animal and slide numbers, would show how the common area entered the figure. The overlap alone tells us nothing about the extent of injury elsewhere in the hippocampus."
  ],
  "atanasov-2021-fuel-cell-hfr-mirror-formula": [
    "833425c675be8585e8bc4bf6ab38287c0c3de880d353d960a4a9301ef32fe8bb",
    "A fuel cell’s voltage and its internal resistance can change together during a long run. To see how closely they move here, pair each voltage reading with the high-frequency resistance recorded at the same time. Plot those pairs instead of plotting either series against time.",
    "Each of the eleven runs produces a narrow line of its own. Fitting one line to all the runs would hide a useful detail. The amount by which resistance changes for a given voltage change differs between runs.",
    "The distinction affects how much independent evidence the two measurements provide. The instrument’s resistance channel and the calculation used to prepare each plot could show whether the relationship arose during measurement or later processing."
  ],
  "ayoub-2026-clinical-llm-source-data": [
    "ec6ef4e9e06061d1462f2fabbad6557467835924649171516a194610c22281c4",
    "The unit of scoring matters in this benchmark. Three patients can yield three decisions, but they can also yield many answers if several questions or repeated runs count separately. Eight correct answers out of nine, for example, would round to 89%. That is one possible denominator.",
    "To find the actual denominator, follow the subgroup from Supplementary Figure 4b to the sheet for Figure 7b. The records also disagree about how many men and women took part. That makes it hard to tell which patients contributed to each comparison.",
    "A count of patients, questions and scored responses for each group would let readers distinguish performance on repeated questions from performance across different people."
  ],
  "bahn-2023-cdk4-e2f3-muscle-source-data": [
    "db59b8b39b64911248672b20d063dd56c242553aca45ca584718d8574f27c9d6",
    "The unusual sequences occur inside decimal numbers. Read the digits of 0.987654 from left to right and each moves one key along the number row. Counting moves like that across the sheets gives a way to assess the pattern beyond a few striking examples.",
    "The sheet for Figure 9C is useful because it comes from the same publication and lacks the same concentration of neighboring digits. A fair comparison also has to account for how many decimal places the instrument or spreadsheet retained.",
    "The digits cannot tell us who entered a value or why. Matching the cells to the original assay output would show where the sequences first appear and whether any change reaches the reported muscle measurements."
  ],
  "bai-2021-double-atom-oer-exafs-duplication": [
    "8c3d9706e118c93d62259a809bb6ea2b0cfb71e7cc1cdfeb1e24615f230c0ac1",
    "Half of each column in Figure 2c consists of zeros. An analysis that treated every one as a separate sign of agreement would give a misleading impression of how much information the comparison contains.",
    "Keep the row labels and set the shared zeros aside. The remaining values trace the iron signal through its peaks and dips. The difference between the two time points is zero at every one of those positions as well.",
    "A stable material could give a similar signal an hour later. To use the two curves as evidence of stability over time, readers need to know whether the instrument recorded a second scan. Acquisition timestamps would answer that question."
  ],
  "barba-bon-2022-nature-boron-carrier-pyrene-shift": [
    "4751e1a9d74f32b350853fa9a548cb6cbfd873cbb8885aecad5b40ac79afdedd",
    "The pyrene controls provide a baseline for interpreting the carrier experiment. One contains acetylcholine and the other vecuronium. A similar overall response could make their curves look alike even when the underlying readings differ.",
    "A more revealing view plots just the difference between the two controls in their original order. Nearly all the rise and fall disappears. What remains is a small, almost constant separation, with slight variation visible at the precision stored in the file.",
    "That residual variation is why an exact duplicate would be too strong a description. The original fluorescence readings and any baseline corrections would explain how much of the common shape the two controls share before processing."
  ],
  "besarab-1998-dialysis-targets": [
    "b07f622cbfeb5b4cd36906565bafc8b35e5c42e49ad9a0af00859bc337e57004",
    "A change in physical function can be described in two ways. People who reach a higher blood count may also report feeling better. A trial asks a more specific question. Did assigning people to the higher target improve their scores compared with assigning them to the lower one?",
    "For that question, keep patients in their assigned groups and compare the one-year averages. Subtracting 35.0 from 35.0 gives no difference at the precision reported. The figures leave room for differences among individuals.",
    "The benefits described on pages S52 and S54 should be read alongside that comparison. Correcting the description would change the account of the trial’s benefits while leaving the guideline’s preference for a lower target in place."
  ],
  "chen-2019-nasicon-air-stable-xrd-clone": [
    "b8943b2f6856f73005162b4e9575f3af48915a2c5df0d925ffa9f096da3e9b87",
    "The authors compare freshly prepared material with a sample after three months in air. The main diffraction peaks indicate which crystal structures may be present. If the structure holds up, those peaks should remain in similar positions.",
    "The horizontal coordinates match, so the two series can be compared row by row. Subtract the fresh intensity from the later intensity and look between the peaks as well as at them. A nearly constant difference means the background follows much the same path too.",
    "A plotting offset could explain the separation. The small variations in the gap matter when deciding how closely the scans agree. The two dated diffraction files would show how much independent information the later trace adds about storage."
  ],
  "cherif-2020-senolytic-disc-sasp-source-data": [
    "b696be44d43ab34fa1787e9253478c94f36f935f27a47125ba10dad919fc9e9b",
    "In the Figure 3B sheet, the long runs of descending digits appear in measurements of two inflammatory signals. A cell can display a rounded number while retaining many more digits, so the values to inspect are the ones stored in the workbook.",
    "Shorter runs occur elsewhere in Figures 3 and 5. They are easier to encounter by chance. Treating every short run as an error would give the count of flagged cells more weight than it deserves.",
    "The useful comparison is donor by donor. Link each IL-6 and IL-8 value to its assay reading, apply the recorded dilution and check which values enter the treatment averages. That would establish whether the unusual digits matter to the study’s result."
  ],
  "choi-2022-solar-hydrogen-three-figure-scaling": [
    "d761dc9fd9391e345db7c1c3bf29b4eccca7ae785dc5eb54e745ac5af5b6f019",
    "Lignin and the biomass sample absorb different amounts of light. The question is whether the shape of the spectrum changes too. Divide one reading by the other at each wavelength where the denominator is well above zero.",
    "For the pair that tracks at about 70%, a single adjustment removes much of the difference across the spectrum. Another way to see what remains is to subtract 70% of the lignin signal from the biomass signal. That comparison also works near zero, where a ratio can become unstable.",
    "The optical comparisons span Supplementary Figures 2, 13 and 23. Sample concentrations, optical path lengths and the spectra before normalization would help distinguish a change in signal strength from a change in the material’s optical response."
  ],
  "cui-2025-nature-synthesis-chiral-photocatalyst-scaling": [
    "8613cf0a09d53312ac7ce5cb9367c60e39fc8e33ed0e608311a6030c3976655b",
    "The Figure 3c calculation has two parts. Multiplying by 1.2 enlarges every rise and fall in the photocurrent by a fifth. Subtracting 0.012 then shifts the whole trace down by the same amount.",
    "The size of the remaining differences tells us how much variation the second column adds. Even at the point where the calculation works least well, the gap is about eleven millionths in the sheet’s units.",
    "Figure 2f measures absorbance, a different property. Its similar pattern warrants checking the processing for each figure separately. The acquisition files and the normalization applied to each catalyst would show what the two comparisons can independently establish."
  ],
  "dave-2021-tcmscs-growth-curve-source-data": [
    "02dbbc066bd1ddf2b8b04af24a3ccd6c9042742ba5ec2a9e4b82c9d9c619d77f",
    "Select a late time point in the Figure 5C spreadsheet and follow the formula back to its input. The formula imposes a 35% increase on an earlier value. Wherever that rule applies, the size of the increase is already decided by the spreadsheet.",
    "A projection can help draw a growth curve. Treating the projection as another day of observation would give a misleading impression of how often the cells were counted. The repeated group label makes it harder to work out which curve belongs to the control.",
    "The counting records for days 5 and 6 could resolve both questions. Match the culture identifiers to the Cas9 control first, then compare the observed counts with the values the formulas predict."
  ],
  "dixon-2026-decentralised-hiv-care": [
    "90fba3d3bffb99207c57cbdf8d885bd047aaf61e8bd5d13ddb2d32eb0163219c",
    "The two hospitals served different numbers of people. To reconstruct the total, multiply each hospital’s percentage by its own attendance count. Adding the percentages first would give the smaller hospital too much influence.",
    "A printed percentage can correspond to several whole numbers of people. Keeping every count that would round to each site’s percentage still leaves the combined maximum 74 people short of 201.",
    "The key distinction is how the study defined the nearest hospital. Distance, travel time and the set of sites a patient could attend can give different answers. A breakdown using one definition and one patient list would clarify the travel comparison."
  ],
  "falsey-2021-azd1222-icu": [
    "746bc39445f576d15418a6e535ebd58f2fb64d3777050a7f8052a5bea96a8d85",
    "With one admission in the entire comparison, the direction of the difference depends on which group that one person belonged to. The observed count favors vaccination. The trial has very little information about how often an intensive care admission would occur in either group.",
    "The confidence interval expresses that uncertainty. It includes the value corresponding to equal risk, so the description of a statistically significant reduction goes further than the interval supports.",
    "Intensive care admission was a much rarer outcome than the one used for the main efficacy analysis. The uncertainty around this single admission should stay attached to that outcome when the trial is quoted."
  ],
  "fan-2023-co-hsac-rrde-potential-shift": [
    "9d96adda348ddc7bdbdc7f1680c2f517706610273a5a3b9fd7540adff03fd6c2",
    "The Figure 2d workbook pairs each voltage series with current measurements from the rotating ring and disk. Start with the current columns and preserve the original row order. For each of the 893 rows, subtract H from P and T, then repeat with I, Q and U.",
    "Both sets of differences stay at zero. The same succession of current readings can still appear in different places on a graph because the voltage assigned to each reading changes.",
    "A conversion between voltage scales would move the horizontal coordinates without changing the current. The electrode reference and the scan identifier for each series would show whether these are alternative presentations of one run or measurements made separately."
  ],
  "fan-2024-seawater-splitting-raman-duplication": [
    "c0cf5de79b6013c18bb4f751f9fff0159ee88d3ec53eec2a771a87e1c4237f77",
    "The purpose of stepping the voltage is to see whether the Raman signal changes as the electrode operates. The first place to look is usually the peaks. Here the much weaker signal between peaks provides a useful second check.",
    "Subtract column J from K in the Figure 3a sheet, keeping each Raman shift paired with itself. The result is zero between the peaks as well as at their maxima. The workbook supplies one distinct set of intensities across those two voltage labels.",
    "The acquisition log could show whether the instrument collected a spectrum at each step. If separate files exist, comparing them with columns J and K would locate any repetition introduced while preparing the graph."
  ],
  "feng-2025-plos-genetics-asna1-heart-source-data": [
    "cb1f4b98ca991dd49bc3eb8076cf6ac3404ff4d2d20aa00a302c8a4b72a7eb40",
    "UBL4A and BAG6 are different proteins. When their entries agree in the same order, a reader needs to know whether those entries measure each protein separately or refer to a common comparison group.",
    "The controls in Figure 6B raise a related question. Reducing each of the first 18 readings by two percent gives the corresponding value in the other set. A fixed adjustment preserves the order of the observations and their relative variation.",
    "The sample identifiers and normalization calculation would show which observations the experiments share. That distinction determines how many independent control measurements support the comparison in heart tissue."
  ],
  "gao-2025-nature-energy-sargent-raman-scaling": [
    "d0504f4daf18b35ec6c3a08e612cf697d4bddbbafc59c4a0e777ceb7232439e3",
    "The two Raman traces correspond to −0.1 and 0.3 volts. Subtracting a background can shift a whole spectrum. Adjusting its intensity can make the peaks taller or shorter. Here those two operations together account for almost the entire difference between voltages.",
    "Look at the low stretches between peaks. A strong peak at the same position could reflect a chemical feature present at both voltages. The point-by-point agreement in the small fluctuations is harder to judge from the printed figure and much easier to see after subtraction.",
    "The original spectra would show whether the fine structure was present in both acquisitions. Any background subtraction and display offsets belong alongside those files when assessing the voltage comparison."
  ],
  "gao-jia-2020-endometrial-patient-ages": [
    "7c549bd299f1c9eb81be89f173dc56eeee6aa8121757f52054adf11af6bcee48",
    "Matching summaries from two hospitals are a reason to check the arithmetic within each study. The age groups in Table 1 make that possible even without individual patient ages.",
    "Give each patient the age in their group closest to the reported mean. This gives the ages as little room to spread out as the group boundaries allow. Anyone whose age lies farther from the mean can only increase the sum of squared distances.",
    "Even that favorable calculation gives too much spread for the reported standard deviation. Rechecking the age bands, the patient counts and whether 4.9 describes a different measure of uncertainty would help locate the discrepancy in each paper."
  ],
  "giamarellos-bourboulis-2020-bcg-interim": [
    "9d7e67e9dee04cce9451f194f5670187cad28b0cb1ae4bcfdd2a3a7cdf8d977c",
    "At the early look, a quarter of the BCG group had experienced an infection, compared with about 42% of the placebo group. The trial’s analysis also used the time each person remained free of infection. The two counts alone cannot reproduce that timing analysis.",
    "Looking at a trial before it finishes gives investigators more than one chance to see a favorable result by chance. The trial therefore set a stricter threshold for the interim comparison. A p-value below 0.05 could still miss that threshold.",
    "The early results favored BCG, but they fell short of the trial’s stated rule for declaring a difference at that point. A later analysis has its own data and decision rule."
  ],
  "gold-2024-smartdelay": [
    "3ab07239f1d63e47ac9edce40d2b83180ea8433751ddc8877d317f2d9f6bc5bb",
    "A response in Figure 5 means a change measured on a heart scan. The probability of response divides the responders by everyone in their group. The odds divide the very same responders by the people who did not respond.",
    "When responses are common, the two denominators differ substantially. For example, a rise from half to two thirds doubles the odds, while the probability rises by only a third. The same distinction applies to the reported odds ratio of 2.3.",
    "Using the response percentages directly leaves the probability ratio below two throughout the range allowed by rounding. The direction of the comparison survives. The phrase “twice as likely” overstates its size."
  ],
  "han-2023-nise2-sulfur-raman-duplication": [
    "107655c2a1b937eda2681f850e4ed6222f4c6e5f574f1686a13954e69c145ff9",
    "The voltage rises by 0.120 V between the two labels in Figure 2k. A reader looking for the onset of a change in the sulfur signal might interpret the similar spectra as evidence that nothing happened during that interval.",
    "The spreadsheet allows a closer comparison. Read the intensity at each Raman shift in T and subtract the value in V. There is no residual signal anywhere in the 456 rows, including the small variations in the background.",
    "To interpret this as an observation at two voltages, the important record is the sequence of scans during the voltage sweep. It would link each set of intensities to the potential at which the instrument acquired it."
  ],
  "han-2023-nitrate-ammonia-xrd-splice": [
    "6659c52c554a2e47ceb20457940f055d3acea2537c0c9b5608a4f78e02c22c19",
    "Compare the scans at 0 and −0.1 V in order of increasing diffraction angle. The instrument grid advances in hundredths of a degree. Counting both endpoints gives exactly 1,000 positions before the scan reaches 30 degrees.",
    "A graph of the difference stays flat at zero for that entire stretch and then leaves zero at the next point. A single measure of similarity across the full scan would obscure that abrupt boundary.",
    "The boundary gives the authors a specific place to look in the acquisition and export files. A shared segment used to assemble both curves would limit what the lower angles can tell us about the effect of voltage. The higher angles still contain distinct readings."
  ],
  "he-2021-pt-surface-strain-cv-scaling": [
    "e96a43035f41d8ac9a3f61b91bf82754e2c24316f073050f8520ec81384ec588",
    "In a cyclic voltammogram, the current changes as the electrode voltage sweeps out and back. Multiplying every current by one number changes the size of the loop while preserving its turning points and the detailed shape of both branches.",
    "The comparisons in Figures 4a and 4b follow that rule through all 985 readings per trace. To see the remaining differences, subtract the scaled current from the comparison trace at each step. This avoids dividing by very small currents where the loop crosses zero.",
    "Current per unit area or mass can be a scaled version of the same measurement. The units, normalization factors and original run identifiers would show which traces offer independent evidence about platinum surface strain."
  ],
  "he-2022-nature-materials-cage-xrd-348k-clone": [
    "0105ee6ff49d4595bba15e53f6a5e18493dc8afe24f236ee102e539634130871",
    "The temperature series is meant to show how the crystal structure responds to heating. Diffraction plots often separate neighboring temperatures vertically so that readers can see each curve. A gap of 35,000 could serve that purpose.",
    "Removing the gap reveals what lies underneath. The peaks, the slopes beside them and the weak background all coincide to within a tiny fraction of one intensity unit across the entire scan. The agreement goes well beyond the positions of the main peaks.",
    "The temperature log and the original diffraction files could establish whether the instrument recorded separate scans ten kelvin apart. That is the distinction a reader needs before interpreting the pair as evidence of stability on heating."
  ],
  "herrera-perez-2019-medical-reversals": [
    "196bca9004dfacb654d1ed46ba23c85c472737ab0474423b12c217bb497762be",
    "The review counted 396 examples of evidence challenging established care. For bypass surgery, matching the trial population across the entries shows why a count of publications can give the wrong impression. The same patients returned for follow-up, so each report adds time rather than a fresh group of patients.",
    "At five years, trace the labels for surgery with and without the pump back to the trial report. The lower event rate changes sides when the labels are restored. The size of the gap stays the same.",
    "The trial could not establish a clear advantage for either procedure. The correction matters to readers who want to know which way the observed rates leaned or how many independent trials informed the review."
  ],
  "hong-2024-aqueous-battery-operando-ftir-scaling": [
    "166115a41f2c46e4c235657dadf63b6573940663e4b1605b98d7e90147aa7b80",
    "Each slice in the infrared data captures a spectrum while the battery operates. An increase in the height of a peak can look like a change at that particular wavelength. To test that reading, apply the same calculation to the rest of the spectrum.",
    "The calculation predicts the weak regions and the slopes between peaks just as closely as it predicts the peaks themselves. The factor changes the contrast across the entire slice. The subtraction moves its baseline.",
    "The processing history matters because a change applied to the whole trace can alter peak heights without adding a new spectral feature. The raw slices would show which changes were present during the battery run."
  ],
  "hu-2024-electrolyzer-hfr-voltage-formula": [
    "5cc67f779fad756f66e5aee35e497c7df0805c4a89cdd1cde4340a225b295214",
    "The workbook pairs voltage with high-frequency resistance for two runs in Figure 5a. Inspect columns C and D together, then repeat with K and L. In each pair, the subtraction removes almost all the variation that makes the original traces look continuous.",
    "What remains takes four distinct levels across the two runs, apart from a single row. The exceptional row is worth retaining. It gives the authors a specific point at which to compare the exported data with the calculation.",
    "Instrument resolution can produce steps in a measurement. Here the steps emerge after combining two quantities. The resistance calculation and instrument settings would help explain why those quantities fit together so precisely."
  ],
  "huang-2021-oer-isotope-effect-scaling": [
    "9e2e119d4d124f29966e83fd9120eb9f0566d494eac47f146bd8b6891ac8363e",
    "Replacing ordinary water with heavy water lets researchers ask how the reaction changes when hydrogen is replaced by its heavier isotope. A ratio between the currents summarizes the size of that change. The full sweep also shows whether the ratio varies with voltage.",
    "Compare the currents at each voltage in Supplementary Figure 23b. The 18 pairs that miss exact agreement after rounding are worth inspecting alongside the 158 that match. Even the largest unrounded gap is less than one hundred-thousandth in the stored units.",
    "That leaves very little independent variation in the second curve after scaling. The original sweeps and the calculation of the isotope effect would establish whether the ratio came from separate measurements or entered while the graph was prepared."
  ],
  "imai-2008-lung-image-overlap": [
    "53a59649553f4f7e38a18471c9b15647c917c01a953fb457308ce561d2e6b0c2",
    "The air spaces in a lung section form an irregular network. Following the walls around several adjoining spaces gives a more useful landmark than comparing how darkly the tissue stains.",
    "Start at the upper edge of Figure 1F and look for the same branching walls along the lower edge of Figure 2E. The correspondence covers part of the field. The different boundaries of the two pictures make it easy to overlook.",
    "The first panel bears the label WT BM → WT. The second says TRAF6 MC-WT. A common control might legitimately appear in two comparisons. Slide identifiers would show whether those labels can refer to the same piece of lung."
  ],
  "jiang-2020-pancreatic-cell-images": [
    "1e188a5c00c5f010e945b5e3e1ad7dd61391975efe3b74d164e7541545908cdb",
    "The experiment uses stained cells to illustrate what happens after TrkA activity falls. The comparison depends on the first and third pictures representing the conditions in their labels.",
    "Pick a group of closely spaced purple cells in the untreated panel. Follow the empty spaces around it and the outlines of the next few clusters. The corresponding arrangement in the third panel gives a more specific comparison than an impression that both fields contain similar numbers of cells.",
    "Uncropped images with the treatment and well identifiers would establish which field belongs to each condition. Any counts made from other fields need to be checked against their own images."
  ],
  "jolley-2014-vaccine-conspiracy-mediation": [
    "cbd79fc6747fa1221f4e96e7a5b5adb154f01c452cd1956a4b3b2d796e0e7349",
    "The studies ask two questions that sound similar. Did people who read different messages report different intentions? And did a change in beliefs about vaccines help explain the difference?",
    "The first comparison survives. The second requires following each proposed path through a belief or feeling to the participant’s stated intention. Across the two studies, the reanalysis recovered three of the nine indirect effects the authors described as significant. Each of the three involved danger.",
    "That narrows the evidence for why the messages mattered. The results give less reason to single out changes in trust or feelings of powerlessness. The studies measured what people said they intended to do. Actual vaccination would require a separate observation."
  ],
  "kim-2024-oect-giwaxs-linear-scaling": [
    "adccbcc4c86d55915cb50bbd86d726bfa8f39a6b0796290afd65ea0eb45365da",
    "The profiles in Figure 3a show how the material scattered X-rays after different electron-beam doses. The peaks are useful for identifying structure. The stretches between peaks help reveal whether the entire profile changes in step.",
    "Subtract 15 from each of the two higher-dose profiles. Doubling the first result and multiplying the second by 2.5 brings both back close to the 300-dose trace. This works across the profile, including its smaller variations.",
    "A display adjustment could account for a common offset. The detector images and the steps used to turn them into one-dimensional profiles would show what changed with dose before those adjustments."
  ],
  "kim-2025-lis-battery-operando-xrd-scaling": [
    "87562c1aebd3388af5781d06069886b50db418d75d423ba8dfa2c5dc3d65f652",
    "The comparison begins with consecutive measurements during the battery experiment. Subtract scan 20 from scan 21 in the order the angles appear. Most differences vanish, but 56 remain. Those positions are the places to look for evidence of change between the scans.",
    "The other six columns call for a different calculation. Compare their values with scan 20 after allowing for a change in scale. Proportional columns can have different heights at every peak while carrying the same sequence of features.",
    "A list linking the columns in Figures 3b and 3e to acquisition times would distinguish new measurements during cycling from repeated views of one scan. Counting all eight columns as separate observations would assume that distinction away."
  ],
  "kim-2025-nature-materials-ecl-neuron-scaling": [
    "239cc41dc9a25add7302df9baf342dffc687625eaa9335509b5d9ae71802dc43",
    "Figure 5i records light from a neuron over time. The brightness values come in whole units, so a change of scale followed by rounding can leave neighboring values one unit apart even when the underlying traces are very close.",
    "Use one multiplier for the whole time series. Round each prediction only at the end and tally the differences. No point departs by more than one unit, including the points where brightness changes quickly.",
    "The pair could represent different calibrations of a common signal. The image sequence, the regions used to measure brightness and the conversion to plotted units would show whether each curve follows a separate source of light."
  ],
  "lee-2024-fuel-cell-joule-inflation": [
    "49ee5a431057fd7003f0bc22068bdb1e4fe3cbde5de2ae266c49f9cc0f8d9a58",
    "At any point on a fuel-cell curve, multiplying voltage by current density gives power per unit area. Pair the readings at each operating point before multiplying. The highest voltage and highest current generally occur at different points.",
    "For each nonzero product, divide the plotted power density by the product. The middle ratio in each series corresponds to a difference of about five percent. The ratios vary, so applying a uniform five-percent correction would leave discrepancies.",
    "Figures 4c, 6a and 6b also share data across panels. The cell area and the measurements used at each operating point would show whether a difference in normalization accounts for the excess and which panels describe separate runs."
  ],
  "li-2022-lipid-histograms": [
    "629262802931fe9c2c06e1edf6cffcdd77dcf9031ee8b1d2d7dcd1e45bb3abbf",
    "The histograms compare lipid nanoparticles carrying a payload with empty particles. A histogram groups individual observations into ranges. Two samples can easily leave many of the same ranges empty, especially at the ends of the scale.",
    "Remove the 49 empty ranges from both columns of Supplementary Figure 9b. The remaining bars agree in height one by one, from the least populated ranges to the most common. The published distributions therefore provide no visible distinction between the samples at this resolution.",
    "Different individual measurements can fall in the same ranges. The underlying particle measurements and the bin boundaries would allow a reader to reconstruct both histograms and look for differences hidden by grouping."
  ],
  "li-2023-perovskite-hbp-tga-duplication": [
    "19ee85234412fab5125a88aea9598ae31dbb5209e7f3ba769478ec4958b101ae",
    "The thermal analysis follows how much weight each sample retains as the temperature rises. A second curve shows how quickly that weight changes. The sharpest features in the second curve correspond to the steepest parts of the first.",
    "Compare F with J for the weight measurements, then G with K for their rates of change. Both comparisons give zero throughout. Because a rate can be calculated from the weight trace, agreement in the second pair may follow directly from the first.",
    "The decisive comparison is between the original weighings for the two named materials. The temperature programs and sample identifiers would help establish whether the same run supplied both plots."
  ],
  "li-2024-upconversion-nanoparticle-scaling": [
    "7e6b810ba372f47d4866c3d32426a6f685fac987edede68309a6a43dc904514a",
    "The three spectra correspond to 2.5, 4.5 and 9.5 nanometres. Align the curves by wavelength and adjust their overall heights. The closer the curves become, the less the plotted shape alone can tell us about differences between the three samples.",
    "There is an independent arithmetic check elsewhere in the figure. Divide the green yield by the red yield using Figure 6e. The resulting ratios agree with Figure 6d. That agreement supports the calculation of the ratios.",
    "The remaining question concerns the spectra in 6b. The detector readings and the scale used for each sample would show how much of the apparent difference in brightness comes from the measurements themselves."
  ],
  "li-2025-hpda-cross-paper-tensile-clone": [
    "c527f02b0381abd730bb419e8acc6f7461e93bd76646775c96c2a5c056256727",
    "A tensile test records how far the sample moves and how much force it takes to move it. Two tests can use the same displacement settings. Agreement in the load at every one of those settings adds a second piece of information.",
    "Place Figure 1d from the earlier study beside Figure 1b from the later one. Keep each displacement paired with its load. Both coordinates coincide through all 94 pairs, so the two files describe the same path through the test.",
    "A reference sample can be useful across publications. Identifying the original specimen and the run behind each label would tell readers whether the later comparison uses that reference again or reports a new test."
  ],
  "li-2025-transgenerational-hormesis-source-data": [
    "c9cac492bfada840d42242d44e85a70b3165eec3e15dfbba32dd81b74be974da",
    "The fluorescence plots describe how individual worms varied within an experiment. A multiplier can move a group average, but it also preserves the ranking of every worm. Even the unusually high and low values stay in the same places.",
    "Follow the rows in the Figure 2D–E sheet across experiments. In some columns a fixed percentage increase accounts for the second set of readings. In another, subtracting seven after multiplication accounts for the change in baseline as well.",
    "Those relationships matter to the count of independent animals. The microscopy files and worm identifiers could establish whether the columns describe new animals or different calculations on a shared set of images."
  ],
  "li-2026-plos-biology-lysosome-source-data": [
    "18108c45910bfa98099721b477c6e400fe2a8b8b0401385b501fdd3ac88c5255",
    "The control column in Figure 2E contains 60 size measurements. Only two fall outside the recurring pair of values. This leaves very little information about how lysosome size varied from one control animal to the next.",
    "The rescue experiment raises a more immediate issue. Repeating the Figure 7C comparison with and without the sequence in row 102 changes the statistical conclusion about rescue. Excluding a row because its digits look unusual would itself need justification.",
    "The way to decide is to trace that row to the underlying observation. The image measurements for the controls would answer the separate question of whether the two recurring sizes reflect the measurement process."
  ],
  "liu-2022-metal-transfer-raman-cu-pt-clone": [
    "85fccea4d2b7a711d2add54c82520cb468cc1717178479898dd1f46c1771a0e3",
    "The labels in Supplementary Figure 8b distinguish graphene associated with copper from graphene associated with platinum. Similar Raman peaks could be expected if the graphene had much the same structure in both samples.",
    "The comparison goes down to individual intensity values. Subtract B from E at each Raman shift. Even in the regions away from the characteristic graphene peaks, no difference remains in the workbook.",
    "A common reference spectrum could help readers compare several samples if identified as such. The scan records would establish whether each metal had its own measurement and which spectrum belongs under each label."
  ],
  "liu-2024-bivo4-esr-lsv-scaling": [
    "09c2782dd90a5bf7110200226dbfbe61be8f4b9d7f7dd3cd92a6db1c6af318ac",
    "The electron spin resonance experiment follows the signal over time. In Figure 3c, subtract the five-minute reading from the seven-minute reading at each position. The result stays at zero through the full sweep, including the small variations between the larger features.",
    "The current measurements in Supplementary Figure 16 tell a different story. Their values differ. Changing the height of one curve brings the pair close together, but small differences remain. Calling both pairs identical would erase that distinction.",
    "The time stamps on the resonance scans could establish whether the later spectrum came from another acquisition. For the current traces, the useful record is how the authors normalized each sweep."
  ],
  "long-2023-nanocrystal-uvvis-aliquot-scaling": [
    "88de47139f4c1d58b01a23e4fb018a69472a84520068bbccacae2d013311f595",
    "The researchers took portions of the reaction mixture at different times and measured how they absorbed light. A change in the amount of absorbing material can raise an entire spectrum. A change in which substances are present can also alter its shape.",
    "Compare the pairs in Figure S8 wavelength by wavelength. The two-percent adjustment works for the half-minute and one-minute samples. A different multiplier connects the earliest sample with the two-minute one. Each pair retains much of its detailed shape.",
    "The sampling times, dilution volumes and spectra before normalization would help separate a concentration change from other changes during nanocrystal growth. The scale factors alone cannot identify the cause."
  ],
  "lu-2023-ru-electrolyzer-durability-clone": [
    "a0afcabed8a6cd77ec6ad7a3720a304c8f07d14e9de80f9e2851de5abe73080f",
    "The durability plot follows an electrolyser for 100 hours at two current densities. A difference in operating level might shift the average voltage. The useful question is how much the smaller rises and falls during each run differ.",
    "Match readings by elapsed time. Apply the same multiplier and offset to every point in one run, then subtract the prediction from the other run. Almost no variation remains for the second series to explain on its own.",
    "The test logs would show whether those fluctuations occurred in separate runs or came from a common input during processing. That determines how much evidence the plot supplies for durability at the higher current density."
  ],
  "luo-2025-pil13-rice-drought-source-data": [
    "a50a826e8f878cf93fda21a886a3a31312ba7295b7d36ea07c504b423a282d81",
    "In Figure 4D, compare the later measurements with their earlier counterparts before rounding. Adding a whole number leaves the decimal part untouched. The repeated fractional parts are easy to miss when the eye follows only the changes in the group averages.",
    "Figure 6H has a different relationship. Add the two comparison values in each row and divide by two. Ten results coincide exactly with the corresponding entry in the remaining series.",
    "An average may be a useful summary of two observations. It carries a different meaning from a measurement on another plant. The field or laboratory records would show which values the researchers observed on each day and which they calculated."
  ],
  "lv-2024-organic-waveguide-pl-affine-shift": [
    "734754c642c8819d2557ef52d63b69d137dd9051ebd063df9d5fff4c5dec7157",
    "Light collected at different points along the waveguide can lose intensity as it travels. To see whether the spectrum also changes shape, compare the positions of the peaks and the smaller features between them after allowing for that loss.",
    "In Supplementary Figure 29b, a single change of scale and a constant offset account for much of the movement from position 4 to position 5. Subtracting the prediction leaves a small signal. Its size and shape matter more here than how similar the curves look on the page.",
    "The two detector files and their background corrections would allow a comparison of that remaining signal with ordinary measurement noise. The fitted relationship alone cannot establish that the same scan supplied both positions."
  ],
  "ma-2023-zeolite-pt-xrd-scalar-shift": [
    "29c10668d239f1b7e76b30c1d4cd5f45ace40b7551dc31c67ae68c04405cfc1c",
    "The samples carry labels for six and twelve hours. Before comparing peak heights in Figure 1a, check the angle columns. A small horizontal shift can create large differences along the steep sides of diffraction peaks.",
    "Once the angles align, increasing one set of intensities by 2.06% brings the values together through all 2,251 positions at four decimal places. That includes the low signal between the main features of the zeolite pattern.",
    "The angle calibration and intensity normalization could explain parts of the relationship. Comparing the original scans would show what evidence remains for a structural difference after the additional six hours."
  ],
  "mangiarotti-2023-max-planck-vesicle-frap-duplication": [
    "93c87ff13aecbc1fc1df9f64dc37ade02c14ba3adb951ff5cce2a174df8cf54a",
    "In a fluorescence recovery experiment, a bright region is bleached and the microscope records how quickly light returns. Two vesicles can recover at similar rates. The individual frames also record smaller fluctuations around that recovery.",
    "For vesicles 02 and 04, a reduction of roughly 2.86% in one series brings those fluctuations close together across 160 frames. A fit to the average recovery time alone would miss this feature.",
    "The image sequence could show whether the two measurement regions followed distinct vesicles. The background and reference signals used for normalization would also help explain how much variation the traces share."
  ],
  "maschalidi-2022-slc7a11-efferocytosis-duplication": [
    "e40027961188ff77dd9d6ba18d539e908f38970cdbf8e07bd9e5657eae0496cd",
    "The curves track the uptake of dying cells over time. In Figure 1h, pair each control series with its second appearance and follow the measurements from the first time point to the last. The repetition covers the whole trajectory.",
    "A control can serve more than one comparison. In that situation, counting both appearances as independent experiments would overstate the amount of evidence. Extended Data Figure 6b needs separate attention because the shared trajectory appears under different group names.",
    "A map from the plotted curves to wells, experimental runs and treatment labels would show where the authors intended to share controls and how many distinct observations entered the analysis."
  ],
  "maurya-2023-ppef-topoisomerase-source-data": [
    "1fa813c8391921ccd4bae1b03f6b58b0fa37ea9103e27c9a0a8c988783bc0da6",
    "In Figure 5A, select a cell containing a formula and follow its reference. One column reduces the input by ten percent. Another increases it by twenty percent. The apparent spread between the resulting numbers follows directly from those choices.",
    "This matters because the study describes three independent experiments. If three plotted observations all depend on the same measurement, their spread describes the arithmetic applied to that measurement. It cannot estimate how much the experiment varied when repeated.",
    "The laboratory records could identify the original readings for each run and the purpose of the formulas. The uncertainty around the antibiotic measurements could then be calculated from the distinct runs."
  ],
  "mitchell-2016-bjpsych-phq9-phq2": [
    "662b73241c5e3998d2d9e93704a8a605278f0d5664f29b3c366e6f2b52963ff7",
    "A positive likelihood ratio compares how often people with and without the condition screen positive. A ratio near one means the result changes the odds very little. A ratio near 38 would raise them substantially.",
    "For a single group, subtract specificity from one to get the false-positive rate. Divide sensitivity by that rate. The large difference from 0.922 makes it important to check which statistic the PHQ-2 column actually contains.",
    "The review combined studies. Pooling likelihood ratios separately can give a different result from dividing two pooled rates. The individual study tables and the pooling output would show whether that explains the gap or whether a heading shifted."
  ],
  "mo-2025-piezo1-image-duplication": [
    "123a9356e46f7aff6b6f3eddf81cc6b858af79fb5d326ab300fa39378608cf35",
    "A point in the Figure 3A plot represents a gene, with its position describing the measured change and the evidence for it. The caption for Figure 4A leads readers to expect a different comparison centered on one gene.",
    "Look beyond the densest part of the plots. The isolated dots near the edges are easier to track, and their positions and colors recur in the second figure. The repeated pattern extends into the central cloud.",
    "The plotting data would reveal what each point in Figure 4A represents. Until the image and caption agree, a reader cannot use that panel alone to assess the claim about a single gene."
  ],
  "mochizuki-2007-jikei-heart": [
    "6b65b48680efb6ed791e8e0c5c7cdb1eac94de9e6aa6b1f6546f88902730bed1",
    "The university’s final report breaks down the trial events by the doctor who recorded them. In dataset ④, adding the two sets of records gives 93 events on one side and 174 on the other. The gap is 81 events.",
    "Now calculate the difference for the one doctor’s records alone. Ninety minus nine gives the same 81. Among all the remaining records the difference disappears. This is a comparison of event counts, without adjustment for follow-up or group size.",
    "The trial paper was retracted. The university investigation also documented changes to blood pressure readings. The arithmetic on page 13 helps explain an established finding in the public record. It cannot reconstruct the original patient histories."
  ],
  "mukherjee-2024-trf2-il1r1-source-data": [
    "913c8b034c40d7a00ad3a550c683ee69862d10faf70f69fe91ae98b960b58086",
    "The contrast comes from comparing parts of the same publication. In nine sheets, the five selected digits make up roughly half the digits examined. In eleven others, they account for more than five in six. Differences in measurement precision and formatting matter when comparing those frequencies.",
    "A second check pairs the values in two blocks from the experiment measuring protein binding to DNA. Subtract one block from the other, cell by cell. Each of the 24 differences is a whole number, so each pair retains the same fractional part.",
    "The reported significance of Figure 3G also depends on the analysis. The reanalysis gives 0.125 against the paper’s 0.016. The sample assignments and the test used for the figure would help resolve that difference independently of the digit pattern."
  ],
  "nam-2019-stoddart-mirkin-mof-xps-xrd-clone": [
    "43651bebfe9303a0d71a9b6b0608a8944784065abd0b9ec2b3f63a48b403638f",
    "The diffraction plot compares the battery material before use and after its first full charge. A vertical shift keeps two lines legible when they share peaks. It also makes it harder to judge how much their smaller features differ.",
    "The check follows the coordinates used to draw each line in Figure 5a. Move one line vertically until the main features align, then inspect the shoulders and the spaces between peaks. Much of the detail follows the same path.",
    "A PDF retains only the detail that made it into the drawing. The original intensities could reveal differences too small to survive plotting. They would also allow an exact comparison of the two scans before any display adjustment."
  ],
  "nguyen-2021-iapp-amyloid-spectra-source-data": [
    "ea45596d7be0d44d6acb0756ae39365fe7278c84385732d87066ad516468c03b",
    "A cell survival assay produces a reading for each well. In the 21 wells at issue, changing the tens place leaves the entire fractional part intact. Subtract the paired entries and the five decimal places cancel out every time.",
    "The wider audit found patterns in 36 of 63 sheets. The checks differ by experiment. A repeated sequence in a spectrum concerns how the signal changes across the scan. Repeated well values concern how many separate observations contribute to a group.",
    "Several other measurements, including the infrared spectra in Figure 2d and diffraction profiles in Figure 2h, fall outside that finding. The plate-reader exports would let readers reconstruct the affected survival and membrane damage results separately."
  ],
  "ortel-2020-d-dimer-baseline": [
    "8f4bb59f0e46063d6d7f78132874564af462e5b408ae5771e99c8f9153ebdf7e",
    "Among patients who stopped treatment after an abnormal D-dimer result, the observed clot rate was 125 per 1,000. Among those who resumed, it was just under 10 per 1,000. Subtracting the second rate from the first gives the absolute difference in this trial.",
    "A guideline can also estimate an absolute benefit by applying a relative reduction to a starting risk. That starting risk represents what would happen without the intervention. Using the much lower risk already observed on treatment makes the estimated benefit shrink to about nine per 1,000.",
    "The same choice of starting risk reproduces the other benefit and bleeding estimates examined in the guideline. The arithmetic explains the table’s scale. The broader recommendations also weigh evidence beyond these trial counts."
  ],
  "patel-2011-rocket-af-bleeding": [
    "e3a6cd2999061dcebc7c4b470d353989713bb6c0c8337782a4ed63e4a10523ec",
    "The ROCKET AF report gives two ways to count brain bleeds. One divides patients who experienced a bleed by the number in their treatment group. The other accounts for how long people contributed follow-up. A percentage over the whole study has no built-in one-year time unit.",
    "Trace the rivaroxaban and warfarin entries in Table 16 to those two columns in the trial. The guideline values line up with the whole-study proportions, even though the heading gives a yearly unit.",
    "Both comparisons favor rivaroxaban for this outcome. The size of the difference depends on keeping the time unit attached to the right pair of figures. The trial already supplies the annual rates for readers who need them."
  ],
  "petris-2020-rgo-afm-topography-duplication": [
    "788ffe3b3b5443c8c97cdcc9b397a042961a44734cda2f151f4fb9ff03eb3b76",
    "An atomic force microscope maps the height of a surface. In a three-dimensional rendering, lighting and viewing angle can make ridges look different. Following where the ridges meet the same hollows gives a more reliable way to compare the two film images.",
    "There is also a question of scale. A square 20 micrometres wide covers sixteen times the area of a square five micrometres wide. A small display crop could sit inside the larger area used to estimate roughness.",
    "The height maps would allow both checks. They could identify the film behind each rendering and show which part of the scan contributed to the figures in Table 3."
  ],
  "pfeffer-2009-treat-coronary-count": [
    "cce73ed2b4d247f806e54f2b661d319345f8213208c0ab468f2d67af6e63b3fc",
    "Adding the comparison-group coronary events from the component trials gives 149. Supplementary Table S37 gives 249. That difference enters the calculation before the guideline estimates how many heart attacks a higher blood count target might prevent.",
    "The relative comparison can still agree. The pooled hazard ratio combines trial estimates that account for time. An absolute reduction also needs a starting event rate. Giving the comparison group an extra 100 events raises that starting rate and enlarges the apparent benefit.",
    "The trial-by-trial event list would show whether the table included an additional outcome or whether a total needs correcting. The reproducible hazard ratio and the disputed event count should be quoted separately."
  ],
  "poise-2008-surgery-beta-blockers": [
    "593fd5d6fa6794d8a7ced989673cb9694d12122a2fc334d7e338d59754329651",
    "A combined outcome depends on what the investigators decide to count. The POISE trial’s main cardiac outcome grouped several events together. A reader concerned about surviving surgery without a stroke might reasonably ask for a different tally.",
    "Start with deaths from any cause. Add strokes only among survivors, so a fatal stroke cannot put one person into the total twice. On that definition the difference favors the comparison group, with 45 additional people affected in the metoprolol group.",
    "This calculation gives a different perspective on the trial’s own figures. It addresses a regimen started around surgery. The study does not answer what happens when someone already taking a beta blocker continues or stops it."
  ],
  "qiao-2021-anode-free-battery-gaussian-raman-maps": [
    "6128f0751dc3d6f50d0d033942545f85773fcf22815de901716a84a3aa146479",
    "Each square in a Raman map represents a location on the sample. Two maps can have similar average intensities while putting their bright and dark regions in different places. The ordering of the squares lets a reader check that distinction.",
    "Keep the maps in their original orientation and subtract C1 from C5 at the same row and column. The difference is zero at all 900 locations. The agreement therefore extends to the full spatial arrangement of the signal.",
    "The scan coordinates and acquisition times would show whether the two labels intentionally point to a shared map. Separate maps would be needed to infer how the spatial pattern changed between the labeled conditions."
  ],
  "reinhart-rogoff-2010-debt-growth": [
    "5a362b2e044dccb34819794a1f6728ef9d222f73d09c02608f7631241c879954",
    "In the spreadsheet behind Figure 2, the range used for the highest debt group stops before five countries enter the average. Extending the formula to include them moves average growth above zero. The much larger change to 2.2% takes more than that one edit.",
    "Consider New Zealand and the United Kingdom. In the original calculation, one year of New Zealand data carried as much weight as 19 British years. Averaging the country averages gives each country an equal say. Averaging all the years gives a longer history more influence.",
    "Those calculations answer different questions about the experience of high-debt economies. Keeping the formula repair separate from the choice of years and weights makes it possible to see why the published and revised numbers differ."
  ],
  "rocchi-2022-mouse-fmri-brain-region-duplication": [
    "38470dee43ebc90dd909da81ea477e6ee4aebe80dffca1e8f71da711283e7312",
    "The proposed explanation connects two kinds of measurement. Brain imaging showed stronger links between regions. Electrical recordings were then used to ask whether slow rhythms in those regions moved together more closely.",
    "For the connection in Figure 5f, the published recording setup allows 3,936 measurements across the nine mice. Counting the spreadsheet entries gives 4,144. The surplus matters because several measurements from one animal or electrode pair can carry shared information.",
    "A list of electrode pairs for each mouse would show whether extra recordings or repeated exports account for the difference. The imaging analysis stands separately. The uncertainty concerns the mechanism offered to explain it."
  ],
  "ruddox-2017-atrial-fibrillation": [
    "d283557f6385da6152210c633064802c00d068f16146532d331f97aa644fd11e",
    "Start with the individual study rows in Table 1 and add their sample sizes. The mismatch with the total in the Results section has a useful clue. It equals the number of people in one study’s comparison group.",
    "There is also a counting problem that a corrected total alone would miss. Two entries draw on the same group of participants. Giving both entries a place in the pooled analysis can give those people more influence than intended.",
    "Repeating the analysis with one appearance of that group still links atrial fibrillation with a higher risk of heart attack. The sample count needs clarification even though the direction of the association survives."
  ],
  "ryu-2023-nature-energy-cathode-li1s-xps-scaling": [
    "f328c626fd948040e7865deec1e599567d7a7da2229cdca3441376109501914e",
    "The lithium signal in Figure 2c is plotted against binding energy. Matching peak positions can indicate similar chemical environments. The intensity of each point provides a closer test of how much the two spectra differ.",
    "Subtract ten percent more than the value in T from the corresponding value in S. The result stays near zero across all 90 positions, including the quieter parts of the spectrum where a reader might otherwise overlook a difference.",
    "A normalization step can change the height of a complete spectrum. The acquisition identifiers and the intensity scale used for each cathode sample would help establish whether the two columns began as distinct measurements."
  ],
  "saeed-2022-ethical-leadership-cohort-ring": [
    "bbc33fa1804abb370ce296401a9a624c81791a4b356ad96176a115ec4c7e153f",
    "The first paper describes employees. The other describes tourists. Similar recruitment criteria could give two groups much the same age or gender distribution, so the comparison starts with more than a single average.",
    "Place Table 1 alongside Table 4 and follow the demographic variables in the same order. Their means agree, their variation agrees and each pair of variables has the same reported correlation. The last three figures describe how the characteristics occur together within respondents.",
    "The coding scheme and the respondent records would show whether the studies shared a sample or a table during preparation. The nine matches concern the demographic description. They do not reconstruct anyone’s answers about leadership."
  ],
  "shangguan-2022-gold-co2-drifts-shift": [
    "e17bcc1330b1d8386f9050f5db96c976c0c1e077d28cd2b5acc5790633a769de",
    "The infrared experiment follows the surface of the gold catalyst over time. A new absorption band would change one region of the spectrum more than its neighbors. A vertical shift would move the entire curve by the same amount.",
    "Plot the ten-minute signal relative to the five-minute one. Most of the visible structure drops out, leaving nearly the same separation at all 80 positions. The difference plot is especially useful near the peaks, where the original curves change rapidly.",
    "The plotting instructions could identify an offset added to separate the lines. Spectra before that adjustment would show how much the surface signal actually changed over the five minutes."
  ],
  "shi-2022-znin2s4-raman-shift": [
    "17db7d0585b21685f00146807beb164db33899fea75e6f61762ab98fef7838c3",
    "The worksheet labels the two materials h-ZIS and Pt3.0-ZIS. Their Raman peaks appear at similar positions. The question is whether adding platinum also leaves every smaller feature of the recorded spectrum unchanged.",
    "Take h-ZIS minus Pt3.0-ZIS in the order printed. A vertical separation of 6,500 explains the full difference, down to the last stored point. After removing it, the two columns supply the same sequence of intensities.",
    "Authors often stack spectra to make them easier to see. The offset explains the space between the lines. The original scans would explain whether the underlying signal was measured separately for each material."
  ],
  "shi-2025-nature-pd-xps-ga2o3-niox-clone": [
    "45aceb597902c1d6878ab11bea0d4337aa862a815b848666e6cf3167947cb05c",
    "The palladium spectra in Figure 1g carry different support labels, one for gallium oxide and one for nickel oxide. Because the energy grids coincide, the comparison requires no interpolation between neighboring points.",
    "Remove the nearly constant gap in intensity. The remaining shapes line up across the peaks and the background. A change in the position of a peak would ordinarily leave a positive difference on one side and a negative one on the other.",
    "The original spectra and the energy and intensity corrections applied to each could show what information the pair provides about the two supports. The processed curves alone make it difficult to distinguish their palladium signals."
  ],
  "shu-2012-insurance-mileage": [
    "e74a05d3e0959a419ef516ddfa1e117dc8011affd79f2d8df5475acd76bee7ad",
    "The insurance study recorded an earlier odometer reading and a later mileage report. The change between them was the outcome used to compare drivers who signed at the top with drivers who signed at the bottom.",
    "Before comparing those changes, group the earlier readings by where the drivers would later sign. The average starting values differ by 15,342 miles. A signature made later cannot account for that earlier gap. It gives readers a reason to examine how drivers entered the groups.",
    "The spreadsheet preserves the reported difference in mileage. It cannot establish how far anyone drove or whether one group answered more honestly. The retraction is part of the record for anyone considering the study as evidence about pledges."
  ],
  "smith-2021-galectin9-bcell-source-data": [
    "7b1822067d366b77aa01f7bfb4eeeff8b4f0160558e33be8fd39c78496d7e43f",
    "Follow the cell references in the galectin-9 workbook. Multiplying an earlier reading by 0.973 produces a value 2.7% lower while retaining the same source of variation. Changing the original reading would change both entries at once.",
    "A calculation like that might express a correction to a measurement. It would have a different consequence if both cells entered a comparison as observations from separate mice. The distinction matters for the uncertainty around the B-cell results.",
    "A list matching each plotted point to its mouse and assay would allow a reader to count independent samples and repeat the analysis with any adjustments applied once."
  ],
  "su-2025-taf1-kctd9-image-duplication": [
    "ceec465e2f18af41b3b4d5c5dc07451bf48a55f8b016313db94d0104d1976101",
    "The two stains in Case 1 are intended to show where different markers occur in the tissue. Nearby tissue sections can have very similar outlines. The more informative landmarks are the small groups of stained nuclei within those outlines.",
    "Use the pale band to align the fields, then look above and below it without shifting the pictures again. The locations of the brown nuclei and the shape of the lower cluster agree under that same alignment.",
    "The slide and stain records could show whether the pictures are separate views of the same field or whether a panel acquired the wrong label. The distinction matters if the two images are used to argue that the markers occur together."
  ],
  "tan-2018-hat1-drought-source-data": [
    "11f10df899e1ea890052052a660b382d0482a1955de482baa13bb11e26c2d7aa",
    "Fresh weight ordinarily supplies an input to a calculation about the plant. In the Figure 3B sheet, tracing the references runs in the opposite direction. An entry that looks like a weighing depends on a value farther along in the analysis.",
    "That creates a problem for anyone trying to verify the result. Starting with the reconstructed weights and recovering the final value can simply undo the spreadsheet’s own calculation. The same issue arises for individual gene activity and assay entries in the supplement.",
    "The balance records and instrument exports would provide a starting point independent of the final values. They would let readers follow the drought experiment from measurements on individual plants through to the published summaries."
  ],
  "tayyebi-2024-perovskite-ammonia-day3-scaling": [
    "6060e10670e87278546b0e187ac19f70d57b2c36831eb9d027c711c5e031e3b0",
    "The voltage sweep compares performance on two days. The multipliers in the check imply a simple relationship. A day 3 reading close to 79 divided by 82 times the day 1 reading would give nearly equal products.",
    "Keep the decimals until after multiplication. Rounding then places both products in the same whole-number interval at every one of the 341 positions. The unrounded readings can still differ from the predicted values within those intervals.",
    "This is a way to measure how closely the shape of the first sweep predicts the later one. The two instrument files and any adjustment for electrode area would help separate a change in scale from a new observation of performance."
  ],
  "van-doremalen-2021-intranasal-chadox1-swab-source-data": [
    "1499841b2f398ed55590a0cfda63efbbcf09afc3bccaa51c2c992b861c6ab83b",
    "The exceptional value appears in the hamster throat-swab data. Following the day 3 cell back through the worksheet leads to an earlier day’s value. The multiplication produces about 37.2 trillion copies for a single swab.",
    "The formula explains where the plotted number comes from. It leaves a different question open. What did the assay actually record for that animal on day 3? Dividing the plotted result by the multiplier would recover the day 1 input and still leave day 3 unknown.",
    "The original swab result would allow the figure to be recalculated. The check found no corresponding issue in the live-virus measurements, the transmission experiment or the monkey data."
  ],
  "van-gelder-2024-apixaban-kidney": [
    "33225cdd07ae91cc9002ad168c2d17c707ed82572cd44acd8cfc8f3d2f05159a",
    "Table 11 presents a short rule for reducing the dose. The European product information also describes a route to a lower dose based on severe kidney impairment alone. A person can meet that condition without meeting the combination printed in the table.",
    "Reading just the row can therefore yield a figure twice the one in the product information for the affected group. The surrounding discussion mentions reduced doses, which makes the omission easy to miss when the table is copied or read separately.",
    "A later erratum corrected the unit for creatinine. Fixing a unit and adding a missing criterion are different changes. This comparison concerns the wording of those documents and cannot determine an individual’s treatment."
  ],
  "virani-2021-aha-years-of-life-lost": [
    "f10496d314f86808750a9826482c6e6f0643dd6ca9bb50bba505a8418be92745",
    "Years of life lost estimates how many years people would otherwise have lived. Table 2-4 gives an earlier total, a later total and the percentage change between them. Any two of those figures should allow a reader to recover the third, apart from rounding.",
    "Multiply the 1990 total by one plus the reported increase expressed as a fraction. The result for 2019 is about eight times the printed figure. Rounding to the nearest hundred could not account for a gap of roughly two million years.",
    "The mismatch persisted in the 2022 and 2023 tables and in one 2024 PDF. The journal’s indexed 2024 table resolves it and also corrects the direction of the dementia trend. The version a reader consults matters here."
  ],
  "vlaar-2008-clot-aspiration": [
    "d118ba1d1ae2346b534fc826b3855c4285f4311b4e10a0b6fe440943864c1aa6",
    "In TAPAS, researchers compared routine clot suction during treatment for a heart attack with the standard procedure. The one-year count of cardiac deaths favored suction. The single-centre trial’s figures can be reproduced from its report.",
    "Later trials tested the procedure across many centres. The early mortality advantage did not become clear in the larger comparisons. In the largest trial the stroke count went the other way, with 24 more strokes among those assigned to suction.",
    "The early count and the later evidence can both be accurate. What changed was how much evidence readers had about the balance of outcomes with routine use."
  ],
  "wang-2019-catalyst-spectra": [
    "5b39da1051fff9ec6c64fcfe8bee753681056f36cc9680fcfbb81a7c7ab84323",
    "The source file compares cobalt and nickel catalysts at two absorption edges. At the first edge, compare columns G and H with M and N from row 3 through row 323. Keep each energy beside the intensity measured there.",
    "A common energy grid would explain the first match in each row. It would still leave the intensities free to differ. Here both coordinates agree, so the first panel provides the same numerical curve for the two labels.",
    "The second edge in Figure S7b provides a useful contrast. Its intensities differ between catalysts. Checking the export for the first panel against the original scans would help locate where the distinction disappeared."
  ],
  "wang-2020-distress-direction": [
    "5fbf49713a3f268b6816fe85c43ba611969a83b5415c1d218e943b1600ecc727",
    "The survey used four measures. One asked about the impact of the event. The others concerned stress, anxiety and depression. Treating them as a single result conceals a change in direction between the first measure and the other three.",
    "Read the comparison in Section 3.3 alongside the rows in Table 1. Both give women the higher event-impact score and men the higher scores for stress, anxiety and depression. The opening and closing summaries extend the first result to all four.",
    "Two later reviews illustrate the consequences. One assigns higher scores to women and then gives men the higher stress, anxiety and depression scores in the same row. The other follows the direction in Table 1. Both cite this survey.",
    "The coding of the survey responses would settle which account reflects the data. The disagreement concerns the direction of the group differences. It leaves the separate question of how common symptoms were in the full sample untouched."
  ],
  "wang-2020-mask-coefficients": [
    "ac357ecbddff422598107925cb98b04677278942c56b53b010ad61e270ad38ce",
    "In an ordinary regression table, the t statistic for a coefficient tested against zero is the coefficient divided by its standard error. The standard error is positive, so dividing by it must preserve the sign.",
    "In the second survey’s depression columns, three rows break that rule. Reading the coefficient suggests one direction and reading the test statistic suggests the other. Changing the reference category would reverse both signs together and leave the conflict in place.",
    "The first survey’s comparison of always wearing a mask with never wearing one supports the reported direction. The second survey’s anxiety comparison also has consistent signs. The original depression output would resolve which entries need correcting."
  ],
  "wang-2021-interfacial-water-raman-sculpting": [
    "597fc3fa15e8c14c7376121fcb1c7510b3d9663d2a58a59f15ede0002a3f58d6",
    "Figure 2a compares the O–H signal at −0.31 and −0.51 volts. Begin by subtracting one intensity from the other along the horizontal axis. A fixed vertical offset would produce a flat line. Over much of this region the difference instead follows a slope.",
    "Fit a straight line to that difference and examine what remains. A broad tolerance counts more points as agreeing with the line. A narrow one exposes smaller departures, so a single percentage of matching points can give a false sense of precision.",
    "Background correction can introduce a slope. The unprocessed scans and the baseline chosen for each would let readers judge which features remain after accounting for that step."
  ],
  "wang-2025-bivo4-xps-depth-scaling": [
    "468aaee30bcaa6f181ddfdaa1359d43a627f6cff8cc6f4fcf6a3e6ad467d6e46",
    "The workbook presents five spectra for different depths. The comparison asks how many distinct shapes a reader can see once the curves have a common baseline and scale.",
    "Follow columns C through G on the same energy grid. For each linked pair, changing the multiplier alters the peak heights and adding a constant moves the background. Three such calculations account for the close relationships across the five columns, including smaller features beside the main peaks.",
    "The depth order, acquisition files and processing settings would help establish whether each trace adds a new observation of the material below the surface. The label on a column alone cannot establish that it came from a separate acquisition."
  ],
  "watson-2021-treg-lactic-acid-seahorse-duplication": [
    "ed9d3357ad9a2d51711bb7098da773641cec7f37fdf63356d263adc8b9f451a4",
    "The laboratory confirmed a copying error in the source file for Extended Data Figure 1c. The comparison found seven matching pairs. The response mentions a column, leaving open which of those pairs the explanation covers.",
    "For conventional T cells from lymph nodes, the check takes the maximum extracellular acidification rate and counts each matching pair once. The mean rises by 1.87 units, about six percent. The change shows how much weight the repeated entries carry in that calculation.",
    "Dropping observations also changes the size of the sample. Replacing them with the intended measurements could move the mean by a different amount or in a different direction. The lab’s corrected file is needed to calculate that value."
  ],
  "wu-2023-carbon-electrocatalyst-spectra": [
    "ca224fdb07f0fd90fe524caeb1e1714b015f49eaee4e43dfce8c3e865070cf9a",
    "Raman and infrared measurements probe different features of the catalyst. The comparison stays within each technique. For each voltage pair, line up the readings by spectral position and subtract the intensities in order.",
    "The difference is zero throughout both pairs. In the infrared panel, the labels are 0.80 and 0.70 V. The larger number of matching infrared points reflects the length of that scan, so adding the two counts together would obscure which comparison each belongs to.",
    "The instrument logs could link the voltage steps to the scans for each technique. That would show whether a spectrum served as a shared reference or whether a measurement for one voltage is missing from each figure."
  ],
  "xin-2023-hydrovoltaic-scalar-scaling": [
    "c9191b50b1c628298a03b7afd8359b91d93eadeba569da2f83014202558d5243",
    "In Figure 5b, the second signal has roughly two thirds the height of the first. To see how well that description holds over the whole run, reduce each reading in the first series by 32.84% and subtract the result from its partner.",
    "The differences are small but measurable. Figure 5g has a similar pattern at a different scale. Using the first multiplier for both panels would conceal that distinction.",
    "The original instrument traces could show whether the remaining differences are typical of two runs. The processing notes would help explain why a single multiplier works so closely within each panel yet changes between them."
  ],
  "xiong-2020-risk-factor-review": [
    "d10ccee11a93a27fee4cdd4c503a3a54ba4522196694a999d235e9533123086b",
    "The review condensed a survey into one list of factors associated with distress. The survey measured four outcomes separately, so a factor can appear in the results without showing the same association with all four.",
    "Trace each category in the review back to the survey tables. For a higher score to have consistent support under this check, the entire interval for the difference must lie above zero each time. In three categories at least one interval leaves open the possibility of no difference or a change in direction.",
    "The distinction affects the account of this survey in the review. The authors did not pool these estimates, and other studies may still support some of the broader associations."
  ],
  "xu-2020-colorectal-rescue": [
    "2df1ed7c7691c6f1270d3cb0d0ceebfd669e94defb07f77cb50a42a74f628887",
    "The experiment first reduced the activity of one molecule, then asked whether adding an inhibitor restored the cells’ ability to cross a barrier. A photograph of the first condition provides the starting point for judging that recovery.",
    "For SW620 cells, compare the field in Figure 4F with the inhibitor condition in Figure 7D. Some of the same clusters occupy the same relative positions under the two labels. The audit also found an overlap in a second cell line.",
    "The shared areas supply only one view of the cells. To measure a response to the inhibitor, readers would need the separate fields used for counting under each condition and a record of how those counts entered the graph."
  ],
  "xu-2020-ornl-pd-hefo-used-xrd-scaling": [
    "c29d6d4bfb39ed0783df6084330758e4951f005b0a800b54e08b4d3df5060ed9",
    "The diffraction patterns compare the catalyst before and after use. A material that retains its structure can keep its main peaks at the same angles. The weaker features across the rest of the scan offer a more detailed comparison.",
    "In Supplementary Figure 4, reduce the fresh signal by a fifth, then add the fixed baseline. The change in scale affects the height of every peak relative to its surroundings. The baseline moves all the readings together. Very little of the used pattern remains unexplained by those two operations.",
    "The original scans would show whether the two samples also share that detail before plotting. A record of the normalization would make it easier to judge what the later scan adds about the catalyst’s condition."
  ],
  "xu-2022-cancer-pdt-abda-scalar-scaling": [
    "7a865eb9c9fc7c213d054b157d6606209055c1a58959022d0b0edff9941e5ece",
    "The first comparison concerns samples prepared with 95% water. Adjusting the height of a reference spectrum predicts much of the shape of three other curves. The remaining small differences are visible when the predicted values are subtracted wavelength by wavelength.",
    "The time series poses a sharper question. At the start and after four minutes, the stored readings agree without any adjustment. The spreadsheet therefore gives exactly the same signal at those two times.",
    "It would be useful to see the absorption scans alongside the times and concentrations used in each experiment. They could clarify why the sample comparisons retain small differences while the two time points agree throughout."
  ],
  "xu-2022-hip-fracture-delirium-rct": [
    "92305f823a6cde1295d142f0a05f18279d94e869e8729370060f72cf7d120cac",
    "After hip fracture surgery, delirium affected about 6% of one group and 18% of the other. The difference looks substantial in percentage terms. It rests on eight cases, so moving even one case between groups would change the comparison appreciably.",
    "The exact test uses the two case counts alongside the 33 and 27 patients without delirium. It asks how unusual the split would be if both groups had the same underlying risk. The answer falls short of the paper’s threshold for claiming a reduction with spinal morphine.",
    "The symptom scores raise a separate question. Reading the spreads in Table 2 as standard errors instead of standard deviations reconciles the significance markers there. Changing that heading would leave the eight delirium cases exactly as they were."
  ],
  "xue-2024-pt-fuel-cell-joule-inflation": [
    "861554bb433a34bc6b7ee61678b5913dd017ad5b3003e26ccafc06d2d8d95416",
    "A fuel cell delivering one ampere per square centimetre at half a volt produces half a watt per square centimetre. The same multiplication can be applied along each of the ten curves in Figure 6, provided the area and units agree.",
    "The ratio in this check places the calculated product on top. A value above one therefore means the product exceeds the plotted power. In seven series the average excess ranges from roughly 5% to 12.2% of reported power. The other three show much closer agreement on average.",
    "The three closer series provide a useful comparison when checking units and cell areas. The calculation records could also reveal whether the authors paired current and voltage from the same operating point in every panel."
  ],
  "yang-2019-membrane-diffraction": [
    "ca185519749f4f7d8ae6508361b7f352889aa510ad0470cec00c36239739a875",
    "Soaking a membrane can leave its main diffraction peaks in much the same places. A more demanding comparison follows the smaller fluctuations across the scan, including the low signal between peaks.",
    "Open the sheet for Supplementary Figure 21 and compare column C with column E from row 4 through row 2354. Once aligned, every position has the same value. The black and red lines therefore carry a single distinct sequence of readings.",
    "The two sample files, with the time of soaking recorded, would tell readers whether the agreement reflects measurements made before and after exposure. The plotted pair alone cannot establish that the experiment measured stability twice."
  ],
  "yang-2022-artificial-antioxidase-uvvis-scaling": [
    "7dae530c878a53bb6e47b2f06d39d28a2776f4b8b45f711c2f8a2601f0c5f810",
    "The comparison spans the initial spectrum and the spectrum after 50 cycles. A small drop at a single wavelength could describe the loss of one absorption feature. Here the same proportional change accounts for nearly every feature in the scan.",
    "To check it, multiply the initial intensity by 0.98 at each wavelength. Subtract the result from the later intensity. The differences stay within about five millionths in the workbook’s units across the whole range.",
    "The two-percent change is therefore a good description of how the columns relate. The instrument exports and any concentration adjustments would help distinguish loss during cycling from a scale factor applied during processing."
  ],
  "yang-2024-crop-rotation-soil-carbon-source-data": [
    "07903f5f7d2822eabbd82eb736cdca402ff1eab1b869cd2b3a25415b2b2f7ac4",
    "The study divides soil carbon among four depths. Add the layers for each crop and year, then express each layer as a share of that total. The same four fractions reconstruct all 48 entries. A reader who knows only the total can therefore recover the entire reported depth profile.",
    "The error bars follow a second rule. Divide each bar by its mean and the result is 0.03 every time. The bars alone give no indication that some crops or depths varied more between plots than others.",
    "Field measurements by plot and depth would show whether the authors observed those proportions or used them to allocate a total. The gas measurements in the other panels come from separate records and need their own assessment."
  ],
  "yang-2024-mecp2-quiescence-source-data": [
    "dd6342994a7bc3720c9f5dabfab5dfeeac291284b3710f3b8adca427127e4054",
    "A rescue experiment asks whether an intervention can reverse an earlier effect. The key evidence is what happened in the additional samples after the intervention. Figure 2I appears to offer that second set of observations.",
    "Match the individual values to Figure 2E in their original order. Reducing each by 40% gives the rescue values, including the high and low observations. The same operation therefore sets the size of the change and preserves the pattern of variation within each group.",
    "The sample list and the measurements before normalization would clarify the relationship. If one panel expresses a calculation based on the other, readers need to know that before treating the rescue as independent evidence."
  ],
  "yang-2024-mir802-adipose-source-data": [
    "bd0cfac3de7a223b5799c82c5cbf66d1c4f4557bc5bd2ec2edab5a848a4d4824",
    "The blot measurements are arranged in groups of three. A reader would normally look at the spread within each group to judge how much the measurements vary. In most of these groups, knowing the first entry and the rule is enough to reconstruct the others.",
    "The example involving 342 combines a percentage change with a fixed subtraction. Its close fit extends far beyond the number of digits a reader could estimate from the printed blot. Sixty of the 573 groups fall outside the exact patterns identified in the check.",
    "A comparison with the images should start with the bands and background regions used for each reading. Following those measurements into the spreadsheet would show which values came from separate bands and which came from calculation."
  ],
  "yeh-2022-doppler-image-duplication": [
    "84abe1ea611183c1525619e39b39fdb9694533f72f8e9922981b23c786161d48",
    "The Doppler pictures use color to show blood flow. A broad region of high or low flow might look similar in two animals at the start of an experiment. The smaller isolated spots make it easier to compare the actual fields.",
    "Follow the red patches between the hind legs, then look at the spacing of the blue dots around them. They recur in the same arrangement in the day-zero pictures for groups 1 and 5.",
    "A single baseline illustration could serve several groups if the caption explained its role. The animal identifiers and dated scans would establish whether these were intended as separate examples. The comparison says nothing by itself about the later scans."
  ],
  "yu-2022-lithium-pouch-cell-replicate-duplication": [
    "7f6aea4e5cedaccd14e9ab327c4a342010b9991c81875d31ec9efa1f5fd93a24",
    "Figure 5j labels the cycling records F4DEE-1 and F4DEE-4. The columns differ in length, so comparing the entire columns as a single pair would obscure what happens during the cycles they share.",
    "Start at the first cycle and stop when the shorter series ends. The difference is zero at each step. The extra readings in the longer series extend the history beyond that point without supplying a second history for the shared period.",
    "An early export and a later export of one cell could produce this arrangement. Cell serial numbers and cycling logs would distinguish that possibility from two separate cells used to demonstrate repeatability."
  ],
  "zeng-2023-fenc-cross-paper-fuel-cell-duplication": [
    "0de4254eacc386c8892969cc55ac5bec94f692faba4cab1460c820b4c02da10e",
    "Figure 3b of the 2022 paper and Figure 2c of the 2023 paper use different units. Converting both to the same scale lets readers compare current and power at each stage of the durability test. The agreement extends across all four cycle counts examined.",
    "The voltage column at 30,000 cycles needs more care. Pairing rows as printed leaves differences. Moving one series by one row brings the shared portion into alignment. That adjustment changes which readings are being compared and leaves an unmatched endpoint.",
    "The original run numbers and export order would show whether both papers draw on a common durability experiment. They would also clarify how voltage, current and power should be paired in the final series."
  ],
  "zeng-2024-mn-nitride-fuel-cell-joule-law": [
    "1bafafb583046d1ce2fc4620a7a3ebd34ed0c53d83a478c2951599031e31bef0",
    "The first thing to check in Figure 2f is the unit on the current axis. Multiplying milliamperes by volts gives milliwatts. Reading the same number as amperes changes the resulting power by a factor of a thousand.",
    "Apply both readings to each operating point with nonzero power. Changing the unit brings two points close to the plotted value, but 17 still differ by more than two percent. A single change to the axis label therefore leaves most of the curve unexplained.",
    "A table giving current, voltage and active area for each point would let readers calculate the power density directly and locate any shift between the columns."
  ],
  "zeng-2025-ferroelectric-capacitor-fatigue-source-data": [
    "e9b819371210aea49d8939e365631c646fbc1e291de76d3769932850b318f36d",
    "An electric field can follow the same programmed sweep each time a capacitor is tested. For that reason, the common set of field values is useful mainly as a way to align the runs. The response of the capacitor is the polarization recorded along that path.",
    "For each later test, a single multiplier applied to an earlier response follows the entire loop. It carries the changes of direction and the smaller features of the earlier run into the later one.",
    "A fatigue test depends on what the instrument measured after repeated cycling. The acquisition times and cycle counters would connect each of the four later loops to its place in the million-cycle experiment."
  ],
  "zhang-2019-raman-tags-scaled-replicates": [
    "ee515334d97e5bc59ffb6e6f56d229bc8f8562fa5ff635b2a5e45c9c5593a221",
    "The intensity of a Raman signal depends in part on how the instrument collected it. A longer exposure can increase the recorded counts across a spectrum, so a taller peak alone need not indicate a different response from the tag.",
    "In the sheet for 785 nm illumination, multiply the first set of readings by 2.12 and compare the result with the second. The fit includes much of the variation away from the principal peaks. The small differences that survive subtraction distinguish this pair from an exact repeat.",
    "Integration times and the number of scans averaged would help explain the factor. The measurements at 532 nm belong to a different illumination setting and should be compared within that setting."
  ],
  "zhang-2019-rapamycin-trpml1-source-data": [
    "6467f7fd2c4f0001b66f56668b779e57a39ba44c119da1a4c147be9afc2e5242",
    "For each group, pair cell 1 with cell 21, cell 2 with cell 22 and so on. The question is whether the relationship found at each position carries over to the corresponding position in other groups.",
    "Using the same 20 factors across the sheets for Figure 4 and its supplement predicts all but 12 of the 880 later entries examined. The ordering matters. Comparing only the average of each group would hide the way the pattern repeats by position.",
    "The microscope records could link each entry to a particular cell and field. That would establish how many distinct cells the researchers observed and whether any calculated values entered the group as additional observations."
  ],
  "zhang-2021-sgb-sah-brain-injury-rct": [
    "005a646a906f41b9539baa0145f7e910ee4084dcbb4ef0eda130a49ea2f52510",
    "The allocation list records which treatment each patient was assigned to receive. It ends after 100 entries. To follow all 110 patients into the comparison of nerve blocks after a brain bleed, a reader needs the remaining ten assignments or an account of where they were recorded.",
    "Table 2 allows a separate check using the groups as printed. Repeating the comparisons for paralysis and the six-month recovery categories gives less support for the reported benefits. The assignment gap alone cannot explain why those calculations differ.",
    "A complete allocation list linked to outcomes would allow both checks on the same patients. The charts of blood flow and inflammatory markers lack the numerical detail needed to repeat those analyses from the paper."
  ],
  "zhang-2022-pancreatic-migration": [
    "91e3da008e011bb4ebc03e38abacb4159426ff64f62541ce70806e76cc054d1a",
    "The first experiment changed gene activity. The second used a drug. Showing that both approaches affect cell migration would be more persuasive if each experiment supplied its own photographs.",
    "Compare the BxPC-3 fields in Figures 3I and 5B. Follow the spacing between clusters and the shapes of the gaps around them. Parts of the fields recur even though the panels name different experimental conditions.",
    "A wider image could establish how much of each field the two panels share. The sample identifiers and the fields actually used for counting would show whether the overlap is confined to the illustrations or also affects the migration estimates."
  ],
  "zhang-2023-catalyst-curves": [
    "2270f3cad16abcb08f27813e8878345ca6cd0db16a8b7037ef8a5dc74db1aa8d",
    "The proposed reaction passes through hydroxylamine on the way from nitrate to ammonia. Figure 6b uses a peak to help readers follow that intermediate. Its height matters because the authors compare the amount of signal from different catalysts.",
    "Use the tick marks on the vertical axis to estimate the height of the peak. Even the largest value in the corresponding spreadsheet falls well short of that reading. The units, any multiplier applied before plotting and the file used for the figure are the first places to check.",
    "That leaves the size of the hydroxylamine signal uncertain. Ammonia production was measured separately, so correcting the scale here would not by itself recalculate the yield."
  ],
  "zhang-2023-ni-carbon-nitride-raman": [
    "c07bf269042703899f5fa32c5cc77922da0821f49e77565e0de2c9e38000c726",
    "The figure contains lines drawn as a sequence of segments. A curved segment can have intermediate control points that shape the line without lying on it. Counting those as measurements would mix drawing instructions with points on the trace.",
    "Take the starting positions and the ends of the segments, then compare the heights where both traces have the same horizontal position. The smaller rises and dips on either side of the main peak follow one another closely.",
    "The 408 positions describe the published drawing. Only the original Raman files could establish how many readings the instrument collected or how closely the signals agreed before the lines were drawn."
  ],
  "zhang-2026-covid-chemokine-plasma-mixing-source-data": [
    "ee11f7b140ea44d7eddfb3017f9a95dfc1e135a3a1dc9e5e96dfefd47e73ac10",
    "A control profile contains measurements of several blood markers from one donor. The check asks whether a single set of weights can combine three profiles to recover another donor’s values across all the markers. For ten of the profiles, it can.",
    "That matters because the uncertainty in a patient comparison depends on how many independent control observations it contains. Repeating the analysis with three controls leaves none of the 33 comparisons below the adjusted threshold. The smaller comparison also has less power to detect a difference.",
    "This exercise shows how strongly the result depends on the control records. It cannot determine the correct sample size. Donor and assay records could settle that question for Figure 5. The cell measurements in Figures 1 to 4 are a separate analysis."
  ],
  "zhou-2023-hydrogel-ftir-paam-vh5-shift": [
    "90448125a469c796b751c0495cf872b7a80903f13b56e1636674372e72755b84",
    "The infrared plot compares how much light passes through two hydrogels. A chemical difference can change particular absorption bands. A plotting offset changes the height of the trace everywhere, including the stretches between bands.",
    "In Figure 1d, the VH5 transmittance stays roughly 14 units below PAAm. Adding those units back brings the main bands and much of the finer variation together. A graph of the remaining differences makes the small departures easier to see.",
    "The spectra before any display adjustment would show which features distinguish the two gels. The constant separation on the published graph is a poor guide to the size of a physical difference in transmission."
  ],
  "zhou-2025-micelle-sirna-source-data": [
    "12be7b398d01a4ec7d59f5cbf3404476e95d18dcb28c523d6d0f8faee7536948",
    "The weight records in Figure 7 follow animals over time. In each pair, the comparison value is one percent lower than its counterpart. Applying that rule also carries every rise and fall in the treatment series into the comparison group.",
    "The pattern survives at the level of individual entries, well below the group averages a reader sees in the figure. The two other assays with fixed ratios need their own checks because their measurements come from different procedures.",
    "A weighing log with the animal identifier and date beside each weight would allow a reader to reconstruct the trajectories. It would also show whether a calculation intended for a comparison entered a column of observations."
  ],
  "zhu-2019-copper-auger-cross-paper-duplication": [
    "2fa1e586c94eb72279efee229486e685f61fc6a41949792997469ec2deb6c92b",
    "The two publications list the copper signal in opposite directions. Reading both files from top to bottom puts opposite ends of the scans together. Reverse one list before comparing the intensities at corresponding positions.",
    "The small variations around the main features then line up throughout the 601 readings. The February figure and the August supplement therefore show the same recorded shape, even in the weak parts of the signal.",
    "A laboratory can use one reference spectrum to identify copper in several materials. The sample name on the original scan would distinguish that use from a measurement presented as coming from each material separately."
  ],
  "zhu-2019-perovskite-stern-volmer-geometric-scaling": [
    "859663ca1d3adbded95be5bc8b3bc10d6de47d6725e2fae34130f2760032e1b2",
    "The light emitted by the perovskite grows weaker through the series. A question for the reader is whether particular wavelengths weaken more than others or whether the whole spectrum simply changes height.",
    "Start with nitrogen as the reference and compare air at each wavelength with a substantial signal. Then repeat the calculation using the preceding curve as the reference for each new step. Four successive ten-percent reductions would leave about two thirds of the air signal.",
    "That calculation describes the broad progression. The measured ratios vary slightly across the curves. The gas conditions and unscaled spectra would show how the progression relates to the individual measurements used in the quenching analysis."
  ],
  "zhu-2025-oral-cancer-image-duplication": [
    "7ab46e46022d50920f07dc7a75ef512dd5b6cbf28658647a0d611ace163b72c7",
    "A pathway analysis and a tissue photograph answer different questions. The first can describe which biological processes appear alongside CDCA8 in a dataset. The second can show where a stain appears within a section of tissue.",
    "Reading Figure 4A against its caption reveals the problem. The photographs already appear in Figure 1A, so the panel gives readers no way to inspect the database result described there. Figures 3 and 6 also contain a shared set of images.",
    "The intended pathway plot and its underlying results would allow readers to examine that claim. The original image files would settle the separate question of which experiments the recurring photographs illustrate."
  ],
  "wei-2022-tpvb-elderly-delirium-rct": [
    "a23b3e6f05b9b0ae825d5246041f595b9275d371538b31e0bdf67683181fc894",
    "The trial enrolled 338 people, split into groups of 168 and 170. Before interpreting the rates in the complications table, add the categories within each group. A total of 180 on one side leaves ten more entries than the group can hold if everyone counts once.",
    "Some comparisons still show a difference using the published numbers. For overall delirium, 47 of 168 versus 28 of 170 gives a chi-square p-value of about 0.011. The day-seven comparison also falls below 0.05. Three other delirium and recovery comparisons lose that distinction on recalculation.",
    "The patient list at each assessment would show how the denominators changed over time. It would also allow the recovery scores and delirium counts to be checked on the same trial population."
  ],
  "gong-2020-lma-thyroid-sore-throat-rct": [
    "6d67fcf837380e51af1524563fe065532912f27e0410602389341b584b3bd3a6",
    "The airway study records two aspects of a sore throat. Table 2 asks how many people had one. Table 3 describes severity. A difference in severity can occur even if similar numbers of people report symptoms.",
    "For each time point, put the patients with and without a sore throat in separate columns and the two airway groups in separate rows. The exact test on that table gives weaker evidence at one and 24 hours than the paper reports.",
    "At 48 hours the same test gives about 0.039. Allowing for three comparisons by multiplying that value by three gives about 0.117. Readers need to know which time point the trial designated in advance and how it handled repeated testing."
  ],
  "liang-2015-mof-biomineralization-pxrd-duplication": [
    "070090ce563272a710df98ad1459be3a04286ad9be357aeca8efce6e9cd4d93f",
    "Figure 3a compares crystal shells formed around different biological molecules. Samples with the same crystal structure can share diffraction peaks. A closer check follows the smaller irregularities in the lines between those peaks.",
    "Move the DNA line vertically to align it with the human serum albumin line. The fine detail follows across the plot. A second pair, insulin and lipase, follows closely only up to the point where the insulin line becomes flat. That boundary is important to preserve.",
    "These are observations about four lines in the published drawing. The instrument files would show whether the same relationships appear in the scans. Other measurements of shell formation, including the microscopy, provide separate evidence."
  ],
  "shep-2019-curcumin-diclofenac-knee-oa-rct": [
    "586b7367a74de06e4d478cd771e5167ddbe6f52891720cdf7ff60a1b10571905",
    "A white blood cell differential divides the cells counted in a sample into types. When all types are listed, their percentages should add to about 100%. The shortfall in Table 7 leaves roughly one cell in seven outside the printed categories.",
    "Check each treatment column before and after follow-up. The gap persists across the table. An omitted category could account for missing percentages, but it would still leave a separate question about how the red blood cell measures were calculated.",
    "The original blood counts would allow the laboratory safety comparison to be rebuilt. The trial also recorded adverse events directly, with nine of 70 participants in one group and 26 of 69 in the other. Those counts can be checked independently of the laboratory table."
  ],
  "wang-2023-esketamine-cesarean-ppd-rct": [
    "bbc42a134fd8b43674cbab58b479dc58a2b848ad0887973fa852b48c1dc55847",
    "The caesarean study compares depression after delivery in two groups. The overlaps occur at different stages of the report. The initial characteristics match an earlier trial, while the numbers of participants with later outcomes recur in a paper about a different type of delivery.",
    "Take the caesarean table at face value and the one-week comparison is nine of 57 versus two of 58. At six weeks it is eleven versus three. A chi-square test gives a value below 0.05 at both visits. That arithmetic cannot establish which participants supplied the counts.",
    "The recruitment dates, group assignments and follow-up records would show how the reports relate. Reviewers need that information before treating the three papers as independent evidence."
  ],
  "raeissadat-2021-prp-prgf-ha-ozone-knee-oa-rct": [
    "787ea506c741e0c800f8a633f2ed404080b1ab6b821bf7b0142b81e3bae901f3",
    "Stiffness and physical function are separate parts of the knee questionnaire. A score for difficulty moving after rest cannot simply stand in for a score describing everyday activities. The trial compares four treatments on both measures.",
    "In Table 3, follow the same treatment pair across the two sets of rows. Twelve entries under function repeat values associated with stiffness. Rebuilding the ozone and platelet-rich plasma comparison from the function scores changes which treatment appears to have the advantage.",
    "A fresh table generated from each participant’s two scores would establish the correct direction. The issue is consequential even if the underlying questionnaires were completed correctly, because a reader could choose the opposite result from the published row."
  ],
  "tangjitgamol-2019-actlacc-cervical-cancer-rct": [
    "884a09c3b3747551cefd483d51416696065834884808031ae129a940c52a0fe9",
    "The ACTLACC trial asked whether additional chemotherapy helped after the initial treatment for cervical cancer. The paper singled out recurrence elsewhere in the body as a possible benefit even though its main survival comparisons showed no improvement.",
    "For that recurrence question, count the patients with and without systemic recurrence in each arm. Applying the chi-square procedure specified by the authors gives 0.157. For complete tumour response the change goes the other way, from a reported 0.114 to a calculated 0.039.",
    "The recalculation weakens the case for a benefit on this secondary outcome. It leaves the trial’s central conclusion unchanged. The added treatment did not show an improvement in progression-free or overall survival."
  ],
  "cao-2020-student-anxiety-precision": [
    "7095aba20124ab1e5f351bc090b7277669d47b51511cc3730017a7e5e7dd4355",
    "The paper estimates that students who knew someone infected had roughly three times the odds of greater anxiety. The precision of that estimate depends heavily on the smaller group. Thousands of students on the other side of the comparison cannot supply additional observations about those 39.",
    "Among those 39 students, 20 reported no anxiety and one reported severe anxiety. The other 18 chose one of the two middle categories. Each response at an end of the scale can contribute at most a quarter of a unit of statistical information. A middle response can contribute at most half a unit because it sits between two thresholds.",
    "That puts a ceiling on the information available. The 21 outer responses contribute at most 5.25 units and the 18 middle ones at most nine. Divide one by the square root of their sum, 14.25, to get the smallest possible standard error. Estimating the other coefficients cannot lower that floor.",
    "The paper mentions cluster sampling. The survey weights, the variance calculation and the fitted model output would show whether a different analysis explains the precision. The bound concerns uncertainty around the association, not how many students reported anxiety."
  ],
  "gao-2020-social-media-odds": [
    "08f5e5b39d6f8dc933b092214e1877935324133406d3df62ca83758f8996dfa8",
    "The survey compares frequent viewers with people who had little exposure to social media. The figure reports an adjusted odds ratio of 1.91 for meeting both screening thresholds. A direct comparison of the two percentages would miss the adjustments in that estimate.",
    "In the spreadsheet, 66 of 424 people with little exposure and 787 of 3,959 frequent viewers met both thresholds. A fitted model with a separate indicator for each exposure group has to recover those counts on average.",
    "The file omits sex and self-rated health. The check allows those characteristics to vary within the totals in Table 1, with room for rounding in the other estimates. Even then, the upper limit on the odds ratio is 1.798. The analysis uses the 4,827 people in the spreadsheet and Results section. The Methods section lists 4,872.",
    "The calculation assumes the full sample, equal weights and the listed predictors without interactions. A different analysis sample or additional terms could change the limit. The model specification would tell readers whether those assumptions match what the authors fitted."
  ],
  "huang-zhao-2020-survey-odds": [
    "efce56dea83dd30e046b74c51f5c7a6254776c607153269c8b5077cf60113878",
    "For the younger group, subtract the 1,199 positive screens from the total to get 1,956 negative screens. The older group had 2,740 negative screens. The odds in each group are the positive count divided by the negative count.",
    "Divide 1,199 by 1,956 and then divide the result by 1,341 over 2,740. The younger group has about 25% higher odds on these counts. The table’s 1.77 would mean 77% higher odds. Both point in the same direction but imply quite different magnitudes.",
    "The tally of 13 leaves out two comparisons where the counts themselves conflict. For example, subtraction gives 2,604 women without anxiety, while Table 2 gives 2,394.",
    "For the adjusted results, the check allowed every mix of the five listed predictors and room for rounding. No single mix could reproduce both models on the same 7,236 people. Different samples, weights or additional predictors could change that conclusion. The 2021 correction addressed authorship and affiliation and left the figures unchanged."
  ],
  "heidarzadeh-rad-2020-probiotic-depression-bdnf-rct": [
    "0145d9571db8efffa01865d11ce66fb388057a60d968acbd2e2fd2e703f4ce68",
    "The study measured a protein called brain-derived neurotrophic factor in people with depression. To read the placebo result, start halfway between the printed limits. The midpoint is −0.043, a long way from the small positive change reported beside it.",
    "The measurements before and after treatment provide a useful cross-check. The baseline intervals reproduce the reported test comparing groups. The problem arises when the paper describes how much the measurements changed within the placebo group.",
    "The uncertainty in a change depends on how each person’s first reading relates to their second. A paired analysis of the original readings would give readers a defensible estimate and interval to use when comparing placebo with the probiotic."
  ],
  "rahimlou-2016-ginger-nafld-rct": [
    "7fe012730e6cb0b02898c4178a6f45c957aec45a8b056d75a175656ae9994a5a",
    "The trial compared ginger with placebo in people with fatty liver disease. The distinction between a standard deviation and a standard error matters here. One describes how widely participants differed. The other describes how precisely the group mean was estimated.",
    "Interpreting the entries as standard errors reconciles the waist measurement at the start of the study. Applying the same interpretation to the ALT comparison puts the result just above 0.05. It also leaves a problem with how the placebo group’s starting measurements fit the eligibility rule for men.",
    "The enrolment measurements and the paired ALT results would resolve more than a change of heading could. They would allow the comparison to use the people who met the stated entry criteria and their actual changes during follow-up."
  ],
  "seo-2017-ptz-ertapenem-esbl-uti-rct": [
    "ec1719017e93fc6ffb73a225c6ad76b3012a5704692b91735482f27f4766b04f",
    "The trial compared antibiotics for urinary tract infections. A score summarizing other illnesses can recur in several patients, so a single matching score is unsurprising. The sequence of those scores across the two patient lists provides a more specific comparison.",
    "Keep the published order and line up each entry in Table 4B with the corresponding entry in 4C. The agreement in the scores continues through the last row. The repeated bacterial gene combinations give a second way to trace the records.",
    "The trial’s treatment assignments and laboratory identifiers would show whether the overlap arose while assembling the tables. The distinction matters because a repeated table and a repeated patient in the analysis would have different consequences for the treatment comparison."
  ],
  "serrat-2020-nat-fm-fibromyalgia-rct": [
    "78bc09db2b1eb2847e595e6244be2384a4319b9e8e563b7b082b42fe32950345",
    "An effect size of 5.62 would put the group averages more than five and a half typical within-group spreads apart. To check that figure, take the difference between the pain averages and divide by the pooled spread for the same patients and time point.",
    "A separate measure of the impact of fibromyalgia shows why a problem with the reported size need not erase every difference. The post-treatment averages on that questionnaire were 50.69 and 69.18. The model estimates and their intervals in Table 4 also agree with each other.",
    "Follow-up complicates the comparison. The trial reports 5.9% dropout, while individual analyses lack 22% to 40% of observations. The number of completed questionnaires for each outcome would clarify which patients contributed to each estimate."
  ],
  "yang-2017-anthocyanins-prediabetes-rct": [
    "f7323dfc6cc679ac2c661f99181bf3a242a1cb608a5cf22dc6167dc84467d6bb",
    "A treatment may appear to help one subgroup more than another. To test that idea, compare the treatment effects directly. Finding a small p-value in one subgroup and a larger one in another cannot establish that the groups responded differently.",
    "The five supplementary tables allow a check on the underlying totals. Combining their groups recovers the overall averages and variation for 160 participants. The difficulty arises in the next step, when the paper assigns a level of certainty to the differences between groups.",
    "The analysis also carried earlier measurements forward for some people who left the trial. A table of observed follow-up values alongside those replacements would show how sensitive the cholesterol and blood sugar comparisons are to the missing visits."
  ],
  "akrami-2021-colchicine-acs-mace-rct": [
    "79b3fb905522dcbb12dfd9f4e833c118c87e9c16db38a5760f0dc95da2deed7b",
    "The combined outcome includes events that people can survive. A treatment group can therefore have fewer events overall while recording more deaths. With six deaths in the trial, the mortality comparison by itself is very uncertain.",
    "The six component ratios in Table 2 pose a second question. They can be reproduced by grouping the counts according to outcome and comparing the shares in each treatment arm. A hazard ratio instead uses the times of events and the patients still at risk when each occurred.",
    "A two-sided Fisher test on the combined event counts gives about 0.001. That supports a difference in the combined outcome. The claim about survival needs a separate analysis of deaths and follow-up times."
  ],
  "doaei-2021-omega3-covid19-icu-rct": [
    "59c6ce58242786bf94512b3ba58376cc832ff93455a21a7b5058f12c6096f133",
    "Table 1 is where a reader would look to see how similar the groups were before treatment. Table 2 describes what happened afterward. Reading the control column of the first table alongside the treated column of the second reveals the same numbers down to the last printed digit for most tests.",
    "The survival analysis raises a separate question. Fourteen people who died early appear among those lost to follow-up. The paper also gives two counts for one-month survival, five in one place and six in another. Whether a death enters the analysis changes both the count and the population being compared.",
    "The admission and follow-up records could establish which lab results belong in each column. A separate account of everyone assigned to treatment, including the early deaths, would let readers reconstruct survival from the date of enrolment."
  ],
  "majeed-2016-lactospore-ibs-probiotic-rct": [
    "38c31ed42eb93b040a0da34b62f683ca610c351cd9b79bccb532a6df2758dd84",
    "Consider a group whose average is close to six. Most scores must be near the top because no one can score seven or eight to offset a low score. A similar constraint applies when the average is close to zero.",
    "For each printed average, the widest possible spread comes from pushing scores as far toward the two ends of the scale as the total permits. Even allowing for sample size, eleven entries exceed that limit. The five final comparisons also give different p-values when repeated from the table.",
    "The symptom forms and scoring instructions would show whether the researchers combined several ratings, used a different scale or printed the wrong measure of variation. Those possibilities have different consequences for the estimated benefit of the probiotic."
  ],
  "sangouni-2022-curcumin-coq10-mets-rct": [
    "162d2258f42058f7c5ede65e28297789f018dec8c269dccb6069d7cc1948f4b1",
    "Every participant’s change is the final reading minus the initial one. If people with high readings at the start tend to have high readings at the end, their individual changes can vary less than the readings at either visit. There is a limit to how small that spread can become.",
    "Table 3 goes past that limit. Working backwards from the three reported spreads gives a correlation of 1.292. Perfect agreement in standardized values would give one. Reading all three spreads as standard errors would multiply them by the same factor and leave the impossible correlation in place.",
    "The paired laboratory results would show whether the same people contributed to all three summaries. This check concerns the coenzyme Q10 group. The lipid changes reported for participants taking curcumin alone require their own comparison."
  ],
};

export function articleBody(id: string | undefined, revision: string | undefined) {
  const article = id && articles[id];
  return article && article[0] === revision ? article.slice(1) : [];
}
