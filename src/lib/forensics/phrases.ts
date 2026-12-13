export interface PhraseFinding {
  id: string;
  phrase: string;
  canonicalTerm: string;
  kind: "TORTURED_PHRASE" | "LLM_ARTIFACT";
  snippet: string;
  severity: "CRITICAL" | "HIGH" | "MEDIUM";
}

const TORTURED_PHRASES: Array<{ phrase: string; canonical: string }> = [
  { phrase: "bosom peril", canonical: "breast cancer" },
  { phrase: "bosom disease", canonical: "breast cancer" },
  { phrase: "counterfeit consciousness", canonical: "artificial intelligence" },
  { phrase: "counterfeit neural", canonical: "artificial neural" },
  { phrase: "profound neural organization", canonical: "deep neural network" },
  { phrase: "irregular backwoods", canonical: "random forest" },
  { phrase: "colossal information", canonical: "big data" },
  { phrase: "flag to clamor", canonical: "signal to noise" },
  { phrase: "backing vector machine", canonical: "support vector machine" },
  { phrase: "subterranean insect province", canonical: "ant colony" },
  {
    phrase: "vegetative electron microscopy",
    canonical: "scanning electron microscopy",
  },
  { phrase: "mean squared blunder", canonical: "mean squared error" },
  { phrase: "fluffy rationale", canonical: "fuzzy logic" },
  { phrase: "worldwide temperature alteration", canonical: "global warming" },
  { phrase: "vitality utilization", canonical: "energy consumption" },
  { phrase: "circulatory strain", canonical: "blood pressure" },
  { phrase: "glucose resilience", canonical: "glucose tolerance" },
  { phrase: "shrewd lattice", canonical: "smart grid" },
  { phrase: "cloud figuring", canonical: "cloud computing" },
  { phrase: "guileless bayes", canonical: "naive Bayes" },
];

const LLM_ARTIFACTS: Array<{ phrase: string; note: string }> = [
  {
    phrase: "as an ai language model",
    note: "Unedited ChatGPT refusal / disclaimer",
  },
  { phrase: "regenerate response", note: "Copy-pasted ChatGPT UI button text" },
  { phrase: "certainly, here is", note: "Unedited LLM assistant preamble" },
  { phrase: "i cannot fulfill this request", note: "Leaked LLM refusal text" },
  {
    phrase: "my knowledge cutoff",
    note: "Leaked LLM knowledge cutoff disclaimer",
  },
];

export function runPhraseScan(text: string): PhraseFinding[] {
  const lower = text.toLowerCase();
  const findings: PhraseFinding[] = [];

  for (const item of TORTURED_PHRASES) {
    const idx = lower.indexOf(item.phrase);
    if (idx !== -1) {
      const start = Math.max(0, idx - 60);
      const end = Math.min(text.length, idx + item.phrase.length + 60);
      findings.push({
        id: `phrase-${findings.length + 1}`,
        phrase: item.phrase,
        canonicalTerm: item.canonical,
        kind: "TORTURED_PHRASE",
        snippet: text.slice(start, end).replace(/\s+/g, " ").trim(),
        severity: "HIGH",
      });
    }
  }

  for (const item of LLM_ARTIFACTS) {
    const idx = lower.indexOf(item.phrase);
    if (idx !== -1) {
      const start = Math.max(0, idx - 60);
      const end = Math.min(text.length, idx + item.phrase.length + 60);
      findings.push({
        id: `llm-${findings.length + 1}`,
        phrase: item.phrase,
        canonicalTerm: item.note,
        kind: "LLM_ARTIFACT",
        snippet: text.slice(start, end).replace(/\s+/g, " ").trim(),
        severity: "CRITICAL",
      });
    }
  }

  return findings;
}
