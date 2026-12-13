"use client";
import { useEffect, useState } from "react";
import { calculators, allowed, initialProof } from "@/lib/tools";
import { calculate, methods, type Proof, blank } from "@/lib/proof";
import { Copy, Submit } from "./Submit";
export function Calculator({ slug }: { slug: string }) {
  const tool = calculators.find((t) => t.slug === slug)!;
  const [p, set] = useState<Proof>(() => initialProof(tool)),
    [open, edit] = useState(false),
    [notice, say] = useState("");
  const tests = allowed(tool);
  useEffect(() => {
    function read() {
      try {
        if (!location.hash.startsWith("#check=")) return;
        const [method, inputs, operator, reported] = JSON.parse(
          decodeURIComponent(location.hash.slice(7)),
        );
        if (!tests.includes(method)) throw Error();
        const next = { method, inputs, operator, reported };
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
  }, [slug]);
  const change = (patch: Partial<Proof>) => {
    set({ ...p, ...patch });
    edit(false);
    say("");
    if (location.hash.startsWith("#check="))
      history.replaceState(null, "", location.pathname);
  };
  const url =
    "https://pubbug.org/tools/" +
    slug +
    "#check=" +
    encodeURIComponent(
      JSON.stringify([p.method, p.inputs, p.operator, p.reported]),
    );
  let result, error;
  try {
    result = calculate(p);
  } catch (e) {
    error = (e as Error).message;
  }
  const label =
    tool.method === "F"
      ? "Reported p-value"
      : p.method === "frequency"
        ? "Reported percentage"
        : p.method === "grim"
          ? "Reported mean"
          : "Reported F1";
  return (
    <section className="calculator">
      {notice && <p role="alert">{notice}</p>}
      <div className="fields">
        {tests.length > 1 && (
          <label>
            Test
            <select
              value={p.method}
              onChange={(e) => {
                const method = e.target.value;
                change({
                  method,
                  inputs: methods[method as keyof typeof methods]
                    .slice(1)
                    .map(() => NaN),
                  reported: "",
                  operator: "=",
                });
              }}
            >
              {tests.map((m) => (
                <option key={m} value={m}>
                  {methods[m as keyof typeof methods][0]}
                </option>
              ))}
            </select>
          </label>
        )}
        {methods[p.method as keyof typeof methods].slice(1).map((field, i) => (
          <label key={field}>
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
          <label>
            Relation
            <select
              value={p.operator}
              onChange={(e) => change({ operator: e.target.value })}
            >
              {["=", "<", ">", "<=", ">="].map((o) => (
                <option key={o}>{o}</option>
              ))}
            </select>
          </label>
        )}
        <label>
          {label}
          <input
            inputMode="decimal"
            maxLength={24}
            value={p.reported}
            onChange={(e) => change({ reported: e.target.value.trim() })}
          />
        </label>
      </div>
      <small>Keep trailing zeros. They set the rounding precision.</small>
      <div role="status" className="output">
        {result ? (
          <>
            <b>
              {result.mismatch
                ? "Discrepancy under these assumptions"
                : "Compatible with this check"}
            </b>
            <code>{result.formula}</code>
            {p.method === "frequency" || p.method === "grim"
              ? result.mismatch
                ? "Nearest values"
                : "Result"
              : "Calculated"}{" "}
            · <strong>{result.result}</strong>
          </>
        ) : (
          error
        )}
      </div>
      <div className="actions">
        {result && <Copy key={url} label="Copy calculation link" value={url} />}
        <button className="run" onClick={() => change(initialProof(tool))}>
          Reset example
        </button>
        {result?.mismatch && (
          <button onClick={() => edit(!open)}>
            {open ? "Close draft" : "Build a report"}
          </button>
        )}
      </div>
      <small>
        Calculations run on this device. Anyone with a copied link can read the
        numbers. Nothing is posted automatically.
      </small>
      {open && result?.mismatch && <Submit initial={{ ...blank, proof: p }} />}
    </section>
  );
}
