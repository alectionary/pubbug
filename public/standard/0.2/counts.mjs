import { printed } from "./check.mjs"

const qualified = /(?:\b(?:more than|less than|fewer than|at least|at most|up to|no more than|no fewer than|about|approximately|roughly|nearly|almost|around|over|under|some|estimated|approx\.?|circa)|[<>≤≥~≈])\s*$/i

export function counts(text) {
  const pattern=/(?<![\w.,/⇒\-])((?:\d{1,3}(?:,\d{3})+|\d+))(?:\s+(?:out\s+)?of\s+|\s*\/\s*)((?:\d{1,3}(?:,\d{3})+|\d+))\s*\(\s*(\d+(?:\.\d+)?)\s*%\s*\)/gi
  const rows=[]
  for(const match of text.matchAll(pattern)) {
    const count=Number(match[1].replaceAll(",",""))
    const total=Number(match[2].replaceAll(",",""))
    const reported=match[3]
    if(!Number.isSafeInteger(total) || total<1 || count>total || reported.length>32) continue
    const position=match.index
    const prefix=qualified.exec(text.slice(Math.max(0,position-80),position).replace(/\s+/g," "))?.[0]
    if(prefix) {
      rows.push({position,excerpt:prefix+match[0],status:"context",calculated:null,truncated:false,count,total,reported})
      continue
    }
    const entries=[{label:"Count",value:count},{label:"Total",value:total}]
    const result=printed({operation:"percent",reported,unit:"%"},{series:{entries}})
    const factor=10n**BigInt(reported.split(".")[1]?.length ?? 0)
    const truncated=result.status==="outside" && BigInt(count)*100n*factor/BigInt(total)===BigInt(reported.replace(".",""))
    rows.push({position,count,total,reported,excerpt:match[0],calculated:result.low,status:result.status,truncated})
  }
  return rows
}
