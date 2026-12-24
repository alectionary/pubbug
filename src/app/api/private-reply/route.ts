import { createHmac } from "node:crypto";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { findUnifiedCase } from "@/lib/ledger";
import { community, store } from "@/lib/store";

const submission = z.strictObject({
  caseId: z.string().min(1).max(128),
  revision: z.string().min(1).max(128),
  message: z.string().trim().min(1).max(8000),
  email: z.union([z.literal(""), z.string().trim().email().max(254)]).optional(),
});

function reply(data: Record<string, string>, status: number) {
  return Response.json(data, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

export async function POST(req: NextRequest) {
  if (
    req.headers.get("origin") !== req.nextUrl.protocol + "//" + req.headers.get("host") ||
    req.headers.get("content-type")?.split(";")[0] !== "application/json"
  )
    return reply({ error: "Use the private form on PubBug." }, 403);
  if (Number(req.headers.get("content-length")) > 65536) return reply({ error: "Message too long." }, 413);
  const input = submission.safeParse(await req.json().catch(() => null));
  if (!input.success) return reply({ error: "Check your message and email address." }, 400);
  const key = process.env.PUBBUG_STORE_KEY;
  if (!key) return reply({ error: "Private replies are unavailable. Try again later." }, 503);
  const { caseId, revision, message, email } = input.data;
  try {
    const item = findUnifiedCase(caseId, caseId.startsWith("C-") ? await community() : null);
    if (!item || item.caseId !== caseId) return reply({ error: "This finding is unavailable." }, 404);
    if ((item.claimRevisionHash || "original") !== revision)
      return reply(
        {
          error: "The finding changed. Save your draft and reload to check the new version.",
        },
        409,
      );
    const ip = createHmac("sha256", key)
      .update(
        "private:" +
          (req.headers.get("x-real-ip") ||
            req.headers.get("x-vercel-forwarded-for")?.split(",")[0] ||
            "local"),
      )
      .digest("hex");
    const result = await store({
      op: "private_reply",
      ip,
      id: item.caseId,
      ref: revision,
      doi: item.doi,
      body: message,
      email: email || null,
    });
    if (result.status === 429) return reply({ error: "Too many replies. Try again in 15 minutes." }, 429);
    if (!result.ok) throw Error();
    const { receipt } = await result.json();
    if (typeof receipt !== "string" || !/^[a-f0-9]{24}$/.test(receipt)) throw Error();
    return reply({ receipt }, 201);
  } catch {
    return reply({ error: "We couldn’t confirm receipt. Your draft is still here." }, 503);
  }
}
