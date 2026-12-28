import { validation } from "@/lib/preprint-validation";
import { inspectPreprint } from "@/lib/preprint";
import { store } from "@/lib/store";
import { readPreprint } from "@/lib/preprint-server";

export async function GET(req:Request) {
  const params=new URL(req.url).searchParams;
  const id=params.get("id")||"";
  const paper=await readPreprint(id,params.get("v")||"");
  if (paper.withdrawn) return new Response("Withdrawn",{status:410});
  const m=paper.manuscript;
  if (params.get("format")==="validation") {
    const calculations=inspectPreprint(m.abstract,m.text);
    return Response.json({id,version:paper.version,published:paper.created,
      receipt:m.original,calculations,replay:m.replay,review:paper.review,reviewState:paper.state,
      validation:validation(paper,calculations)}, {headers:{
      "Content-Disposition":'attachment; filename="pubbug-'+id+'-v'+paper.version+'-validation.json"',
      "Cache-Control":"no-store","X-Content-Type-Options":"nosniff"
    }});
  }
  const pdf=params.get("format")==="pdf";
  let body:BodyInit=[m.title,m.authors,m.abstract,m.text].join("\n\n");
  if (pdf) {
    const res=await store({op:"preprint_file",id,number:paper.version});
    const {file}=await res.json();
    if (!res.ok || !file) return new Response("PDF unavailable",{status:404});
    body=new Uint8Array(Buffer.from(file,"base64"));
  }
  return new Response(body,{headers:{
    "Content-Type":pdf?"application/octet-stream":"text/plain; charset=utf-8",
    "Content-Disposition":'attachment; filename="pubbug-'+id+'-v'+paper.version+(pdf?'.pdf':'.txt')+'"',
    "Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Content-Security-Policy":"sandbox"
  }});
}
