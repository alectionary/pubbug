export interface ProofBundleInput {
  doi?: string;
  paperTitle?: string;
  journal?: string;
  year?: number | string;
  lens: "Image / Blot" | "Spectra / Vector" | "Spreadsheet / Source Data" | "Math / Tables" | "ML Code";
  location: string;
  summary: string;
  observations: string[];
  caveats: string[];
  contextChecks: string[];
  sourceName?: string;
  sourceHash?: string;
  decisiveArtifact?: string;
  paperText?: string;
  secondDiffR?: number;
  controlSecondDiffR?: number;
  relResidual?: number;
  controlRelResidual?: number;
  proof?: {
    method: string;
    inputs: number[];
    reported: string;
    operator: string;
  };
  reproductionData?: Record<string, unknown>;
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
  for (let i = 0; i < bytes.length; i++) {
    h ^= bytes[i];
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
  return JSON.stringify(
    {
      schema: "pubbug-evidence-bundle/v1",
      generatedAt: new Date().toISOString(),
      ...input,
      pubpeerDraft: buildPubPeerDraft(input),
      editorDraft: buildEditorEmailDraft(input),
    },
    null,
    2,
  );
}
