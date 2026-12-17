import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getErrorMessage, parseJsonBody } from "@/lib/guards";
import { store } from "@/lib/store";
import {
  getHostedValidatorConfig,
  runHostedSuperValidator,
} from "@/lib/validator";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const SESSION_COOKIE = "pubbug_session";
const NO_STORE = { "Cache-Control": "private, no-store" };

const DeepAuditSchema = z.object({
  mode: z.enum(["paper", "collaborator", "draft"]),
  title: z.string().trim().min(2).max(300),
  identifier: z.string().trim().max(200).optional(),
  sourceText: z.string().trim().min(20, "Provide paper text or dossier data to run a deep audit.").max(60000),
  deterministicSummary: z.string().max(15000).default(""),
  shotToken: z.string().trim().max(120).optional(),
});

export async function POST(request: NextRequest) {
  const parsedBody = await parseJsonBody(request);
  if (!parsedBody.ok) {
    return NextResponse.json({ error: parsedBody.error }, { status: 400, headers: NO_STORE });
  }
  const parsed = DeepAuditSchema.safeParse(parsedBody.data);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid deep audit request." },
      { status: 400, headers: NO_STORE },
    );
  }

  const cfg = getHostedValidatorConfig();
  if (!cfg.hostedRunEnabled || !cfg.provider) {
    return NextResponse.json(
      {
        error:
          "Hosted deep AI execution is not configured on this server yet. Connect your own AI agent or paste a browser API key to run the exact same 2-pass Super Validator for free.",
        hostedRunEnabled: false,
      },
      { status: 503, headers: NO_STORE },
    );
  }

  const sessionToken = request.cookies.get(SESSION_COOKIE)?.value;
  const shotToken = parsed.data.shotToken?.trim() || "";
  if (!sessionToken && !shotToken) {
    return NextResponse.json(
      {
        error:
          "Sign in with a funded PubBug account or enter a paid shot token to run a hosted deep audit — or connect your own agent for free.",
      },
      { status: 401, headers: NO_STORE },
    );
  }

  const ref = `${parsed.data.mode}:${(parsed.data.identifier || parsed.data.title).slice(0, 90)}`;
  let debitInfo: { source?: string; handle?: string; remaining?: number } = {};
  try {
    const consumeRes = await store({
      op: "credits_consume",
      amount: 1,
      ref,
      ...(sessionToken ? { token: sessionToken } : {}),
      ...(shotToken ? { shotToken } : {}),
    });
    const consumeData = (await consumeRes.json()) as {
      source?: string;
      handle?: string;
      remaining?: number;
      error?: string;
    };
    if (!consumeRes.ok) {
      return NextResponse.json(
        { error: consumeData.error || "Could not debit credit." },
        { status: consumeRes.status, headers: NO_STORE },
      );
    }
    debitInfo = consumeData;
  } catch (err: unknown) {
    return NextResponse.json(
      { error: getErrorMessage(err, "Credit store unavailable.") },
      { status: 503, headers: NO_STORE },
    );
  }

  try {
    const result = await runHostedSuperValidator(cfg.provider, {
      mode: parsed.data.mode,
      title: parsed.data.title,
      ...(parsed.data.identifier ? { identifier: parsed.data.identifier } : {}),
      sourceText: parsed.data.sourceText,
      deterministicSummary: parsed.data.deterministicSummary,
    });
    return NextResponse.json(
      {
        result,
        creditsRemaining: debitInfo.remaining ?? null,
        creditSource: debitInfo.source ?? null,
      },
      { headers: NO_STORE },
    );
  } catch (err: unknown) {
    await store({
      op: "credits_refund",
      amount: 1,
      ref: `refund:${ref}`,
      ...(debitInfo.handle ? { handle: debitInfo.handle } : {}),
      ...(sessionToken ? { token: sessionToken } : {}),
      ...(shotToken ? { shotToken } : {}),
    }).catch(() => null);
    return NextResponse.json(
      {
        error:
          getErrorMessage(err, "Hosted model run failed.") +
          " Your credit has been automatically refunded.",
      },
      { status: 502, headers: NO_STORE },
    );
  }
}
