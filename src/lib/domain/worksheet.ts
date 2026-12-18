import {calculate, type Proof} from "../proof";

const format = (n:number)=>n.toLocaleString("en-US",{maximumFractionDigits:4});
type Sheet = {title:string;labels:string[];unit:string;method:Proof["method"];rule?:string;comparison?:string};
const accuracy:Sheet = {title:"Accuracy",labels:["Sensitivity","Specificity","Decimal places"],unit:"%",method:"accuracyRange",rule:"Allow for rounding",comparison:"Possible range"};
const f1:Sheet = {title:"F1 score",labels:["Precision","Recall","Decimal places"],unit:"",method:"f1Bound",rule:"Allow for rounding",comparison:"Upper bound"};
const interval:Sheet = {title:"Odds ratio",labels:["Lower limit","Upper limit"],unit:"",method:"ciBound",rule:"Check where the ratio falls",comparison:"Printed 95% interval"};
const fisher:Sheet = {title:"Two-sided p-value",labels:["Group 1 events","Group 1 total","Group 2 events","Group 2 total"],unit:"",method:"fisher2x2",rule:"Fisher’s exact test"};
const negative:Sheet = {title:"Negative predictive value",labels:["Sensitivity","Specificity","Prevalence"],unit:"%",method:"npv",rule:"Apply Bayes’ rule"};
const sheets:Record<string,Sheet> = {
  "PB-001":{title:"Daily reference dose",labels:["ng per kg per day","Body weight in kg"],unit:"ng/day",method:"product"},
  "PB-002":{title:"Upper-tail p-value",labels:["F statistic","Numerator df","Denominator df"],unit:"",method:"F",rule:"F distribution"},
  "PB-004":{title:"Part-time workers",labels:["Likely","Unlikely"],unit:"workers",method:"sum"},
  "PB-005":{title:"Chronic kidney disease",labels:["With the condition","Total patients"],unit:"%",method:"percent"},
  "PB-006":{title:"Mean square",labels:["Sum of squares","Degrees of freedom"],unit:"",method:"ratio"},
  "PB-007":{title:"Placebo group",labels:["Schedule 1","Schedule 2","Schedule 3","Schedule 4"],unit:"cases",method:"sum4"},
  "PB-008":f1,
  "PB-009":f1,
  "PB-010":accuracy,
  "PB-011":{...accuracy,unit:""},
  "PB-012":interval,
  "PB-013":{...interval,title:"Hazard ratio"},
  "PB-014":{title:"Unadjusted odds ratio",labels:["High group · yes","High group · no","Low group · yes","Low group · no"],unit:"",method:"oddsRatio2x2",rule:"Divide the two odds"},
  "PB-015":{...fisher,labels:["Improved in group 1","Group 1 total","Improved in group 2","Group 2 total"]},
  "PB-016":{...fisher,labels:["Delirium in group 1","Group 1 total","Delirium in group 2","Group 2 total"]},
  "PB-017":{...negative,title:"Positive predictive value",method:"ppv"},
  "PB-018":negative,
  "PB-019":{...negative,unit:""},
  "PB-020":{...accuracy,title:"Balanced accuracy"},
  "PB-021":{...accuracy,title:"Pooled accuracy",unit:"",comparison:"Range for one table"},
};

export function worksheet(id:string, proof:Proof) {
  const sheet = sheets[id];
  if (!sheet || sheet.method!==proof.method || sheet.labels.length!==proof.inputs.length) return null;
  const result = calculate(proof);
  if (result.inconclusive) return null;
  const printed = (proof.operator==="=" ? "" : proof.operator+" ") + (Number(proof.reported)>=1000 ? format(Number(proof.reported)) : proof.reported);
  const formula = sheet.rule || proof.inputs.map(format).join(({product:" × ",ratio:" ÷ ",percent:" ÷ "} as Record<string,string>)[proof.method] || " + ") + (proof.method==="percent" ? " × 100" : "");
  const answer = result.result.replace(/%$/,"");
  const computed = answer.startsWith("≤ ") ? "≤ "+Math.ceil(Number(answer.slice(2))*10000)/10000 :
    sheet.comparison ? answer : proof.method==="F" || proof.method==="fisher2x2" ? String(Number(answer).toPrecision(4)) : format(Number(answer));
  const rows = proof.inputs.map((value,i)=>{
    const rate = (proof.method==="accuracyRange" && i<2) || proof.method==="ppv" || proof.method==="npv";
    const text = rate && proof.method==="accuracyRange" ? value.toFixed(proof.inputs[2]) : format(value);
    return {label:sheet.labels[i],text:text+(rate ? sheet.unit : "")};
  });
  return {title:sheet.title,rows,formula,printed,computed,unit:sheet.unit,comparison:sheet.comparison || "Recalculated"};
}
