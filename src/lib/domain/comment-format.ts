import {
  calculate,
  isProofMethod,
  isProofOperator,
  methods,
  type Proof,
  type ProofResult,
} from "../proof";
import { paperLink } from "../community-meta";
import { allowed, calculators } from "../tools";

export type VerifiedEmbeddedProof = {
  proof: Proof;
  label: string;
  result: ProofResult;
  workbenchHref: string;
  rawLine: string;
};

export type CommentBlock =
  | { id: string; kind: "proof"; check: VerifiedEmbeddedProof }
  | { id: string; kind: "quote"; lines: Array<{ id: string; text: string }> }
  | { id: string; kind: "list"; items: Array<{ id: string; text: string }> }
  | { id: string; kind: "paragraph"; text: string };

export type InlineToken =
  | { id: string; kind: "text"; value: string }
  | { id: string; kind: "code"; value: string }
  | { id: string; kind: "link"; label: string; href: string };

const PROOF_LINE_RE =
  /^\[PubBug check:\s*([a-zA-Z0-9]+)\s*\|\s*([^|\]]+)\|\s*(<=|>=|=|<|>)\s*\|\s*([^|\]]+)\]$/;

const INLINE_TOKEN_RE =
  /`([^`\n]{1,120})`|(\b10\.\d{4,9}\/[-._;()/:A-Za-z0-9]+)|(\bPMID:\d{5,9}\b)|(\bPMC\d{4,10}\b)|(\b(?:PB-\d+|BSN-[PS]-[A-Z0-9]{6,12})\b)/g;

export function formatEmbeddedProof(proof: Proof): string {
  return `[PubBug check: ${proof.method} | ${proof.inputs.join(", ")} | ${proof.operator} | ${proof.reported}]`;
}

export function buildWorkbenchHref(proof: Proof): string {
  const tool = calculators.find((item) => allowed(item).includes(proof.method));
  if (!tool) return "/tools";
  const payload = encodeURIComponent(
    JSON.stringify([proof.method, proof.inputs, proof.operator, proof.reported]),
  );
  return `/tools/${tool.slug}#check=${payload}`;
}

export function parseEmbeddedProof(line: string): VerifiedEmbeddedProof | null {
  const trimmed = line.trim();
  const match = trimmed.match(PROOF_LINE_RE);
  if (!match) return null;
  const [, methodRaw, inputsRaw, opRaw, reportedRaw] = match;
  if (!methodRaw || !inputsRaw || !opRaw || !reportedRaw) return null;
  if (!isProofMethod(methodRaw) || !isProofOperator(opRaw)) return null;
  const inputs = inputsRaw
    .split(",")
    .map((part) => Number(part.trim()));
  if (inputs.length === 0 || inputs.some((n) => !Number.isFinite(n))) {
    return null;
  }
  const reported = reportedRaw.trim();
  const proof: Proof = {
    method: methodRaw,
    inputs,
    operator: opRaw,
    reported,
  };
  try {
    const result = calculate(proof);
    return {
      proof,
      label: methods[methodRaw][0],
      result,
      workbenchHref: buildWorkbenchHref(proof),
      rawLine: trimmed,
    };
  } catch {
    return null;
  }
}

export function hasEmbeddedProof(body: string): boolean {
  if (!body.includes("[PubBug check:")) return false;
  return body.split("\n").some((line) => parseEmbeddedProof(line) !== null);
}

export function stripEmbeddedProofMarkers(body: string): string {
  if (!body.includes("[PubBug check:")) return body;
  const lines = body.replace(/\r\n?/g, "\n").split("\n");
  const kept: string[] = [];
  const fallbacks: string[] = [];
  for (const line of lines) {
    const parsed = parseEmbeddedProof(line);
    if (parsed) {
      fallbacks.push(
        `${parsed.label}: ${parsed.result.formula} → ${parsed.result.result} (reported ${parsed.proof.operator} ${parsed.proof.reported})`,
      );
    } else {
      kept.push(line);
    }
  }
  const prose = kept.join("\n").trim();
  return prose || fallbacks.join(" · ");
}

export function parseCommentBlocks(body: string): CommentBlock[] {
  const lines = body.replace(/\r\n?/g, "\n").split("\n");
  const blocks: CommentBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i] ?? "";
    if (!line.trim()) {
      i++;
      continue;
    }

    const proof = parseEmbeddedProof(line);
    if (proof) {
      blocks.push({ id: `proof:${i}:${proof.rawLine}`, kind: "proof", check: proof });
      i++;
      continue;
    }

    if (/^>\s?/.test(line)) {
      const start = i;
      const quoted: Array<{ id: string; text: string }> = [];
      while (i < lines.length && /^>\s?/.test(lines[i] ?? "")) {
        const text = (lines[i] ?? "").replace(/^>\s?/, "");
        quoted.push({ id: `q:${i}:${text.slice(0, 24)}`, text });
        i++;
      }
      blocks.push({ id: `quote:${start}`, kind: "quote", lines: quoted });
      continue;
    }

    if (/^[-*]\s+\S/.test(line)) {
      const start = i;
      const items: Array<{ id: string; text: string }> = [];
      while (i < lines.length && /^[-*]\s+\S/.test(lines[i] ?? "")) {
        const text = (lines[i] ?? "").replace(/^[-*]\s+/, "");
        items.push({ id: `li:${i}:${text.slice(0, 24)}`, text });
        i++;
      }
      blocks.push({ id: `list:${start}`, kind: "list", items });
      continue;
    }

    const start = i;
    const paraLines: string[] = [];
    while (i < lines.length) {
      const current = lines[i] ?? "";
      if (
        !current.trim() ||
        parseEmbeddedProof(current) !== null ||
        /^>\s?/.test(current) ||
        /^[-*]\s+\S/.test(current)
      ) {
        break;
      }
      paraLines.push(current);
      i++;
    }
    blocks.push({ id: `p:${start}`, kind: "paragraph", text: paraLines.join("\n") });
  }

  return blocks;
}

export function tokenizeInline(text: string): InlineToken[] {
  const tokens: InlineToken[] = [];
  let cursor = 0;

  for (const match of text.matchAll(INLINE_TOKEN_RE)) {
    const index = match.index ?? 0;
    if (index > cursor) {
      tokens.push({ id: `t:${cursor}`, kind: "text", value: text.slice(cursor, index) });
    }
    const [full, codeVal, doiRaw, pmidVal, pmcidVal, caseVal] = match;
    if (codeVal !== undefined) {
      tokens.push({ id: `c:${index}`, kind: "code", value: codeVal });
      cursor = index + full.length;
    } else if (doiRaw !== undefined) {
      const cleaned = doiRaw.replace(/[.,;)\]]+$/, "");
      const trailing = doiRaw.slice(cleaned.length);
      tokens.push({ id: `d:${index}`, kind: "link", label: cleaned, href: paperLink(cleaned) });
      if (trailing) tokens.push({ id: `dt:${index}`, kind: "text", value: trailing });
      cursor = index + full.length;
    } else if (pmidVal !== undefined) {
      tokens.push({ id: `pm:${index}`, kind: "link", label: pmidVal, href: paperLink(pmidVal) });
      cursor = index + full.length;
    } else if (pmcidVal !== undefined) {
      tokens.push({ id: `pmc:${index}`, kind: "link", label: pmcidVal, href: paperLink(pmcidVal) });
      cursor = index + full.length;
    } else if (caseVal !== undefined) {
      tokens.push({ id: `case:${index}`, kind: "link", label: caseVal, href: "/cases/" + caseVal });
      cursor = index + full.length;
    }
  }

  if (cursor < text.length) {
    tokens.push({ id: `t:${cursor}`, kind: "text", value: text.slice(cursor) });
  }

  return tokens.length > 0 ? tokens : [{ id: "t:0", kind: "text", value: text }];
}

export function buildTransformDisclosure(opts: {
  baseTransforms?: string | undefined;
  hasPanelB: boolean;
  flipBH: boolean;
  flipBV: boolean;
  rotateB: number;
  contrast: number;
  brightness: number;
  invert: boolean;
}): string {
  const parts: string[] = [];
  if (opts.baseTransforms?.trim()) parts.push(opts.baseTransforms.trim());
  if (opts.hasPanelB) parts.push("Side-by-side");
  if (Math.abs(opts.contrast - 1) >= 0.05) {
    parts.push(`Contrast ${opts.contrast.toFixed(1)}×`);
  }
  if (opts.brightness !== 0) {
    parts.push(`Brightness ${opts.brightness > 0 ? "+" : ""}${opts.brightness}%`);
  }
  if (opts.invert) parts.push("Inverted");
  if (opts.hasPanelB && opts.flipBH) parts.push("B flipped H");
  if (opts.hasPanelB && opts.flipBV) parts.push("B flipped V");
  if (opts.hasPanelB && opts.rotateB % 360 !== 0) {
    parts.push(`B rot ${opts.rotateB % 360}°`);
  }
  return parts.join(" · ").slice(0, 120);
}
