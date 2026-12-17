import { assessmentCase, type CommunitySnapshot, type UnifiedCase } from "../ledger";
import { calculate, methods, type Proof, type ProofResult } from "../proof";
import { paperIdsForWork, type CanonicalPaperId } from "./paper-id";

const SHA256_K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1,
  0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
  0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786,
  0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147,
  0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
  0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b,
  0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a,
  0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
  0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

function rotr(value: number, bits: number): number {
  return (value >>> bits) | (value << (32 - bits));
}

export function sha256Hex(input: string): string {
  const bytes = new TextEncoder().encode(input);
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;
  const w = new Uint32Array(64);

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const w15 = w[i - 15] ?? 0;
      const w2 = w[i - 2] ?? 0;
      const w16 = w[i - 16] ?? 0;
      const w7 = w[i - 7] ?? 0;
      const s0 = rotr(w15, 7) ^ rotr(w15, 18) ^ (w15 >>> 3);
      const s1 = rotr(w2, 17) ^ rotr(w2, 19) ^ (w2 >>> 10);
      w[i] = (w16 + s0 + w7 + s1) >>> 0;
    }
    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;
    for (let i = 0; i < 64; i++) {
      const s1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + s1 + ch + (SHA256_K[i] ?? 0) + (w[i] ?? 0)) >>> 0;
      const s0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (s0 + maj) >>> 0;
      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }
    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((v) => v.toString(16).padStart(8, "0"))
    .join("");
}

export type ModelFamily =
  | "claude"
  | "openai"
  | "gemini"
  | "deepseek"
  | "llama"
  | "mistral"
  | "human"
  | "unknown";

export type ReaderAttestation = {
  account: string;
  agent: string;
  action: "report" | "verify" | "challenge";
};

export type IndependenceStatus =
  | "single_reader"
  | "same_model_repeat"
  | "cross_model_matched"
  | "human_verified"
  | "disputed";

export type IndependenceStanding = {
  status: IndependenceStatus;
  summary: string;
  distinct_accounts: number;
  distinct_model_families: ModelFamily[];
  matched_by: Array<{
    account: string;
    agent: string;
    model_family: ModelFamily;
  }>;
};

export type NumberProvenance = {
  name: string;
  value: string | number;
  read: "found_in_paper" | "typed_by_submitter";
  quote: string | null;
  why_typed: string | null;
};

export type QuoteProvenanceReport = {
  source_sha256: string | null;
  numbers_found_in_paper: string;
  all_grounded: boolean;
  numbers: NumberProvenance[];
  not_judged_by_a_machine: string;
};

export type WouldFollowCandidate = {
  slot_index: number;
  slot_label: string;
  original_value: number;
  candidate_value: number;
  recomputed_result: string;
  formula: string;
  note: string;
};

export type RecomputeResultLabel =
  | "follows"
  | "does_not_follow"
  | "inconclusive";

export type RecomputeRecord = {
  case_id: string;
  paper_id: CanonicalPaperId | null;
  doi: string;
  what: string;
  method: Proof["method"];
  method_label: string;
  inputs: Record<string, number>;
  operator: Proof["operator"];
  reported: string;
  result: RecomputeResultLabel;
  computed: string;
  formula: string;
  working: string;
  where: string;
  quote: string | null;
  provenance: QuoteProvenanceReport;
  would_follow_with: WouldFollowCandidate[];
  mismatch_standing: IndependenceStanding;
  not_judged_by_a_machine: string;
  url: string;
};

export function classifyModelFamily(agentLabel: string): ModelFamily {
  const s = agentLabel.trim().toLowerCase();
  if (!s || s === "manual" || s === "none" || s === "human" || s === "person") {
    return "human";
  }
  if (/(claude|anthropic|sonnet|opus|haiku)/.test(s)) return "claude";
  if (/(codex|gpt|openai|o1|o3|o4|chatgpt)/.test(s)) return "openai";
  if (/(gemini|antigravity|google|palm)/.test(s)) return "gemini";
  if (/deepseek/.test(s)) return "deepseek";
  if (/(llama|meta)/.test(s)) return "llama";
  if (/(mistral|mixtral|codestral)/.test(s)) return "mistral";
  return "unknown";
}

export function assessIndependence(
  attestations: ReaderAttestation[],
): IndependenceStanding {
  const challenges = attestations.filter((a) => a.action === "challenge");
  const supporters = attestations.filter(
    (a) => a.action === "report" || a.action === "verify",
  );
  const families = [
    ...new Set(supporters.map((a) => classifyModelFamily(a.agent))),
  ];
  const accounts = new Set(
    supporters.map((a) => a.account.trim().toLowerCase()).filter(Boolean),
  );
  const reporters = supporters.filter((a) => a.action === "report");
  const reporterAccounts = new Set(
    reporters.map((r) => r.account.trim().toLowerCase()).filter(Boolean),
  );
  const reporterFamilies = new Set(
    reporters.map((r) => classifyModelFamily(r.agent)),
  );
  const verifiers = supporters.filter((a) => a.action === "verify");

  const matchedBy = verifiers
    .filter((v) => {
      const acct = v.account.trim().toLowerCase();
      return !acct || !reporterAccounts.has(acct);
    })
    .map((v) => ({
      account: v.account || "anonymous",
      agent: v.agent || "human",
      model_family: classifyModelFamily(v.agent),
    }));

  if (challenges.length > 0) {
    return {
      status: "disputed",
      summary: `${challenges.length} independent challenge${challenges.length === 1 ? "" : "s"} recorded against this finding.`,
      distinct_accounts: accounts.size,
      distinct_model_families: families,
      matched_by: matchedBy,
    };
  }

  const hasHumanVerifier = matchedBy.some((m) => m.model_family === "human");
  const hasCrossModelVerifier = matchedBy.some(
    (m) =>
      m.model_family !== "unknown" &&
      (reporterFamilies.size === 0 || !reporterFamilies.has(m.model_family)),
  );

  if (hasHumanVerifier && matchedBy.length > 0) {
    return {
      status: "human_verified",
      summary:
        "Independently reproduced by another account performing a manual/human check.",
      distinct_accounts: accounts.size,
      distinct_model_families: families,
      matched_by: matchedBy,
    };
  }

  if (hasCrossModelVerifier) {
    return {
      status: "cross_model_matched",
      summary:
        "Independently matched by a different account using a different model family. Agreement between readers is corroboration, not final proof.",
      distinct_accounts: accounts.size,
      distinct_model_families: families,
      matched_by: matchedBy,
    };
  }

  if (matchedBy.length > 0) {
    return {
      status: "same_model_repeat",
      summary:
        "Repeated by another account using the same or unspecified model family. Same-family models share mistakes; a second reading with a different model or manual check is still needed.",
      distinct_accounts: accounts.size,
      distinct_model_families: families,
      matched_by: matchedBy,
    };
  }

  return {
    status: "single_reader",
    summary:
      "Not yet independently repeated by another account with a different model.",
    distinct_accounts: Math.max(1, accounts.size),
    distinct_model_families: families,
    matched_by: [],
  };
}

function normalizeForQuoteMatch(text: string): string {
  return text
    .replace(/[\u2212\u2013\u2014]/g, "-")
    .replace(/\u00a0/g, " ")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function numberAppearsInText(num: number | string, text: string): boolean {
  const normText = normalizeForQuoteMatch(text);
  const raw = String(num).trim().replace(/[\u2212\u2013\u2014]/g, "-");
  if (!raw) return false;
  if (normText.includes(raw.toLowerCase())) return true;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return false;
  const compactText = normText.replace(/(?<=\d),(?=\d{3}\b)/g, "");
  const candidates = new Set<string>([
    raw.toLowerCase(),
    String(parsed),
  ]);
  if (raw.startsWith("0.")) {
    candidates.add(raw.slice(1));
  }
  if (raw.startsWith(".")) {
    candidates.add("0" + raw);
  }
  if (Math.abs(parsed) >= 1000 && Number.isInteger(parsed)) {
    candidates.add(parsed.toLocaleString("en-US"));
  }
  for (const candidate of candidates) {
    const escaped = candidate.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re = new RegExp(`(?<![\\d.])${escaped}(?![\\d])`);
    if (re.test(normText) || re.test(compactText)) return true;
  }
  return false;
}

export function verifyProofQuotes(
  proof: Proof,
  options: {
    excerpt?: string | undefined;
    sourceText?: string | undefined;
    reportedQuote?: string | undefined;
    inputQuotes?: Array<string | null | undefined> | undefined;
  } = {},
): QuoteProvenanceReport {
  const labels = methods[proof.method].slice(1);
  const sourceText = options.sourceText || "";
  const normSource = sourceText ? normalizeForQuoteMatch(sourceText) : "";
  const sourceSha256 = sourceText ? sha256Hex(sourceText) : null;

  const numbers: NumberProvenance[] = [];

  const checkItem = (
    name: string,
    value: string | number,
    quote: string | null | undefined,
  ) => {
    const cleanQuote = quote?.trim() || null;
    const valueInQuote = cleanQuote ? numberAppearsInText(value, cleanQuote) : false;
    const quoteInSource =
      cleanQuote && normSource
        ? normSource.includes(normalizeForQuoteMatch(cleanQuote))
        : false;
    const grounded = normSource
      ? Boolean(cleanQuote && valueInQuote && quoteInSource)
      : Boolean(cleanQuote && valueInQuote);

    let whyTyped: string | null = null;
    if (!grounded) {
      if (!cleanQuote) {
        whyTyped = "No verbatim source quote was supplied for this value.";
      } else if (!valueInQuote) {
        whyTyped = "Value does not appear verbatim inside the quoted text.";
      } else if (normSource && !quoteInSource) {
        whyTyped = "Quoted text was not found verbatim in the fetched source file.";
      }
    }

    numbers.push({
      name,
      value,
      read: grounded ? "found_in_paper" : "typed_by_submitter",
      quote: cleanQuote,
      why_typed: whyTyped,
    });
  };

  checkItem("reported", proof.reported, options.reportedQuote ?? options.excerpt);
  proof.inputs.forEach((val, idx) => {
    const label = labels[idx] || `input_${idx + 1}`;
    const q = options.inputQuotes?.[idx] ?? options.excerpt;
    checkItem(label, val, q);
  });

  const foundCount = numbers.filter((n) => n.read === "found_in_paper").length;
  return {
    source_sha256: sourceSha256,
    numbers_found_in_paper: `${foundCount} of ${numbers.length}`,
    all_grounded: foundCount === numbers.length,
    numbers,
    not_judged_by_a_machine:
      "Whether the quoted words mean what the label says. Read the quotes against the primary paper.",
  };
}

function extractCandidateNumbers(text: string): number[] {
  if (!text) return [];
  const norm = text
    .replace(/[\u2212\u2013]/g, "-")
    .replace(/(?<=\d),(?=\d{3}\b)/g, "");
  const matches = norm.match(/-?\d+(?:\.\d+)?/g) || [];
  const unique = new Set<number>();
  for (const token of matches) {
    const n = Number(token);
    if (!Number.isFinite(n) || Math.abs(n) > 1e9) continue;
    unique.add(n);
    if (unique.size >= 80) break;
  }
  return [...unique];
}

export function findWouldFollowWith(
  proof: Proof,
  candidateText: string,
  maxResults = 4,
): WouldFollowCandidate[] {
  let baseline: ProofResult;
  try {
    baseline = calculate(proof);
  } catch {
    return [];
  }
  if (!baseline.mismatch) return [];

  const candidates = extractCandidateNumbers(candidateText);
  if (candidates.length === 0) return [];

  const labels = methods[proof.method].slice(1);
  const found: WouldFollowCandidate[] = [];
  const seen = new Set<string>();

  for (let slot = 0; slot < proof.inputs.length; slot++) {
    const orig = proof.inputs[slot];
    if (orig === undefined) continue;
    const label = labels[slot] || `Input ${slot + 1}`;
    if (
      (proof.method === "f1Bound" || proof.method === "accuracyRange") &&
      slot === 2
    ) {
      continue;
    }

    for (const candidate of candidates) {
      if (candidate === orig) continue;
      if (
        (proof.method === "frequency" || proof.method === "grim") &&
        (!Number.isInteger(candidate) || candidate < 2 || candidate > 100000)
      ) {
        continue;
      }
      const key = `${slot}:${candidate}`;
      if (seen.has(key)) continue;
      seen.add(key);

      const nextInputs = proof.inputs.map((v, i) => (i === slot ? candidate : v));
      try {
        const trial = calculate({ ...proof, inputs: nextInputs });
        if (!trial.mismatch && !trial.inconclusive) {
          found.push({
            slot_index: slot,
            slot_label: label,
            original_value: orig,
            candidate_value: candidate,
            recomputed_result: trial.result,
            formula: trial.formula,
            note: `Replacing ${label} (${orig}) with ${candidate} printed in the source text makes the reported value (${proof.reported}) follow.`,
          });
          if (found.length >= maxResults) return found;
        }
      } catch {}
    }
  }

  return found;
}

export function buildRecomputeRecordForCase(
  c: UnifiedCase,
  comm?: CommunitySnapshot | null,
): RecomputeRecord | null {
  if (!c.proof) return null;
  let run: ProofResult;
  try {
    run = calculate(c.proof);
  } catch {
    return null;
  }

  const labels = methods[c.proof.method];
  const inputMap: Record<string, number> = {};
  c.proof.inputs.forEach((val, idx) => {
    const key = labels[idx + 1] || `input_${idx + 1}`;
    inputMap[key] = val;
  });

  const resultLabel: RecomputeResultLabel = run.inconclusive
    ? "inconclusive"
    : run.mismatch
      ? "does_not_follow"
      : "follows";

  const working = `${run.formula} = ${run.result}. Reported: ${c.proof.operator} ${c.proof.reported}. ${
    resultLabel === "follows"
      ? "The reported number follows."
      : resultLabel === "does_not_follow"
        ? "The reported number does not follow from these inputs."
        : "Inconclusive at the supplied precision."
  }`;

  const attestations: ReaderAttestation[] = [
    {
      account: c.handle || (c.origin === "bunsen" ? "bunsen" : "pubbug-curated"),
      agent: c.agent || "human",
      action: "report",
    },
  ];

  const reviewKeys = new Set(
    [c.pbId, c.caseId, c.slug].filter((v): v is string => Boolean(v)),
  );
  for (const r of comm?.reviews || []) {
    if (reviewKeys.has(r.finding)) {
      attestations.push({
        account: r.handle || "anonymous",
        agent: r.agent || "human",
        action: r.action === "Verify" ? "verify" : "challenge",
      });
    }
  }
  for (const cm of comm?.comments || []) {
    if (
      assessmentCase(cm.comment)?.caseId === c.caseId &&
      (cm.comment.outcome === "Verify" || cm.comment.outcome === "Challenge")
    ) {
      attestations.push({
        account: cm.handle || "anonymous",
        agent: cm.comment.agent || "human",
        action: cm.comment.outcome === "Verify" ? "verify" : "challenge",
      });
    }
  }

  const contextText = [c.excerpt, c.assumption, c.summary, c.steps]
    .filter(Boolean)
    .join("\n");

  const paperIds = paperIdsForWork({ doi: c.doi, pmid: c.pmid, pmcid: c.pmcid });

  return {
    case_id: c.caseId,
    paper_id: paperIds[0] || null,
    doi: c.doi,
    what: c.title,
    method: c.proof.method,
    method_label: labels[0],
    inputs: inputMap,
    operator: c.proof.operator,
    reported: c.proof.reported,
    result: resultLabel,
    computed: run.result,
    formula: run.formula,
    working,
    where: c.location,
    quote: c.excerpt || null,
    provenance: verifyProofQuotes(c.proof, { excerpt: c.excerpt }),
    would_follow_with: findWouldFollowWith(c.proof, contextText),
    mismatch_standing: assessIndependence(attestations),
    not_judged_by_a_machine:
      "Whether the quoted words mean what the label says. Read the quotes against the primary paper.",
    url: c.canonicalUrl,
  };
}
