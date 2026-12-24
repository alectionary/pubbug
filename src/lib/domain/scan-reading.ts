export function statConsequence(row: {isDecisionError:boolean; computedP:number; reportedOperator:string; reportedP:number}) {
  if (row.isDecisionError) return "The result crosses the 0.05 threshold. Check the planned cutoff and test before drawing a conclusion.";
  if (row.reportedOperator === "<" && row.reportedP <= 0.05 && row.computedP < 0.05) return "Both values are below 0.05. The reported cutoff is stricter.";
  return "No reversal at 0.05 established. Check rounding, test direction and degrees of freedom.";
}

export function scanReading(row: {detector?:string; proof?:unknown}) {
  if (row.detector === "clinical_rct_2x2") return "Check which group supplied the denominator and whether the percentages run across rows or down columns.";
  if (row.detector === "anova_eta") return "The effect size may differ. Confirm that the table reports partial eta squared and uses the same error degrees of freedom.";
  return "Compare the source values and methods before interpreting the difference.";
}
