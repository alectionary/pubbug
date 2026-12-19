type Table = { columns: string[]; counts: number; rates: string[]; calculate: (a:number,b:number,c:number,d:number)=>[number,number][] };

const tables: Record<string,Table> = {
  "participant-flow-checker": {
    columns:["Started","Withdrew","Other exclusions","Analysed"], counts:4, rates:[],
    calculate:()=>[]
  },
  "diagnostic-counts-checker": {
    columns:["True positives","False positives","False negatives","True negatives"], counts:4,
    rates:["Sensitivity","Specificity","Accuracy","Positive predictive value","Negative predictive value"],
    calculate:(tp,fp,fn,tn)=>[[tp,tp+fn],[tn,tn+fp],[tp+tn,tp+fp+fn+tn],[tp,tp+fp],[tn,tn+fn]]
  },
  "f1-counts-checker": {
    columns:["True positives","False positives","False negatives"], counts:3,
    rates:["F1","Precision","Recall"],
    calculate:(tp,fp,fn)=>[[2*tp,2*tp+fp+fn],[tp,tp+fp],[tp,tp+fn]]
  },
  "overlap-checker": {
    columns:["Size of A","Size of B","Shared items"], counts:3, rates:["Dice","Jaccard"],
    calculate:(a,b,shared)=>[[2*shared,a+b],[shared,a+b-shared]]
  },
  "pooled-percentage-checker": {
    columns:["Events A","Total A","Events B","Total B"], counts:4, rates:["Combined percentage"],
    calculate:(a,n,b,m)=>[[a+b,n+m]]
  }
};

function compare(label:string,n:number,d:number,printed:string) {
  const ratio = label+" · "+n+"/"+d;
  if (!d) return ratio+" · Undefined because the denominator is zero";
  const places = printed.split(".")[1]?.length ?? 0;
  const scale = 10 ** places;
  const twice = 200*n*scale;
  const expected = Math.floor((twice+d)/(2*d));
  const value = Number(printed.replace(".",""));
  const verdict = value===expected ? "Matches" : Math.abs(twice-2*d*value)===d ? "Check tie rounding" : "Check discrepancy";
  return ratio+" = "+(expected/scale).toFixed(places)+"% rounded · Printed "+printed+"% · "+verdict;
}

export function tableCheck(slug:string,text:string) {
  if (!Object.hasOwn(tables,slug)) return null;
  const table = tables[slug];
  if (!table) return null;
  const rows = text.trim().split(/\r?\n/);
  if (rows.length>1000) throw new Error("Check up to 1,000 rows at once.");
  return rows.flatMap((line,index)=>{
    const fields = line.split(/[,\t]/).map(s=>s.trim());
    const row = "Row "+(index+1);
    const counts = fields.slice(0,table.counts);
    const rates = fields.slice(table.counts);
    if (counts.length!==table.counts || rates.length!==table.rates.length ||
      counts.some(s=>!/^\d+$/.test(s)||Number(s)>100000000) ||
      rates.some(s=>!/^\d+(?:\.\d{1,4})?$/.test(s)||Number(s)>100)) {
      throw new Error(row+" needs "+[...table.columns,...table.rates].join(", ")+". Use whole counts up to 100 million and percentages from 0 to 100 with up to four decimal places.");
    }
    const [a,b,c,d] = counts.map(Number) as [number,number,number,number];
    if (slug==="participant-flow-checker") {
      const gap = a-b-c-d;
      return [row+" · "+a+" started − "+b+" withdrew − "+c+" excluded = "+(a-b-c)+" expected · "+d+" analysed · "+(!gap ? "Matches" : gap>0 ? gap+" unaccounted for" : -gap+" more counted than started")];
    }
    if (slug==="overlap-checker" && c>Math.min(a,b)) throw new Error(row+" has more shared items than the smaller set.");
    if (slug==="pooled-percentage-checker" && (a>b || c>d)) throw new Error(row+" has more events than participants in a group.");
    return table.calculate(a,b,c,d).map(([n,den],i)=>row+" · "+compare(table.rates[i] ?? "Rate",n,den,rates[i] ?? ""));
  });
}
