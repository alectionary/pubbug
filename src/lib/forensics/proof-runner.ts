export interface ProofExecutionResult {
  ok: boolean;
  output: Record<string, unknown> | null;
  error?: string;
  durationMs: number;
  discrepancyConfirmed: boolean;
}

const FORBIDDEN_TOKENS = [
  /\bwindow\b/,
  /\bdocument\b/,
  /\bfetch\b/,
  /\bXMLHttpRequest\b/,
  /\bWebSocket\b/,
  /\bprocess\b/,
  /\brequire\b/,
  /\bimport\b/,
  /\bglobalThis\b/,
  /\bFunction\b/,
  /\beval\b/,
  /\blocalStorage\b/,
  /\bsessionStorage\b/,
  /\bcookie\b/,
];

export function executeProofSnippet(code: string): ProofExecutionResult {
  const start = performance.now();
  for (const token of FORBIDDEN_TOKENS) {
    if (token.test(code)) {
      return {
        ok: false,
        output: null,
        error: `Blocked unsafe identifier matching ${token.source}`,
        durationMs: Number((performance.now() - start).toFixed(2)),
        discrepancyConfirmed: false,
      };
    }
  }
  try {
    const runner = new Function("Math", "Number", "Array", "Object", "JSON", `"use strict";\n${code}`);
    const result = runner(Math, Number, Array, Object, JSON);
    const durationMs = Number((performance.now() - start).toFixed(2));
    if (result && typeof result === "object") {
      const record = result as Record<string, unknown>;
      return {
        ok: true,
        output: record,
        durationMs,
        discrepancyConfirmed: Boolean(record.discrepancyConfirmed),
      };
    }
    return {
      ok: true,
      output: { result },
      durationMs,
      discrepancyConfirmed: Boolean(result),
    };
  } catch (err) {
    return {
      ok: false,
      output: null,
      error: err instanceof Error ? err.message : "Execution error",
      durationMs: Number((performance.now() - start).toFixed(2)),
      discrepancyConfirmed: false,
    };
  }
}
