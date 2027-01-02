import { maxReplay, protocol } from "@/lib/preprint-validation";
import { createHmac } from "node:crypto";
import type { NextRequest } from "next/server";
import { subjects, kinds } from "@/lib/maths";
import { z } from "zod";
import { store } from "@/lib/store";
import { inspectPreprint, maxText, maxPDF, preprintSource } from "@/lib/preprint";

const common = {
  as:z.string().min(3).max(24),consent:z.literal(true),
  number:z.number().int().min(0).max(999999),id:z.string().regex(/^[a-f0-9]{20}$/).optional()
};
const field = (max:number) => z.string().trim().min(1).max(max);
const schema = z.discriminatedUnion("op",[
  z.object({...common,op:z.literal("preprint_publish"),body:z.object({
    maths:z.strictObject({subject:z.enum(subjects),kind:z.enum(kinds)}).optional(),
    title:field(300),authors:field(1500),abstract:field(5000),text:field(maxText).min(60),
    changes:z.string().trim().max(2000),ai:z.boolean(),
    validation:z.literal(protocol).optional(),replay:z.string().trim().max(maxReplay).optional(),
    source:z.string().max(240).refine(v=>!v || preprintSource(v)?.link===v),
    pdf:z.string().max(Math.ceil(maxPDF/3)*4).optional()
  }).strict()}),
  z.object({...common,op:z.literal("preprint_withdraw")})
]);
const fail = (error:string,status=400) => Response.json({error},{status});

export async function POST(req:NextRequest) {
  if (req.headers.get("origin") !== req.nextUrl.protocol+"//"+req.headers.get("host") ||
      req.headers.get("content-type")?.split(";")[0]!=="application/json") return fail("Use the PubBug publication form.",403);
  const token=req.cookies.get("pubbug_session")?.value;
  const key=process.env.PUBBUG_STORE_KEY;
  if (!token || !key) return fail("Sign in to publish.",401);
  if (Number(req.headers.get("content-length")||Infinity)>13000000) return fail("File too large.",413);
  const parsed=schema.safeParse(await req.json().catch(()=>null));
  if (!parsed.success) return fail("Check the manuscript fields and attachment size.");
  const data=parsed.data;
  if (!!data.id !== (data.number>0)) return fail("Invalid version");
  const ip=createHmac("sha256",key).update(req.headers.get("x-real-ip")||"local").digest("hex");
  let body;
  if (data.op==="preprint_publish") {
    const {pdf,changes,text,abstract}=data.body;
    if (data.body.validation && !data.body.ai) return fail("Request both reviewers to run validation.");
    if (data.id && !changes) return fail("Describe the changes in this version.");
    if (pdf) {
      const file=Buffer.from(pdf,"base64");
      if (file.length>maxPDF || file.toString("base64")!==pdf || file.subarray(0,5).toString()!=="%PDF-" || !file.subarray(-2048).includes("%%EOF")) return fail("Choose a complete PDF up to 8 MB.");
    }
    const {passed,flags,skipped}=inspectPreprint(abstract,text);
    body={...data.body,original:{passed,flags,skipped,engine:process.env.PUBBUG_SHA||"dev"}};
  } else if (!data.id) return fail("Missing preprint");
  try {
    const res=await store({...data,body,ip,token});
    return Response.json(await res.json(),{status:res.status});
  } catch { return fail("Could not confirm publication. Check the directory before trying again.",503); }
}
