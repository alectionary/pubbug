import {compareRows,type Trace} from "../traces";

export function traceScene(trace:Trace) {
  const pair = trace.pairs[0];
  if (!pair) return null;
  const [x,y] = pair.split("/");
  if (!x || !y) return null;
  const aligned = compareRows(trace,pair,0);
  const shifted = compareRows(trace,pair,1);
  const score = (rows:typeof aligned)=>rows.filter(r=>r.matches).length.toLocaleString("en-US")+" of "+rows.length.toLocaleString("en-US");
  const source = aligned.map(r=>Number(r.source)*Number(trace.scale)+Number(trace.offset));
  const target = aligned.map(r=>Number(r.raw));
  const min = Math.min(...source,...target);
  const range = Math.max(...source,...target)-min || 1;
  const points = (values:number[])=>values.map((n,i)=>[
    (4+592*i/(values.length-1)).toFixed(2),(120-114*(n-min)/range).toFixed(2),
  ].join(",")).join(" ");
  const scale = Number(trace.scale)===1 ? x : trace.scale+" × "+x;
  const label = Number(trace.offset)===0 ? scale : scale+(Number(trace.offset)<0 ? " − " : " + ")+Math.abs(Number(trace.offset));
  return {label,y,pdf:Boolean(trace.pdf),limit:trace.limit,source:points(source),target:points(target),same:score(aligned),shift:score(shifted)};
}
