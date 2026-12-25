import { z } from "zod";

export const PROVIDER_IDS = [
  "codex",
  "claude",
  "agy",
  "gemini",
  "grok",
  "opencode",
  "acp",
  "openai",
  "anthropic",
  "gemini-api",
  "openrouter",
  "custom",
] as const;

export type ProviderId = (typeof PROVIDER_IDS)[number];

export const COMPATIBILITY_STATUSES = [
  "supported",
  "graceful",
  "unsupported",
  "broken",
  "unknown",
] as const;

export type CompatibilityStatus = (typeof COMPATIBILITY_STATUSES)[number];

export type CompatibilityRange = {
  range: string;
  status: CompatibilityStatus;
  message?: string | undefined;
};

export type ProviderCompatibilityPolicy = {
  recommendedRange: string;
  ranges: CompatibilityRange[];
  fallbackStatus?: CompatibilityStatus | undefined;
  fallbackMessage?: string | undefined;
};

export type ModelOption = {
  value: string;
  label: string;
};

export type ModelManifest = {
  version: number;
  updatedAt: string;
  models: Record<ProviderId, ModelOption[]>;
  compatibility: Partial<Record<ProviderId, ProviderCompatibilityPolicy | undefined>>;
};

export const ProviderIdSchema = z.enum(PROVIDER_IDS);

export const CompatibilityStatusSchema = z.enum(COMPATIBILITY_STATUSES);

export const CompatibilityRangeSchema = z.object({
  range: z.string().min(1),
  status: CompatibilityStatusSchema,
  message: z.string().optional(),
});

export const ProviderCompatibilityPolicySchema = z.object({
  recommendedRange: z.string().min(1),
  ranges: z.array(CompatibilityRangeSchema),
  fallbackStatus: CompatibilityStatusSchema.optional(),
  fallbackMessage: z.string().optional(),
});

export const ModelOptionSchema = z.object({
  value: z.string(),
  label: z.string().min(1),
});

export const ModelManifestSchema = z.object({
  version: z.number().int().positive(),
  updatedAt: z
    .string()
    .refine((value) => Number.isFinite(Date.parse(value)), {
      message: "Invalid updatedAt timestamp",
    }),
  models: z.object({
    codex: z.array(ModelOptionSchema),
    claude: z.array(ModelOptionSchema),
    agy: z.array(ModelOptionSchema),
    gemini: z.array(ModelOptionSchema),
    grok: z.array(ModelOptionSchema),
    opencode: z.array(ModelOptionSchema),
    acp: z.array(ModelOptionSchema),
    openai: z.array(ModelOptionSchema),
    anthropic: z.array(ModelOptionSchema),
    "gemini-api": z.array(ModelOptionSchema),
    openrouter: z.array(ModelOptionSchema),
    custom: z.array(ModelOptionSchema),
  }),
  compatibility: z.object({
    codex: ProviderCompatibilityPolicySchema.optional(),
    claude: ProviderCompatibilityPolicySchema.optional(),
    agy: ProviderCompatibilityPolicySchema.optional(),
    gemini: ProviderCompatibilityPolicySchema.optional(),
    grok: ProviderCompatibilityPolicySchema.optional(),
    opencode: ProviderCompatibilityPolicySchema.optional(),
    acp: ProviderCompatibilityPolicySchema.optional(),
    openai: ProviderCompatibilityPolicySchema.optional(),
    anthropic: ProviderCompatibilityPolicySchema.optional(),
    "gemini-api": ProviderCompatibilityPolicySchema.optional(),
    openrouter: ProviderCompatibilityPolicySchema.optional(),
    custom: ProviderCompatibilityPolicySchema.optional(),
  }),
});

export const BUNDLED_MODEL_MANIFEST: ModelManifest = {
  version: 1,
  updatedAt: "2026-12-17T00:00:00Z",
  models: {
    codex: [
      { value: "", label: "CLI default" },
      { value: "gpt-5.4", label: "gpt-5.4" },
      { value: "gpt-5.3-codex", label: "gpt-5.3-codex" },
      { value: "o3", label: "o3" },
    ],
    claude: [
      { value: "", label: "CLI default" },
      { value: "claude-opus-4-6", label: "Opus 4.6" },
      { value: "claude-sonnet-4-6", label: "Sonnet 4.6" },
      { value: "sonnet", label: "sonnet (alias)" },
      { value: "opus", label: "opus (alias)" },
    ],
    agy: [
      { value: "", label: "CLI default" },
      { value: "gemini-4-hydrogen-medium", label: "Gemini 4 Hydrogen (Medium)" },
      { value: "gemini-4-carbon-high", label: "Gemini 4 Carbon (High · paid)" },
      { value: "gemini-4-neon-high", label: "Gemini 4 Neon (High · paid)" },
    ],
    gemini: [
      { value: "", label: "CLI default" },
      { value: "gemini-2.5-pro", label: "Gemini 2.5 Pro" },
      { value: "gemini-2.5-flash", label: "Gemini 2.5 Flash" },
    ],
    grok: [
      { value: "", label: "CLI default" },
      { value: "grok-4.7", label: "Grok 4.7" },
      { value: "grok-code-fast-1", label: "Grok Code Fast 1" },
      { value: "grok-4-latest", label: "Grok 4 Latest" },
    ],
    opencode: [
      { value: "", label: "CLI default" },
      { value: "anthropic/claude-sonnet-4-6", label: "Claude Sonnet 4.6" },
      { value: "openai/gpt-5.4", label: "GPT-5.4" },
    ],
    acp: [{ value: "", label: "Agent default" }],
    openai: [
      { value: "gpt-5.4", label: "gpt-5.4" },
      { value: "gpt-4.1", label: "gpt-4.1" },
      { value: "o3", label: "o3" },
      { value: "gpt-4o", label: "gpt-4o" },
    ],
    anthropic: [
      { value: "claude-sonnet-4-6", label: "Claude Sonnet 4.6" },
      { value: "claude-opus-4-6", label: "Claude Opus 4.6" },
      { value: "claude-haiku-4-5-20251001", label: "Claude Haiku 4.5" },
    ],
    "gemini-api": [
      { value: "gemini-2.5-pro", label: "Gemini 2.5 Pro" },
      { value: "gemini-2.5-flash", label: "Gemini 2.5 Flash" },
    ],
    openrouter: [
      { value: "anthropic/claude-sonnet-4.6", label: "Claude Sonnet 4.6" },
      { value: "openai/gpt-5.4", label: "GPT-5.4" },
      { value: "google/gemini-2.5-pro", label: "Gemini 2.5 Pro" },
      { value: "deepseek/deepseek-r1", label: "DeepSeek R1" },
    ],
    custom: [
      { value: "qwen2.5:14b", label: "qwen2.5:14b" },
      { value: "llama3.3", label: "llama3.3" },
      { value: "deepseek-r1:14b", label: "deepseek-r1:14b" },
    ],
  },
  compatibility: {
    codex: {
      recommendedRange: ">=0.100.0",
      ranges: [
        { range: ">=0.100.0", status: "supported" },
        {
          range: ">=0.70.0 <0.100.0",
          status: "graceful",
          message:
            "Older Codex CLI detected. Update to >=0.100.0 for full read-only sandbox flags.",
        },
        {
          range: "<0.70.0",
          status: "unsupported",
          message:
            "Codex CLI <0.70.0 lacks required tool-free exec flags. Update codex before running.",
        },
      ],
    },
    claude: {
      recommendedRange: ">=1.0.0",
      ranges: [
        { range: ">=1.0.0", status: "supported" },
        {
          range: "<1.0.0",
          status: "unsupported",
          message:
            "Claude Code <1.0.0 lacks required stream-json and --tools flags. Update claude before running.",
        },
      ],
    },
    agy: {
      recommendedRange: ">=0.1.0",
      ranges: [
        { range: ">=0.1.0", status: "supported" },
        {
          range: "<0.1.0",
          status: "graceful",
          message:
            "Pre-release Antigravity CLI detected. Verify --sandbox and --settings support.",
        },
      ],
    },
    gemini: {
      recommendedRange: ">=0.1.0",
      ranges: [
        { range: ">=0.1.0", status: "supported" },
        {
          range: "<0.1.0",
          status: "unsupported",
          message:
            "Gemini CLI <0.1.0 lacks stream-json output. Update gemini before running.",
        },
      ],
    },
    grok: {
      recommendedRange: ">=0.1.0",
      ranges: [
        { range: ">=0.1.0", status: "supported" },
        {
          range: "<0.1.0",
          status: "graceful",
          message:
            "Older Grok Build CLI detected. Update to >=0.1.0 for read-only sandbox and streaming-json support.",
        },
      ],
    },
    opencode: {
      recommendedRange: ">=0.1.0",
      ranges: [
        { range: ">=0.1.0", status: "supported" },
        {
          range: "<0.1.0",
          status: "graceful",
          message:
            "Older OpenCode CLI detected. Update to >=0.1.0 for JSON event streaming.",
        },
      ],
    },
  },
};

const SEMVER_EXTRACT_RE =
  /(?:^|[\s/])v?(\d+)\.(\d+)\.(\d+)(?:[-+][0-9A-Za-z.-]+)?(?=$|\s)/;
const COMPARATOR_RE = /^(>=|<=|>|<|=)?(v?\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?)$/;
const OPERATOR_SPACE_RE = /([<>]=?|=)\s+/g;

function isProviderId(value: string): value is ProviderId {
  return (PROVIDER_IDS as readonly string[]).includes(value);
}

export function parseSemver(raw: string): [number, number, number] | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const match = SEMVER_EXTRACT_RE.exec(trimmed);
  if (!match) return null;
  const majorRaw = match[1];
  const minorRaw = match[2];
  const patchRaw = match[3];
  if (majorRaw === undefined || minorRaw === undefined || patchRaw === undefined) {
    return null;
  }
  const major = Number.parseInt(majorRaw, 10);
  const minor = Number.parseInt(minorRaw, 10);
  const patch = Number.parseInt(patchRaw, 10);
  if (
    !Number.isSafeInteger(major) ||
    !Number.isSafeInteger(minor) ||
    !Number.isSafeInteger(patch)
  ) {
    return null;
  }
  return [major, minor, patch];
}

export function compareSemver(
  a: [number, number, number],
  b: [number, number, number],
): number {
  if (a[0] !== b[0]) return a[0] < b[0] ? -1 : 1;
  if (a[1] !== b[1]) return a[1] < b[1] ? -1 : 1;
  if (a[2] !== b[2]) return a[2] < b[2] ? -1 : 1;
  return 0;
}

function satisfiesComparator(
  version: [number, number, number],
  token: string,
): boolean {
  if (token === "*") return true;
  const match = COMPARATOR_RE.exec(token);
  if (!match) return false;
  const operator = match[1] ?? "=";
  const targetRaw = match[2];
  if (targetRaw === undefined) return false;
  const target = parseSemver(targetRaw);
  if (!target) return false;
  const cmp = compareSemver(version, target);
  switch (operator) {
    case ">=":
      return cmp >= 0;
    case ">":
      return cmp > 0;
    case "<=":
      return cmp <= 0;
    case "<":
      return cmp < 0;
    case "=":
      return cmp === 0;
    default:
      return false;
  }
}

export function satisfiesSemverRange(version: string, range: string): boolean {
  const parsedVersion = parseSemver(version);
  if (!parsedVersion) return false;
  const trimmedRange = range.trim();
  if (!trimmedRange) return false;
  const branches = trimmedRange.split("||");
  for (const rawBranch of branches) {
    const branch = rawBranch.trim().replace(OPERATOR_SPACE_RE, "$1");
    if (!branch) continue;
    const tokens = branch.split(/\s+/);
    if (tokens.every((token) => satisfiesComparator(parsedVersion, token))) {
      return true;
    }
  }
  return false;
}

export function resolveCliCompatibility(
  manifest: ModelManifest,
  provider: string,
  version: string | null | undefined,
): {
  status: CompatibilityStatus;
  message: string | null;
  recommendedRange: string | null;
} {
  if (!isProviderId(provider)) {
    return { status: "unknown", message: null, recommendedRange: null };
  }
  const policy = manifest.compatibility[provider];
  if (!policy) {
    return { status: "unknown", message: null, recommendedRange: null };
  }
  if (!version || !parseSemver(version)) {
    return {
      status: "unknown",
      message: null,
      recommendedRange: policy.recommendedRange,
    };
  }
  for (const entry of policy.ranges) {
    if (satisfiesSemverRange(version, entry.range)) {
      return {
        status: entry.status,
        message: entry.message ?? null,
        recommendedRange: policy.recommendedRange,
      };
    }
  }
  return {
    status: policy.fallbackStatus ?? "unknown",
    message: policy.fallbackMessage ?? null,
    recommendedRange: policy.recommendedRange,
  };
}

export function selectNewerManifest(
  bundled: ModelManifest,
  remote: unknown,
): ModelManifest {
  const parsed = ModelManifestSchema.safeParse(remote);
  if (!parsed.success) return bundled;
  const remoteTime = Date.parse(parsed.data.updatedAt);
  const bundledTime = Date.parse(bundled.updatedAt);
  if (
    Number.isFinite(remoteTime) &&
    Number.isFinite(bundledTime) &&
    remoteTime > bundledTime
  ) {
    return parsed.data;
  }
  return bundled;
}
