"use client";
import { Account } from "./Account";
import { useEffect, useState } from "react";
import { Check, Copy as CopyIcon, ShieldCheck } from "lucide-react";
import {
  blank,
  methods,
  calculate,
  validate,
  missingFields,
  normalizeIdentifier,
  isProofMethod,
  isProofOperator,
  type Draft,
} from "@/lib/proof";
import { sanitizeNeutralTone, type PreflightResult } from "@/lib/forensics/anti-fp";
import { decodeDraftHandoff } from "@/lib/handoff";

import { paperLink } from "@/lib/community";

const EQUALITY_ONLY = new Set([
  "grim",
  "frequency",
  "f1Bound",
  "accuracyRange",
  "ciBound",
]);
const STORAGE_KEY = "pubbug_draft";
const RESUBMIT_KEY = "pubbug_resubmit_draft";
const PREFILL_COMMENT_KEY = "pubbug_prefill_comment";

export function Copy({
  value,
  label = "Copy JSON",
}: {
  value: string | (() => string);
  label?: string | undefined;
}) {
  const [msg, set] = useState("");
  const [manual, setManual] = useState("");
  const copied = msg === "Copied";
  return (
    <>
      <button
        type="button"
        className="run"
        data-copied={copied ? "true" : "false"}
        onClick={async () => {
          const content = typeof value === "function" ? value() : value;
          try {
            await navigator.clipboard.writeText(content);
            setManual("");
            set("Copied");
            setTimeout(() => set(""), 2600);
          } catch {
            setManual(content);
          }
        }}
      >
        {copied ? <Check size={14} aria-hidden="true" /> : <CopyIcon size={14} aria-hidden="true" />}
        {msg || label}
      </button>
      {manual && (
        <label className="manual-copy">
          Clipboard unavailable. Select and copy the text below.
          <textarea readOnly rows={4} value={manual} onFocus={e => e.currentTarget.select()} />
          <button type="button" className="run" onClick={() => setManual("")}>Close</button>
        </label>
      )}
    </>
  );
}

export function Submit({
  initial = blank,
  persist = false,
}: {
  initial?: Draft | undefined;
  persist?: boolean | undefined;
}) {
  const [d, set] = useState<Draft>(() => initial === blank
    ? { ...initial, proof: { method: "percent", inputs: [NaN, NaN], reported: "", operator: "=" } }
    : initial),
    [raw, edit] = useState(""),
    [error, warn] = useState(""),
    [dossierRedirect, setDossierRedirect] = useState(""),
    [transferred, markTransferred] = useState(false),
    [restored, markRestored] = useState(false),
    [preflight, setPreflight] = useState<PreflightResult | null>(null),
    [preflightBusy, setPreflightBusy] = useState(false),
    [preflightError, setPreflightError] = useState("");

  useEffect(() => {
    const timer = setTimeout(() => {
      try {
        if (initial === blank && location.hash === "#calculation") {
          const key = "pubbug_calculation_transfer";
          const item = sessionStorage.getItem(key);
          history.replaceState(history.state, "", location.pathname + location.search);
          if (!item) {
            warn("That calculation expired. Paste the result again to start a new report.");
            return;
          }
          const draft = JSON.parse(item) as Draft;
          if (draft?.proof && isProofMethod(draft.proof.method) && calculate(draft.proof).mismatch) {
            set(draft);
            markTransferred(true);
            sessionStorage.removeItem(key);
            return;
          }
        }
        if (initial === blank && typeof location !== "undefined" && location.hash.startsWith("#draft=")) {
          const fromHash = decodeDraftHandoff(location.hash);
          history.replaceState(history.state, "", location.pathname + location.search);
          if (fromHash) {
            set(fromHash);
            markRestored(true);
            return;
          }
        }
        const resubmit = initial === blank && sessionStorage.getItem(RESUBMIT_KEY);
        if (resubmit) {
          sessionStorage.removeItem(RESUBMIT_KEY);
          const parsed = JSON.parse(resubmit) as Draft;
          if (parsed?.proof) {
            set(parsed);
            markRestored(true);
            return;
          }
        }
        if (persist && initial === blank) {
          const saved = sessionStorage.getItem(STORAGE_KEY);
          if (saved && saved !== JSON.stringify(blank)) {
            const parsed = JSON.parse(saved) as Draft;
            if (parsed?.proof && (parsed.doi || parsed.location || parsed.excerpt || parsed.assumption)) {
              set(parsed);
              markRestored(true);
            }
          }
        }
      } catch {}
    }, 0);
    return () => clearTimeout(timer);
  }, [persist, initial]);

  useEffect(() => {
    if (!persist || transferred || (!d.doi && !d.location && !d.assumption && !d.excerpt && !d.proof.reported)) return;
    const serialized = JSON.stringify(d);
    if (serialized === JSON.stringify(blank)) return;
    try {
      sessionStorage.setItem(STORAGE_KEY, serialized);
    } catch {}
  }, [d, persist, transferred]);

  const p = d.proof;
  const change = (patch: Partial<typeof p>) =>
    set({ ...d, proof: { ...p, ...patch } });
  const normalizedDraft: Draft = {
    ...d,
    doi: normalizeIdentifier(d.doi),
  };
  let calcMessage = "";
  let calcError = "";
  let calcMismatch = false;
  let calcState: "mismatch" | "consistent" | "inconclusive" | undefined;
  try {
    const r = calculate(p);
    calcMismatch = r.mismatch;
    calcState = r.inconclusive
      ? "inconclusive"
      : r.mismatch
        ? "mismatch"
        : "consistent";
    calcMessage =
      r.formula +
      " → " +
      r.result +
      (r.inconclusive
        ? " · Inconclusive"
        : r.mismatch
          ? " · Discrepancy"
          : " · Consistent");
  } catch (e) {
    calcError = (e as Error).message;
  }
  const missing = missingFields(normalizedDraft);
  const ready = calcMismatch && missing.length === 0;
  const toneCheck = sanitizeNeutralTone(d.assumption);

  async function runPreflight() {
    setPreflightBusy(true);
    setPreflightError("");
    try {
      const summaryText = (normalizedDraft.assumption || normalizedDraft.excerpt).trim();
      const hasValidProof =
        calcMismatch &&
        normalizedDraft.proof.inputs.every((v) => Number.isFinite(v)) &&
        Boolean(normalizedDraft.proof.reported);
      const res = await fetch("/api/preflight", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          doi: normalizedDraft.doi,
          lens: "Math / Tables",
          location: normalizedDraft.location || "Reported calculation",
          summary:
            summaryText.length >= 5
              ? summaryText
              : `DOI duplicate and errata check for ${normalizedDraft.doi}`,
          excerpt: normalizedDraft.excerpt,
          competingExplanationsTested: normalizedDraft.assumption
            ? [normalizedDraft.assumption]
            : [],
          ...(hasValidProof
            ? {
                proof: {
                  ...normalizedDraft.proof,
                  claim: "arithmetic_mismatch" as const,
                },
              }
            : {}),
        }),
      });
      const json = (await res.json()) as PreflightResult & { error?: string };
      if (!res.ok) throw Error(json.error || "Preflight check failed.");
      setPreflight(json);
    } catch (e) {
      setPreflightError(
        e instanceof Error ? e.message : "Could not run preflight check.",
      );
    } finally {
      setPreflightBusy(false);
    }
  }

  function load() {
    setDossierRedirect("");
    try {
      const obj = JSON.parse(raw);
      if (obj?.schema === "pubbug-evidence-bundle/v1") {
        const cleanDoi =
          typeof obj.doi === "string" ? normalizeIdentifier(obj.doi) : "";
        if (obj.proof) {
          const clean = {
            doi: cleanDoi,
            location: String(obj.location || "").slice(0, 120),
            excerpt: String(
              Array.isArray(obj.observations) && obj.observations[0]
                ? obj.observations[0]
                : obj.summary || "",
            ).slice(0, 400),
            assumption: String(
              Array.isArray(obj.caveats) && obj.caveats[0]
                ? obj.caveats[0]
                : "Verify against the original source and errata.",
            ).slice(0, 320),
            agent: "PubBug Forensic Lab",
            proof: obj.proof,
          };
          validate(clean);
          set(clean);
          warn("Calculation loaded. Check these numbers against the paper.");
          return;
        }
        if (cleanDoi) {
          const kind =
            obj.lens === "Image / Blot" || obj.lens === "Spectra / Vector"
              ? "figure"
              : obj.lens === "Spreadsheet / Source Data"
                ? "data"
                : obj.lens === "ML Code"
                  ? "methodology"
                  : "statistical";
          const bodyText = [
            String(obj.summary || ""),
            Array.isArray(obj.observations) && obj.observations.length
              ? "Observations:\n" + obj.observations.map((o: unknown) => `- ${o}`).join("\n")
              : "",
            Array.isArray(obj.caveats) && obj.caveats.length
              ? "Context checked:\n" + obj.caveats.map((c: unknown) => `- ${c}`).join("\n")
              : "",
          ]
            .filter(Boolean)
            .join("\n\n")
            .slice(0, 1950);
          try {
            sessionStorage.setItem(
              PREFILL_COMMENT_KEY,
              JSON.stringify({
                doi: cleanDoi,
                kind,
                location: String(obj.location || "").slice(0, 120),
                excerpt: String(
                  Array.isArray(obj.observations) ? obj.observations[0] || "" : "",
                ).slice(0, 480),
                body: bodyText,
                agent: "PubBug Forensic Lab",
              }),
            );
          } catch {}
          setDossierRedirect(paperLink(cleanDoi) + "#compose-comment");
          warn(
            "This form holds one calculation. Share your finding as a paper comment instead. Review the draft before you post.",
          );
          return;
        }
        throw Error(
          "No calculation found in that draft. Look up the paper by DOI and add your finding as a comment.",
        );
      }
      const clean = {
        ...obj,
        doi: typeof obj.doi === "string" ? normalizeIdentifier(obj.doi) : "",
      };
      validate(clean);
      const {
        doi,
        location,
        excerpt,
        assumption,
        agent,
        proof: { method, reported, operator, inputs },
      } = clean;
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
      {transferred && <p role="status">Your calculation is filled in. Check the original numbers, add the paper ID and tell readers where to find the result.</p>}
      {restored && (
        <p className="notice">
          Restored your saved draft.{" "}
          <button
            type="button"
            className="run"
            onClick={() => {
              set(blank);
              markRestored(false);
              try {
                if (!transferred) sessionStorage.removeItem(STORAGE_KEY);
              } catch {}
            }}
          >
            Clear draft
          </button>
        </p>
      )}
      <details className="disclosure-clean">
        <summary>Import an agent's JSON draft</summary>
        <div className="disclosure-clean-body" style={{ paddingTop: 12 }}>
          <textarea
            aria-label="Agent draft"
            value={raw}
            onChange={(e) => edit(e.target.value)}
          />
          <button onClick={load}>Load draft</button>
          <p role="status">{error}</p>
          {dossierRedirect && (
            <a className="cta" href={dossierRedirect}>
              Draft a comment
            </a>
          )}
        </div>
      </details>
      <label>
        Calculation
        <select
          value={p.method}
          onChange={(e) => {
            const method = e.target.value;
            if (!isProofMethod(method)) return;
            change({
              method,
              inputs: methods[method]
                .slice(1)
                .map(() => NaN),
              operator: "=",
              reported: "",
            });
          }}
        >
          {Object.entries(methods).map(([m, [name]]) => (
            <option key={m} value={m}>
              {name}
            </option>
          ))}
        </select>
      </label>
      <div className="fields">
        {methods[p.method].slice(1).map((field, i) => (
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
        {!EQUALITY_ONLY.has(p.method) && (
          <label>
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
        <label>
          Reported value
          <input
            value={p.reported}
            onChange={(e) => change({ reported: e.target.value })}
          />
        </label>
      </div>
      <small>
        Keep trailing zeros (enter 3.00 if the paper prints 3.00). GRIM expects
        one whole number per participant. Use 0 to 100 for percentages.{" "}
        {p.method === "accuracyRange" &&
          "Use the same scale for all rates (0 to 1 or 0 to 100) and a single binary confusion matrix."}
        {p.method === "f1Bound" &&
          "Use fractions for all three metrics and the same weights across observations."}
      </small>
      <div className="output" data-state={calcState} role="status">
        {p.reported ? calcMessage || calcError : "Enter the source numbers and the value printed in the paper."}
      </div>
      {(
        [
          ["doi", "Paper DOI or PMID", "10.…, https://doi.org/…, or PMID:12345678"],
          ["location", "Location", "Table, row and page"],
          [
            "excerpt",
            "Source values",
            "Copy the numbers and units exactly as printed.",
          ],
          [
            "assumption",
            "Assumptions",
            "For example, did the authors count each patient once or count every visit?",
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
              onBlur={
                k === "doi"
                  ? () => set({ ...d, doi: normalizeIdentifier(d.doi) })
                  : undefined
              }
              onChange={(e) => set({ ...d, [k]: e.target.value })}
            />
          )}
        </label>
      ))}
      {toneCheck.flaggedTerms.length > 0 && (
        <div className="notice preflight-box" role="status">
          <strong>Use factual wording:</strong>{" "}
          Avoid attributing intent ({toneCheck.flaggedTerms.join(", ")}).{" "}
          <button
            type="button"
            className="run"
            onClick={() => set({ ...d, assumption: toneCheck.cleaned })}
          >
            Replace with neutral wording
          </button>
        </div>
      )}
      {normalizedDraft.doi.trim().length >= 6 && (
        <div className="preflight-box">
          <div className="actions">
            <button
              type="button"
              className="run"
              disabled={preflightBusy}
              onClick={() => void runPreflight()}
            >
              <ShieldCheck size={14} aria-hidden="true" />
              {preflightBusy
                ? "Checking records, errata and retractions…"
                : "Check duplicates and errata"}
            </button>
            <small>Searches PubBug, Crossref errata and retractions for this DOI.</small>
          </div>
          {preflightError && <p role="alert">{preflightError}</p>}
          {preflight && (
            <div className="preflight-result" role="status">
              <p>
                <strong>
                  {preflight.status === "PASS"
                    ? "No blockers found"
                    : preflight.status === "WARN_CHECK_CONTEXT"
                      ? "Review context before posting"
                      : "Hold: possible false alarm or duplicate"}
                </strong>{" "}
                ({preflight.readinessScore}/100)
                {preflight.pubpeerSearchUrl && (
                  <>
                    {" · "}
                    <a
                      href={preflight.pubpeerSearchUrl}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Search PubPeer ↗
                    </a>
                  </>
                )}
              </p>
              {preflight.blockers.map((b) => (
                <p key={b.id} className="preflight-item blocker">
                  <b>{b.label}:</b> {b.detail}
                </p>
              ))}
              {preflight.warnings.map((w) => (
                <p key={w.id} className="preflight-item warn">
                  <b>{w.label}:</b> {w.detail}
                </p>
              ))}
            </div>
          )}
        </div>
      )}
      {ready ? (
        <Account
          body={{ draft: normalizedDraft }}
          submitted={() => {
            try {
              if (!transferred) sessionStorage.removeItem(STORAGE_KEY);
            } catch {}
          }}
        />
      ) : (
        <>
          <small role="status">
            {calcState === "consistent"
              ? "Calculation is compatible with the reported value; only discrepancies can be submitted."
              : calcState === "inconclusive"
                ? "Calculation is inconclusive at this precision and cannot be submitted."
                : !calcMismatch
                  ? (p.reported ? calcError : "") || "Enter valid source numbers and a reported value that disagrees."
                  : ""}
            {missing.length > 0
              ? `${!calcMismatch ? " " : ""}Still needed: ${missing.join(", ")}.`
              : ""}
          </small>
          <button disabled>Complete report to submit</button>
        </>
      )}
      <div className="actions">
        <Copy value={JSON.stringify(normalizedDraft, null, 2)} />
      </div>
    </section>
  );
}
