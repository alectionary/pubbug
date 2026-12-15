import { NextRequest, NextResponse } from "next/server";
import { PreflightSchema } from "@/lib/forensics/preflight-schema";
import {
  PreflightInputError,
  runAntiFalsePositivePreflight,
  validatePreflightProof,
} from "@/lib/forensics/anti-fp";
import { community } from "@/lib/store";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const parsed = PreflightSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid preflight input" },
        { status: 400 },
      );
    }
    const proofError = validatePreflightProof(parsed.data);
    if (proofError) {
      return NextResponse.json({ error: proofError }, { status: 400 });
    }
    const comm = await community().catch(() => null);
    const result = await runAntiFalsePositivePreflight(parsed.data, comm);
    return NextResponse.json(result);
  } catch (err) {
    if (err instanceof PreflightInputError) {
      return NextResponse.json({ error: err.message }, { status: 400 });
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Preflight check failed" },
      { status: 500 },
    );
  }
}
