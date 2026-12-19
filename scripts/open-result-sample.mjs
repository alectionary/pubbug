import { readFileSync } from "node:fs"
import { createHash } from "node:crypto"
import { check } from "../public/standard/0.1/check.mjs"

const load = name => JSON.parse(readFileSync(new URL("../data/" + name + ".json", import.meta.url), "utf8"))
const ledger = new Map(load("ledger").cases.map(c => [c.caseId, c]))
const controls = [
  ["ECON", "10.1126/science.aaf0918", "Camerer et al. (2016), economics experiments", 11, 18, "61"],
  ["SOCIAL", "10.1038/s41562-018-0399-z", "Camerer et al. (2018), social science experiments", 13, 21, "62"],
  ["LABS", "10.1177/2515245918810225", "Klein et al. (2018), Many Labs 2", 15, 28, "54"],
]
const roles = {
  product: ["Dose per kilogram", "Kilograms"], ratio: ["Sum of squares", "Degrees of freedom"],
  percent: ["Count", "Total"], sum: ["First count", "Second count"], sum4: ["Group 1", "Group 2", "Group 3", "Group 4"],
  frequency: ["Group size"], F: ["F", "Numerator df", "Denominator df"],
  ciBound: ["Lower limit", "Upper limit"], f1Bound: ["Precision", "Recall", "Decimal places"],
  accuracyRange: ["Sensitivity", "Specificity", "Decimal places"],
  oddsRatio2x2: ["Events A", "Other A", "Events B", "Other B"],
  fisher2x2: ["Events A", "Total A", "Events B", "Total B"],
  ppv: ["Sensitivity", "Specificity", "Prevalence"], npv: ["Sensitivity", "Specificity", "Prevalence"],
}
const unit = {product:"ng/day", ratio:"mean square", percent:"%", sum:"people", sum4:"people", frequency:"%", F:"p", ciBound:"ratio", oddsRatio2x2:"odds ratio", fisher2x2:"p"}
function cohort(doi) {
  const hash = createHash("sha256").update(doi.toLowerCase()).digest("hex")
  return /^[0-3]/.test(hash) && doi !== "10.1038/s41586-020-03045-2" ? "reserve" : "development"
}
function make(id, doi, title, kind, source, claim, omissions, recipe) {
  const record = {
    format:"open-result/0.1", record:"https://pubbug.org/standard/trial#" + id, revision:1,
    question:kind==="xlsx" ? "Does every selected row satisfy the stated comparison?" : "Do the cited values satisfy the stated comparison?",
    scope:title + " · " + source.locator, omissions,
    contributors:[{name:"PubBug",role:"Retrospective format trial using AI-assisted conversion"}],
    sources:[{id:"evidence",lineage:doi,access:"open", ...source}],
    claims:[{id:"comparison",kind:"calculation",sources:["evidence"],requires:[], ...claim}],
  }
  return {id, doi, title, kind, cohort:kind==="control" ? "control" : cohort(doi), record, recipe}
}
function workbook([id,t]) {
  const paper=ledger.get(id)
  if (paper.claimRevisionHash !== t.revision || paper.doi !== t.doi) throw new Error("Recheck " + id)
  const {sheet,start,pairs,scale,offset,limit}=t
  const rows=Object.values(t.values)[0].length
  if (Object.values(t.values).some(col => col.length !== rows)) throw new Error("Unequal lengths")
  const end=start+rows-1
  const source={url:t.url,sha256:t.sha256,locator:sheet+" · "+pairs.join(", ")+" · "+start+"–"+end,
    credit:paper.works[0].shortCitation+" · Comparisons selected by Bunsen, PubBug "+id+" at "+t.revision}
  return make(id,t.doi,paper.works[0].title,t.pdf?"pdf":"xlsx",source,{
    statement:"Each of the "+(rows*pairs.length)+" selected comparisons is within "+limit+" of the stated relation.",
    method:"Compare right against left × "+scale+" + ("+offset+"). Use absolute tolerance "+limit+".",
    assumptions:["Alignment, units, coefficients and limits follow the archived comparison."],
    uncertainty:"The columns and tolerances were chosen after inspection. Shared inputs or transformations may explain agreement.",
    wouldChange:"One pair of values outside the limit on the cited version would refute this comparison.",
  },"No search for other pairs or assessment of why values agree. No conclusion about the research.",
  t.pdf ? {operation:"drawing",page:6,left:[6333,5737],right:[3134,2538],points:rows,offset,limit} : {operation:"columns",sheet,start,end,pairs,scale,offset,limit})
}
const assumptions = {
  F:"Use the upper tail of the F distribution and the stated degrees of freedom.",
  frequency:"Each person contributes one unweighted response with this denominator.",
  product:"Historical comparison from before a published correction. Assume the stated mass and dose units.",
  sum:"These counts partition the same sample.", sum4:"The four groups are disjoint and cover the same outcome and time window.",
  percent:"The numerator is an unweighted count out of the printed denominator.",
  ratio:"Use the same effect and its degrees of freedom.",
  ciBound:"Assume the printed interval is meant to bracket this point estimate. Some interval methods need not do so.",
  accuracyRange:"Both rates describe the same binary confusion matrix and threshold. Separate samples or averages may differ.",
  f1Bound:"Use the standard F1 definition with the same runs, classes and weights for all three summaries.",
  oddsRatio2x2:"Use unadjusted counts with group A relative to group B. Adjustment or other coding can give a different result.",
  fisher2x2:"Compare the printed groups using a two-sided Fisher exact test.",
  ppv:"Use sensitivity, specificity and prevalence from one population under the same definition.",
  npv:"Use sensitivity, specificity and prevalence from one population under the same definition.",
}
function printed(t) {
  const {method,inputs,operator,reported}=t.proof
  const control=!!t.control
  const measure=unit[method] ?? (["PB-010","PB-017","PB-018","PB-020"].includes(t.id) ? "%" : "fraction")
  if (!roles[method] || !assumptions[method] || (method !== "F" && operator !== "=")) throw new Error("Unmapped comparison " + t.id)
  const native=method==="sum" || method==="sum4"
  const precision = {"PB-017":[1,1,1],"PB-018":[1,1,1],"PB-019":[2,2,3]}
  const extra = method==="F" ? {places:2,operator} : precision[t.id] ? {places:precision[t.id]} : {}
  return make(t.id,t.doi,t.paperTitle,control?"control":"print",{
    url:t.source, locator:t.location, credit:t.paperTitle+(control?" · abstract transcribed for this trial":" · PubBug "+t.id+" transcription"),
    series:{unit:native ? measure : "inputs in listed order",entries:inputs.map((value,i)=>({label:roles[method][i],value}))},
  },{
    statement:"Transcribed comparison · "+t.excerpt,
    method:method+" · compare with "+operator+" "+reported+" "+measure,
    assumptions:[control ? t.assumption : assumptions[method]],
    uncertainty:"Rounding, different definitions, weighting or a transcription error may affect the comparison.",
    wouldChange:"A different transcription or a different definition of the quantity requires a new calculation.",
    ...(native ? {replay:{source:"evidence",operation:"sum",expected:Number(reported),unit:measure,tolerance:0}} : {}),
  },"Manual transcription. This check cannot establish which analysis produced the reported figure.",
  native ? null : {operation:method,reported,unit:measure,...extra})
}
export function sample() {
  return [
    ...Object.entries(load("trace-excerpts")).map(workbook), ...load("cases").map(printed),
    ...controls.map(([id,doi,paperTitle,n,d,reported])=>printed({
      id,doi,paperTitle,source:"https://doi.org/"+doi,location:"Abstract",control:true,
      excerpt:n+" of "+d+" replications ("+reported+"%) met the authors’ significance and direction criterion.",
      assumption:"The denominator is the set of tests reported by these authors.",
      proof:{method:"percent",inputs:[n,d],operator:"=",reported},
    })),
  ]
}
export function baseline(row) {
  return check(row.record)[0].status
}

export function bundle(row) {
  return {format:"open-result-test/0.2",record:row.record,claim:"comparison",source:"evidence",recipe:row.recipe}
}
