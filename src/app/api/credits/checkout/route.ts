import { getManagedAiCapabilities } from "@/lib/managed-ai";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getErrorMessage, parseJsonBody } from "@/lib/guards";
import { store } from "@/lib/store";
import { findCreditPack, getHostedValidatorConfig } from "@/lib/validator";

export const dynamic = "force-dynamic";

const SESSION_COOKIE = "pubbug_session";
const NO_STORE = { "Cache-Control": "private, no-store" };

const CheckoutSchema = z.object({
  packId: z.enum(["shot-1", "pack-5", "collab-3", "pack-20"]),
  returnPath: z.enum(["/validate", "/notebook"]).optional(),
});

export async function POST(request: NextRequest) {
  const parsedBody = await parseJsonBody(request);
  if (!parsedBody.ok) {
    return NextResponse.json({ error: parsedBody.error }, { status: 400, headers: NO_STORE });
  }
  const parsed = CheckoutSchema.safeParse(parsedBody.data);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Choose a valid pay-per-shot or credit pack." },
      { status: 400, headers: NO_STORE },
    );
  }

  const pack = findCreditPack(parsed.data.packId);
  if (!pack) {
    return NextResponse.json({ error: "Credit pack not found." }, { status: 404, headers: NO_STORE });
  }

  const cfg = getHostedValidatorConfig();
  const stripeKey = process.env.STRIPE_SECRET_KEY?.trim();
  const manuscript = parsed.data.returnPath === "/notebook";
  const ready = manuscript ? getManagedAiCapabilities().managedAiConfigured : cfg.hostedRunEnabled;
  if (!ready || !cfg.stripeEnabled || !stripeKey || !process.env.STRIPE_WEBHOOK_SECRET?.trim()) {
    return NextResponse.json(
      {
        error:
          "Hosted Stripe checkout is not enabled on this deployment yet. Connect your own AI agent or browser API key right now for free.",
        stripeEnabled: false,
        pack,
      },
      { status: 503, headers: NO_STORE },
    );
  }

  let handle = "";
  const sessionToken = request.cookies.get(SESSION_COOKIE)?.value;
  if (sessionToken) {
    try {
      const meRes = await store({ op: "credits_balance", token: sessionToken });
      if (meRes.ok) {
        const me = (await meRes.json()) as { handle?: string | null };
        if (me.handle) handle = me.handle;
      }
    } catch {}
  }

  if (!handle) {
    return NextResponse.json({ error: "Sign in to receive credits." }, { status: 401, headers: NO_STORE });
  }

  const origin =
    process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/+$/, "") ||
    `${request.nextUrl.protocol}//${request.nextUrl.host}`;
  const cleanReturn =
    parsed.data.returnPath && parsed.data.returnPath.startsWith("/")
      ? parsed.data.returnPath
      : "/validate";

  const form = new URLSearchParams();
  form.set("mode", "payment");
  form.set("metadata[product]", "pubbug-credits");
  form.set(
    "success_url",
    `${origin}${cleanReturn}?checkout=success&pack=${encodeURIComponent(pack.id)}`,
  );
  form.set("cancel_url", `${origin}${cleanReturn}?checkout=cancelled`);
  form.set("line_items[0][price_data][currency]", "usd");
  form.set("line_items[0][price_data][unit_amount]", String(pack.priceCents));
  form.set(
    "line_items[0][price_data][product_data][name]",
    `PubBug Paper check: ${pack.name}`,
  );
  form.set(
    "line_items[0][price_data][product_data][description]",
    manuscript ? `${pack.credits} prepaid manuscript credits. One credit per standard review, two for a dual review.` : `${pack.credits} deep 2-pass forensic + Overturn Challenge audit credit${pack.credits === 1 ? "" : "s"}.`,
  );
  form.set("line_items[0][quantity]", "1");
  form.set("metadata[pack_id]", pack.id);
  form.set("metadata[credits]", String(pack.credits));
  if (handle) form.set("metadata[pubbug_handle]", handle);

  try {
    const res = await fetch("https://api.stripe.com/v1/checkout/sessions", {
      method: "POST",
      headers: {
        authorization: `Bearer ${stripeKey}`,
        "content-type": "application/x-www-form-urlencoded",
      },
      body: form.toString(),
      signal: AbortSignal.timeout(10000),
    });
    const data = (await res.json()) as {
      id?: string;
      url?: string;
      error?: { message?: string };
    };
    if (!res.ok || !data.url) {
      return NextResponse.json(
        { error: data.error?.message || "Could not start Stripe checkout." },
        { status: 502, headers: NO_STORE },
      );
    }
    return NextResponse.json(
      { checkoutUrl: data.url, sessionId: data.id, pack },
      { headers: NO_STORE },
    );
  } catch (err: unknown) {
    return NextResponse.json(
      { error: getErrorMessage(err, "Stripe request failed.") },
      { status: 502, headers: NO_STORE },
    );
  }
}
