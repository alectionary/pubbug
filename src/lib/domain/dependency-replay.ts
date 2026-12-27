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
