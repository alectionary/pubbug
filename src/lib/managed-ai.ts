import type { ManagedAiCapabilities, ManagedAuditTierId } from "./domain/credits";
import {
  parsePrivateAiAudit,
  synthesizeCrossModelAudit,
  type AuditFocusId,
  type PrivateAiAuditResult,
} from "./domain/private-audit";

export type ManagedProviderFamily = "anthropic" | "openai" | "gemini";

export interface ManagedModelSlot {
  family: ManagedProviderFamily;
  transport: "anthropic" | "openai" | "gemini" | "openrouter";
  model: string;
  label: string;
  apiKey: string;
}

function resolveConfiguredSlots(): ManagedModelSlot[] {
  const neonKey = process.env.PUBBUG_NEON_API_KEY?.trim();
  if (neonKey) {
    if (process.env.PUBBUG_NEON_PAID !== "1") return [];
    return [{ family: "gemini", transport: "gemini", apiKey: neonKey, model: "gemini-4-neon", label: "Google Gemini 4 Neon" }];
  }
  const privateKey = process.env.PUBBUG_PRIVATE_OPENAI_KEY?.trim();
  if (privateKey) {
    const model = process.env.PUBBUG_MANAGED_OPENAI_MODEL?.trim() || "gpt-6.3-astra";
    return [{ family: "openai", transport: "openai", apiKey: privateKey, model, label: `OpenAI ${model}` }];
  }
  const slots: ManagedModelSlot[] = [];
  const usedFamilies = new Set<ManagedProviderFamily>();

  const hostedKey = process.env.PUBBUG_HOSTED_LLM_KEY?.trim();
  if (hostedKey) {
    const rawProvider = (
      process.env.PUBBUG_HOSTED_LLM_PROVIDER || "openrouter"
    )
      .trim()
      .toLowerCase();
    if (rawProvider === "anthropic") {
      const model =
        process.env.PUBBUG_HOSTED_LLM_MODEL?.trim() || "claude-sonnet-4-6";
      slots.push({
        family: "anthropic",
        transport: "anthropic",
        model,
        label: `Anthropic ${model}`,
        apiKey: hostedKey,
      });
      usedFamilies.add("anthropic");
    } else if (rawProvider === "openai") {
      const model = process.env.PUBBUG_HOSTED_LLM_MODEL?.trim() || "gpt-6.3-astra";
      slots.push({
        family: "openai",
        transport: "openai",
        model,
        label: `OpenAI ${model}`,
        apiKey: hostedKey,
      });
      usedFamilies.add("openai");
    } else if (rawProvider === "gemini") {
      const model =
        process.env.PUBBUG_HOSTED_LLM_MODEL?.trim() || "gemini-2.5-pro";
      slots.push({
        family: "gemini",
        transport: "gemini",
        model,
        label: `Google ${model}`,
        apiKey: hostedKey,
      });
      usedFamilies.add("gemini");
    } else {
      const primary =
        process.env.PUBBUG_HOSTED_LLM_MODEL?.trim() ||
        "anthropic/claude-sonnet-4.6";
      slots.push({
        family: "anthropic",
        transport: "openrouter",
        model: primary,
        label: `OpenRouter ${primary}`,
        apiKey: hostedKey,
      });
      usedFamilies.add("anthropic");
      const secondary =
        process.env.PUBBUG_MANAGED_OPENROUTER_SECONDARY?.trim() ||
        "openai/gpt-5.4";
      slots.push({
        family: "openai",
        transport: "openrouter",
        model: secondary,
        label: `OpenRouter ${secondary}`,
        apiKey: hostedKey,
      });
      usedFamilies.add("openai");
    }
  }

  const anthropicKey = process.env.ANTHROPIC_API_KEY?.trim();
  if (anthropicKey && !usedFamilies.has("anthropic")) {
    const model =
      process.env.PUBBUG_MANAGED_ANTHROPIC_MODEL?.trim() || "claude-sonnet-4-6";
    slots.push({
      family: "anthropic",
      transport: "anthropic",
      model,
      label: `Anthropic ${model}`,
      apiKey: anthropicKey,
    });
    usedFamilies.add("anthropic");
  }

  const openaiKey = process.env.OPENAI_API_KEY?.trim();
  if (openaiKey && !usedFamilies.has("openai")) {
    const model = process.env.PUBBUG_MANAGED_OPENAI_MODEL?.trim() || "gpt-6.3-astra";
    slots.push({
      family: "openai",
      transport: "openai",
      model,
      label: `OpenAI ${model}`,
      apiKey: openaiKey,
    });
    usedFamilies.add("openai");
  }

  const geminiKey =
    process.env.GEMINI_API_KEY?.trim() ||
    process.env.GOOGLE_GENERATIVE_AI_API_KEY?.trim();
  if (geminiKey && !usedFamilies.has("gemini")) {
    const model =
      process.env.PUBBUG_MANAGED_GEMINI_MODEL?.trim() || "gemini-2.5-pro";
    slots.push({
      family: "gemini",
      transport: "gemini",
      model,
      label: `Google ${model}`,
      apiKey: geminiKey,
    });
    usedFamilies.add("gemini");
  }

  const openrouterKey = process.env.OPENROUTER_API_KEY?.trim();
  if (openrouterKey) {
    if (!usedFamilies.has("anthropic")) {
      const model =
        process.env.PUBBUG_MANAGED_OPENROUTER_PRIMARY?.trim() ||
        "anthropic/claude-sonnet-4.6";
      slots.push({
        family: "anthropic",
        transport: "openrouter",
        model,
        label: `OpenRouter ${model}`,
        apiKey: openrouterKey,
      });
      usedFamilies.add("anthropic");
    }
    if (!usedFamilies.has("openai")) {
      const model =
        process.env.PUBBUG_MANAGED_OPENROUTER_SECONDARY?.trim() ||
        "openai/gpt-5.4";
      slots.push({
        family: "openai",
        transport: "openrouter",
        model,
        label: `OpenRouter ${model}`,
        apiKey: openrouterKey,
      });
      usedFamilies.add("openai");
    }
  }

  return slots;
}

export function getManagedAiCapabilities(): ManagedAiCapabilities {
  const slots = resolveConfiguredSlots();
  const billingConfigured = Boolean(process.env.STRIPE_SECRET_KEY?.trim() && process.env.STRIPE_WEBHOOK_SECRET?.trim());
  const voucherEnabled = Boolean(process.env.PUBBUG_CREDIT_CODES?.trim());
  return {
    managedAiConfigured: slots.length >= 1,
    crossModelReady: slots.length >= 2,
    billingConfigured,
    voucherEnabled,
    configuredProviders: slots.map((slot) => slot.family),
    standardModelLabel: slots[0]?.label ?? null,
    crossModelLabels: slots.slice(0, 2).map((slot) => slot.label),
  };
}

async function readUpstreamError(res: Response): Promise<string> {
  try {
    const text = await res.text();
    const parsed = JSON.parse(text) as {
      error?: { message?: string } | string;
      message?: string;
    };
    if (typeof parsed.error === "string") return parsed.error.slice(0, 200);
    if (parsed.error && typeof parsed.error.message === "string") {
      return parsed.error.message.slice(0, 200);
    }
    if (typeof parsed.message === "string") return parsed.message.slice(0, 200);
    return `HTTP ${res.status}`;
  } catch {
    return `HTTP ${res.status}`;
  }
}

async function invokeManagedSlot(
  slot: ManagedModelSlot,
  promptText: string,
  signal: AbortSignal,
): Promise<string> {
  if (slot.transport === "anthropic") {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": slot.apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: slot.model,
        max_tokens: 4096,
        messages: [{ role: "user", content: promptText }],
      }),
      signal,
    });
    if (!res.ok) {
      throw new Error(`Anthropic provider error: ${await readUpstreamError(res)}`);
    }
    const json = (await res.json()) as {
      content?: Array<{ type?: string; text?: string }>;
    };
    const text = (json.content || [])
      .filter((block) => block.type === "text" && typeof block.text === "string")
      .map((block) => block.text)
      .join("");
    if (!text.trim()) throw new Error("Anthropic returned an empty response.");
    return text;
  }

  if (slot.transport === "gemini") {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(slot.model)}:generateContent`;
    const res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": slot.apiKey },
      redirect: "error",
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: promptText }] }],
        generationConfig: { maxOutputTokens: 16000, responseMimeType: "application/json" },
      }),
      signal,
    });
    if (!res.ok) {
      throw new Error(`Gemini provider error: ${await readUpstreamError(res)}`);
    }
    const json = (await res.json()) as {
      candidates?: Array<{ finishReason?: string; content?: { parts?: Array<{ text?: string; thought?: boolean }> } }>;
    };
    if (json.candidates?.[0]?.finishReason !== "STOP") throw new Error("Gemini review incomplete");
    const text = (json.candidates[0].content?.parts || [])
      .filter(p => !p.thought)
      .map((p) => (typeof p.text === "string" ? p.text : ""))
      .join("");
    if (!text.trim()) throw new Error("Gemini returned an empty response.");
    return text;
  }

  const endpoint =
    slot.transport === "openrouter"
      ? "https://openrouter.ai/api/v1/chat/completions"
      : "https://api.openai.com/v1/chat/completions";
  const headers: Record<string, string> = {
    "content-type": "application/json",
    authorization: `Bearer ${slot.apiKey}`,
  };
  if (slot.transport === "openrouter") {
    headers["HTTP-Referer"] = "https://pubbug.org";
    headers["X-Title"] = "PubBug Private Manuscript Check";
  }
  const res = await fetch(endpoint, {
    method: "POST",
    headers,
    body: JSON.stringify({
      model: slot.model,
      ...(slot.transport === "openai" ? { store: false, max_completion_tokens: 16000 } : {}),
      response_format: { type: "json_object" },
      messages: [{ role: "user", content: promptText }],
    }),
    signal,
  });
  if (!res.ok) {
    throw new Error(`${slot.label} error: ${await readUpstreamError(res)}`);
  }
  const json = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const text = json.choices?.[0]?.message?.content || "";
  if (!text.trim()) throw new Error(`${slot.label} returned an empty response.`);
  return text;
}

export async function runManagedPrivateAudit(input: {
  runId: string;
  tier: ManagedAuditTierId;
  focus: AuditFocusId;
  promptText: string;
  manuscriptText: string;
  timeoutMs?: number | undefined;
}): Promise<{ audit: PrivateAiAuditResult; modelSummary: string }> {
  const slots = resolveConfiguredSlots();
  if (slots.length === 0) {
    throw new Error(
      "PubBug managed AI is not configured on this deployment yet. Switch to Your Own AI (API key / Ollama) or Local Companion.",
    );
  }
  if (input.tier === "cross_model" && slots.length < 2) {
    throw new Error(
      "Cross-model blind audit requires two configured model families on the server. Use Standard AI audit (1 credit) or Your Own AI.",
    );
  }

  const controller = new AbortController();
  const timer = setTimeout(
    () => controller.abort(),
    input.timeoutMs ?? 90000,
  );
  const started = Date.now();

  try {
    const slotA = slots[0];
    if (!slotA) {
      throw new Error(
        "PubBug managed AI is not configured on this deployment yet.",
      );
    }
    if (input.tier === "standard") {
      const raw = await invokeManagedSlot(
        slotA,
        input.promptText,
        controller.signal,
      );
      const audit = parsePrivateAiAudit(raw, {
        runId: input.runId,
        strict: true, manuscriptText: input.manuscriptText,
        custodyClass: "pubbug-zero-retention",
        providerLabel: "PubBug Managed AI",
        modelsUsed: [slotA.label],
        focus: input.focus,
        durationMs: Date.now() - started,
      });
      return { audit, modelSummary: slotA.label };
    }

    const slotB = slots[1];
    if (!slotB) {
      throw new Error(
        "Cross-model blind audit requires two distinct server model families.",
      );
    }
    const [rawA, rawB] = await Promise.all([
      invokeManagedSlot(slotA, input.promptText, controller.signal),
      invokeManagedSlot(slotB, input.promptText, controller.signal),
    ]);
    const elapsed = Date.now() - started;
    const auditA = parsePrivateAiAudit(rawA, {
      strict: true, manuscriptText: input.manuscriptText,
      runId: `${input.runId}-a`,
      custodyClass: "pubbug-zero-retention",
      providerLabel: "PubBug Managed AI",
      modelsUsed: [slotA.label],
      focus: input.focus,
      durationMs: elapsed,
    });
    const auditB = parsePrivateAiAudit(rawB, {
      strict: true, manuscriptText: input.manuscriptText,
      runId: `${input.runId}-b`,
      custodyClass: "pubbug-zero-retention",
      providerLabel: "PubBug Managed AI",
      modelsUsed: [slotB.label],
      focus: input.focus,
      durationMs: elapsed,
    });
    const synthesized = synthesizeCrossModelAudit(auditA, auditB, input.runId);
    return {
      audit: synthesized,
      modelSummary: `${slotA.label} + ${slotB.label}`,
    };
  } finally {
    clearTimeout(timer);
  }
}
