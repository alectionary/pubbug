import {randomInt} from "node:crypto";
import pairs from "../data/figure7a.json" with {type:"json"};

export function rowTask(sql,limit,fail,count,{op,mode,index,answer,source,ip}) {
  if(!["compare","workbook"].includes(mode)) fail("Choose a task.");
  if(op==="answerRow"){
    if(typeof ip!=="string" || !Number.isInteger(index) || index<0 || index>=pairs.length) fail("Choose a row.");
    limit("row:"+ip,60);
    const [v,w,x]=pairs[index];
    const expected=mode==="workbook"?v:Number(v===w)+2*Number(w===x);
    if(answer!==expected) return {correct:false};
    const added=sql("INSERT OR IGNORE INTO row_checks VALUES(?,?,date('now'))").run(mode,index).changes;
    if(added) count(source,mode==="compare"?"compared":"transcribed");
    return {correct:true,added:!!added,values:pairs[index],...coverage(sql)};
  }
  const done=new Set(sql("SELECT idx FROM row_checks WHERE mode=?").all(mode).map(r=>r.idx));
  const open=pairs.map((_,i)=>i).filter(i=>!done.has(i));
  const chosen=open.length?open[randomInt(open.length)]:null;
  return {index:chosen,values:chosen===null || mode==="workbook"?null:pairs[chosen],...coverage(sql)};
}
function coverage(sql){
  return {total:pairs.length,compare:sql("SELECT count(*) n FROM row_checks WHERE mode='compare'").get().n,
    workbook:sql("SELECT count(*) n FROM row_checks WHERE mode='workbook'").get().n};
}
