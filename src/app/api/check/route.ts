import { findWouldFollowWith, verifyProofQuotes } from "@/lib/domain";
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
  const sourceText =
    typeof body.sourceText === "string" ? body.sourceText : undefined;
  const reportedQuote =
    typeof body.reportedQuote === "string" ? body.reportedQuote : undefined;
  const inputQuotes = Array.isArray(body.inputQuotes)
    ? body.inputQuotes.map((q) => (typeof q === "string" ? q : null))
    : undefined;

  try {
    if ("proof" in body) {
      const parsed = DraftSchema.safeParse(body);
      if (!parsed.success) {
        return Response.json(
          { error: parsed.error.issues[0]?.message ?? "Invalid draft." },
          { status: 400 },
        );
      }
      const checked = validate(parsed.data);
      const contextText = [parsed.data.excerpt, sourceText]
        .filter(Boolean)
        .join("\n");
      return Response.json({
        ...checked,
        provenance: verifyProofQuotes(parsed.data.proof, {
          excerpt: parsed.data.excerpt,
          sourceText,
          reportedQuote,
          inputQuotes,
        }),
        wouldFollowWith: findWouldFollowWith(parsed.data.proof, contextText),
      });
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
    const calc = calculate(parsed.data);
    const extraExcerpt =
      typeof body.excerpt === "string" ? body.excerpt : undefined;
    const contextText = [extraExcerpt, sourceText].filter(Boolean).join("\n");
    return Response.json({
      ...calc,
      ...(extraExcerpt || sourceText || reportedQuote || inputQuotes
        ? {
            provenance: verifyProofQuotes(parsed.data, {
              excerpt: extraExcerpt,
              sourceText,
              reportedQuote,
              inputQuotes,
            }),
          }
        : {}),
      ...(contextText
        ? { wouldFollowWith: findWouldFollowWith(parsed.data, contextText) }
        : {}),
    });
  } catch (e: unknown) {
    return Response.json(
      { error: getErrorMessage(e, "Calculation failed.") },
      { status: 400 },
    );
  }
}
