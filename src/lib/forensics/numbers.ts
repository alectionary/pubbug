import { calculate, type Proof } from "../proof";
export function scanNumbers(text: string) {
  return checkNumbers(text).filter(lead => lead.mismatch);
}

export function checkNumbers(text: string) {
  const leads: {
    excerpt: string;
    proof: Proof;
    assumption: string;
    result: string;
    mismatch: boolean;
  }[] = [];
  const seen = new Set<string>();
  function add(excerpt: string, proof: Proof, assumption: string) {
    const key = JSON.stringify([excerpt, proof]);
    if (seen.has(key)) return;
    seen.add(key);
    try {
      const { mismatch, result } = calculate(proof);
      leads.push({ excerpt, proof, assumption, result, mismatch });
    } catch {}
  }
  for (const m of text.matchAll(
    /\b(\d{1,7})\s*(?:\/|out of|of)\s*(\d{1,7})\s*\(\s*(\d{1,3}(?:\.\d+)?)\s*%\s*\)/gi,
  )) {
    add(
      m[0],
      {
        method: "percent",
        inputs: [Number(m[1]), Number(m[2])],
        operator: "=",
        reported: m[3],
      },
      "Assumes the printed count and denominator describe the same unweighted percentage.",
    );
  }
  for (const m of text.matchAll(
    /\b(\d{1,3}(?:\.\d+)?)\s*%\s+of\s+(?:the\s+)?(\d{1,7})\s+(?:patients|participants|people|subjects|respondents|students|cases)\b/gi,
  )) {
    add(
      m[0],
      {
        method: "frequency",
        inputs: [Number(m[2])],
        operator: "=",
        reported: m[1],
      },
      "Assumes a whole count with one unweighted response per person and the stated denominator.",
    );
  }
  for (const m of text.matchAll(
    /(?<![\d.,-])(\d{1,12}(?:\.\d+)?)\s*[×*]\s*(\d{1,12}(?:\.\d+)?)\s*=\s*(\d{1,12}(?:\.\d+)?)(?![\d,eE])/g,
  )) {
    add(
      m[0],
      {
        method: "product",
        inputs: [Number(m[1]), Number(m[2])],
        operator: "=",
        reported: m[3],
      },
      "Assumes exact input factors, matching units and no omitted power of ten.",
    );
  }
  for (const m of text.matchAll(
    /\b(?:OR|aOR|HR|aHR|RR|aRR|IRR|PR)\s*(?:=|:)?\s*(-?\d+(?:\.\d+)?)\s*\(\s*(?:95%\s*CI\s*[:=]?\s*)?(-?\d+(?:\.\d+)?)\s*(?:to|–|—|-|,)\s*(-?\d+(?:\.\d+)?)\s*\)/gi,
  )) {
    const lo = Number(m[2]);
    const hi = Number(m[3]);
    if (lo <= hi) {
      add(
        m[0],
        {
          method: "ciBound",
          inputs: [lo, hi],
          operator: "=",
          reported: m[1],
        },
        "A point estimate must lie inside its own confidence interval.",
      );
    }
  }
  return leads;
}
