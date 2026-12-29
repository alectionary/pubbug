/**
 * Browser-pure WorkspaceStore contract, Web Crypto SHA-256 helpers, pure POSIX
 * relative-path utilities, and in-memory MemoryWorkspaceStore implementation.
 *
 * ZERO `node:*` imports and ZERO `Buffer` dependencies — runs identically in
 * browsers (IndexedDB / OPFS / FileSystemAccess adapters) and Node.js 22+.
 */
import type { WorkspaceStore } from "./types";

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder("utf-8");
const WINDOWS_DRIVE_RE = /^[A-Za-z]:/;

export function normalizeRelPath(relPath: string | null | undefined): string {
  return String(relPath || "")
    .replace(/\\/g, "/")
    .replace(/^\.\/+/, "")
    .replace(/^\/+/, "")
    .replace(/\/+/g, "/")
    .replace(/\/$/, "");
}

/**
 * Resolves a project-relative POSIX path strictly inside the workspace root.
 * Returns null if the path is empty, absolute, contains NUL bytes, or escapes root via `..`.
 */
export function resolveContainedRelPath(relPath: unknown): string | null {
  const raw = String(relPath ?? "").trim();
  if (!raw || raw.includes("\0")) return null;
  const slashNorm = raw.replace(/\\/g, "/");
  if (slashNorm.startsWith("/") || WINDOWS_DRIVE_RE.test(slashNorm)) {
    return null;
  }
  const parts: string[] = [];
  for (const seg of slashNorm.split("/")) {
    if (!seg || seg === ".") continue;
    if (seg === "..") {
      if (parts.length === 0) return null;
      parts.pop();
    } else {
      parts.push(seg);
    }
  }
  return parts.length > 0 ? parts.join("/") : null;
}

export function basenameRel(relPath: string | null | undefined): string {
  const norm = normalizeRelPath(relPath);
  if (!norm) return "";
  const idx = norm.lastIndexOf("/");
  return idx >= 0 ? norm.slice(idx + 1) : norm;
}

export function extnameRel(relPath: string | null | undefined): string {
  const base = basenameRel(relPath);
  if (!base) return "";
  const dot = base.lastIndexOf(".");
  return dot > 0 ? base.slice(dot) : "";
}

export function toBase64UrlUtf8(text: unknown): string {
  const bytes = textEncoder.encode(String(text ?? ""));
  let binary = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function utf8ByteLength(text: unknown): number {
  return textEncoder.encode(String(text ?? "")).byteLength;
}

export async function sha256Bytes(bytes: Uint8Array | ArrayBuffer | string): Promise<string> {
  let view: Uint8Array<ArrayBuffer>;
  if (bytes instanceof Uint8Array) {
    // Copy into an exact ArrayBuffer-backed Uint8Array so subtle.digest hashes only the slice
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    view = copy;
  } else if (bytes instanceof ArrayBuffer) {
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(new Uint8Array(bytes));
    view = copy;
  } else {
    const encoded = textEncoder.encode(String(bytes ?? ""));
    const copy = new Uint8Array(encoded.byteLength);
    copy.set(encoded);
    view = copy;
  }
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error("Web Crypto API (globalThis.crypto.subtle) is unavailable in this runtime.");
  }
  const digest = await subtle.digest("SHA-256", view);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function sha256TextAsync(text: unknown): Promise<string> {
  return sha256Bytes(textEncoder.encode(String(text ?? "")));
}

export function isWorkspaceStore(candidate: unknown): candidate is WorkspaceStore {
  if (!candidate || typeof candidate !== "object") return false;
  const obj = candidate as Record<string, unknown>;
  return (
    typeof obj.exists === "function" &&
    typeof obj.readBytes === "function" &&
    typeof obj.readText === "function"
  );
}

export type InitialFilesInput =
  | Map<string, string | Uint8Array | ArrayBuffer>
  | Record<string, string | Uint8Array | ArrayBuffer>;

/**
 * Pure in-memory WorkspaceStore (mirrors browser Tier 1 IndexedDB / Tier 2
 * FileSystemDirectoryHandle snapshots with zero Node.js dependencies).
 */
export class MemoryWorkspaceStore implements WorkspaceStore {
  private readonly files = new Map<string, Uint8Array>();

  constructor(initialFiles: InitialFilesInput = {}) {
    if (initialFiles instanceof Map) {
      for (const [k, v] of initialFiles.entries()) {
        this.setFile(k, v);
      }
    } else if (initialFiles && typeof initialFiles === "object") {
      for (const [k, v] of Object.entries(initialFiles)) {
        this.setFile(k, v);
      }
    }
  }

  setFile(relPath: string, content: string | Uint8Array | ArrayBuffer): void {
    const key = resolveContainedRelPath(relPath);
    if (!key) {
      throw new Error(`Workspace path escapes root or is invalid: "${relPath}"`);
    }
    if (content instanceof Uint8Array) {
      this.files.set(key, content.slice());
    } else if (content instanceof ArrayBuffer) {
      this.files.set(key, new Uint8Array(content.slice(0)));
    } else {
      this.files.set(key, textEncoder.encode(String(content ?? "")));
    }
  }

  deleteFile(relPath: string): boolean {
    const key = resolveContainedRelPath(relPath);
    return key ? this.files.delete(key) : false;
  }

  hasSync(relPath: string): boolean {
    const key = resolveContainedRelPath(relPath);
    return key ? this.files.has(key) : false;
  }

  async exists(relPath: string): Promise<boolean> {
    return this.hasSync(relPath);
  }

  async readBytes(relPath: string): Promise<Uint8Array | null> {
    const key = resolveContainedRelPath(relPath);
    const hit = key ? this.files.get(key) : undefined;
    return hit ? hit.slice() : null;
  }

  async readText(relPath: string): Promise<string | null> {
    const key = resolveContainedRelPath(relPath);
    const hit = key ? this.files.get(key) : undefined;
    return hit ? textDecoder.decode(hit) : null;
  }

  async writeText(relPath: string, content: string): Promise<void> {
    this.setFile(relPath, String(content ?? ""));
  }

  async writeBytes(relPath: string, bytes: Uint8Array): Promise<void> {
    this.setFile(relPath, bytes);
  }

  async listFiles(): Promise<string[]> {
    return [...this.files.keys()].toSorted();
  }

  async sha256(relPath: string): Promise<string | null> {
    const bytes = await this.readBytes(relPath);
    return bytes ? sha256Bytes(bytes) : null;
  }
}
