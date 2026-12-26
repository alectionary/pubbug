export const researchTools = [
  {
    slug:"participant-flow-checker",title:"Participant flow checker",
    description:"Check whether every participant in a trial arm is accounted for.",
    input:"Enter one row per arm (comma or tab separated): started, withdrew, other exclusions, analysed.",
    example:"120,8,2,110\n120,8,2,107",
    method:"Both arms should leave 110 participants. Row 2 leaves 3 unaccounted for.",
    limits:"Use one time point and mutually exclusive groups. Participants who stopped treatment may remain in the analysis.",
    related:"/tools/clinical-trial-registration-checker",next:"Compare the trial registration"
  },
  {
    slug:"diagnostic-counts-checker",title:"Diagnostic test table checker",
    description:"Check whether reported sensitivity, specificity, accuracy, PPV, and NPV match raw test counts.",
    input:"One row per test (comma or tab separated): TP, FP, FN, TN, sensitivity, specificity, accuracy, PPV, NPV. Omit % signs and keep printed decimals.",
    example:"80,10,20,90,80,90,85,88.9,81.8\n80,10,20,90,90,90,85,88.9,81.8",
    method:"80 of 100 positive cases give 80% sensitivity. Row 2 reports 90% from the same counts.",
    limits:"Requires one threshold and population. Weighting, fold averaging, or prevalence adjustments change the rates.",
    related:"/cases?group=diagnostic",next:"Read findings about prediction"
  },
  {
    slug:"f1-counts-checker",title:"F1, precision and recall checker",
    description:"Recompute F1, precision, and recall from a confusion matrix.",
    input:"One row per class (comma or tab separated): TP, FP, FN, F1, precision, recall. Omit % signs and keep printed decimals.",
    example:"40,10,20,72.7,80,66.7\n40,10,20,75.0,80,66.7",
    method:"F1 = 2·TP / (2·TP + FP + FN). Here 80/110 rounds to 72.7%, below row 2’s 75.0%.",
    limits:"Applies to one class and threshold. Macro averages across folds or classes can differ from pooled counts.",
    related:"/cases?method=f1Bound",next:"See how PubBug checks averaged F1 scores"
  },
  {
    slug:"overlap-checker",title:"Dice and Jaccard overlap checker",
    description:"Check whether reported Dice and Jaccard scores agree with mask or set counts.",
    input:"One pair per line (comma or tab separated): size A, size B, overlap, Dice %, Jaccard %. Omit % signs and keep printed decimals.",
    example:"60,40,30,60,42.9\n60,40,30,60,50.0",
    method:"Dice = 2·overlap / (A + B) and Jaccard = overlap / (A + B − overlap), here 30/70 = 42.9%.",
    limits:"Requires distinct items or binary pixels on one grid. Soft masks, smoothing, and per-image averaging change the formulas.",
    related:"/tools/f1-counts-checker",next:"Check classification scores"
  },
  {
    slug:"pooled-percentage-checker",title:"Combined percentage checker",
    description:"Check whether two subgroup counts add up to the reported overall rate.",
    input:"One comparison per line (comma or tab separated): events A, total A, events B, total B, combined % (omit % sign, keep printed decimals).",
    example:"5,10,9,90,14\n5,10,9,90,30",
    method:"14 events across 100 people give 14%. Averaging 50% and 10% gives 30%, overweighting the smaller group.",
    limits:"Subgroups must partition the full sample without overlap. Applies to unweighted binary rates only.",
    related:"/cases?group=counts",next:"Explore findings about counts"
  },
  {
    slug:"duplicate-spectrum-checker", title:"Duplicate spectrum checker for XPS and Raman data",
    description:"Compare two intensity columns on a shared grid for duplicates, rescaling, or constant shifts.",
    input:"Paste two aligned intensity columns (comma or tab separated), omitting headers and the energy axis.",
    example:"12,29\n13,31\n10,25\n8,21\n15,35\n11,27\n21,47\n19,43\n10,25\n13,31",
    method:"The example fits y = 2x + 5 across every unsmoothed row, then shifts by one row to test alignment dependence.",
    limits:"Confirm matching axes, units, and row order first. Shared backgrounds, reference curves, or plot shifts can explain a match.",
    related:"/lab?lens=spectra",next:"Compare entire CSV files"
  },
  {
    slug:"western-blot-duplication-checker", title:"Western blot duplication checker",
    description:"Compare blot panels in your browser with overlays, flips, and difference views.",
    input:"Load two cropped panels or open the sample blot, then align lanes before comparing background texture.",
    example:"",
    method:"Start with the sample blot, then compare a neighboring lane as a control. Inspect background noise around each band alongside its shape.",
    limits:"Shared controls, repeated exposures, JPEG artifacts, and flat backgrounds can look alike. Check the caption and full uncropped blot first.",
    related:"/lab?lens=images",next:"Inspect a full PDF"
  },
  {
    slug:"machine-learning-data-leakage-checker", title:"Machine learning data leakage checker",
    description:"Scan Python code for preprocessing before train-test split or scoring on training data.",
    input:"Paste Python code. Your browser reads the text without executing it.",
    example:"X = StandardScaler().fit_transform(X)\nX_train, X_test, y_train, y_test = train_test_split(X, y)",
    method:"Here the scaler fits on every row before the split. Fit on training folds only, transform test rows, and re-score.",
    limits:"Matches text patterns only and can miss aliases, branches, group splits, or helper functions. Compare scores on the same test set.",
    related:"/lab?lens=math",next:"Inspect a repository"
  },
  {
    slug:"statistical-consistency-checker", title:"Statistical consistency checker for research papers",
    description:"Recalculate reported p-values from t, F, r, chi-square, and z statistics in pasted results.",
    input:"Paste sentences containing test statistics, degrees of freedom (if applicable), and p-values.",
    example:"The comparison gave t(20) = 2.10, p = .001.",
    method:"Here t(20) = 2.10 gives a much larger two-sided p-value than .001. Check tails and rounding.",
    limits:"Adjusted p-values, one-sided tests, and df corrections can explain differences. Unparsed text is skipped.",
    related:"/tools/p-value-checker",next:"Check one test manually"
  },
  {
    slug:"meta-analysis-calculator", title:"Fixed-effect meta-analysis and leave-one-out calculator",
    description:"Pool independent estimates by inverse variance and test sensitivity to dropping each study.",
    input:"One line per study: estimate, standard error. Keep one scale (use log ratios and log SEs for ratios).",
    example:"0.20,0.12\n0.10,0.09\n-0.18,0.05",
    method:"Weights are 1/SE² and pooled SE is 1/√Σw. Each pass drops one row; here study 3 carries the largest weight.",
    limits:"Uses a normal approximation assuming independent studies of one common effect. Sensitivity to dropping a study does not justify removing it.",
    related:"/workbench",next:"Test other assumptions"
  },
  {
    slug:"kaplan-meier-calculator", title:"Kaplan-Meier survival curve reconstruction from event counts",
    description:"Rebuild survival steps from counts at risk and events, and compare against a published Kaplan-Meier curve.",
    input:"One row per time point in ascending order: time, number at risk just before events, events (combine ties).",
    example:"1,100,5\n2,93,3\n4,85,6",
    method:"Each step multiplies prior survival by (1 − events / at risk). Here survival drops from 100% to 95%, with 2 censored before time 2.",
    limits:"Assumes no late entrants. Risk tables rarely state event counts directly, and this cannot recover patient-level data or hazard ratios from a plot.",
    related:"/tools/table-2x2-checker",next:"Check a two-group table"
  },
  {
    slug:"clinical-trial-registration-checker", title:"Clinical trial registration and published outcome comparison",
    description:"Compare a trial registry’s primary outcome, time point, population, and analysis against the published paper.",
    input:"Four lines in order (outcome, time point, patient group, analysis), separating registered and published text with |.",
    example:"Symptom score | Symptom score\n12 weeks | 6 weeks\nAll randomized | Completers\nMean change | Mean change",
    method:"The example keeps the outcome name while changing the time point and analysis population. Check the pre-enrollment registry against amendments and the protocol.",
    limits:"Compares wording only. Different phrases can mean the same thing; check dated amendments and author notes before calling it a switch.",
    related:"https://clinicaltrials.gov/",next:"Find the dated trial record"
  }
] as const;
