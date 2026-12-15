import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  PROOF_CLAIM,
  PreflightInputError,
  runAntiFalsePositivePreflight,
  validatePreflightProof,
} from "@/lib/forensics/anti-fp";
import { community } from "@/lib/store";

const PreflightSchema = z.object({
  doi: z.string().max(200).optional(),
  lens: z.enum([
    "Image / Blot",
    "Spectra / Vector",
    "Spreadsheet / Source Data",
    "Math / Tables",
    "ML Code",
  ]),
  location: z.string().max(200),
  summary: z.string().min(5).max(4000),
  excerpt: z.string().max(4000).optional(),
  paperText: z.string().max(60000).optional(),
  competingExplanationsTested: z.array(z.string().max(300)).max(12).optional(),
  secondDiffR: z.number().min(-1).max(1).optional(),
  controlSecondDiffR: z.number().min(-1).max(1).optional(),
  relResidual: z.number().min(0).optional(),
  controlRelResidual: z.number().min(0).optional(),
  sourceSha256: z.string().max(128).optional(),
  proof: z
    .object({
      method: z.string(),
      inputs: z.array(z.number()).max(6),
      reported: z.string(),
      operator: z.string(),
      claim: z.literal(PROOF_CLAIM, {
        message:
          'proof is only for arithmetic-mismatch claims; set proof.claim to "arithmetic_mismatch", or omit proof and use secondDiffR / the lens evidence for duplication findings.',
      }),
    })
    .optional(),
});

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
