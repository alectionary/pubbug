import { publicSource } from "@/lib/domain/audit-desk";

export async function GET(request: Request) {
  const source = publicSource(new URL(request.url).searchParams.get("url") || "");
  if (!source) return Response.json({error:"Unsupported link"},{status:400});
  try {
    const response = await fetch(source.url,{redirect:"error", signal:AbortSignal.timeout(6000),
      headers:{Accept:source.kind==="post"?"application/json":"application/vnd.github.raw+json"}});
    if (!response.ok || !response.body) throw Error();
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let raw = "";
    while (true) {
      const {done,value} = await reader.read();
      if (done) break;
      raw += decoder.decode(value,{stream:true});
      if (raw.length>100000) { await reader.cancel(); throw Error(); }
    }
    raw += decoder.decode();
    let text = raw;
    if (source.kind==="post") {
      const post = JSON.parse(raw);
      text = post.text;
      for (const link of post.entities?.urls || []) text = text.replace(link.url,link.expanded_url);
    }
    if (typeof text!=="string" || !text.trim()) throw Error();
    return Response.json({text});
  } catch {
    return Response.json({error:"Paste the public text instead."},{status:422});
  }
}
