import { blindJob } from "@/lib/moderation-desk";
import { overall } from "@/lib/positions";
import { impactTarget } from "@/lib/domain/disputes";
import { readingCase } from "@/lib/reading-case";
import { pinReview } from "@/lib/pin-review";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { createHmac } from "node:crypto";
import { z } from "zod";
import { getErrorMessage } from "@/lib/guards";
import { records } from "@/lib/challenge";
import { community, store, type StorePayload } from "@/lib/store";
import { leads } from "@/lib/checks";
import { findUnifiedCase, STATIC_CASES } from "@/lib/ledger";
import { items } from "@/lib/registry";
import {
  normalizeIdentifier,
  ProofMethodSchema,
  ProofOperatorSchema,
  validate,
} from "@/lib/proof";
import { lookupPaperMetadata } from "@/lib/forensics/paper-fetch";

const stance = z.enum(["Verify","Challenge","Unsure"]);
const positions = z.object({ observation:stance, impact:stance.optional(), target:z.string().max(8000) }).strict().optional();
function validPositions(p: z.infer<typeof positions>, id?: string, revision?: string, action?: string, candidates = STATIC_CASES) {
  if (!p) return true;
  const found = candidates.find(c => c.caseId === id);
  return found && revision === found.claimRevisionHash && p.target === impactTarget(found) && (!p.impact || !!p.target) && overall(p) === action;
}
const name = "pubbug_session";
const hintName = "pubbug_has_session";
const text = z.string().trim();
const review = text.min(8).max(500);
const agent = text.max(60).default("");
const command = z.union([
  z.object({ op: z.literal("monitor_start"), as:text.max(24), value:z.array(text.max(200).regex(/^(10\.\d{4,9}\/[-._;()/:a-z0-9]+|pmid:\d{5,9})$/i)).min(1).max(100) }),
  z.object({ op: z.literal("monitor_stop"), as:text.max(24), id:z.string().uuid() }),
  z.object({ op: z.literal("monitor_read"), as:text.max(24), id:z.string().uuid(), value:z.number().int().nonnegative() }),
  z.object({ op: z.literal("ballot") }),
  z.object({ op: z.literal("rate"), as: text.max(24), number: z.number().int().positive(), value: z.number().int().min(-1).max(1) }),
  z.object({ op: z.literal("profile"), as: text.max(24), orcid: text.max(19).refine(value => {
    if (!value) return true;
    if (!/^\d{4}-\d{4}-\d{4}-\d{3}[0-9X]$/.test(value)) return false;
    const total = value.replaceAll("-", "").slice(0,15).split("").reduce((n,d) => (n + Number(d))*2,0);
    const check = (12-total%11)%11;
    return value.endsWith(check === 10 ? "X" : String(check));
  }) }),
  z.object({
    op: z.literal("desk"),
    as: text.max(24),
    offset: z.number().int().min(0).optional(),
  }),
  z.object({
    op: z.literal("withdraw"),
    as: text.max(24),
    number: z.number().int().positive(),
  }),
  z.object({
    op: z.literal("watch"),
    as: text.max(24),
    doi: text.min(4).max(180),
    title: text.max(240).optional(),
  }),
  z.object({
    op: z.literal("unwatch"),
    as: text.max(24),
    doi: text.min(4).max(180),
  }),
  z.object({
    op: z.literal("qualify"),
    as: text.max(24),
    confidentiality:z.literal(true),
    scope:z.literal(true),
  }),
  z.object({
    op: z.literal("decide"),
    as: text.max(24),
    number: z.number().int().positive(),
    independent: z.literal(true),
    basis:text.min(12).max(600),
    reproduced:z.boolean().optional(),
    reason: z.enum(["supported", "source", "math", "duplicate", "conduct"]),
  }),
  z.object({ op: z.literal("logout") }),
  z.object({
    op: z.enum(["register", "login"]),
    invited: z.boolean().optional(),
    handle: text.toLowerCase().regex(/^[a-z][a-z0-9-]{2,23}$/),
    password: z.string().min(12).max(128),
  }),
  z.object({
    op: z.enum(["submit","submitAnonymous"]),
    consent: z.literal(true),
    aiReview:z.boolean().optional(), numeric:z.boolean().optional(),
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
            method: ProofMethodSchema,
            inputs: z.array(z.number().finite()),
            operator: ProofOperatorSchema,
            reported: text,
          }),
        }),
      }),
      z.object({
        comment: z.object({
        positions,
        caseId: z.string().max(120).optional(),
        claimRevisionHash: z.string().length(64).optional(),
          doi: text.min(6).max(180),
          outcome: z.enum(["Verify", "Challenge", "Unsure"]).optional(),
          kind: z.enum([
            "statistical",
            "figure",
            "methodology",
            "data",
            "trial",
            "citation",
            "author-response",
            "correction",
            "general",
          ]),
          location: text.min(2),
          excerpt: text.max(500).default(""),
          body: text.min(1).max(2000),
          evidenceUrl: text.max(300).optional(),
          attachment: z
            .object({
              id: z.string().regex(/^[a-f0-9]{20,32}$/),
              url: z.string().regex(/^\/api\/comment-images\/[a-f0-9]{20,32}$/),
              sha256: z.string().regex(/^[a-f0-9]{64}$/),
              width: z.number().int().min(16).max(4096),
              height: z.number().int().min(16).max(4096),
              caption: text.max(240).optional(),
              boxes: z.number().int().min(0).max(40).optional(),
              transforms: text.max(120).optional(),
            })
            .strict()
            .refine((att) => att.url === `/api/comment-images/${att.id}`)
            .optional(),
          contribution: z.enum(["explanation","supports","against","cites","depends"]).optional(),
          replyTo: z.number().int().positive().optional(),
          authorDeclared: z.boolean().optional(),
          agent,
        }),
      }),
      z.object({

        positions,
        caseId: z.string().max(120).optional(),
        claimRevisionHash: z.string().length(64).optional(),
        finding: text.regex(/^(PB-\d+|C-[1-9]\d{0,12}|BSN-[PS]-[A-Z0-9]{6,12})$/),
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

function validationHint(op: unknown) {
  if (op === "register" || op === "login")
    return "Check your fields. Names use 3 to 24 letters, numbers, or hyphens and start with a letter. Passwords need 12 to 128 characters.";
  if (op === "profile") return "Enter a valid 16-digit ORCID iD with hyphens, or clear the field to remove it.";
  if (op === "submit" || op === "submitAnonymous")
    return "Check your submission fields. Calculations and evidence need 8 to 500 characters.";
  if (op === "decide")
    return "Give a source note of 12 to 600 characters, choose a decision, and confirm your independence.";
  if (op === "qualify")
    return "Confirm both reviewer responsibilities before continuing.";
  return "Check the submitted fields and try again.";
}

async function request(req: NextRequest) {
  const token = req.cookies.get(name)?.value;
  if (req.method === "GET" && !token)
    return NextResponse.json(
      { handle: null, entries: [], watchlist: [] },
      { headers },
    );
  let data: StorePayload = { op: "me" };
  if (req.method === "POST") {
    if (
      req.headers.get("origin") !==
        req.nextUrl.protocol + "//" + req.headers.get("host") ||
      req.headers.get("content-type")?.split(";")[0] !== "application/json"
    )
      return fail("Use the form on PubBug.", 403);
    const raw = await req.text();
    if (raw.length > 10000) return fail("Shorten the submission.", 413);
    const payload: unknown = JSON.parse(raw);
    const payloadOp =
      typeof payload === "object" && payload !== null && "op" in payload
        ? payload.op
        : undefined;
    const payloadConsent =
      typeof payload === "object" && payload !== null && "consent" in payload
        ? payload.consent
        : undefined;
    if ((payloadOp === "submit" || payloadOp === "submitAnonymous") && payloadConsent !== true)
      return fail("Reload this page to review the community submission terms.");
    const parsed = command.safeParse(payload);
    if (!parsed.success) return fail(validationHint(payloadOp));
    const input = parsed.data;
    if (
      input.op === "register" &&
      ["pubbug", "bunsen", "admin", "moderator", "support", "staff", "official"].includes(
        input.handle,
      )
    )
      return fail("Choose a different name.");
    let forward: StorePayload = input;
    if (input.op === "submit" || input.op === "submitAnonymous") {
      if ("draft" in input.body) {
        const d = {
          ...input.body.draft,
          doi: normalizeIdentifier(input.body.draft.doi),
        };
        try {
          validate(d);
        } catch (e: unknown) {
          return fail(getErrorMessage(e, "Invalid draft."));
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
        const meta = process.env.PUBBUG_LIVE === "0" ? undefined : await lookupPaperMetadata(d.doi).catch(() => undefined);
        forward = {
          ...input,
          body: { draft: meta ? { ...d, meta } : d },
        };
      } else if ("comment" in input.body) {
        const cm = {
          ...input.body.comment,
          doi: normalizeIdentifier(input.body.comment.doi),
        };
        if (
          !/^PMID:\d{5,9}$/i.test(cm.doi) &&
          !/^10\.\d{4,9}\/[-._;()/:a-z0-9]+$/i.test(cm.doi)
        )
          return fail("Provide a valid DOI, PMID or arXiv identifier.");
        const submitted = cm.caseId?.startsWith("C-") ? await readingCase(cm.caseId) : undefined;
        const candidates = submitted ? [submitted] : STATIC_CASES;
        const matchesLocation = (c: {doi: string; location: string}) =>
          c.doi.toLowerCase() === cm.doi.toLowerCase() && c.location === cm.location;
        if (cm.location.length > 120 && !(cm.outcome && cm.caseId && cm.claimRevisionHash &&
          candidates.some(c => c.caseId === cm.caseId && c.claimRevisionHash === cm.claimRevisionHash && matchesLocation(c))))
          return fail("Use the original source location or shorten it to 120 characters.");
        if (cm.outcome && !leads.some(matchesLocation) && !candidates.some(matchesLocation))
          return fail("Choose an open check and its original source location.");
        if (
          cm.outcome &&
          (cm.replyTo ||
            cm.authorDeclared ||
            cm.kind === "author-response" ||
            cm.body.length < 40 ||
            cm.excerpt.length < 4)
        )
          return fail(
            "For an independent check include source values and at least 40 characters of reasoning.",
          );
        if (cm.contribution) {
          if (cm.outcome || cm.authorDeclared || cm.kind === "author-response" || (!cm.caseId && !cm.replyTo))
            return fail("Choose a case and submit this separately from a review or author response.");
          if ((cm.contribution === "supports" || cm.contribution === "against") && !cm.replyTo)
            return fail("Reply directly to the explanation.");
          if (cm.contribution !== "explanation" && !cm.evidenceUrl && !cm.excerpt)
            return fail("Include a source link or a quotation.");
          if ((cm.contribution === "cites" || cm.contribution === "depends") && !cm.evidenceUrl)
            return fail("Link to the later work.");
        }
        if (cm.replyTo) {
          const parent = records(await community()).find(r=>r.entry.number===cm.replyTo);
          if (!parent || parent.doi.toLowerCase() !== cm.doi.toLowerCase())
            return fail("Choose a published record on this paper.");
          if (cm.contribution) {
            const target = parent.entry.comment;
            const evidence = cm.contribution === "supports" || cm.contribution === "against";
            if (evidence ? target?.contribution !== "explanation" || target.caseId !== cm.caseId ||
              target.claimRevisionHash !== cm.claimRevisionHash : !parent.entry.draft || cm.caseId)
              return fail("Choose the original explanation or case on this revision.");
          }
        }
        if (cm.evidenceUrl) {
          try {
            const parsedUrl = new URL(cm.evidenceUrl);
            if (!["http:", "https:"].includes(parsedUrl.protocol))
              return fail("Evidence URL must use http or https.");
          } catch {
            return fail("Enter a valid evidence URL or leave it blank.");
          }
        }
        if (!validPositions(cm.positions,cm.caseId,cm.claimRevisionHash,cm.outcome,candidates)) return fail("Check the current assessment and your selections before submitting.");
        const scope = pinReview(cm, candidates);
        if (!scope) return fail("The finding changed or is ambiguous. Reload the case before submitting.");
        if (submitted && cm.outcome) {
          const account = await store({ op: "me", token });
          if (!account.ok) return fail("Couldn’t check your contributions. Please try again.", 503);
          const { entries } = await account.json() as { entries: {number: number}[] };
          if (entries.some(entry => "C-" + entry.number === submitted.caseId))
            return fail("You submitted this report. Disclose your involvement to leave a discussion comment.");
        }
        Object.assign(cm, scope);
        const meta = process.env.PUBBUG_LIVE === "0" || (input.numeric && input.aiReview) ? undefined : await lookupPaperMetadata(cm.doi).catch(() => undefined);
        forward = {
          ...input,
          body: { comment: meta ? { ...cm, meta } : cm },
        };
      } else if (
        (input.body.finding.startsWith("PB-") &&
          !findUnifiedCase(input.body.finding)) ||
        (input.body.finding.startsWith("BSN-") &&
          !findUnifiedCase(input.body.finding))
      )
        return fail("Unknown finding.");
      else {
        if (!validPositions(input.body.positions,input.body.caseId,input.body.claimRevisionHash,input.body.action)) return fail("Check the current assessment and your selections before submitting.");
        const scope = pinReview(input.body);
        if (!scope) return fail("Reload the current finding before submitting.");
        forward = { ...input, body: { ...input.body, ...scope } };
      }
    }
    if (input.op === "watch" || input.op === "unwatch") {
      forward = {
        ...input,
        doi: normalizeIdentifier(input.doi),
      };
    }
    data = forward;
  }
  const storeKey = process.env.PUBBUG_STORE_KEY;
  if (!storeKey) return fail("Unable to reach PubBug. Try again shortly.", 503);
  const ip = createHmac("sha256", storeKey)
    .update(
      req.headers.get("x-real-ip") ||
        req.headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim() ||
        req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
        "local",
    )
    .digest("hex");
  const res = await store({ ...data, ip, token, source: req.headers.get("x-pubbug-source") });
  const responseBody = (await res.json()) as { token?: string; handle?: string | null; [key: string]: unknown };
  const { token: fresh, ...result } = responseBody;
  if (data.op === "desk" && Array.isArray(result.work)) result.work = result.work.map(blindJob);
  const reply = NextResponse.json(result, { status: res.status, headers });
  const secure = req.nextUrl.protocol === "https:";
  if (fresh || (req.method === "POST" && result.handle === null)) {
    const maxAge = fresh ? 2592000 : 0;
    reply.cookies.set(name, fresh || "", {
      secure,
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge,
    });
    reply.cookies.set(hintName, fresh ? "1" : "", {
      secure,
      httpOnly: false,
      sameSite: "lax",
      path: "/",
      maxAge,
    });
  } else if (req.method === "GET" && token) {
    if (result.handle && req.cookies.get(hintName)?.value !== "1") {
      reply.cookies.set(hintName, "1", {
        secure,
        httpOnly: false,
        sameSite: "lax",
        path: "/",
        maxAge: 2592000,
      });
    } else if (result.handle === null && req.cookies.get(hintName)) {
      reply.cookies.set(hintName, "", {
        secure,
        httpOnly: false,
        sameSite: "lax",
        path: "/",
        maxAge: 0,
      });
    }
  }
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
