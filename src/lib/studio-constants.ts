import { BUNDLED_MODEL_MANIFEST } from "./model-manifest";

export type CliProvider = "codex" | "claude" | "agy" | "gemini" | "grok" | "opencode" | "acp";
export type ApiProvider = "openai" | "anthropic" | "gemini-api" | "openrouter" | "custom";
export type Provider = CliProvider | ApiProvider;

export const CLI_PROVIDERS: readonly CliProvider[] = [
  "codex",
  "claude",
  "agy",
  "gemini",
  "grok",
  "opencode",
  "acp",
];

export const API_PROVIDERS: readonly ApiProvider[] = [
  "openai",
  "anthropic",
  "gemini-api",
  "openrouter",
  "custom",
];

export const PROVIDERS: readonly Provider[] = [
  ...CLI_PROVIDERS,
  ...API_PROVIDERS,
];

export function isApiProvider(p: Provider): p is ApiProvider {
  return (API_PROVIDERS as readonly string[]).includes(p);
}

export const PROVIDER_NAMES: Record<Provider, string> = {
  codex: "Codex",
  claude: "Claude Code",
  agy: "Antigravity",
  gemini: "Gemini CLI",
  grok: "Grok Build",
  opencode: "OpenCode",
  acp: "ACP Agent",
  openai: "OpenAI API",
  anthropic: "Anthropic API",
  "gemini-api": "Gemini API",
  openrouter: "OpenRouter",
  custom: "Ollama / Custom",
};

export const PROVIDER_SHORT: Record<Provider, string> = {
  codex: "Codex",
  claude: "Claude",
  agy: "Antigravity",
  gemini: "Gemini",
  grok: "Grok",
  opencode: "OpenCode",
  acp: "ACP",
  openai: "OpenAI",
  anthropic: "Anthropic",
  "gemini-api": "Gemini API",
  openrouter: "OpenRouter",
  custom: "Local LLM",
};

export const MODEL_OPTIONS: Record<Provider, { value: string; label: string }[]> =
  BUNDLED_MODEL_MANIFEST.models;
