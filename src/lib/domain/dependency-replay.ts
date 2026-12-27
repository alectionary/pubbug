export type Estimate={b:number;se:number};

function fit(rows:Estimate[]){
  function profile(t:number){
    let total=0,sum=0,loss=0;
    for(const {b,se} of rows){
      const v=se*se+t;
      total+=1/v;
      sum+=b/v;
      loss+=Math.log(v);
    }
    const value=sum/total;
    for(const {b,se} of rows) loss+=(b-value)**2/(se*se+t);
    const span=1.959963985/Math.sqrt(total);
    return {value,low:value-span,high:value+span,tau2:t,loss:loss+Math.log(total)};
  }
  let lo=0,hi=Math.max(1,...rows.map(r=>4*r.b**2));
  for(let i=0;i<100;i++){
    const a=lo+(hi-lo)/3,b=hi-(hi-lo)/3;
    if(profile(a).loss<profile(b).loss) hi=b;
    else lo=a;
  }
  const fitted=profile((lo+hi)/2),zero=profile(0);
  return fitted.loss<zero.loss?fitted:zero;
}

export function replay(rows:Estimate[],writing:boolean){
  if(!rows.length || rows.some(({b,se})=>!Number.isFinite(b) || !Number.isFinite(se) || se<=0)) return null;
  if(writing) return {kind:"mean" as const,...fit(rows)};
  const count=rows.filter(({b,se})=>Math.abs(b/se)>=1.96).length;
  return {kind:"share" as const,value:count/rows.length,count,total:rows.length};
}

export type Means={n:number;first:number;second:number;sd:number;pairedSD:number|null;correlation:number|null;imputed:number};

export function fromMeans(row:Means){
  const {n,first,second,sd,pairedSD,correlation}=row;
  const scale=pairedSD===null?sd:Math.sqrt((sd**2+pairedSD**2)/2);
  if(![n,first,second,scale].every(Number.isFinite) || n<=2 || sd<=0 || (pairedSD!==null && pairedSD<=0) || (correlation!==null && Math.abs(correlation)>1)) return null;
  const d=(first-second)/scale;
  const correction=1-3/(4*(n-2));
  const varianceTerm=pairedSD===null?1:correlation===null?null:2*(1-correlation);
  return {d,correction,b:correction*d,se:varianceTerm===null?null:correction*Math.sqrt((varianceTerm+d*d/2)/n)};
}

const blocks:Record<string,{condition:string;vowel:[number,number];control:[number,number]}>={
  "inphondb-native:94":{condition:"North Holland Dutch · Speaker",vowel:[4982.13,3998],control:[5042.96,4053.36]},
  "inphondb-native:95":{condition:"North Holland Dutch · Accent",vowel:[4744.65,3634.43],control:[4010.32,4053.72]},
  "inphondb-nonnative:74":{condition:"Australian English · Speaker",vowel:[5714.55,5007.24],control:[4989.29,4229.14]},
  "inphondb-nonnative:75":{condition:"Australian English · Accent",vowel:[6570.74,5765.4],control:[6003.14,5160.25]}
};
export function sourceMeans(doi:string,locator:string,means:Means){
  const pair=blocks[locator];
  if(doi!=="10.1371/journal.pone.0176762" || !pair) return null;
  const average=([a,b]:[number,number])=>(a+b)/2;
  if(Math.abs(average(pair.vowel)-means.first)>1e-8 || Math.abs(average(pair.control)-means.second)>1e-8) return null;
  return {...pair,url:"https://pmc-oa-opendata.s3.amazonaws.com/PMC5435166.1/pone.0176762.s002.pdf",
    sha256:"30fdcab09f2692ccb889a8bf1057f90b32e9bd6777c259be84ba4b76dfa7700f"};
}
