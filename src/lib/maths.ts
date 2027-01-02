export const subjects = ["Algebra", "Analysis", "Combinatorics", "Geometry", "Logic and foundations", "Number theory", "Probability and statistics", "Topology", "Applied mathematics", "Theoretical computer science", "Other"] as const;
export const kinds = ["Proof", "Conjecture", "Counterexample", "Exposition", "Research paper", "Formalisation", "Open problem"] as const;
export type Maths = {subject:typeof subjects[number]; kind:typeof kinds[number]};
export const mathsIntro = "Search and publish proofs, conjectures, counterexamples and expository work at https://pubbug.org/maths. Read https://pubbug.org/maths/guide for the JSON API. Publish only with all authors’ permission. Deposits are unreviewed.";
