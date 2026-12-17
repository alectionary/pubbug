export const researchTools = [
  {
    slug:"duplicate-spectrum-checker", title:"Duplicate spectrum checker for XPS and Raman data",
    description:"Compare two intensity columns from one or two papers. Test for repeated readings, scaling and offsets on a shared grid.",
    input:"Paste two aligned intensity columns, one pair per line, separated by a tab or comma. Omit headers and the energy axis.",
    example:"12,29\n13,31\n10,25\n8,21\n15,35\n11,27\n21,47\n19,43\n10,25\n13,31",
    method:"The example has a slope of 2 and a baseline of 5. The fit uses every row without smoothing. A one-row shift tests how much the result depends on alignment.",
    limits:"Check that both axes, units and order agree first. A shared background, an instrument reference or a plotting offset may explain a match. Inspect the raw exports and figure legend.",
    related:"/lab?lens=spectra",next:"Compare entire CSV files"
  },
  {
    slug:"western-blot-duplication-checker", title:"Western blot duplication checker",
    description:"Inspect repeated regions in blot images. Compare panels with overlays, flips and difference views in your browser.",
    input:"Load two cropped panels or use the sample blot. Align the lanes before comparing background detail.",
    example:"",
    method:"Use the sample to try the scanner, then compare the same lanes with a neighbouring lane as a control. Inspect the background around each band as well as its shape.",
    limits:"Shared controls, repeated exposures, JPEG compression and uniform backgrounds can produce similar patches. Check the figure legend and uncropped source before reporting.",
    related:"/lab?lens=images",next:"Inspect a full PDF"
  },
  {
    slug:"machine-learning-data-leakage-checker", title:"Machine learning data leakage checker",
    description:"Inspect Python code for preprocessing before a train-test split, oversampling, feature selection and evaluation on training data.",
    input:"Paste Python source. The browser scans the text without executing it.",
    example:"X = StandardScaler().fit_transform(X)\nX_train, X_test, y_train, y_test = train_test_split(X, y)",
    method:"In the example, the scaler learns from every row before the split. Fit on training data inside each fold, transform the held-out rows and rerun the evaluation.",
    limits:"The scan looks for code patterns. It cannot resolve every alias, branch, group split or dependency. Compare the original and revised scores on identical held-out samples.",
    related:"/lab?lens=math",next:"Inspect a repository"
  },
  {
    slug:"statistical-consistency-checker", title:"Statistical consistency checker for research papers",
    description:"Recalculate reported p-values from t, F, correlation, chi-square and z statistics in pasted results text.",
    input:"Paste published sentences including the test statistic, degrees of freedom where relevant and p-value.",
    example:"The comparison gave t(20) = 2.10, p = .001.",
    method:"The example reports a p-value much smaller than the two-sided t test gives. Check which tail was used and how the statistic was rounded.",
    limits:"Adjusted p-values, one-sided tests and corrected degrees of freedom can explain differences. Unrecognised text remains unchecked.",
    related:"/tools/p-value-checker",next:"Check one test manually"
  },
  {
    slug:"meta-analysis-calculator", title:"Fixed-effect meta-analysis and leave-one-out calculator",
    description:"Pool independent estimates using inverse-variance weights and see how omitting each study changes the result.",
    input:"Enter one estimate and its standard error per row, separated by a comma. Use a common scale. For ratios, supply log ratios and their log-scale standard errors.",
    example:"0.20,0.12\n0.10,0.09\n-0.18,0.05",
    method:"Each estimate receives weight 1/SE². The pooled standard error is 1/√Σw. Each sensitivity run removes one row. The third study in the example has the greatest weight.",
    limits:"Intervals use a normal approximation. Results stay on the input scale. This assumes independent estimates of a common effect. A change after omission does not justify excluding the study.",
    related:"/workbench",next:"Test other assumptions"
  },
  {
    slug:"kaplan-meier-calculator", title:"Kaplan–Meier survival curve reconstruction from event counts",
    description:"Rebuild survival steps from risk sets and event counts. Compare the reconstructed steps with a published Kaplan–Meier curve.",
    input:"Enter time, number at risk just before the event, and number of events. Combine ties. Enter one row per time in increasing order.",
    example:"1,100,5\n2,93,3\n4,85,6",
    method:"At each time, multiply the previous survival probability by (1 − events / at risk). The example starts at 100%, falls to 95% and accounts for two further losses before time 2.",
    limits:"Assumes no new entrants. A printed risk table alone rarely supplies event counts. This cannot recover individual patient data or a hazard ratio from a picture.",
    related:"/tools/table-2x2-checker",next:"Check a two-group table"
  },
  {
    slug:"clinical-trial-registration-checker", title:"Clinical trial registration and published outcome comparison",
    description:"Compare the primary endpoint, time point, population and analysis in a dated trial registration with the published methods.",
    input:"Enter four lines in order: endpoint, time point, population, analysis. Separate the registered and published wording with a vertical bar on each line.",
    example:"Symptom score | Symptom score\n12 weeks | 6 weeks\nAll randomized | Completers\nMean change | Mean change",
    method:"The example retains the outcome name but changes the time point and population. Compare the registration version before enrolment with the protocol, amendments and analysis plan.",
    limits:"This compares wording, not meaning. Different wording may be equivalent. Check dated amendments and the authors’ explanation before describing a change.",
    related:"https://clinicaltrials.gov/",next:"Find the dated trial record"
  }
] as const;
