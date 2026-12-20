const partition = /(?:^|(?<=[.!?]\s)|(?<=\n))of\s+([1-9]\d{0,7})\s+(participants|patients|students|children|adults|individuals|respondents|people|subjects),\s+(\d{1,8})\s+(?:had|were|reported|received|completed|declined|withdrew|dropped out|left)\b([^\d.!?;,:\n]{0,100})\.\s+the remaining\s+(\d{1,8})\s+of\s+\1\b(?![.,]\d|[/–-])(?:\s*\(\d{1,3}(?:\.\d+)?%\))?\s+(?:had|were|reported|received|completed|declined|withdrew|dropped out|left)\b[^.!?\n]{0,150}(?=[.!?]|$)/gi;

export function checkRemainders(text: string) {
  const findings = [];
  for (const match of text.matchAll(partition)) {
    const [excerpt, total, unit, first, , rest] = match;
    if (/\b(?:weighted|adjusted|estimated|imputed|subgroup|subset|excluding|excluded|omitted|missing|approximately|about|nearly|at least \d|at most|overlap|additional exclusions|lost to follow-up|follow-up only)\b/i.test(excerpt)) continue;
    const n = Number(total), a = Number(first), b = Number(rest);
    if (a > n || b > n || a + b === n) continue;
    findings.push({
      excerpt,
      explanation: `After counting ${a} of ${n} ${unit}, ${n - a} remain. The next sentence reports ${b}. The two counts add up to ${a + b}.`,
      assumption: "Check whether these groups divide the same population without overlap. If anyone else was excluded, explain who and when.",
    });
  }
  return findings;
}
