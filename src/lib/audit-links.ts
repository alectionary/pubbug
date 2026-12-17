import { PROVIDER_IDS, type ProviderId } from "./model-manifest";

export const ALLOWED_PLAYBOOKS = [
  "full",
  "presubmit",
  "referee",
  "tables",
  "stats",
  "ml",
  "methods",
  "blind",
  "challenge",
  "followup",
] as const;

export type AuditLinkPlaybook = (typeof ALLOWED_PLAYBOOKS)[number];

export const ALLOWED_WORKFLOWS = [
  "presubmit",
  "peer-review",
  "audit",
] as const;

export type AuditLinkWorkflow = (typeof ALLOWED_WORKFLOWS)[number];

export type AuditLinkParams = {
  doi?: string | undefined;
  q?: string | undefined;
  playbook?: AuditLinkPlaybook | undefined;
  focus?: string | undefined;
  provider?: ProviderId | undefined;
  model?: string | undefined;
  workflow?: AuditLinkWorkflow | undefined;
};

const MAX_FOCUS_LENGTH = 2000;
const MODEL_ID_RE = /^[a-zA-Z0-9._:/-]{1,96}$/;
const MAX_MODEL_LENGTH = 96;
const MAX_DOI_LENGTH = 256;
const MAX_QUERY_LENGTH = 500;

const ZERO_WIDTH_RE = /[\u200B-\u200F\u2060-\u2064\uFEFF\u00AD]/g;
const BIDI_OVERRIDE_RE = /[\u202A-\u202E\u2066-\u2069]/g;
const UNICODE_TAG_RE = /[\u{E0000}-\u{E007F}]/gu;

function isAllowedPlaybook(value: string): value is AuditLinkPlaybook {
  return (ALLOWED_PLAYBOOKS as readonly string[]).includes(value);
}

function isAllowedProvider(value: string): value is ProviderId {
  return (PROVIDER_IDS as readonly string[]).includes(value);
}

function isAllowedWorkflow(value: string): value is AuditLinkWorkflow {
  return (ALLOWED_WORKFLOWS as readonly string[]).includes(value);
}

export function scrubInvisibleUnicode(input: string): {
  text: string;
  strippedCount: number;
  kinds: string[];
} {
  let strippedCount = 0;
  const kinds: string[] = [];

  let zeroWidthCount = 0;
  let text = input.replace(ZERO_WIDTH_RE, () => {
    zeroWidthCount += 1;
    return "";
  });
  if (zeroWidthCount > 0) {
    strippedCount += zeroWidthCount;
    kinds.push("zero-width");
  }

  let bidiCount = 0;
  text = text.replace(BIDI_OVERRIDE_RE, () => {
    bidiCount += 1;
    return "";
  });
  if (bidiCount > 0) {
    strippedCount += bidiCount;
    kinds.push("bidi-override");
  }

  let tagCount = 0;
  text = text.replace(UNICODE_TAG_RE, () => {
    tagCount += 1;
    return "";
  });
  if (tagCount > 0) {
    strippedCount += tagCount;
    kinds.push("unicode-tag");
  }

  return { text, strippedCount, kinds };
}

function cleanParam(
  raw: string | null | undefined,
  tracker: { strippedCount: number; kinds: Set<string> },
): string {
  if (typeof raw !== "string") return "";
  const scrubbed = scrubInvisibleUnicode(raw);
  tracker.strippedCount += scrubbed.strippedCount;
  for (const kind of scrubbed.kinds) {
    tracker.kinds.add(kind);
  }
  return scrubbed.text.trim();
}

export function parseAuditLink(search: string | URLSearchParams): {
  params: AuditLinkParams;
  strippedCount: number;
  strippedKinds: string[];
} {
  const query =
    search instanceof URLSearchParams ? search : new URLSearchParams(search);
  const tracker = { strippedCount: 0, kinds: new Set<string>() };
  const params: AuditLinkParams = {};

  const doi = cleanParam(query.get("doi"), tracker).slice(0, MAX_DOI_LENGTH);
  if (doi) params.doi = doi;

  const q = cleanParam(query.get("q"), tracker).slice(0, MAX_QUERY_LENGTH);
  if (q) params.q = q;

  const playbook = cleanParam(query.get("playbook"), tracker);
  if (isAllowedPlaybook(playbook)) params.playbook = playbook;

  const focus = cleanParam(query.get("focus"), tracker).slice(
    0,
    MAX_FOCUS_LENGTH,
  );
  if (focus) params.focus = focus;

  const provider = cleanParam(query.get("provider"), tracker);
  if (isAllowedProvider(provider)) params.provider = provider;

  const model = cleanParam(query.get("model"), tracker).slice(
    0,
    MAX_MODEL_LENGTH,
  );
  if (model && model.toLowerCase() !== "default" && MODEL_ID_RE.test(model)) {
    params.model = model;
  }

  const workflow = cleanParam(query.get("workflow"), tracker);
  if (isAllowedWorkflow(workflow)) params.workflow = workflow;

  return {
    params,
    strippedCount: tracker.strippedCount,
    strippedKinds: [...tracker.kinds],
  };
}

export function buildAuditLink(
  origin: string,
  params: AuditLinkParams,
): string {
  const tracker = { strippedCount: 0, kinds: new Set<string>() };
  const query = new URLSearchParams();

  const doi = cleanParam(params.doi, tracker).slice(0, MAX_DOI_LENGTH);
  if (doi) query.set("doi", doi);

  const q = cleanParam(params.q, tracker).slice(0, MAX_QUERY_LENGTH);
  if (q) query.set("q", q);

  const playbook = cleanParam(params.playbook, tracker);
  if (isAllowedPlaybook(playbook)) query.set("playbook", playbook);

  const focus = cleanParam(params.focus, tracker).slice(0, MAX_FOCUS_LENGTH);
  if (focus) query.set("focus", focus);

  const provider = cleanParam(params.provider, tracker);
  if (isAllowedProvider(provider)) query.set("provider", provider);

  const model = cleanParam(params.model, tracker).slice(0, MAX_MODEL_LENGTH);
  if (model && model.toLowerCase() !== "default" && MODEL_ID_RE.test(model)) {
    query.set("model", model);
  }

  const workflow = cleanParam(params.workflow, tracker);
  if (isAllowedWorkflow(workflow)) query.set("workflow", workflow);

  const search = query.toString();
  const trimmedOrigin = origin.trim();
  if (!trimmedOrigin) {
    return search ? `/studio?${search}` : "/studio";
  }

  try {
    const url = new URL("/studio", trimmedOrigin);
    url.search = search;
    return url.toString();
  } catch {
    const base = trimmedOrigin.replace(/\/+$/, "");
    return search ? `${base}/studio?${search}` : `${base}/studio`;
  }
}
