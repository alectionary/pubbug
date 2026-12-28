import evidence from "./reuse.json";

type Row={name:string;cells:number[]};
const {sources,who,trial,lee,review,reviewInputs}=evidence;

function odds({cells:[a=0,n=0,c=0,m=0]}:Row){
  if(!(a>0 && c>0 && n>a && m>c)) throw Error("Positive cells required");
  const ratio=a*(m-c)/(c*(n-a));
  const weight=1/(1/a+1/(n-a)+1/c+1/(m-c));
  return {ratio,weight};
}

export function pool(rows:Row[]){
  if(!rows.length) throw Error("Missing trial rows");
  const values=rows.map(odds);
  const precision=values.reduce((sum,v)=>sum+v.weight,0);
  const mean=values.reduce((sum,v)=>sum+Math.log(v.ratio)*v.weight,0)/precision;
  const halfWidth=1.959963984540054/Math.sqrt(precision);
  return {ratio:Math.exp(mean),low:Math.exp(mean-halfWidth),high:Math.exp(mean+halfWidth),precision};
}

const sum=(rows:Row[])=>[0,1,2,3].map(i=>rows.reduce((total,row)=>total+(row.cells[i]??NaN),0));
const full=pool(who);
const omissions=who.map((row,i)=>({
  name:row.name,weight:odds(row).weight/full.precision,
  without:pool(who.filter((_,k)=>k!==i)),
}));
const totals=(rows:Row[])=>({total:sum(rows),withoutRecovery:sum(rows.filter(v=>v.name!=="RECOVERY"))});
const inputTotals=trial.map((cells,i)=>({name:lee[i]?.name || "",cells}));
const tableOdds=review.map((row,i)=>{
  const rows=i===trial.length?inputTotals:inputTotals.slice(i,i+1);
  const cells=sum(rows);
  const ratio=odds({name:row.name,cells}).ratio;
  if(cells.some((n,k)=>n!==row.cells[k]) || ratio.toFixed(2)!==row.ratio.toFixed(2)) throw Error("Table 1 does not reproduce");
  return {id:"review-odds-"+i,source:"review",label:row.name,method:"Unadjusted odds ratio from Table 1 counts",cells,ratio,published:row.ratio};
});
const results=[
  {id:"who-pooled",source:"who",label:"Mortality odds ratio",method:"Fixed effect, inverse variance of log odds ratios",full,omissions,
    published:{all:[0.66,0.53,0.82],withoutRecovery:[0.77,0.56,1.07]}},
  {id:"review-totals",source:"review",label:"Table 2 totals",method:"Sum the seven matching rows",...totals(reviewInputs.map(row=>({...row,name:row.name==="RECOVERY – IMV"?"RECOVERY":row.name})))},
  ...lee.map(({name,inputs},i)=>({id:"lee-"+i,source:"lee",label:name,method:"Sum the rows in this Table 2 subgroup",...totals(inputs)})),
  ...tableOdds,
];
const inputs=trial.map((cells,i)=>({id:"recovery-"+i,source:"trial",label:lee[i]?.name,cells}));
const links=[
  {from:"recovery-0",to:"who-pooled",evidence:"Figure 2 names the trial and uses all four subgroup counts from Figure 3. Both the pooled and leave-out estimates reproduce."},
  {from:"recovery-0",to:"review-totals",evidence:"Table 2 cites RECOVERY and WHO REACT. All seven sets of counts agree with the WHO figure. Both published totals reproduce."},
  ...inputs.map(({id},i)=>({from:id,to:"lee-"+i,evidence:"The methods cite data extraction from RECOVERY. The named row matches all four counts and the subgroup total reproduces."})),
  ...inputs.flatMap(({id},i)=>[i,inputs.length].map(k=>({from:id,to:"review-odds-"+k,evidence:"Table 1 cites RECOVERY. The counts reproduce the published point estimate to two decimal places."}))),
];

export const resultTrace={
  schema:"pubbug.trace.v1",sources,inputs,results,links,who,lee,reviewInputs,
  fields:["treatment deaths","treatment participants","control deaths","control participants"],
  scope:"Reconstruction of specific published calculations. Shared data do not establish which document was used, bias, or dependence of other conclusions. Only the RECOVERY omission is compared to the published WHO sensitivity analysis.",
};
export function findTrace(pmid:number,doi:string){
  const found=Object.entries(sources).find(([,s])=>(pmid || doi) && (!pmid || s.pmid===pmid) && (!doi || s.doi.toLowerCase()===doi.toLowerCase()));
  if(!found) return null;
  const [key,paper]=found;
  const ids=new Set([...inputs,...results].filter(r=>r.source===key).map(r=>r.id));
  return {paper,links:links.filter(r=>ids.has(r.from)||ids.has(r.to)),url:"/dependencies/trace",api:"/api/dependencies/trace"};
}
