import type { NextRequest } from "next/server";
import { z } from "zod";
import { channels, stages } from "@/lib/participation";
import { store } from "@/lib/store";
const event = z.object({ source: z.enum(channels), stage: z.enum(stages) }).strict();
export async function POST(req: NextRequest) {
  if (req.headers.get("origin") !== req.nextUrl.protocol + "//" + req.headers.get("host") ||
      req.headers.get("content-type") !== "application/json") return new Response(null, {status: 403});
  if (Number(req.headers.get("content-length")) > 160) return new Response(null, {status:413});
  const data = event.safeParse(await req.json().catch(() => null));
  if (!data.success) return new Response(null, {status: 400});
  const res = await store({ op: "count", ...data.data }).catch(() => null);
  return new Response(null, { status: res?.ok ? 204 : 503 });
}
