import { renderToString } from "katex";
import type { ReactNode } from "react";

export function MathsText({text}:{text:string}) {
  const output:ReactNode[]=[];
  let budget=64000;
  let start=0;
  for (const match of text.matchAll(/\$\$[^$]{1,2048}\$\$|\$[^$\n]{1,1024}\$/g)) {
    if (output.length>=400 || budget<=0) break;
    const part=match[0];
    const block=part.startsWith("$$");
    const width=block?2:1;
    output.push(text.slice(start,match.index));
    start=match.index+part.length;
    let html:string;
    try {
      html=renderToString(part.slice(width,-width),{displayMode:block,output:"mathml",trust:false,maxExpand:100,maxSize:10,strict:"error"});
    } catch {output.push(part);continue;}
    budget-=html.length;
    output.push(budget<0?part:<span key={match.index} style={block?{display:"block",overflowX:"auto",paddingBlock:"0.5em"}:undefined} dangerouslySetInnerHTML={{__html:html}}/>);
  }
  return <>{output}{text.slice(start)}</>;
}
