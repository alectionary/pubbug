"use client";
import { useState, useEffect, useRef } from "react";
import type { PaperAuditReport } from "@/lib/forensics/audit";
import { blank, methods, type Proof, type Draft } from "@/lib/proof";
import { Submit, Copy } from "./Submit";

const EXAMPLE_TEXT =
  "Example only. For the 12 students, M = 3.43, n = 12. The test gave t(28) = 1.20, p = .004.";

export function Audit({ query }: { query: string }) {
  const [input, set] = useState(query),
    [extra, add] = useState(""),
    [busy, wait] = useState(false),
    [error, warn] = useState(""),
    [report, show] = useState<PaperAuditReport>(),
    [stale, markStale] = useState(false),
    [draft, choose] = useState<Draft>();
  const once = useRef(false);
  async function scan(nextInput = input, nextExtra = extra) {
    wait(true);
    warn("");
    markStale(false);
    choose(undefined);
    try {
      const r = await fetch("/api/audit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          input: nextInput.trim(),
          extraText: nextExtra,
        }),
      });
      const data = await r.json();
      if (!r.ok) throw Error(data.error || "Could not scan this paper");
      show(data);
    } catch (e) {
      warn((e as Error).message);
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    if (query && !once.current) {
      once.current = true;
      void scan(query, "");
    }
  }, []);
  const paper = report?.paper;
  function open(excerpt = "", proof: Proof = blank.proof, assumption = "") {
    choose({
      ...blank,
      doi: paper && paper.source !== "raw" ? paper.doi : "",
      excerpt,
      proof,
      assumption,
    });
    requestAnimationFrame(() =>
      document.querySelector("#draft")?.scrollIntoView(),
    );
  }
  return (
    <div className="narrow">
      <div className="page-head">
        <h1>Check a paper</h1>
        <div className="actions">
          <a className="run" href={paper?.doi ? "/lab?q=" + encodeURIComponent(paper.doi) : "/lab"}>
            Open Forensic Lab (Blots, Spectra, XLSX, Drive) →
          </a>
          <a className="run" href={paper?.doi ? "/studio?q=" + encodeURIComponent(paper.doi) : "/studio"}>
            Audit with Codex or Claude →
          </a>
          <a className="run" href="/supplements">
            Screen .xlsx / .csv locally →
          </a>
        </div>
      </div>
      <p className="page-lead">
        Paste a DOI, PubMed ID, arXiv ID or public results text from any
        discipline. Include the table or paragraph for the best coverage.
      </p>
      <form
        className="card"
        onSubmit={(e) => {
          e.preventDefault();
          void scan();
        }}
      >
        <textarea
          required
          minLength={3}
          maxLength={80000}
          aria-label="Paper identifier or text"
          value={input}
          disabled={busy}
          onChange={(e) => {
            set(e.target.value);
            if (report) markStale(true);
          }}
          placeholder="10.1055/a-2870-7457 or paste results here"
        />
        <details>
          <summary>Add text from the paper or supplement</summary>
          <textarea
            aria-label="Supplement"
            value={extra}
            maxLength={40000}
            disabled={busy}
            onChange={(e) => {
              add(e.target.value);
              if (report) markStale(true);
            }}
          />
        </details>
        <div className="actions">
          <button disabled={busy}>{busy ? "Checking…" : "Run checks"}</button>
          <button
            type="button"
            disabled={busy}
            className="run"
            onClick={() => {
              set(EXAMPLE_TEXT);
              add("");
              void scan(EXAMPLE_TEXT, "");
            }}
          >
            Try example text
          </button>
        </div>
      </form>
      <small>
        Text goes to the PubBug server for analysis. Identifiers go to scholarly
        indexes. Nothing is published automatically. Use public material only.
      </small>
      {error && <p role="alert">{error}</p>}
      {stale && report && (
        <p role="status">
          Input changed. Run checks again to refresh the results below.
        </p>
      )}
      {report && paper && (
        <section>
          <h2>{paper.title}</h2>
          <p>
            {paper.fullTextSource} · {report.scannedCharCount.toLocaleString()}{" "}
            characters · {paper.totalReferencesChecked} references checked
            {paper.source !== "raw" && (
              <>
                {" "}
                ·{" "}
                <a href={"/paper/" + encodeURIComponent(paper.doi)}>
                  Open paper dossier &amp; discussion →
                </a>
              </>
            )}
          </p>
          {paper.fullTextTruncated && paper.fullTextOriginalLength && (
            <p className="notice">
              Scanned the first 180,000 of{" "}
              {paper.fullTextOriginalLength.toLocaleString()} characters. Paste
              later tables or results above to check them directly.
            </p>
          )}
          {paper.updates?.length > 0 && (
            <div className="notice">
              <b>Publisher notices recorded in Crossref:</b>
              {paper.updates.map((u) => (
                <div key={u.doi}>
                  {u.label}
                  {u.date ? " (" + u.date + ")" : ""} ·{" "}
                  <a
                    href={"https://doi.org/" + u.doi}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {u.doi} ↗
                  </a>
                </div>
              ))}
            </div>
          )}
          {paper.fullTextFallbackReason && (
            <p className="notice">{paper.fullTextFallbackReason}</p>
          )}
          {report.existingFindings.map((c) => (
            <p key={c.id}>
              <a href={"/pcve/" + c.id}>
                Existing {c.community ? "community " : ""}finding ({c.id}) ·{" "}
                {c.title}
              </a>
            </p>
          ))}
          {!report.scannedCharCount && (
            <p>
              No readable text retrieved. Add an excerpt above to scan the
              actual results.
            </p>
          )}
          <h3>
            {report.totalFlags
              ? `${report.totalFlags} ${report.totalFlags === 1 ? "lead" : "leads"} to review`
              : "No automated flags in the text checked"}
          </h3>
          {report.existingFindings.length > 0 && (
            <p>
              The registry findings above come from separate reviews. Automated
              checks can miss discrepancies across tables or sections.
            </p>
          )}
          <p>
            These are screening signals. Check rounding, test direction,
            weighting and the original source. A clear scan cannot establish
            accuracy.
          </p>
          {paper.isRetracted && (
            <div className="alert-retracted" role="alert">
              <div>
                <b>Retraction recorded</b>
                <p>
                  OpenAlex marks this paper as retracted. Check the publisher’s
                  notice.
                </p>
              </div>
            </div>
          )}
          {paper.retractedReferences.map((r) => (
            <p key={r.openAlexId} className="notice">
              Reference marked retracted ·{" "}
              <a href={r.doi ? "https://doi.org/" + r.doi : r.openAlexId}>
                {r.title}
              </a>
            </p>
          ))}
          {(report.contextGuardrails || []).length > 0 && (
            <div className="notice">
              <b>Context guardrails detected in text:</b>
              {report.contextGuardrails.map((g) => (
                <div key={g.id} style={{ marginTop: 4 }}>
                  <strong>{g.label}</strong> — {g.advice}
                </div>
              ))}
            </div>
          )}
          {(report.advancedChecks || []).map((a) => (
            <article key={a.id} className="card">
              <div className="meta">
                <span
                  className={
                    a.severity === "CRITICAL"
                      ? "pill pill-retracted"
                      : "pill pill-challenge"
                  }
                >
                  {a.label}
                </span>
                <span>
                  Reported {a.reported} · Computed {a.computed}
                </span>
              </div>
              <code>{a.excerpt}</code>
              <p>{a.explanation}</p>
              <small>{a.assumption}</small>
              {a.proof && (
                <button
                  type="button"
                  className="run"
                  style={{ marginTop: 8 }}
                  onClick={() => open(a.excerpt, a.proof, a.assumption)}
                >
                  Inspect calculation
                </button>
              )}
            </article>
          ))}
          {report.numberChecks.map((n) => (
            <article key={n.excerpt} className="card">
              <div className="meta">
                <span className="pill pill-challenge">Arithmetic lead</span>
              </div>
              <code>{n.excerpt}</code>
              <p>
                Recomputed {n.result}. {n.assumption}
              </p>
              <button
                type="button"
                className="run"
                onClick={() => open(n.excerpt, n.proof, n.assumption)}
              >
                Inspect calculation
              </button>
            </article>
          ))}
          {report.statChecks.map((s) => (
            <article key={s.id} className="card">
              <div className="meta">
                <span className="pill pill-challenge">Statcheck</span>
              </div>
              <code>{s.rawMatch}</code>
              <p>{s.explanation}</p>
              <button
                type="button"
                className="run"
                onClick={() =>
                  open(
                    s.rawMatch,
                    {
                      method: s.testType,
                      inputs: [s.statistic, s.df1, s.df2 as number].slice(
                        0,
                        methods[s.testType].length - 1,
                      ),
                      reported:
                        s.rawMatch.match(/\d*\.\d+$/)?.[0] ||
                        String(s.reportedP),
                      operator: s.reportedOperator,
                    },
                    "Standard test using printed values. Check rounding and tail choice.",
                  )
                }
              >
                Inspect calculation
              </button>
            </article>
          ))}
          {report.grimChecks.map((g) => (
            <article key={g.id} className="card">
              <div className="meta">
                <span className="pill pill-challenge">GRIM</span>
              </div>
              <code>{g.rawMatch}</code>
              <p>{g.explanation}</p>
              <button
                type="button"
                className="run"
                onClick={() =>
                  open(
                    g.rawMatch,
                    {
                      method: "grim",
                      inputs: [g.n],
                      reported: g.mean.toFixed(2),
                      operator: "=",
                    },
                    "Assumes one unweighted integer observation per participant.",
                  )
                }
              >
                Inspect calculation
              </button>
            </article>
          ))}
          {report.phraseChecks.map((f) => (
            <p key={f.id}>Language lead · {f.snippet}</p>
          ))}
          <div className="actions">
            <button onClick={() => open()}>Build report</button>
            <Copy label="Copy agent task" value={report.adversarialPrompt} />
          </div>
          <details>
            <summary>Inspect agent instructions and source text</summary>
            <pre>{report.adversarialPrompt}</pre>
          </details>
          <div id="draft">
            {draft && <Submit key={JSON.stringify(draft)} initial={draft} />}
          </div>
        </section>
      )}
    </div>
  );
}
