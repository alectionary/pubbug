import test from "node:test";
import assert from "node:assert/strict";
import { require } from "./load-engine.mjs";
const studio = require("../src/lib/studio.ts");
const studioScan = require("../src/lib/studio-scan.ts");
const summarize = (session) => studio.summarizeVerification(session, studioScan.scanStudioSource(session));
const exportWorkflow = (session, format) => studio.exportWorkflowReport(session, format, studioScan.scanStudioSource(session));
const excerpt = "3 of 8 (75.0%)";
const draft = { agent:"manual-calculator", doi:"", location:"Table 1", excerpt, assumption:"One response per person", proof:{method:"percent",inputs:[3,8],reported:"75.0",operator:"="} };
const paper = { id:"example", title:"Example", doi:"", text:excerpt, coverage:"Excerpt", existing:[], reviews:[], notes:"PRIVATE NOTES", dossierSummary:"PRIVATE ATTACHMENT" };
function decided(d, decision, source = paper) {
  return {...source, pinnedDrafts:[d], decisions:{[studio.findingKey(d)]:decision}};
}

for (const format of ["author-query", "pubpeer", "peer-review"]) {
  test(format + " includes only retained, source-supported calculations", () => {
    for (const session of [
      paper, decided(draft,"pending"), decided(draft,"explained"),
      decided({...draft,excerpt:"Unrelated text from another paper"},"retain"),
      decided({...draft,proof:{...draft.proof,inputs:[5,8]}},"retain"),
      {...paper,text:"No numbers here",isRetracted:true}
    ]) {
      const report = exportWorkflow(session,format);
      assert.doesNotMatch(report, /Dear Authors|75\.0|Unrelated|PRIVATE|noticed a discrepancy|Retracted paper|author clarification/i, format);
    }
    const good = exportWorkflow(decided(draft,"retain"),format);
    assert.match(good, /37\.5%/);
    assert.match(good, /75\.0%/);
    assert.doesNotMatch(good,/PRIVATE|Assumptions checked/);
  });
}

test("a real quote alone cannot support invented calculations or blind agreement", () => {
  for (const [text,proof] of [
    ["13 of 8 (75.0%)", draft.proof],
    [excerpt,{...draft.proof,inputs:[5,8]}],
    [excerpt,{...draft.proof,inputs:[8,3]}],
    [excerpt,{...draft.proof,reported:"75.00"}],
    ["Group A had 3 of 8 (37.5%) and B had 6 of 8 (75.0%)",draft.proof],
    ["p < 0.050, z = 0.25",{method:"z",inputs:[0.25],reported:"0.050",operator:"="}],
    ["A change of −3 × 8 = 75.0",{method:"product",inputs:[3,8],reported:"75.0",operator:"="}],
    ["t(28) = 2.45, p = .021",{method:"t",inputs:[2.45,28],reported:"0.019",operator:"="}],
    ["Group 3 reported 3/8 (75%)",{...draft.proof,inputs:[3,3],reported:"75"}],
  ]) {
    const d = {...draft,excerpt:text,proof};
    const source = {...paper,text};
    const session = decided(d,"retain",source);
    const review = studio.parseReview(JSON.stringify({summary:"Proposal",evidence:text,limitations:"",draft:d}),"codex","Blind review","",source);
    assert.equal(studio.getReviewDrafts(review).length,0,text);
    assert.equal(review.verdict,"needs_review",text);
    const [entry] = studio.findings({...session,reviews:["codex","claude"].map(provider=>({provider,mode:"Blind review",draft:d}))});
    assert.equal(entry.decision,"pending",text);
    assert.equal(entry.paired,false,text);
    assert.doesNotMatch(studio.exportDossierMarkdown(session,true),/Table 1/);
  }
});

test("inconclusive and missing coverage never count as successful checks", () => {
  const unknown = {...paper,text:"This excerpt contains no statistical results."};
  assert.doesNotMatch(exportWorkflow(unknown,"presubmit"),/all automatically parsed|no unresolved/i);
  const inconclusive = summarize({...paper,text:"We observed 25% of 150 participants."});
  assert.equal(inconclusive.consistent,0);
  assert.equal(inconclusive.inconclusive,1);
  const summary = summarize({...paper,text:"Of 8 patients, 37.5% returned. 3 of 8 (75.0%)",isRetracted:true});
  assert.equal(summary.totalChecked,2);
  assert.equal(summary.consistent,1);
  assert.equal(summary.flagged,1);
  assert.equal(summary.notices,1);
});

test("Studio retains printed precision and units through replay", () => {
  const hits = studioScan.runAllForensics({...paper,text:excerpt+" and t(28) = 2.45, p = .0100."});
  assert.equal(hits[0].reported,"75.0%");
  assert.equal(hits[0].computed,"37.5%");
  assert.equal(hits[1].draft.proof.reported,".0100");
  assert.equal(studio.findings(decided(hits[1].draft,"retain",{...paper,text:hits[1].excerpt}))[0].decision,"retain");
});

test("test-statistic checks respect precision, validity and conditional interpretations", () => {
  const {runStatCheckSummary} = require("../src/lib/forensics/statcheck.ts");
  const source = "t(28) = 2.45, p = .02. t(28) = 2.45, p = .0200.";
  const result = runStatCheckSummary(source);
  assert.equal(result.checked,2);
  assert.equal(result.findings.length,1);
  assert.equal(runStatCheckSummary("t(0) = 2.45, p = .0200. F(1,0) = 8.37, p < .001").consistent,0);
  for (const text of [
    "Weighted results were 3 of 8 (75.0%).", "Approximately 3 of 8 (75.0%).",
    "2 of 3 (66.6%)", "A one-sided test gave z = 1.96, p = .025.",
    "The adjusted value was t(28) = 2.45, p = .10."
  ]) {
    const receipt = summarize({...paper,text});
    assert.equal(receipt.consistent,0,text);
    assert.equal(receipt.flagged,0,text);
    assert.equal(receipt.inconclusive,1,text);
  }
  for (const text of ["1,500 of 2,000 (75.0%)", "1 of 3 (33.3%)", "t(28) = 2.45, p = .021"]) {
    assert.equal(summarize({...paper,text}).consistent,1,text);
  }
  assert.equal(summarize({...paper,text:"1,500 of 2,000 (25.0%)"}).flagged,1);
});

test("tabular percentages require clear headers, stable columns and a single source row", () => {
  for (const [heading,rowA,rowB] of [
    ["Arm\tCount\tTotal\tPercentage", "A\t3\t8\t75.0", "B\t6\t8\t75.0"],
    ["| Arm | Total | Events | % |", "| A | 8 | 3 | 75.0% |", "| B | 8 | 6 | 75.0% |"],
    ["Group,Percent,Numerator,Denominator", "A,75.0%,3,8", "B,75.0%,6,8"],
  ]) {
    const text = [heading, ...(heading.startsWith("|") ? ["|:---|---:|---:|---:|"] : []), rowA,rowB].join("\n");
    const scan = studioScan.scanStudioSource({...paper,text});
    assert.deepEqual(scan.calculations.map(row => row.outcome),["flagged","consistent"],text);
    const [row] = scan.hits;
    assert.equal(row.excerpt,rowA);
    assert.deepEqual(row.draft.proof,draft.proof);
    assert.equal(studio.draftEvidence(text,row.draft).problem,"");
    assert.ok(studio.draftEvidence(text,{...row.draft,excerpt:rowB}).problem);
    assert.ok(studio.draftEvidence(text,{...row.draft,proof:{...draft.proof,inputs:[2,8]}}).problem);
    assert.match(exportWorkflow(decided(row.draft,"retain",{...paper,text}),"author-query"),/37\.5%/);
  }
  for (const text of [
    "Group\tP\tTotal\tAge\nA\t3\t8\t75.0%",
    "A\t3\t8\t75.0%",
    "Group,Count,Total,Percent\nA,3,8,75.0%,12",
    "Count,Total,Percent\n3,8,0.75",
    "Group,Count,Total,Percent\nA,3,0,75%",
    "Group,Count,Total,Percent\nA,3.0,8,75%",
    "Group,Count,Total,Weighted percent\nA,3,8,75%",
    "Count,Total,Percent,Count\n3,8,75%,6",
    "Count,Total,Percent\n2,3,66.6",
  ]) assert.equal(summarize({...paper,text}).flagged,0,text);
});

test("source matching keeps numeric boundaries, signs, roles and review provenance", () => {
  for (const [source,quote] of [["1,503 of 800","503 of 800"],["− 3 of 8","3 of 8"],["p <= 0.05","0.05"],["2.1e-3 units","2.1"]]) {
    assert.equal(studio.findQuoteSpan(source,quote),null);
  }
  const blind = studio.prompt(paper,"Blind review","PRIVATE QUESTION",[],{selection:"PRIVATE SELECTION",playbook:"challenge"});
  assert.doesNotMatch(blind,/PRIVATE|attachedEvidenceSummary/);
  const review = studio.parseReview(JSON.stringify({summary:"Check",evidence:excerpt,limitations:"",draft}),"codex","Blind review","PRIVATE QUESTION",paper,{selection:"PRIVATE SELECTION"});
  assert.doesNotMatch(JSON.stringify(review),/PRIVATE/);
  for (const text of ["3 of 8 (75.0%)", "3 / 8 (75.0%)", "3 out of 8 (75.0%)"]) {
    assert.equal(studio.draftEvidence(text,{...draft,excerpt:text}).problem,"");
    assert.ok(studio.draftEvidence("Weighted " + text,{...draft,excerpt:text}).problem);
  }
  for (const text of [
    "Group A: 3 of 8, 37.5%. Group B: 6 of 8, 75.0%.",
    "At most 3 people of 8 responded (75.0%)",
    "3/8 (75.0%) of the sample were age-standardized",
    "Table 3. Age 8. Compliance was 75.0%.",
  ]) assert.ok(studio.draftEvidence(text,{...draft,excerpt:text}).problem,text);
});

test("statistical boundaries do not use partial sample sizes or percent-valued p expressions",()=>{
  const {runStatCheckSummary} = require("../src/lib/forensics/statcheck.ts");
  const {runGrimSummary} = require("../src/lib/forensics/grim.ts");
  for (const token of [".10%", ".10 %", "1.0e-1 %", ".10 ％"]) {
    assert.equal(runStatCheckSummary("z = 2.45, p = " + token).checked,0,token);
  }
  for (const n of ["3 500","3 500","3 500","3.500","3–5","3/10"]) {
    assert.equal(runGrimSummary("N = " + n + " (Mean = 2.23)").checked,0,n);
  }
  const adjacent = runGrimSummary("Mean = 1.50 (N = 2) and Mean = 1.33 (N = 3)");
  assert.equal(adjacent.checked,2);
  assert.equal(adjacent.findings.length,0);
  assert.equal(runGrimSummary("Mean = 2.23 (N = 3,500)").checked,0);
  assert.equal(runGrimSummary("N = 3,500 (Mean = 2.23)").checked,0);
  assert.equal(runGrimSummary("Mean = 2.23 (N = 3)").checked,1);
});

test("the Figure 1G worksheet compares the actual loaded rows, including a changed cell", () => {
  const {figureDoi,workbookText} = require("../src/lib/studio-workbook.ts");
  const rows = require("../data/figure1g.json");
  const text = workbookText(rows);
  const source = {...paper, text, doi:figureDoi};
  const scan = studioScan.scanStudioSource(source);
  assert.equal(scan.workbook.rows.length,501);
  assert.equal(scan.workbook.intensityCount,501);
  assert.equal(scan.workbook.energyCount,501);
  assert.ok(Math.abs(scan.workbook.energyGap + .05) < .000001);
  assert.ok(Math.abs(scan.workbook.intensityGap - 255000) < .000001);
  const changed = structuredClone(rows);
  changed[399][1] += 1;
  const revised = studioScan.scanStudioSource({...source, text:workbookText(changed)});
  assert.equal(revised.workbook.intensityCount,500);
  assert.equal(revised.workbook.energyCount,501);
  assert.match(exportWorkflow(source,"presubmit"),/501 of 501/);
  assert.doesNotMatch(exportWorkflow(source,"presubmit"),/No supported calculations/);
  assert.equal(studioScan.scanStudioSource({...source, text:text.slice(0,text.lastIndexOf("\n"))}).workbook,undefined);
});

test("a reference or competing DOI cannot silently identify a pasted paper", () => {
  for (const text of [
    "10.1234/own Table 1: " + excerpt,
    "[Page 1]\nResults of a study\nDOI: 10.1234/own.\nAbstract",
    "Article\nhttps://doi.org/10.1234/own\nReferences\nDOI: 10.3133/ref",
  ]) assert.equal(studio.sourcePaperDoi(text),"10.1234/own");
  for (const text of [
    "Research article\nResults\nSee 10.3133/ref for methods.",
    "New draft\nReferences\nDOI: 10.3133/ref",
    "DOI: 10.1234/original\nDOI: 10.1234/update",
    "Elsewhere, doi:10.1234/ref",
  ]) assert.equal(studio.sourcePaperDoi(text),"");
  assert.equal(studio.sourcePaperDoi("doi:10.1000/a(b)"),"10.1000/a(b)");
});

const file = (name, body) => new File([body],name);

test("attachment summaries stay private and code batches do not overwrite earlier evidence", async () => {
  const {ingestDossierFiles,buildDossierSummary} = require("../src/lib/dossier.ts");
  const a = await ingestDossierFiles([file("one.py","x = 0"),file("two.py","x = 1")]);
  assert.equal(a.assets.codeReport.filesScanned,2);
  const b = await ingestDossierFiles([file("other.py","x = 2"),file("other.txt","local text")], a.assets);
  assert.equal(b.assets.codeReport,a.assets.codeReport);
  assert.equal(b.textContent,undefined);
  assert.equal(b.errors.length,2);
  assert.deepEqual(b.notes,[]);
  assert.equal(buildDossierSummary(b.assets), buildDossierSummary(a.assets));
  assert.match(studio.exportDossierMarkdown(paper),/PRIVATE ATTACHMENT/);
  assert.doesNotMatch(studio.exportDossierMarkdown(decided(draft,"retain"),true),/PRIVATE/);
  assert.ok(buildDossierSummary({...b.assets,codeReport:{...b.assets.codeReport,source:"S".repeat(16500)}}).length <= 15000);
});

test("prose qualifications and conflicting column labels stop a table or scale verdict", () => {
  for (const text of [
    "Group,Count,Total,Percent\nA,6,8,75%\nGroup,Total,Count,Weighted percentage\nB,3,8,75%",
    "Weighted results\nGroup,Count,Total,Percent\nA,3,8,75%",
    "Body mass index: Mean = 2.23 (N = 3)",
    "Continuous scale; Mean = 2.23 (N = 3)",
    "The average of 8 items, Mean = 2.23 (N = 3)",
  ]) {
    const scan = studioScan.scanStudioSource({...paper,text});
    assert.equal(scan.calculations.filter(c=>c.outcome==="flagged").length,0,text);
    assert.ok(studio.draftEvidence(text,{excerpt:text.includes("Group") ? text.split("\n").at(-1) : "Mean = 2.23 (N = 3)", proof:text.includes("Group") ? draft.proof : {method:"grim",inputs:[3],operator:"=",reported:"2.23"}}).problem,text);
  }
  assert.equal(studioScan.scanStudioSource({...paper,text:"Integer scores: Mean = 2.23 (N = 3)"}).calculations[0].outcome,"flagged");
});

test("recalculated values respect normal tails, exact special cases and scientific precision", () => {
  const {pFromT,pFromF,pFromZ,pFromChi2,pFromR} = require("../src/lib/forensics/statcheck.ts");
  assert.equal(pFromZ(0),1);
  assert.equal(pFromZ(-1.96),pFromZ(1.96));
  assert.ok(Number.isNaN(pFromZ(NaN)));
  for (const [actual,expected] of [
    [pFromT(2.45,28),.020796517179341698],
    [pFromF(2.45,2,28),(1+2*2.45/28)**(-14)],
    [pFromZ(1.96),.04999579029644087],
    [pFromR(-.75,2),.25],
    [pFromChi2(2.45,2),Math.exp(-2.45/2)],
  ]) assert.equal(actual.toFixed(9),expected.toFixed(9));
  for (const value of ["3.20e-5","3.20 × 10⁻⁵","3.20 × 10−5"]) {
    const text = "t(28) = 1.20, p = " + value;
    const [row] = studioScan.scanStudioSource({...paper,text}).calculations;
    assert.equal(row.draft.proof.reported,"0.0000320");
    assert.equal(studio.draftEvidence(text,row.draft).problem,"");
  }
  assert.equal(summarize({...paper,text:"z = 4.00, p = 6.3 × 10−5"}).consistent,1);
  assert.equal(summarize({...paper,text:"chi2(2) = 20.00, p = 4.5 × 10⁻¹²"}).inconclusive,1);
});

test("a named group needs a second, locatable source passage for its denominator", () => {
  const size = "GA (N=52)";
  const result = "GA versus CS (99.7% vs. 50%)";
  const text = size + "\tCS (n = 66)\n" + result;
  const [reading] = studioScan.scanStudioSource({...paper,text}).calculations;
  assert.equal(reading.outcome,"flagged");
  assert.equal(reading.computed,"98.1% or 100.0%");
  assert.equal(reading.draft.excerpt,result);
  const proof = studio.draftEvidence(text,reading.draft);
  assert.equal(proof.problem,"");
  assert.equal(proof.groupQuote,size);
  const exported = exportWorkflow(decided(reading.draft,"retain",{...paper,text}),"peer-review");
  assert.ok(exported.includes(size));
  assert.ok(exported.includes(result));
  for (const other of [result,text.replace("52","66"),text.replace("GA (","GB ("),text + "\nGA (N=87)"]) {
    assert.ok(studio.draftEvidence(other,reading.draft).problem,other);
  }
  assert.ok(studio.draftEvidence(text,{...reading.draft,proof:{...reading.draft.proof,inputs:[66]}}).problem);
});

test("repeated table rows keep their own line and column definitions after retention", () => {
  const row = "A,3,8,75.0";
  const text = ["Arm,Age,Total,Percent",row,"","Arm,Count,Total,Percent",row].join("\n");
  const source = {...paper,text};
  const hit = studioScan.scanStudioSource(source).hits[0];
  assert.equal(hit.draft.location,"Table row · line 5");
  const start = text.lastIndexOf(row);
  const [entry] = studio.findings(decided(hit.draft,"retain",source));
  assert.equal(entry.decision,"retain");
  assert.equal(entry.span.start,start);
  assert.ok(studio.exportDossierMarkdown(decided(hit.draft,"retain",source)).includes("offsets "+start+" to "+text.length));
  assert.ok(studio.draftEvidence(text,{...hit.draft,location:"Table row · line 2"}).problem);
  assert.ok(studio.draftEvidence(text,{...hit.draft,location:"Table row · line 6"}).problem);
});

test("the injury prediction table checks the central values on each class row", () => {
  const text = "precision\trecall\tF1\tAUC\t\nDT\tNI\t0.96±0.05\t0.87±0.09\t0.91±0.04\t0.76±0.12\t\n\tI\t0.50±0.11\t0.80±0.07\t0.64±0.10\t\t\nRF\tNI\t0.94±0.06\t0.90±0.08\t0.93±0.07\t0.78±0.15\t\n\tI\t0.41±0.08\t0.87±0.05\t0.65±0.08\t\t";
  const source = {...paper,text};
  const scan = studioScan.scanStudioSource(source);
  assert.equal(scan.calculations.length,4);
  const last = scan.calculations.at(-1);
  assert.equal(last.table.rows[last.table.active].line,5);
  assert.equal(last.table.rows[last.table.active-1].cells[0],"RF");
  assert.equal(last.outcome,"flagged");
  assert.deepEqual(last.draft.proof,{method:"f1Bound",inputs:[.41,.87,2],reported:"0.65",operator:"="});
  assert.match(last.computed,/^≤ 0\.563/);
  assert.match(last.detail,/weights/);
  assert.equal(studio.draftEvidence(text,last.draft).problem,"");
  assert.equal(text.slice(last.position,last.position+last.excerpt.length),last.excerpt);
  assert.equal(scan.calculations[0].outcome,"consistent");
  assert.match(exportWorkflow(decided(last.draft,"retain",source),"peer-review"),/0\.65/);
  for (const changed of [
    text.replace("recall\tF1","F1\trecall"),
    text.replace("precision","median precision"),
    text.replace("precision","specificity"),
    text.replace("0.41±0.08","0.41±0.09"),
  ]) assert.ok(studio.draftEvidence(changed,last.draft).problem,changed);
  for (const inputs of [[.08,.87,2],[.41,.05,2],[.41,.87,3]]) {
    assert.ok(studio.draftEvidence(text,{...last.draft,proof:{...last.draft.proof,inputs}}).problem);
  }
});

test("F1 table checks abstain on ambiguous groups, scale, spread, precision and weighting", () => {
  const header = "Model,Class,F1 score,Precision,Recall";
  const clean = header+"\nRF,I,0.65,0.41,0.87\nRF,NI,0.56,0.41,0.87";
  assert.deepEqual(studioScan.scanStudioSource({...paper,text:clean}).calculations.map(row=>row.outcome),["flagged","consistent"]);
  for (const text of [
    "Precision\tRecall\tF1\n0.01\t0.41\t0.87\t0.65",
    "Class\tPrecision\tRecall\tF1\nI\t0.41\t0.87\t0.65\t0.05",
    header+"\nRF,I,0.65,0.4,0.87",
    header+"\nRF,I,0.65,41%,0.87",
    header+"\nRF,I,0.65,0.41±0.08,0.87",
    "Median scores\n"+clean,
    "Standard deviations\n"+clean,
    "Different averaging weights by metric\n"+clean,
    "Precision,Recall,F1,F1\n0.41,0.87,0.65,0.56",
    "Precision,Recall,Macro F1\n0.41,0.87,0.65",
    "Precision,Recall,F1\n0.41,0.87,1.20",
  ]) assert.equal(summarize({...paper,text}).flagged,0,text);
});
