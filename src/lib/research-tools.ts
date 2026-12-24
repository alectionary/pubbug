export const researchTools = [
  {
    slug:"participant-flow-checker",title:"Participant flow checker",
    description:"Can you account for everyone who entered a study? Check each trial arm separately.",
    input:"Enter one row per arm, separated by commas or tabs. Use started, withdrew, other exclusions, analysed.",
    example:"120,8,2,110\n120,8,2,107",
    method:"Both arms should have 110 people left. The second row leaves three people unaccounted for.",
    limits:"Use one time point and mutually exclusive groups. People who stopped treatment may still be included in the analysis.",
    related:"/tools/clinical-trial-registration-checker",next:"Compare the trial registration"
  },
  {
    slug:"diagnostic-counts-checker",title:"Diagnostic test table checker",
    description:"Do the published sensitivity, specificity, accuracy and predictive values agree with the counts?",
    input:"Paste one row per test. Separate true positives, false positives, false negatives, true negatives, sensitivity, specificity, accuracy, PPV and NPV with commas or tabs. Enter rates as percentages without the % sign, preserving printed decimals.",
    example:"80,10,20,90,80,90,85,88.9,81.8\n80,10,20,90,90,90,85,88.9,81.8",
    method:"The test found 80 of 100 positive cases. The second row reports 90% sensitivity with the same counts.",
    limits:"Use one threshold and population. Weighting, averaging across folds or adjusting for prevalence can change the rates.",
    related:"/cases?group=diagnostic",next:"Read findings about prediction"
  },
  {
    slug:"f1-counts-checker",title:"F1, precision and recall checker",
    description:"Rebuild a classifier’s scores from its confusion matrix.",
    input:"Enter true positives, false positives, false negatives, F1, precision and recall in that order. Use commas or tabs and one row per class. Enter scores as percentages without the % sign, keeping the reported precision.",
    example:"40,10,20,72.7,80,66.7\n40,10,20,75.0,80,66.7",
    method:"F1 uses twice the true positives divided by that same amount plus both error counts. Here 80/110 rounds to 72.7%, below the second reported score.",
    limits:"Check that all scores refer to one class and threshold. A mean across runs or classes can differ from a score computed with pooled counts.",
    related:"/cases?method=f1Bound",next:"See how PubBug checks averaged F1 scores"
  },
  {
    slug:"overlap-checker",title:"Dice and Jaccard overlap checker",
    description:"Check whether two reported overlap scores describe the same masks or sets.",
    input:"Enter the size of A, size of B, number shared, Dice percentage and Jaccard percentage. Use commas or tabs and one pair per line. Keep printed decimals and omit the % sign.",
    example:"60,40,30,60,42.9\n60,40,30,60,50.0",
    method:"Dice counts the shared items twice and divides by the sum of both sizes. Jaccard divides the intersection by the union, here 30/70.",
    limits:"Use counts of distinct items or binary pixels on the same grid. Soft masks, smoothing and per-image averaging change these formulas.",
    related:"/tools/f1-counts-checker",next:"Check classification scores"
  },
  {
    slug:"pooled-percentage-checker",title:"Combined percentage checker",
    description:"Check whether two groups add up to the rate reported for the whole sample.",
    input:"Enter events in A, total A, events in B, total B, then the combined percentage without the % sign. Use commas or tabs and one comparison per line. Keep printed decimals.",
    example:"5,10,9,90,14\n5,10,9,90,30",
    method:"Together the groups had 14 events among 100 people. Averaging 50% and 10% gives 30%, which gives the smaller group too much weight.",
    limits:"The two groups must cover the whole sample without overlap. Use binary outcomes and raw rates. Adjusted estimates and survey weights need a different calculation.",
    related:"/cases?group=counts",next:"Explore findings about counts"
  },
  {
    slug:"duplicate-spectrum-checker", title:"Duplicate spectrum checker for XPS and Raman data",
    description:"Compare two intensity columns from one or two papers. Check for repeated values, scaling, or shifts on a shared grid.",
    input:"Paste two aligned intensity columns, one pair per line, separated by a tab or comma. Leave out headers and the energy axis.",
    example:"12,29\n13,31\n10,25\n8,21\n15,35\n11,27\n21,47\n19,43\n10,25\n13,31",
    method:"The example has a slope of 2 and a baseline of 5. The fit uses every row without smoothing. A one-row shift tests how much the result depends on alignment.",
    limits:"Check that both axes, units, and row order match first. A shared background, reference curve, or plot shift can explain a match. Check the raw files and figure caption.",
    related:"/lab?lens=spectra",next:"Compare entire CSV files"
  },
  {
    slug:"western-blot-duplication-checker", title:"Western blot duplication checker",
    description:"Look for repeated regions in blot images. Compare panels with overlays, flips, and difference views in your browser.",
    input:"Load two cropped panels or use the sample blot. Align the lanes before comparing background detail.",
    example:"",
    method:"Try the sample first, then compare the same lanes with a neighboring lane as a control. Check the background around each band, not just its shape.",
    limits:"Shared controls, repeated exposures, JPEG artifacts, and flat backgrounds can look alike. Check the figure caption and full, uncropped image before reporting.",
    related:"/lab?lens=images",next:"Inspect a full PDF"
  },
  {
    slug:"machine-learning-data-leakage-checker", title:"Machine learning data leakage checker",
    description:"Scan Python code for data leakage: scaling, oversampling, or feature selection before the train-test split, or scoring on training data.",
    input:"Paste Python code. Your browser reads the text without running it.",
    example:"X = StandardScaler().fit_transform(X)\nX_train, X_test, y_train, y_test = train_test_split(X, y)",
    method:"In the example, the scaler sees every row before the split. Fit on training rows inside each fold, transform the test rows, and score again.",
    limits:"The scan matches text patterns only. It can miss aliases, branches, group splits, and helpers. Compare old and new scores on the same test rows.",
    related:"/lab?lens=math",next:"Inspect a repository"
  },
  {
    slug:"statistical-consistency-checker", title:"Statistical consistency checker for research papers",
    description:"Recalculate reported p-values from t, F, correlation, chi-square and z statistics in pasted results text.",
    input:"Paste sentences that include the test statistic, degrees of freedom if given, and the p-value.",
    example:"The comparison gave t(20) = 2.10, p = .001.",
    method:"The example gives a much smaller p-value than a two-sided t test does. Check the tail and rounding.",
    limits:"Adjusted p-values, one-sided tests, and corrected degrees of freedom can explain a gap. Text the parser misses is not checked.",
    related:"/tools/p-value-checker",next:"Check one test manually"
  },
  {
    slug:"meta-analysis-calculator", title:"Fixed-effect meta-analysis and leave-one-out calculator",
    description:"Combine independent estimates by inverse variance and see how dropping each study changes the result.",
    input:"Enter one estimate and its standard error per line, separated by a comma. Use one scale. For ratios, enter log ratios and log-scale standard errors.",
    example:"0.20,0.12\n0.10,0.09\n-0.18,0.05",
    method:"Each row gets weight 1/SE². The pooled standard error is 1/√Σw. Each check drops one row. In the example, the third study carries the most weight.",
    limits:"Intervals use a normal approximation on the input scale. This assumes independent studies measuring one effect. A shift when you drop a study is no reason to exclude it.",
    related:"/workbench",next:"Test other assumptions"
  },
  {
    slug:"kaplan-meier-calculator", title:"Kaplan–Meier survival curve reconstruction from event counts",
    description:"Rebuild survival steps from counts at risk and events. Compare them with a published Kaplan–Meier curve.",
    input:"Enter time, number at risk just before the event, and number of events. Combine ties. Enter one row per time in increasing order.",
    example:"1,100,5\n2,93,3\n4,85,6",
    method:"At each step, multiply the prior survival value by (1 − events / at risk). The example starts at 100%, drops to 95%, and accounts for two losses before time 2.",
    limits:"Assumes no new entrants. A risk table alone rarely gives event counts. This cannot recover patient-level data or a hazard ratio from an image.",
    related:"/tools/table-2x2-checker",next:"Check a two-group table"
  },
  {
    slug:"clinical-trial-registration-checker", title:"Clinical trial registration and published outcome comparison",
    description:"Compare the main outcome, time point, patient group, and analysis in a dated trial record with the published paper.",
    input:"Enter four lines in order: outcome, time point, patient group, analysis. Separate registered and published wording with a | bar.",
    example:"Symptom score | Symptom score\n12 weeks | 6 weeks\nAll randomized | Completers\nMean change | Mean change",
    method:"The example keeps the outcome name but shifts the time point and group. Compare the record filed before enrollment with the protocol, amendments, and analysis plan.",
    limits:"This compares words, not meaning. Different wording can mean the same thing. Check dated amendments and the authors' notes before calling it a change.",
    related:"https://clinicaltrials.gov/",next:"Find the dated trial record"
  }
] as const;
