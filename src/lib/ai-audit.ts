import { z } from "zod";
import type { AiAuditFinding } from "./forensics/audit";

export type AiProvider = "openai" | "anthropic" | "gemini";

const AiFindingSchema = z.object({
  title: z.string(),
  category: z.enum([
    "ARITHMETIC",
    "STATISTICAL_NHST",
    "STATISTICAL_GRIM",
    "SPREADSHEET_CODE",
    "DATA_IMPOSSIBILITY",
    "CITATION_MISMATCH",
    "AI_FABRICATION",
  ]),
  severity: z.enum(["CRITICAL", "HIGH", "MEDIUM", "LOW"]),
  locationInPaper: z.string().default("Manuscript"),
  quotedPassage: z.string(),
  paperClaimed: z.string(),
  recomputed: z.string(),
  discrepancy: z.string(),
  explanation: z.string(),
  reproCode: z.string(),
});

const AiResponseSchema = z.object({
  findings: z.array(AiFindingSchema),
});

function extractJsonBlock(raw: string): unknown {
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : raw.trim();
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start === -1 || end === -1) {
    throw new Error("Model response did not contain JSON.");
  }
  return JSON.parse(candidate.slice(start, end + 1));
}

export async function runByokAiAudit(params: {
  provider: AiProvider;
  apiKey: string;
  model?: string;
  prompt: string;
}): Promise<AiAuditFinding[]> {
  const { provider, apiKey, prompt } = params;
  let textOutput = "";

  if (provider === "openai") {
    const res = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: params.model || "gpt-4o-mini",
        temperature: 0.1,
        response_format: { type: "json_object" },
        messages: [
          {
            role: "system",
            content:
              "You are a strict scientific forensics verifier. Return only valid JSON with verifiable numerical, statistical, or factual errors.",
          },
          { role: "user", content: prompt },
        ],
      }),
    });
    if (!res.ok) {
      throw new Error(`OpenAI API error (${res.status}): ${(await res.text()).slice(0, 200)}`);
    }
    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    textOutput = data.choices?.[0]?.message?.content ?? "";
  } else if (provider === "anthropic") {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: params.model || "claude-sonnet-4-20250514",
        max_tokens: 2400,
        temperature: 0.1,
        messages: [{ role: "user", content: prompt }],
      }),
    });
    if (!res.ok) {
      throw new Error(`Anthropic API error (${res.status}): ${(await res.text()).slice(0, 200)}`);
    }
    const data = (await res.json()) as {
      content?: Array<{ type?: string; text?: string }>;
    };
    textOutput = data.content?.find((c) => c.type === "text")?.text ?? "";
  } else {
    const model = params.model || "gemini-2.5-flash";
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.1,
            responseMimeType: "application/json",
          },
        }),
      }
    );
    if (!res.ok) {
      throw new Error(`Gemini API error (${res.status}): ${(await res.text()).slice(0, 200)}`);
    }
    const data = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    textOutput = data.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
  }

  const parsed = AiResponseSchema.parse(extractJsonBlock(textOutput));
  return parsed.findings.map((f, idx) => ({
    ...f,
    id: `ai-${idx + 1}`,
  }));
}
