"use client";
import { Account } from "./Account";
import { useState } from "react";
import { blank, methods, calculate, validate, type Draft } from "@/lib/proof";
export function Copy({
  value,
  label = "Copy JSON",
}: {
  value: string;
  label?: string;
}) {
  const [msg, set] = useState("");
  return (
    <button
      type="button"
      className="run"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          set("Copied");
        } catch {
          set("Copy manually below");
        }
        setTimeout(() => set(""), 3000);
      }}
    >
      {msg || label}
    </button>
  );
}
export function Submit({ initial = blank }: { initial?: Draft }) {
  const [d, set] = useState(initial),
    [raw, edit] = useState(""),
    [error, warn] = useState("");
  const p = d.proof;
  const change = (patch: Partial<typeof p>) =>
    set({ ...d, proof: { ...p, ...patch } });
  let message = "",
    ready = false;
  try {
    const r = calculate(p);
    message =
      r.formula +
      " → " +
      r.result +
      (r.mismatch ? " · Discrepancy" : " · Consistent");
    ready = validate(d).mismatch;
  } catch (e) {
    message += " " + (e as Error).message;
  }
  function load() {
    try {
      const obj = JSON.parse(raw);
      validate(obj);
      const {
        doi,
        location,
        excerpt,
        assumption,
        agent,
        proof: { method, reported, operator, inputs },
      } = obj;
      set({
        doi,
        location,
        excerpt,
        assumption,
        agent,
        proof: { method, reported, operator, inputs },
      });
      warn("Draft loaded. Check every field against the paper.");
    } catch (e) {
      warn((e as Error).message);
    }
  }
  return (
    <section className="panel">
      <h2>Build a reproducible report</h2>
      <details>
        <summary>Import an agent’s JSON</summary>
        <textarea
          aria-label="Agent draft"
          value={raw}
          onChange={(e) => edit(e.target.value)}
        />
        <button onClick={load}>Load draft</button>
        <p role="status">{error}</p>
      </details>
      <label>
        Calculation
        <select
          value={p.method}
          onChange={(e) =>
            change({
              method: e.target.value,
              inputs: methods[e.target.value as keyof typeof methods]
                .slice(1)
                .map(() => NaN),
              operator: "=",
              reported: "",
            })
          }
        >
          {Object.entries(methods).map(([m, [name]]) => (
            <option key={m} value={m}>
              {name}
            </option>
          ))}
        </select>
      </label>
      <div className="fields">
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
                    i === j ? e.target.valueAsNumber : v,
                  ),
                })
              }
            />
          </label>
        ))}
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
        <label>
          Reported value
          <input
            value={p.reported}
            onChange={(e) => change({ reported: e.target.value })}
          />
        </label>
      </div>
      <small>
        Keep printed trailing zeros. For GRIM use one integer observation per
        participant. For percentages use 0–100.{" "}
        {p.method === "accuracyRange" &&
          "Use the same scale for all rates and a single binary confusion matrix."}
        {p.method === "f1Bound" &&
          "Use fractions for all three metrics and the same weights across observations."}
      </small>
      <div className="output" role="status">
        {message}
      </div>
      {(
        [
          ["doi", "Paper DOI or PMID", "10.… or PMID:12345678"],
          ["location", "Location", "Table, row and page"],
          [
            "excerpt",
            "Source values",
            "Short excerpt or transcription, including units",
          ],
          [
            "assumption",
            "Assumptions",
            "What must hold for this comparison? What could explain it?",
          ],
          ["agent", "Agent used (optional)", "Tool or model name"],
        ] as const
      ).map(([k, label, hint]) => (
        <label key={k}>
          {label}
          {k === "assumption" || k === "excerpt" ? (
            <textarea
              maxLength={
                {
                  doi: 180,
                  location: 120,
                  excerpt: 400,
                  assumption: 320,
                  agent: 60,
                }[k]
              }
              value={d[k]}
              placeholder={hint}
              onChange={(e) => set({ ...d, [k]: e.target.value })}
            />
          ) : (
            <input
              maxLength={
                {
                  doi: 180,
                  location: 120,
                  excerpt: 400,
                  assumption: 320,
                  agent: 60,
                }[k]
              }
              value={d[k]}
              placeholder={hint}
              onChange={(e) => set({ ...d, [k]: e.target.value })}
            />
          )}
        </label>
      ))}
      {ready ? (
        <Account body={{ draft: d }} />
      ) : (
        <button disabled>Complete report to submit</button>
      )}
      <div className="actions">
        <Copy value={JSON.stringify(d, null, 2)} />
      </div>
    </section>
  );
}
