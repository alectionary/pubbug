import { getErrorMessage, isRecord, parseJsonBody } from "@/lib/guards";
import { calculate, DraftSchema, ProofSchema, validate } from "@/lib/proof";

export async function POST(request: Request) {
  const parsedBody = await parseJsonBody(request);
  if (!parsedBody.ok) {
    return Response.json({ error: parsedBody.error }, { status: 400 });
  }
  const body = parsedBody.data;
  if (!isRecord(body)) {
    return Response.json(
      { error: "Provide a proof or draft JSON object." },
      { status: 400 },
    );
  }
  try {
    if ("proof" in body) {
      const parsed = DraftSchema.safeParse(body);
      if (!parsed.success) {
        return Response.json(
          { error: parsed.error.issues[0]?.message ?? "Invalid draft." },
          { status: 400 },
        );
      }
      return Response.json(validate(parsed.data));
    }
    const parsed = ProofSchema.safeParse(body);
    if (!parsed.success) {
      return Response.json(
        {
          error:
            parsed.error.issues[0]?.message ??
            "Check the input numbers and reported precision.",
        },
        { status: 400 },
      );
    }
    return Response.json(calculate(parsed.data));
  } catch (e: unknown) {
    return Response.json(
      { error: getErrorMessage(e, "Calculation failed.") },
      { status: 400 },
    );
  }
}
