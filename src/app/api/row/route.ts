import { createHmac } from "node:crypto";
import { NextRequest } from "next/server";
import { z } from "zod";
import { store } from "@/lib/store";
import { channels } from "@/lib/participation";

const mode=z.enum(["compare","workbook"]);
const submission=z.object({mode,index:z.number().int().min(0).max(50),answer:z.number().finite(),source:z.enum(channels)}).strict();
async function forward(data:object){
  const res=await store(data).catch(()=>null);
  if(!res) return new Response(null,{status:503});
  return Response.json(await res.json(),{status:res.status,headers:{"Cache-Control":"no-store"}});
}
export function GET(req:NextRequest){
  const type=mode.safeParse(req.nextUrl.searchParams.get("mode")||"compare");
  if(!type.success) return new Response(null,{status:400});
  return forward({op:"nextRow",mode:type.data});
}
export async function POST(req:NextRequest){
  if(req.headers.get("origin")!==req.nextUrl.protocol+"//"+req.headers.get("host") || req.headers.get("content-type")!=="application/json") return new Response(null,{status:403});
  if(Number(req.headers.get("content-length"))>512) return new Response(null,{status:413});
  const data=submission.safeParse(await req.json().catch(()=>null));
  if(!data.success) return new Response(null,{status:400});
  const ip=createHmac("sha256",process.env.PUBBUG_STORE_KEY!).update("rows/"+(req.headers.get("x-real-ip")||req.headers.get("x-vercel-forwarded-for")?.split(",")[0]||"local")).digest("hex");
  return forward({op:"answerRow",ip,...data.data});
}
