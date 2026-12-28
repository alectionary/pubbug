"use client";
import { useEffect, useMemo, useState } from "react";
import { calculators, allowed, initialProof, testDefaults, type CalculatorTool } from "@/lib/tools";
import { calculate, methods, type Proof, blank, isProofMethod, isProofOperator } from "@/lib/proof";
import { Copy } from "@/components/CopyButton";
import { Submit } from "./Submit";
import s from "./Calculator.module.css";

export function Calculator({ slug }: { slug: string }) {
  const tool = calculators.find((t) => t.slug === slug);
  if (!tool) return null;
  return <CalculatorView key={tool.slug} tool={tool} slug={slug} />;
}

function CalculatorView({ tool, slug }: { tool: CalculatorTool; slug: string }) {
  const [p, set] = useState<Proof>(() => initialProof(tool)),
    [open, edit] = useState(false),
    [notice, say] = useState("");
  const tests = useMemo(() => allowed(tool), [tool]);
  useEffect(() => {
    function read() {
      try {
        if (!location.hash.startsWith("#check=")) return;
        const [method, inputs, operator, reported] = JSON.parse(
          decodeURIComponent(location.hash.slice(7)),
        );
        if (!isProofMethod(method) || !tests.includes(method) || !isProofOperator(operator)) throw Error();
        const next: Proof = { method, inputs, operator, reported };
        calculate(next);
        set(next);
        edit(false);
        say("Shared inputs loaded. Check them against the paper.");
      } catch {
        say("Invalid link. Showing the worked example.");
        set(initialProof(tool));
      }
    }
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, [tool, tests]);
  const change = (patch: Partial<Proof>) => {
    set({ ...p, ...patch });
    edit(false);
    say("");
    if (location.hash.startsWith("#check="))
      window.history.replaceState(window.history.state, "", location.pathname);
  };
  const url =
    "https://pubbug.org/tools/" +
    slug +
    "#check=" +
    encodeURIComponent(
      JSON.stringify([p.method, p.inputs, p.operator, p.reported]),
    );
  const incomplete =
    p.inputs.some((n) => !Number.isFinite(n)) || !p.reported.trim();
  let result, error;
  if (!incomplete) {
    try {
      result = calculate(p);
    } catch (e) {
      error = (e as Error).message;
    }
  }
  const label =
    tool.method === "F" || p.method === "fisher2x2"
      ? "Reported p-value"
      : p.method === "frequency"
        ? "Reported percentage"
        : p.method === "grim"
          ? "Reported mean"
          : p.method === "accuracyRange"
            ? "Reported accuracy"
            : p.method === "ciBound"
              ? "Reported point estimate"
              : p.method === "oddsRatio2x2"
                ? "Reported odds ratio"
                : p.method === "ppv"
                  ? "Reported PPV"
                  : p.method === "npv"
                    ? "Reported NPV"
                    : "Reported F1";
  const verdictText = result
    ? result.inconclusive
      ? "Inconclusive at this sample size and precision"
      : result.mismatch
        ? "Discrepancy under these assumptions"
        : "Compatible with this check"
    : "";
  const inputSummary = methods[p.method]
    .slice(1)
    .map((name, i) => `${name}: ${String(p.inputs[i] ?? "")}`)
    .join(", ");
  const reportedText = p.operator === "=" ? p.reported : `${p.operator} ${p.reported}`;
  const summaryText = result
    ? [
        `${tool.title} (${methods[p.method][0]})`,
        `Inputs: ${inputSummary}`,
        `${label}: ${reportedText}`,
        `Calculated: ${result.result} (${result.formula})`,
        `Verdict: ${verdictText}`,
        `Link: ${url}`,
      ].join("\n")
    : "";
  return (
    <section className={`calculator ${s.instrument}`}>
      <div className={s.instrumentBody}>
        {notice && <p role="alert" className={s.notice}>{notice}</p>}
        <div className={s.fields}>
          {tests.length > 1 && (
            <label className={s.field}>
              Test
              <select
                value={p.method}
                onChange={(e) => {
                  const method = e.target.value;
                  if (!isProofMethod(method)) return;
                  const preset = testDefaults[method];
                  change(
                    preset || {
                      method,
                      inputs: methods[method]
                        .slice(1)
                        .map(() => NaN),
                      reported: "",
                      operator: "=",
                    },
                  );
                }}
              >
                {tests.map((m) => (
                  <option key={m} value={m}>
                    {methods[m][0]}
                  </option>
                ))}
              </select>
            </label>
          )}
          {methods[p.method].slice(1).map((field, i) => (
            <label key={field} className={s.field}>
              {field}
              <input
                type="number"
                step="any"
                value={Number.isFinite(p.inputs[i]) ? p.inputs[i] : ""}
                onChange={(e) =>
                  change({
                    inputs: p.inputs.map((v, j) =>
                      j === i ? e.target.valueAsNumber : v,
                    ),
                  })
                }
              />
            </label>
          ))}
          {tests.length > 1 && (
            <label className={s.field}>
              Relation
              <select
                value={p.operator}
                onChange={(e) => {
                  if (isProofOperator(e.target.value)) {
                    change({ operator: e.target.value });
                  }
                }}
              >
                {["=", "<", ">", "<=", ">="].map((o) => (
                  <option key={o}>{o}</option>
                ))}
              </select>
            </label>
          )}
          <label className={s.field}>
            {label}
            <input
              inputMode="decimal"
              maxLength={24}
              value={p.reported}
              onChange={(e) => change({ reported: e.target.value.trim() })}
            />
          </label>
        </div>
        <small className={s.helper}>Keep trailing zeros. They set the rounding precision.</small>
        <div
          role={error ? "alert" : "status"}
          className={`output ${s.readout}`}
          data-state={
            result
              ? result.inconclusive
                ? "inconclusive"
                : result.mismatch
                  ? "mismatch"
                  : "consistent"
              : error
                ? "error"
                : undefined
          }
        >
          {incomplete ? (
            <span>Enter all inputs and the reported value to run the check.</span>
          ) : result ? (
            <>
              <div className={s.verdictHead}>
                <b className={s.verdictTitle}>{verdictText}</b>
              </div>
              <code className={s.formula}>{result.formula}</code>
              <div className={s.compareStrip}>
                <div className={s.compareCell}>
                  <span className={s.compareLabel}>{label}</span>
                  <span className={s.compareValue}>{reportedText}</span>
                </div>
                <div className={s.compareCell}>
                  <span className={s.compareLabel}>
                    {result.inconclusive
                      ? "Result"
                      : p.method === "frequency" || p.method === "grim"
                        ? result.mismatch
                          ? "Nearest values"
                          : "Result"
                        : "Calculated"}
                  </span>
                  <strong className={s.compareValue}>{result.result}</strong>
                </div>
              </div>
            </>
          ) : (
            <>
              <b className={s.verdictTitle}>Check the inputs</b>
              <span>{error}</span>
            </>
          )}
        </div>
      </div>
      <div className={s.instrumentFooter}>
        <div className={s.actions}>
          {result && <Copy key={url} label="Copy calculation link" value={url} />}
          {result && <Copy key={`summary-${url}`} label="Copy result summary" value={summaryText} />}
          <button type="button" className="run" onClick={() => change(initialProof(tool))}>
            Reset example
          </button>
          {result?.mismatch && (
            <button type="button" onClick={() => edit(!open)}>
              {open ? "Close draft" : "Build a report"}
            </button>
          )}
        </div>
        <small className={s.footerNote}>
          Runs in your browser. Copied links include your inputs. Nothing posts automatically.
        </small>
      </div>
      {open && result?.mismatch && (
        <div className={s.draftWrap}>
          <Submit initial={{ ...blank, proof: p }} />
        </div>
      )}
    </section>
  );
}
