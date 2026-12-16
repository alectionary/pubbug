import { z } from "zod";
import { DraftSchema, type Draft } from "./proof";

const MAX_ENCODED_CHARS = 24000;

export const StudioImportSchema = z.object({
  doi: z.string().max(120).default(""),
  title: z.string().max(300).optional(),
  text: z.string().max(12000).optional(),
  coverage: z.string().max(240).optional(),
  summary: z.string().min(1).max(4000),
  evidence: z.string().max(8000).default(""),
  limitations: z.string().max(3000).default(""),
  verdict: z.enum(["discrepancy", "clean", "needs_review"]).optional(),
  agent: z.string().max(80).optional(),
  mode: z.enum(["Audit", "Blind review", "Challenge", "Follow-up"]).optional(),
  draft: DraftSchema.optional(),
  drafts: z.array(DraftSchema).max(8).optional(),
});

export type StudioImportPayload = z.infer<typeof StudioImportSchema>;

function toBase64Url(json: string): string {
  const bytes = new TextEncoder().encode(json);
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i] ?? 0);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function fromBase64Url(encoded: string): string | null {
  const clean = encoded.trim();
  if (!clean || clean.length > MAX_ENCODED_CHARS) return null;
  if (!/^[A-Za-z0-9_-]+$/.test(clean)) return null;
  const padded = clean.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (clean.length % 4)) % 4);
  try {
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new TextDecoder().decode(bytes);
  } catch {
    return null;
  }
}

export function encodeDraftHandoff(draft: Draft, origin = "https://pubbug.org"): string {
  const encoded = toBase64Url(JSON.stringify(draft));
  if (encoded.length > MAX_ENCODED_CHARS) {
    return `${origin.replace(/\/+$/, "")}/contribute?doi=${encodeURIComponent(draft.doi)}`;
  }
  return `${origin.replace(/\/+$/, "")}/contribute#draft=${encoded}`;
}

export function decodeDraftHandoff(rawHash: string): Draft | null {
  const prefix = "#draft=";
  if (!rawHash.startsWith(prefix)) return null;
  const json = fromBase64Url(rawHash.slice(prefix.length));
  if (!json) return null;
  try {
    const parsed = DraftSchema.safeParse(JSON.parse(json));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function encodeStudioImport(
  payload: StudioImportPayload,
  origin = "https://pubbug.org",
): string {
  const encoded = toBase64Url(JSON.stringify(payload));
  if (encoded.length > MAX_ENCODED_CHARS) {
    const trimmed: StudioImportPayload = {
      ...payload,
      text: payload.text ? payload.text.slice(0, 2000) : undefined,
      evidence: payload.evidence.slice(0, 3000),
    };
    const compact = toBase64Url(JSON.stringify(trimmed));
    if (compact.length > MAX_ENCODED_CHARS) {
      return payload.doi
        ? `${origin.replace(/\/+$/, "")}/studio?q=${encodeURIComponent(payload.doi)}#load`
        : `${origin.replace(/\/+$/, "")}/studio`;
    }
    return `${origin.replace(/\/+$/, "")}/studio#import=${compact}`;
  }
  return `${origin.replace(/\/+$/, "")}/studio#import=${encoded}`;
}

export function decodeStudioImport(rawHash: string): StudioImportPayload | null {
  const prefix = "#import=";
  if (!rawHash.startsWith(prefix)) return null;
  const json = fromBase64Url(rawHash.slice(prefix.length));
  if (!json) return null;
  try {
    const parsed = StudioImportSchema.safeParse(JSON.parse(json));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
