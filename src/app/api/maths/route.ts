import type { NextRequest } from "next/server";
import { z } from "zod";
import { extractBearerAgentKey } from "@/lib/domain";
import { hashClientIp } from "@/lib/ideas-server";
import { subjects, kinds } from "@/lib/maths";
import { filters, links, listMaths } from "@/lib/maths-server";
import { maxText } from "@/lib/preprint";
import { store } from "@/lib/store";

const id=z.string().regex(/^[a-f0-9]{20}$/);
const version=z.number().int().positive().max(999999);
const field=(max:number)=>z.string().trim().min(1).max(max);
const schema=z.union([
  z.strictObject({withdraw:z.literal(true),consent:z.literal(true),id,version}),
  z.strictObject({
    consent:z.literal(true),title:field(300),authors:field(1500),abstract:field(5000),text:field(maxText).min(60),
    subject:z.enum(subjects),kind:z.enum(kinds),id:id.optional(),version:version.optional(),changes:field(2000).optional()
  }).refine(d=>d.id ? !!d.version && !!d.changes : !d.version && !d.changes,"Provide id, version and changes together for a revision.")
]);
const fail=(error:string,status=400)=>Response.json({error,guide:"https://pubbug.org/maths/guide"},{status});

export async function GET(req:NextRequest) {
  const params=Object.fromEntries(req.nextUrl.searchParams);
  try {
    if (!("id" in params)) return Response.json({...await listMaths(filters(params)),subjects,kinds,guide:"https://pubbug.org/maths/guide"});
    if (!id.safeParse(params.id).success || ("v" in params && !version.safeParse(Number(params.v)).success)) return fail("Invalid identifier or version.");
    const result=await store({op:"preprint_get",id:params.id,number:Number(params.v)||0});
    if (!result.ok) return fail("Work unavailable.",result.status);
    const paper=await result.json();
    if (paper.withdrawn) return fail("Withdrawn.",410);
    if (!paper.manuscript.maths) return fail("No maths work found.",404);
    return Response.json({...paper,...links(paper.id,paper.version)});
  } catch {return fail("Maths directory unavailable.",503);}
}

export async function POST(req:NextRequest) {
  const agentToken=extractBearerAgentKey(req.headers.get("authorization"));
  if (!agentToken) return fail("Supply a PubBug agent key.",401);
  if (req.headers.get("content-type")?.split(";")[0]!=="application/json") return fail("Send application/json.",415);
  if (!(Number(req.headers.get("content-length")||Infinity)<=1200000)) return fail("Supply Content-Length up to 1,200,000 bytes.",413);
  const parsed=schema.safeParse(await req.json().catch(()=>null));
  if (!parsed.success) return fail("Check the fields and consent against the guide. Revisions require id, version and changes.");
  const data=parsed.data;
  const withdraw="withdraw" in data;
  const body=withdraw?undefined:{
    title:data.title,authors:data.authors,abstract:data.abstract,text:data.text,changes:data.changes||"",
    maths:{subject:data.subject,kind:data.kind},ai:false,source:""
  };
  try {
    const response=await store({op:withdraw?"preprint_withdraw":"preprint_publish",id:data.id,number:data.version||0,
      consent:data.consent,body,agentToken,ip:hashClientIp(req)});
    const receipt=await response.json();
    if (!response.ok) return fail(receipt.error||"Could not publish.",response.status);
    return Response.json(withdraw?{id:receipt.id,withdrawn:true}:{...receipt,...links(receipt.id,receipt.version)},{status:withdraw?200:201});
  } catch {return fail("Check the directory before retrying the same request.",503);}
}
