export const uses = {
  number: "I used a number",
  conclusion: "I relied on the conclusion",
  background: "I cited the paper for background",
};

export type Use = keyof typeof uses;

export function nextStep(use: Use, journal: string, inactive: boolean, impactWithdrawn = false) {
  if (inactive)
    return "Check the paper and withdrawal notice. Recheck any claim relying on this withdrawn finding.";
  if (journal === "Paper retracted")
    return "Read the retraction notice. Find every use of this paper and check for independent support.";
  if (impactWithdrawn)
    return "PubBug withdrew its interpretation. The observation remains on record. Check any wording that relied on our earlier conclusion against the paper.";
  switch (use) {
    case "number":
      return journal === "Journal correction"
        ? "Check the journal notice. If it changes your input, rerun your analysis with the corrected value."
        : "Match the row, units, and population to your input. If they match, rerun without it or document a correction.";
    case "conclusion":
      return "Set the disputed result aside. Does the remaining evidence still support your claim?";
    case "background":
      return "Check the sentence around your citation. If it covers another result, no change is needed; otherwise verify it against the source.";
  }
}

function decimal(text: string) {
  const value = text.trim().replace(/^−/, "-");
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(value)) return null;
  const n = Number(value);
  return Number.isFinite(n) && !(n === 0 && /[1-9]/.test(value.split(/e/i)[0] || "")) ? n : null;
}

export function compareResults(before: string, after: string) {
  if (!before.trim() || !after.trim()) return "";
  const a = decimal(before),
    b = decimal(after);
  if (a === null || b === null || !Number.isFinite(b - a))
    return "Enter two numbers in the same units, without commas or symbols.";
  if (a === b) return "Estimates are equal at this precision. Check uncertainty too.";
  const difference = Number(Math.abs(b - a).toPrecision(8));
  return (
    "Your estimate " +
    (b > a ? "increased" : "decreased") +
    " by " +
    difference +
    ". Check uncertainty and see if your conclusion changes."
  );
}
