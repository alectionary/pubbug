import type { Proof } from "../proof";
import type { PreflightLens } from "./anti-fp";

export interface ProofBundleInput {
  doi?: string | undefined;
  paperTitle?: string | undefined;
  journal?: string | undefined;
  year?: number | string | undefined;
  lens: PreflightLens;
  location: string;
  summary: string;
  observations: string[];
  caveats: string[];
  contextChecks: string[];
  sourceName?: string | undefined;
  sourceHash?: string | undefined;
  decisiveArtifact?: string | undefined;
  paperText?: string | undefined;
  secondDiffR?: number | undefined;
  controlSecondDiffR?: number | undefined;
  relResidual?: number | undefined;
  controlRelResidual?: number | undefined;
  pixelChallenge?:
    | {
        centerR: number;
        maxControlR: number;
        quadrantMinR?: number | undefined;
        overlapping?: boolean | undefined;
      }
    | undefined;
  spreadsheetEvidence?:
    | {
        hasFormulaCells?: boolean | undefined;
        possibleAxis?: boolean | undefined;
        beforeDisagrees?: boolean | undefined;
        afterDisagrees?: boolean | undefined;
        literalCellCount?: number | undefined;
      }
    | undefined;
  proof?: Proof | undefined;
  reproductionData?: Record<string, unknown> | undefined;
  previewImageDataUrl?: string | undefined;
  previewTransforms?: string | undefined;
}

export async function sha256Hex(data: ArrayBuffer | string): Promise<string> {
  const bytes =
    typeof data === "string"
      ? new TextEncoder().encode(data)
      : new Uint8Array(data);
  if (typeof globalThis.crypto?.subtle !== "undefined") {
    const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }
  let h = 2166136261;
  for (const byte of bytes) {
    h ^= byte;
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

export function buildPubPeerDraft(input: ProofBundleInput): string {
  const header = [
    input.paperTitle ? `Paper: ${input.paperTitle}` : null,
    input.doi ? `DOI: ${input.doi}` : null,
    `Location: ${input.location}`,
  ]
    .filter(Boolean)
    .join("\n");

  const obsList = input.observations.map((o) => `- ${o}`).join("\n");
  const caveatsList = input.caveats.length
    ? `\nContext checked:\n${input.caveats.map((c) => `- ${c}`).join("\n")}`
    : "";
  const hashLine = input.sourceHash
    ? `\nSource file SHA-256 (${input.sourceName || "file"}): ${input.sourceHash.slice(0, 16)}…`
    : "";
  const artifactLine = input.decisiveArtifact
    ? `\nArtifact that would resolve this: ${input.decisiveArtifact}`
    : "";

  return `${header}

While reviewing ${input.location}, I noticed a discrepancy that may merit clarification from the authors:

${input.summary}

Observed details (${input.lens}):
${obsList}${caveatsList}${hashLine}${artifactLine}

Could the authors please check the original raw data / calculation and clarify whether this reflects a labeling, export, or processing issue?`;
}

export function buildEditorEmailDraft(input: ProofBundleInput): string {
  const ref = input.doi ? `DOI ${input.doi}` : input.paperTitle || "the published article";
  return `Subject: Reproducible data/calculation query regarding ${ref} (${input.location})

Dear Editorial Office,

I am writing to share a reproducible technical observation regarding ${input.paperTitle || ref}${input.journal ? ` (${input.journal}${input.year ? ", " + input.year : ""})` : ""}, specifically at ${input.location}.

Summary of observation:
${input.summary}

Step-by-step details:
${input.observations.map((o, i) => `${i + 1}. ${o}`).join("\n")}

${input.caveats.length ? "Limitations and alternative explanations checked:\n" + input.caveats.map((c) => `- ${c}`).join("\n") + "\n\n" : ""}${input.sourceHash ? `Inspected source file SHA-256 (${input.sourceName || "file"}): ${input.sourceHash}\n\n` : ""}${input.decisiveArtifact ? `Single artifact that would resolve the open cause: ${input.decisiveArtifact}\n\n` : ""}This message reports an arithmetic/data discrepancy only and makes no claim regarding intent. I would be glad to provide the reproducible verification bundle if helpful to the editorial team or the authors.

Best regards,`;
}

export function buildBundleJson(input: ProofBundleInput): string {
  const { previewImageDataUrl: _previewImageDataUrl, ...serializable } = input;
  return JSON.stringify(
    {
      schema: "pubbug-evidence-bundle/v1",
      generatedAt: new Date().toISOString(),
      ...serializable,
      pubpeerDraft: buildPubPeerDraft(input),
      editorDraft: buildEditorEmailDraft(input),
    },
    null,
    2,
  );
}
