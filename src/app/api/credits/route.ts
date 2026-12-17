import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getErrorMessage, parseJsonBody } from "@/lib/guards";
import { store } from "@/lib/store";
import { CREDIT_PACKS, getHostedValidatorConfig } from "@/lib/validator";

export const dynamic = "force-dynamic";

const SESSION_COOKIE = "pubbug_session";
const NO_STORE = { "Cache-Control": "private, no-store" };

const VoucherSchema = z.object({
  code: z.string().trim().min(4).max(80),
});

function parseVoucherMap(): Map<string, number> {
  const map = new Map<string, number>();
  const raw = process.env.PUBBUG_CREDIT_CODES?.trim() || "";
  if (!raw) return map;
  for (const entry of raw.split(",")) {
    const [codeRaw, countRaw] = entry.split(":").map((s) => s.trim());
    const credits = Number(countRaw || "1");
    if (codeRaw && Number.isInteger(credits) && credits >= 1 && credits <= 100) {
      map.set(codeRaw.toUpperCase(), credits);
    }
  }
  return map;
}

export async function GET(request: NextRequest) {
  const cfg = getHostedValidatorConfig();
  const sessionToken = request.cookies.get(SESSION_COOKIE)?.value;
  const shotToken = request.nextUrl.searchParams.get("token")?.trim() || "";

  let handle: string | null = null;
  let balance = 0;
  let tokenBalance = 0;
  let tokenValid = false;
  let transactions: Array<{
    id: string;
    delta: number;
    kind: string;
    ref: string;
    createdAt: number;
  }> = [];

  if (sessionToken || shotToken) {
    try {
      const res = await store({
        op: "credits_balance",
        ...(sessionToken ? { token: sessionToken } : {}),
        ...(shotToken ? { shotToken } : {}),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          handle?: string | null;
          balance?: number;
          tokenBalance?: number;
          tokenValid?: boolean;
          transactions?: typeof transactions;
        };
        handle = data.handle ?? null;
        balance = typeof data.balance === "number" ? data.balance : 0;
        tokenBalance = typeof data.tokenBalance === "number" ? data.tokenBalance : 0;
        tokenValid = Boolean(data.tokenValid);
        transactions = Array.isArray(data.transactions) ? data.transactions : [];
      }
    } catch {}
  }

  return NextResponse.json(
    {
      handle,
      balance,
      tokenBalance,
      tokenValid,
      transactions,
      packs: CREDIT_PACKS,
      capabilities: {
        stripeEnabled: cfg.stripeEnabled,
        hostedRunEnabled: cfg.hostedRunEnabled,
        hostedModel: cfg.provider ? `${cfg.provider.label} · ${cfg.provider.model}` : null,
        voucherEnabled: cfg.voucherEnabled,
      },
    },
    { headers: NO_STORE },
  );
}

export async function POST(request: NextRequest) {
  const parsedBody = await parseJsonBody(request);
  if (!parsedBody.ok) {
    return NextResponse.json({ error: parsedBody.error }, { status: 400, headers: NO_STORE });
  }
  const parsed = VoucherSchema.safeParse(parsedBody.data);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Enter a valid credit code." },
      { status: 400, headers: NO_STORE },
    );
  }
  const vouchers = parseVoucherMap();
  const normalized = parsed.data.code.toUpperCase();
  const credits = vouchers.get(normalized);
  if (!credits) {
    return NextResponse.json(
      { error: "Credit code not recognized or expired." },
      { status: 404, headers: NO_STORE },
    );
  }

  const sessionToken = request.cookies.get(SESSION_COOKIE)?.value;
  try {
    if (sessionToken) {
      const meRes = await store({ op: "credits_balance", token: sessionToken });
      const me = (await meRes.json()) as { handle?: string | null };
      if (meRes.ok && me.handle) {
        const grantRes = await store({
          op: "credits_grant",
          handle: me.handle,
          amount: credits,
          kind: "voucher",
          ref: `voucher:${normalized}`,
        });
        const grantData = (await grantRes.json()) as {
          balance?: number;
          duplicate?: boolean;
          error?: string;
        };
        if (!grantRes.ok) {
          return NextResponse.json(
            { error: grantData.error || "Could not redeem credit code." },
            { status: grantRes.status, headers: NO_STORE },
          );
        }
        return NextResponse.json(
          {
            redeemed: !grantData.duplicate,
            duplicate: Boolean(grantData.duplicate),
            creditsAdded: grantData.duplicate ? 0 : credits,
            balance: grantData.balance ?? credits,
          },
          { headers: NO_STORE },
        );
      }
    }

    const tokRes = await store({
      op: "shot_token_create",
      amount: credits,
      email: "voucher",
    });
    const tokData = (await tokRes.json()) as {
      shotToken?: string;
      creditsRemaining?: number;
      error?: string;
    };
    if (!tokRes.ok) {
      return NextResponse.json(
        { error: tokData.error || "Could not issue credit token." },
        { status: tokRes.status, headers: NO_STORE },
      );
    }
    return NextResponse.json(
      {
        redeemed: true,
        creditsAdded: credits,
        shotToken: tokData.shotToken,
        tokenBalance: tokData.creditsRemaining ?? credits,
      },
      { headers: NO_STORE },
    );
  } catch (err: unknown) {
    return NextResponse.json(
      { error: getErrorMessage(err, "Credit store unavailable.") },
      { status: 503, headers: NO_STORE },
    );
  }
}
