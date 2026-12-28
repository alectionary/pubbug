import { preprintSource, maxPDF } from "@/lib/preprint";
import { resolvePaperInput } from "@/lib/forensics/paper-fetch";

export async function GET(req:Request) {
  const params=new URL(req.url).searchParams;
  const source=preprintSource(params.get("source")||"");
  if (!source) return Response.json({error:"Enter an arXiv or bioRxiv identifier."},{status:400});
  try {
    if (params.get("format")==="pdf") {
      const res=await fetch(source.pdf,{redirect:"error",signal:AbortSignal.timeout(15000)});
      if (!res.ok || !res.body || Number(res.headers.get("content-length"))>maxPDF) throw Error();
      const reader=res.body.getReader();
      const chunks:Uint8Array[]=[];
      let size=0;
      for (;;) {
        const {value,done}=await reader.read();
        if (done) break;
        size+=value.length;
        if (size>maxPDF) { await reader.cancel(); throw Error(); }
        chunks.push(value);
      }
      const bytes=Buffer.concat(chunks);
      if (bytes.subarray(0,5).toString()!=="%PDF-") throw Error();
      return new Response(new Uint8Array(bytes),{headers:{"Content-Type":"application/octet-stream","Content-Disposition":"attachment","Content-Security-Policy":"sandbox"}});
    }
    if (source.identifier.startsWith("10.1101/")) {
      const res=await fetch("https://api.biorxiv.org/details/biorxiv/"+source.identifier,{signal:AbortSignal.timeout(10000),redirect:"error"});
      const {collection}=await res.json() as {collection:{version:string;title:string;authors:string;abstract:string}[]};
      const version=source.link.match(/v(\d+)$/)?.[1];
      const item=version ? collection.find(x=>String(x.version)===version) : collection.at(-1);
      if (!item) throw Error();
      return Response.json({title:item.title,authors:item.authors,abstract:item.abstract});
    }
    const work=await resolvePaperInput(source.identifier);
    return Response.json({title:work.title,authors:work.authors.filter(x=>x!=="Unknown authors").join(", "),abstract:work.abstract});
  } catch { return Response.json({error:"Upload a local copy to finish importing."},{status:422}); }
}
