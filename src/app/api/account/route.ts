import { NextRequest, NextResponse } from "next/server";
import { createHmac } from "node:crypto";
import { z } from "zod";
import { store } from "@/lib/store";
import { findCase, items } from "@/lib/registry";
import { validate } from "@/lib/proof";
const name = "pubbug_session";
const text = z.string().trim();
const review = text.min(8).max(500);
const agent = text.max(60).default("");
const command = z.union([
  z.object({ op: z.literal("desk"), as: text.max(24) }),
  z.object({
    op: z.literal("qualify"),
    as: text.max(24),
    answers: z.tuple([
      z.number(),
      z.number(),
      z.enum(["check", "intent", "ignore"]),
    ]),
  }),
  z.object({
    op: z.literal("decide"),
    as: text.max(24),
    number: z.number().int().positive(),
    independent: z.literal(true),
    reason: z.enum(["supported", "source", "math", "duplicate", "conduct"]),
  }),
  z.object({ op: z.literal("logout") }),
  z.object({
    op: z.enum(["register", "login"]),
    handle: text.toLowerCase().regex(/^[a-z][a-z0-9-]{2,23}$/),
    password: z.string().min(12).max(128),
  }),
  z.object({
    op: z.literal("submit"),
    consent: z.literal(true),
    as: text.max(24),
    body: z.union([
      z.object({
        draft: z.object({
          doi: text,
          location: text,
          excerpt: text,
          assumption: text,
          agent,
          proof: z.object({
            method: text,
            inputs: z.array(z.number()),
            operator: text,
            reported: text,
          }),
        }),
      }),
      z.object({
        finding: text.regex(/^(PB-\d+|C-[1-9]\d{0,12})$/),
        action: z.enum(["Verify", "Challenge"]),
        independentCalculation: review,
        evidence: review,
        agent,
      }),
    ]),
  }),
]);
const headers = { "Cache-Control": "private, no-store" };
const fail = (error: string, status = 400) =>
  NextResponse.json({ error }, { status, headers });
async function request(req: NextRequest) {
  const token = req.cookies.get(name)?.value;
  let data: object = { op: "me" };
  if (req.method === "POST") {
    if (
      req.headers.get("origin") !==
        req.nextUrl.protocol + "//" + req.headers.get("host") ||
      req.headers.get("content-type")?.split(";")[0] !== "application/json"
    )
      return fail("Use the form on PubBug.", 403);
    const raw = await req.text();
    if (raw.length > 10000) return fail("Shorten the submission.", 413);
    const payload = JSON.parse(raw);
    if (payload?.op === "submit" && payload.consent !== true)
      return fail("Reload this page to review the community submission terms.");
    const parsed = command.safeParse(payload);
    if (!parsed.success)
      return fail(
        "Check your fields. Names use 3–24 letters, numbers or hyphens and start with a letter. Passwords need 12–128 characters.",
      );
    const input = parsed.data;
    if (
      input.op === "register" &&
      ["pubbug", "admin", "moderator", "support", "staff", "official"].includes(
        input.handle,
      )
    )
      return fail("Choose a different name.");
    if (input.op === "submit") {
      if ("draft" in input.body) {
        const d = input.body.draft;
        try {
          validate(d);
        } catch (e) {
          return fail((e as Error).message);
        }
        const match = items.find(
          (c) =>
            c.doi.toLowerCase() === d.doi.toLowerCase() &&
            c.location.trim().toLowerCase() === d.location.toLowerCase() &&
            c.proof.method === d.proof.method &&
            c.proof.reported === d.proof.reported &&
            JSON.stringify(c.proof.inputs) === JSON.stringify(d.proof.inputs),
        );
        if (match)
          return fail(
            "Already listed as " +
              match.id +
              ". Open that finding to verify or challenge it.",
            409,
          );
      } else if (
        input.body.finding.startsWith("PB-") &&
        !findCase(input.body.finding)
      )
        return fail("Unknown finding.");
    }
    data = input;
  }
  const ip = createHmac("sha256", process.env.PUBBUG_STORE_KEY!)
    .update(
      req.headers.get("x-real-ip") ||
        req.headers.get("x-vercel-forwarded-for")?.split(",")[0] ||
        "local",
    )
    .digest("hex");
  const res = await store({ ...data, ip, token });
  const { token: fresh, ...result } = await res.json();
  const reply = NextResponse.json(result, { status: res.status, headers });
  if (fresh || (req.method === "POST" && result.handle === null))
    reply.cookies.set(name, fresh || "", {
      secure: req.nextUrl.protocol === "https:",
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: fresh ? 2592000 : 0,
    });
  return reply;
}
export async function GET(req: NextRequest) {
  try {
    return await request(req);
  } catch (e) {
    return e instanceof SyntaxError
      ? fail("Invalid request.")
      : fail("Unable to reach PubBug. Try again shortly.", 503);
  }
}
export const POST = GET;
