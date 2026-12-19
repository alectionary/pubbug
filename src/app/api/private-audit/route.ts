import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import {
  ManagedAuditTierSchema,
  tierCreditCost,
} from "@/lib/domain/credits";
import {
  AuditFocusSchema,
  buildPrivateManuscriptPrompt,
  PRIVATE_MANUSCRIPT_AI_CHAR_LIMIT,
} from "@/lib/domain/private-audit";
import { parseJsonBody } from "@/lib/guards";
import {
  getManagedAiCapabilities,
  runManagedPrivateAudit,
} from "@/lib/managed-ai";
import { store } from "@/lib/store";

const SESSION_COOKIE = "pubbug_session";
const HEADERS = {
  "Cache-Control": "private, no-store",
  "X-PubBug-Retention": "receipt-only",
};

const PrivateAuditRequestSchema = z.object({
  manuscriptText: z
    .string()
    .trim()
    .min(20, "Provide at least 20 characters of manuscript text.")
    .max(
      PRIVATE_MANUSCRIPT_AI_CHAR_LIMIT,
      "Manuscript excerpt exceeds the 200,000-character AI review limit.",
    ),
  focus: AuditFocusSchema.default("presubmit"),
  tier: ManagedAuditTierSchema.default("standard"),
  shotToken: z.string().trim().max(120).optional(),
  customQuestion: z.string().trim().max(500).optional(),
  preScanFlags: z
    .array(
      z.object({
        where: z.string().max(60),
        label: z.string().max(80),
        quote: z.string().max(320),
        reason: z.string().max(320),
      }),
    )
    .max(25)
    .optional(),
  contextGuardrails: z.array(z.string().max(260)).max(8).optional(),
});

function fail(error: string, status = 400) {
  return NextResponse.json({ error }, { status, headers: HEADERS });
}

export async function POST(request: NextRequest) {
  if (
    request.headers.get("origin") !==
      request.nextUrl.protocol + "//" + request.headers.get("host") ||
    request.headers.get("content-type")?.split(";")[0] !== "application/json"
  ) {
    return fail("Use the private manuscript checker on PubBug.", 403);
  }

  const capabilities = getManagedAiCapabilities();
  if (!capabilities.managedAiConfigured) {
    return fail(
      "PubBug Managed AI is not configured on this deployment yet. Switch to Your Own AI (API key / Ollama) or Local Companion.",
      503,
    );
  }

  const parsedBody = await parseJsonBody(request);
  if (!parsedBody.ok) return fail(parsedBody.error, 400);
  const parsed = PrivateAuditRequestSchema.safeParse(parsedBody.data);
  if (!parsed.success) {
    return fail(
      parsed.error.issues[0]?.message || "Invalid private audit request.",
      400,
    );
  }

  const {
    tier,
    focus,
    manuscriptText,
    shotToken,
    customQuestion,
    preScanFlags,
    contextGuardrails,
  } = parsed.data;

  const token = request.cookies.get(SESSION_COOKIE)?.value;
  if (!token && !shotToken) {
    return fail(
      "Sign in or enter a paid credit token to use PubBug Managed AI.",
      401,
    );
  }

  if (tier === "cross_model" && !capabilities.crossModelReady) {
    return fail(
      "Cross-model blind audit requires two distinct server model families. Choose Standard AI audit (1 credit) or use your own AI key.",
      503,
    );
  }

  const runId = `pa-${randomUUID()}`;
  const cost = tierCreditCost(tier);

  let reserveStatus = 500;
  let reserveJson: {
    runId?: string;
    source?: "account" | "token";
    remaining?: number;
    error?: string;
  } = {};
  try {
    const reserveRes = await store({
      op: "credit_reserve",
      ...(token ? { token } : {}),
      ...(shotToken ? { shotToken } : {}),
      runId,
      tier,
      cost,
    });
    reserveStatus = reserveRes.status;
    reserveJson = (await reserveRes.json()) as typeof reserveJson;
  } catch {
    return fail("Could not reach the credit ledger. Try again shortly.", 503);
  }

  if (reserveStatus !== 200) {
    return fail(
      reserveJson.error || "Could not reserve credits for this review.",
      reserveStatus,
    );
  }

  const promptText = buildPrivateManuscriptPrompt({
    manuscriptText,
    focus,
    preScanFlags,
    contextGuardrails,
    customQuestion,
  });

  try {
    const { audit, modelSummary } = await runManagedPrivateAudit({
      runId,
      tier,
      focus,
      promptText,
      manuscriptText,
    });

    const settleRes = await store({
      op: "credit_settle",
      runId,
      model: modelSummary,
    }).catch(() => null);
    if (!settleRes?.ok) throw new Error("Settlement unavailable");
    const settleJson = settleRes
      ? ((await settleRes.json().catch(() => ({}))) as { remaining?: number })
      : {};

    return NextResponse.json(
      {
        ok: true,
        runId,
        creditSource: reserveJson.source || "account",
        creditsCharged: cost,
        remainingBalance: settleJson.remaining ?? reserveJson.remaining ?? 0,
        retention: "receipt-only",
        audit,
      },
      { headers: HEADERS },
    );
  } catch {
    const refund = await store({
      op: "credit_refund",
      runId,
      reason: "Private review failed",
    }).catch(() => null);
    return fail(
      refund?.ok
        ? "Review failed. Your credits were returned."
        : `Review failed. We could not confirm the refund. Keep this reference: ${runId}`,
      502,
    );
  }
}
