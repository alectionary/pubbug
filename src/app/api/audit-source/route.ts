import { publicSource } from "@/lib/domain/audit-desk";

async function read(url:string, accept:string) {
  const response = await fetch(url,{redirect:"error", signal:AbortSignal.timeout(6000),headers:{Accept:accept}});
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
  return raw + decoder.decode();
}

function previewText(html:string) {
  const body = html.match(/<p\b[^>]*>([\s\S]*?)<\/p>/i)?.[1];
  if (!body) throw Error();
  const entities:Record<string,string> = {amp:"&",lt:"<",gt:">",quot:'"',apos:"'",nbsp:" "};
  return body.replace(/<br\s*\/?>/gi,"\n").replace(/<[^>]*>/g,"")
    .replace(/&(amp|lt|gt|quot|apos|nbsp|#\d+|#x[\da-fA-F]+);/g,(raw:string,name:string)=>{
      if (!name.startsWith("#")) return entities[name] || raw;
      const n = name.startsWith("#x") ? parseInt(name.slice(2),16) : Number(name.slice(1));
      return n>0 && n<=0x10ffff ? String.fromCodePoint(n) : raw;
    }).trim();
}

function checked(text:unknown) {
  if (typeof text!=="string" || !text.trim() || text.length>100000) throw Error();
  return text;
}

export async function GET(request: Request) {
  const source = publicSource(new URL(request.url).searchParams.get("url") || "");
  if (!source) return Response.json({error:"Unsupported link"},{status:400});
  try {
    if (source.kind==="repository") return Response.json({text:checked(await read(source.url,"application/vnd.github.raw+json"))});
    try {
      const post = JSON.parse(await read(source.url,"application/json"));
      let text = checked(post.text);
      for (const link of post.entities?.urls || []) {
        if (typeof link.url==="string" && typeof link.expanded_url==="string") text = text.replace(link.url,()=>link.expanded_url);
      }
      return Response.json({text:checked(text)});
    } catch {
      const embed = JSON.parse(await read(source.embed,"application/json"));
      return Response.json({text:checked(previewText(embed.html)),preview:true});
    }
  } catch {
    return Response.json({error:"Paste the public text instead."},{status:422});
  }
}
