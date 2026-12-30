import { examples } from "../examples";

export function GET() {
  const content = examples.map(({title,year,doi})=>
    ["TY  - JOUR","TI  - "+title,"PY  - "+year,"DO  - "+doi,"ER  - ",""].join("\r\n")
  ).join("\r\n");
  return new Response(content,{headers:{
    "Content-Type":"application/x-research-info-systems; charset=utf-8",
    "Content-Disposition":'attachment; filename="pubbug-sample.ris"'
  }});
}
