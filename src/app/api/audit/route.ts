import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { runDeterministicAudit } from "@/lib/forensics/audit";
import { runByokAiAudit } from "@/lib/ai-audit";

const AuditRequestSchema = z.object({
  input: z
    .string()
    .max(80000)
    .min(3, "Provide a DOI, arXiv ID, PubMed ID, or paper text."),
  extraText: z.string().max(40000).optional(),
  ai: z
    .object({
      provider: z.enum(["openai", "anthropic", "gemini"]),
      apiKey: z.string().min(8),
      model: z.string().optional(),
    })
    .optional(),
});

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const parsed = AuditRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid request" },
        { status: 400 },
      );
    }

    const report = await runDeterministicAudit(
      parsed.data.input,
      parsed.data.extraText,
    );

    if (parsed.data.ai) {
      try {
        const aiFindings = await runByokAiAudit({
          provider: parsed.data.ai.provider,
          apiKey: parsed.data.ai.apiKey,
          model: parsed.data.ai.model,
          prompt: report.adversarialPrompt,
        });
        report.aiFindings = aiFindings;
        report.totalFlags += aiFindings.length;
      } catch (aiErr) {
        return NextResponse.json({
          ...report,
          aiError: aiErr instanceof Error ? aiErr.message : "AI audit failed",
        });
      }
    }

    return NextResponse.json(report);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Audit failed" },
      { status: 500 },
    );
  }
}
