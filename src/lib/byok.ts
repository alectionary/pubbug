export type ByokProvider =
  | "openai"
  | "anthropic"
  | "gemini-api"
  | "openrouter"
  | "custom";

export interface ByokConfig {
  provider: ByokProvider;
  apiKey: string;
  model: string;
  baseUrl?: string | undefined;
  persist: boolean;
}

export interface ByokProviderMeta {
  id: ByokProvider;
  label: string;
  shortLabel: string;
  keyPlaceholder: string;
  keyHint: string;
  defaultModel: string;
  models: { value: string; label: string }[];
  requiresKey: boolean;
  defaultBaseUrl?: string;
}

export const BYOK_PROVIDERS: readonly ByokProviderMeta[] = [
  {
    id: "openai",
    label: "OpenAI API",
    shortLabel: "OpenAI",
    keyPlaceholder: "sk-...",
    keyHint: "Calls api.openai.com directly from your browser.",
    defaultModel: "gpt-5.4",
    models: [
      { value: "gpt-5.4", label: "gpt-5.4" },
      { value: "gpt-4.1", label: "gpt-4.1" },
      { value: "o3", label: "o3" },
      { value: "gpt-4o", label: "gpt-4o" },
    ],
    requiresKey: true,
  },
  {
    id: "anthropic",
    label: "Anthropic API",
    shortLabel: "Anthropic",
    keyPlaceholder: "sk-ant-...",
    keyHint: "Calls api.anthropic.com directly from your browser.",
    defaultModel: "claude-sonnet-4-6",
    models: [
      { value: "claude-sonnet-4-6", label: "Claude Sonnet 4.6" },
      { value: "claude-opus-4-6", label: "Claude Opus 4.6" },
      { value: "claude-haiku-4-5-20251001", label: "Claude Haiku 4.5" },
    ],
    requiresKey: true,
  },
  {
    id: "gemini-api",
    label: "Google Gemini API",
    shortLabel: "Gemini API",
    keyPlaceholder: "AIza...",
    keyHint: "Calls generativelanguage.googleapis.com directly from your browser.",
    defaultModel: "gemini-4-neon",
    models: [
      { value: "gemini-4-neon", label: "Gemini 4 Neon" },
      { value: "gemini-2.5-pro", label: "Gemini 2.5 Pro" },
      { value: "gemini-2.5-flash", label: "Gemini 2.5 Flash" },
    ],
    requiresKey: true,
  },
  {
    id: "openrouter",
    label: "OpenRouter",
    shortLabel: "OpenRouter",
    keyPlaceholder: "sk-or-...",
    keyHint: "One key for Claude, GPT, Gemini, DeepSeek, and open models.",
    defaultModel: "anthropic/claude-sonnet-4.6",
    models: [
      { value: "anthropic/claude-sonnet-4.6", label: "Claude Sonnet 4.6" },
      { value: "openai/gpt-5.4", label: "GPT-5.4" },
      { value: "google/gemini-2.5-pro", label: "Gemini 2.5 Pro" },
      { value: "deepseek/deepseek-r1", label: "DeepSeek R1" },
    ],
    requiresKey: true,
  },
  {
    id: "custom",
    label: "Ollama / OpenAI-compatible",
    shortLabel: "Local / Custom",
    keyPlaceholder: "Optional API key",
    keyHint: "Works with Ollama (http://127.0.0.1:11434/v1), LM Studio, or vLLM.",
    defaultModel: "qwen2.5:14b",
    models: [
      { value: "qwen2.5:14b", label: "qwen2.5:14b" },
      { value: "llama3.3", label: "llama3.3" },
      { value: "deepseek-r1:14b", label: "deepseek-r1:14b" },
    ],
    requiresKey: false,
    defaultBaseUrl: "http://127.0.0.1:11434/v1",
  },
] as const;

const STORAGE_KEY = "pubbug-byok-v1";

const DEFAULT_BYOK_META: ByokProviderMeta = {
  id: "openai",
  label: "OpenAI API",
  shortLabel: "OpenAI",
  keyPlaceholder: "sk-...",
  keyHint: "Calls api.openai.com directly from your browser.",
  defaultModel: "gpt-5.4",
  models: [
    { value: "gpt-5.4", label: "gpt-5.4" },
    { value: "gpt-4.1", label: "gpt-4.1" },
    { value: "o3", label: "o3" },
    { value: "gpt-4o", label: "gpt-4o" },
  ],
  requiresKey: true,
};

export function getByokMeta(provider: ByokProvider): ByokProviderMeta {
  return BYOK_PROVIDERS.find((p) => p.id === provider) ?? DEFAULT_BYOK_META;
}

export function isByokProvider(value: string): value is ByokProvider {
  return BYOK_PROVIDERS.some((p) => p.id === value);
}

function parseSavedMap(raw: string | null): Partial<Record<ByokProvider, ByokConfig>> {
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out: Partial<Record<ByokProvider, ByokConfig>> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (!isByokProvider(k) || !v || typeof v !== "object" || Array.isArray(v)) continue;
      const rec = v as Record<string, unknown>;
      const apiKey = typeof rec.apiKey === "string" ? rec.apiKey : "";
      const model = typeof rec.model === "string" ? rec.model : getByokMeta(k).defaultModel;
      const baseUrl = typeof rec.baseUrl === "string" && rec.baseUrl.trim() ? rec.baseUrl.trim() : undefined;
      const persist = Boolean(rec.persist);
      out[k] = {
        provider: k,
        apiKey,
        model,
        ...(baseUrl !== undefined ? { baseUrl } : {}),
        persist,
      };
    }
    return out;
  } catch {
    return {};
  }
}

export function loadByokConfigs(): Partial<Record<ByokProvider, ByokConfig>> {
  if (typeof window === "undefined") return {};
  let local: Partial<Record<ByokProvider, ByokConfig>> = {};
  let session: Partial<Record<ByokProvider, ByokConfig>> = {};
  try {
    local = parseSavedMap(window.localStorage.getItem(STORAGE_KEY));
  } catch {}
  try {
    session = parseSavedMap(window.sessionStorage.getItem(STORAGE_KEY));
  } catch {}
  return { ...local, ...session };
}

export function saveByokConfig(config: ByokConfig): Partial<Record<ByokProvider, ByokConfig>> {
  if (typeof window === "undefined") return { [config.provider]: config };
  try {
    const local = parseSavedMap(window.localStorage.getItem(STORAGE_KEY));
    const session = parseSavedMap(window.sessionStorage.getItem(STORAGE_KEY));
    if (config.persist) {
      local[config.provider] = config;
      delete session[config.provider];
    } else {
      session[config.provider] = config;
      delete local[config.provider];
    }
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(local));
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(session));
  } catch {}
  return loadByokConfigs();
}

export function removeByokConfig(provider: ByokProvider): Partial<Record<ByokProvider, ByokConfig>> {
  if (typeof window === "undefined") return {};
  try {
    const local = parseSavedMap(window.localStorage.getItem(STORAGE_KEY));
    const session = parseSavedMap(window.sessionStorage.getItem(STORAGE_KEY));
    delete local[provider];
    delete session[provider];
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(local));
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(session));
  } catch {}
  return loadByokConfigs();
}

function normalizeCustomBase(raw?: string): string {
  const value = (raw || "http://127.0.0.1:11434/v1").trim().replace(/\/+$/, "");
  const url = new URL(value);
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (url.protocol !== "https:" && !(local && url.protocol === "http:")) {
    throw Error("Use HTTPS for remote models or HTTP on localhost.");
  }
  if (url.username || url.password || url.search || url.hash) {
    throw Error("Use a base URL without credentials, query parameters or fragments.");
  }
  if (/^(?:.*\.)?pubbug\.org\.?$/i.test(url.hostname) || (typeof window !== "undefined" && url.origin === window.location.origin)) {
    throw Error("Choose a model endpoint outside PubBug.");
  }
  return url.href.replace(/\/+$/, "");
}

async function readErrorText(res: Response): Promise<string> {
  try {
    const text = await res.text();
    try {
      const json = JSON.parse(text) as { error?: { message?: string } | string; message?: string };
      if (typeof json.error === "string") return json.error;
      if (json.error && typeof json.error.message === "string") return json.error.message;
      if (typeof json.message === "string") return json.message;
    } catch {}
    return text.slice(0, 260) || `HTTP ${res.status}`;
  } catch {
    return `HTTP ${res.status}`;
  }
}

function formatFetchFailure(provider: ByokProvider, err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (/abort/i.test(msg)) return "Stopped";
  if (provider === "custom" && /failed to fetch|networkerror|load failed/i.test(msg)) {
    return "Could not reach your local endpoint. Check that Ollama/LM Studio is running and allows browser CORS (e.g. OLLAMA_ORIGINS=https://pubbug.org).";
  }
  return msg || "Request failed. Check your API key, model name, and network.";
}

async function consumeSseLines(
  res: Response,
  onEvent: (data: string) => void,
): Promise<void> {
  if (!res.body) return;
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += value;
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      if (!line.startsWith("data:")) continue;
      const data = line.slice(5).trim();
      if (!data || data === "[DONE]") continue;
      onEvent(data);
    }
  }
}

export async function runByokStream(
  config: ByokConfig,
  promptText: string,
  callbacks: {
    onProgress: (message: string) => void;
    onDelta: (chunk: string) => void;
  },
  signal?: AbortSignal,
): Promise<string> {
  const meta = getByokMeta(config.provider);
  const model = config.model.trim() || meta.defaultModel;
  const apiKey = config.apiKey.trim();
  if (meta.requiresKey && !apiKey) {
    throw Error(`Enter your ${meta.label} key in Connect agents first.`);
  }

  callbacks.onProgress(`Connecting directly to ${meta.label} (${model})`);
  let output = "";
  let lastProgress = 0;
  const pushChunk = (chunk: string) => {
    if (!chunk) return;
    output += chunk;
    callbacks.onDelta(chunk);
    if (Date.now() - lastProgress > 2500) {
      callbacks.onProgress("Writing the audit report");
      lastProgress = Date.now();
    }
  };

  try {
    if (config.provider === "anthropic") {
      const res = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        redirect: "error",
        credentials: "omit",
        referrerPolicy: "no-referrer",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": apiKey,
          "anthropic-version": "2023-06-01",
          "anthropic-dangerous-direct-browser-access": "true",
        },
        body: JSON.stringify({
          model,
          max_tokens: 4096,
          stream: true,
          messages: [{ role: "user", content: promptText }],
        }),
        ...(signal ? { signal } : {}),
      });
      if (!res.ok) {
        throw Error(`Anthropic (${res.status}): ${await readErrorText(res)}`);
      }
      callbacks.onProgress("Agent started · examining supplied evidence");
      await consumeSseLines(res, (data) => {
        try {
          const parsed = JSON.parse(data) as {
            type?: string;
            delta?: { type?: string; text?: string };
            error?: { message?: string };
          };
          if (parsed.type === "error" && parsed.error?.message) {
            throw Error(parsed.error.message);
          }
          if (parsed.type === "content_block_delta" && parsed.delta?.type === "text_delta" && parsed.delta.text) {
            pushChunk(parsed.delta.text);
          }
        } catch (e) {
          if (e instanceof Error && !/JSON/i.test(e.message)) throw e;
        }
      });
    } else if (config.provider === "gemini-api") {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`;
      const res = await fetch(url, {
        method: "POST",
        redirect: "error",
        credentials: "omit",
        referrerPolicy: "no-referrer",
        headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ text: promptText }] }],
          generationConfig: { responseMimeType: "application/json" },
        }),
        ...(signal ? { signal } : {}),
      });
      if (!res.ok) {
        throw Error(`Gemini (${res.status}): ${await readErrorText(res)}`);
      }
      callbacks.onProgress("Agent started · examining supplied evidence");
      await consumeSseLines(res, (data) => {
        try {
          const parsed = JSON.parse(data) as {
            candidates?: Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> } }>;
          };
          const parts = parsed.candidates?.[0]?.content?.parts || [];
          for (const part of parts) {
            if (!part.thought && typeof part.text === "string") pushChunk(part.text);
          }
        } catch {}
      });
    } else {
      const endpoint =
        config.provider === "openai"
          ? "https://api.openai.com/v1/chat/completions"
          : config.provider === "openrouter"
            ? "https://openrouter.ai/api/v1/chat/completions"
            : `${normalizeCustomBase(config.baseUrl)}/chat/completions`;
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      };
      if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
      if (config.provider === "openrouter") {
        headers["HTTP-Referer"] = "https://pubbug.org";
        headers["X-Title"] = "PubBug Audit Studio";
      }
      const res = await fetch(endpoint, {
        method: "POST",
        redirect: "error",
        credentials: "omit",
        referrerPolicy: "no-referrer",
        headers,
        body: JSON.stringify({
          model,
          ...(config.provider === "openai" ? { store: false } : {}),
          stream: true,
          messages: [{ role: "user", content: promptText }],
        }),
        ...(signal ? { signal } : {}),
      });
      if (!res.ok) {
        throw Error(`${meta.shortLabel} (${res.status}): ${await readErrorText(res)}`);
      }
      callbacks.onProgress("Agent started · examining supplied evidence");
      const contentType = res.headers.get("content-type") || "";
      if (contentType.includes("application/json")) {
        const json = (await res.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        const content = json.choices?.[0]?.message?.content || "";
        if (content) pushChunk(content);
      } else {
        await consumeSseLines(res, (data) => {
          try {
            const parsed = JSON.parse(data) as {
              choices?: Array<{ delta?: { content?: string } }>;
            };
            const chunk = parsed.choices?.[0]?.delta?.content;
            if (typeof chunk === "string") pushChunk(chunk);
          } catch {}
        });
      }
    }
  } catch (err) {
    throw Error(formatFetchFailure(config.provider, err), { cause: err });
  }

  if (!output.trim()) {
    throw Error(`${meta.label} returned an empty response. Check the model name and quota.`);
  }
  callbacks.onProgress("Received agent response");
  return output;
}

export async function testByokConnection(
  config: ByokConfig,
  signal?: AbortSignal,
): Promise<{ ok: true; model: string } | { ok: false; error: string }> {
  const meta = getByokMeta(config.provider);
  const model = config.model.trim() || meta.defaultModel;
  try {
    const out = await runByokStream(
      { ...config, model },
      'Return only this exact JSON: {"ok":true}',
      { onProgress: () => {}, onDelta: () => {} },
      signal,
    );
    if (!out.trim()) return { ok: false, error: "Empty response from provider." };
    return { ok: true, model };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Connection test failed." };
  }
}
