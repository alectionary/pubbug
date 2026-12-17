import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { createHmac, timingSafeEqual } from "node:crypto";
import { getErrorMessage } from "@/lib/guards";
import { store } from "@/lib/store";
import { findCreditPack } from "@/lib/validator";

export const dynamic = "force-dynamic";

function verifyStripeSignature(
  payload: string,
  header: string | null,
  secret: string,
): boolean {
  if (!header) return false;
  let timestamp = "";
  const signatures: string[] = [];
  for (const part of header.split(",")) {
    const [k, v] = part.split("=").map((s) => s.trim());
    if (k === "t" && v) timestamp = v;
    if (k === "v1" && v) signatures.push(v);
  }
  if (!timestamp || signatures.length === 0) return false;
  const ageSeconds = Math.abs(Math.floor(Date.now() / 1000) - Number(timestamp));
  if (!Number.isFinite(ageSeconds) || ageSeconds > 600) return false;

  const expected = createHmac("sha256", secret)
    .update(`${timestamp}.${payload}`)
    .digest("hex");
  const expectedBuf = Buffer.from(expected, "utf8");
  return signatures.some((sig) => {
    const sigBuf = Buffer.from(sig, "utf8");
    return sigBuf.length === expectedBuf.length && timingSafeEqual(sigBuf, expectedBuf);
  });
}

export async function POST(request: NextRequest) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET?.trim();
  if (!secret) {
    return NextResponse.json({ error: "Stripe webhook secret not configured." }, { status: 503 });
  }
  const rawBody = await request.text();
  const sig = request.headers.get("stripe-signature");
  if (!verifyStripeSignature(rawBody, sig, secret)) {
    return NextResponse.json({ error: "Invalid Stripe signature." }, { status: 400 });
  }

  let event: {
    type?: string;
    data?: {
      object?: {
        id?: string;
        payment_status?: string;
        customer_details?: { email?: string };
        metadata?: Record<string, string>;
      };
    };
  };
  try {
    event = JSON.parse(rawBody) as typeof event;
  } catch {
    return NextResponse.json({ error: "Malformed webhook payload." }, { status: 400 });
  }

  if (event.type !== "checkout.session.completed") {
    return NextResponse.json({ received: true, ignored: true });
  }

  const session = event.data?.object;
  if (!session?.id || session.payment_status !== "paid") {
    return NextResponse.json({ received: true, pending: true });
  }

  const packId = session.metadata?.pack_id || "";
  const pack = findCreditPack(packId);
  const credits = pack?.credits || Number(session.metadata?.credits || "0");
  if (!Number.isInteger(credits) || credits < 1) {
    return NextResponse.json({ error: "Invalid pack credits metadata." }, { status: 400 });
  }

  const handle = session.metadata?.pubbug_handle?.trim().toLowerCase() || "";
  try {
    if (handle) {
      const res = await store({
        op: "credits_grant",
        handle,
        amount: credits,
        kind: "stripe",
        ref: session.id,
      });
      if (!res.ok) {
        return NextResponse.json({ error: "Could not record credit grant." }, { status: 502 });
      }
      return NextResponse.json({ received: true, grantedTo: handle, credits });
    }

    const res = await store({
      op: "shot_token_create",
      amount: credits,
      stripeSessionId: session.id,
      email: session.customer_details?.email || "",
    });
    if (!res.ok) {
      return NextResponse.json({ error: "Could not mint shot token." }, { status: 502 });
    }
    return NextResponse.json({ received: true, mintedGuestToken: true, credits });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: getErrorMessage(err, "Webhook fulfillment failed.") },
      { status: 500 },
    );
  }
}
