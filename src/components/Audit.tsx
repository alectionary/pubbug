"use client";
import { count as track } from "@/lib/participation";
import { useState, useEffect, useRef, useCallback } from "react";
import type { PaperAuditReport } from "@/lib/forensics/audit";
import { blank, methods, type Proof, type Draft } from "@/lib/proof";
import { paperLink, source } from "@/lib/community";
import { Submit, Copy } from "./Submit";
import { PaperChecks } from "./PassedChecks";
import { PrivacyBadge } from "./SurfaceChrome";

const EXAMPLE_TEXT =
  "Example only. For the 12 students, M = 3.43, n = 12. The test gave t(28) = 1.20, p = .004.";

export function Audit({ query }: { query: string }) {
  const [input, set] = useState(query),
    [extra, add] = useState(""),
    [busy, wait] = useState(false),
    [error, warn] = useState(""),
    [report, show] = useState<PaperAuditReport & { questions?: { slug: string; question: string }[] }>(),
    [stale, markStale] = useState(false),
    [draft, choose] = useState<Draft>();
  const active = useRef<AbortController | null>(null);
  function invalidate() {
    if (report) markStale(true);
    choose(undefined);
    show(undefined);
    warn("");
  }
  const runScan = useCallback(async (nextInput: string, nextExtra: string) => {
    track("start");
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    show(undefined);
    wait(true);
    warn("");
    markStale(false);
    choose(undefined);
    try {
      const r = await fetch("/api/audit", {
        method: "POST",
        signal: controller.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          input: nextInput.trim(),
          extraText: nextExtra,
        }),
      });
      const data = await r.json();
      if (!r.ok) throw Error(data.error || "Could not scan this paper");
      if (!controller.signal.aborted) { show(data); track("finish"); }
    } catch (e) {
      if (!controller.signal.aborted) warn((e as Error).message);
    } finally {
      if (active.current === controller) wait(false);
    }
  }, []);
  useEffect(() => {
    if (!query) return;
    const timer = setTimeout(() => {
      void runScan(query, "");
    }, 0);
    return () => {
      clearTimeout(timer);
      active.current?.abort();
    };
  }, [query, runScan]);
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
      <nav className="breadcrumb-bar" aria-label="Breadcrumb">
        <a href="/tools">Tools</a>
        <span aria-hidden="true">/</span>
        <span className="breadcrumb-id">Quick paper scan</span>
      </nav>
      <div className="eyebrow-row">
        <PrivacyBadge boundary="server-analyzed" />
        <a className="pill" href="/notebook">Unpublished draft? Check it privately</a>
      </div>
      <h1>Scan a published paper</h1>
      <p className="page-lead">Paste a DOI, PubMed ID, arXiv ID, or published results to check p-values, GRIM means, percentages, and retractions.</p>
      <form
        className="card"
        onSubmit={(e) => {
          e.preventDefault();
          void runScan(input, extra);
        }}
      >
        <textarea
          required
          minLength={3}
          maxLength={80000}
          aria-label="Paper identifier or text"
          value={input}
          disabled={busy}
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === "Enter" && !busy && input.trim().length >= 3) {
              e.preventDefault();
              void runScan(input, extra);
            }
          }}
          onChange={(e) => {
            set(e.target.value);
            invalidate();
          }}
          placeholder="10.1055/a-2870-7457 or paste published results here"
        />
        <details className="disclosure-clean">
          <summary>Add text from the paper or supplement</summary>
          <div className="disclosure-clean-body" style={{ paddingTop: 12 }}>
            <label htmlFor="audit-extra">Additional results or table text</label>
            <textarea
              id="audit-extra"
              placeholder="Paste paywalled results, later sections, or tables with column headings and units"
              value={extra}
              maxLength={40000}
              disabled={busy}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === "Enter" && !busy && input.trim().length >= 3) {
                  e.preventDefault();
                  void runScan(input, extra);
                }
              }}
              onChange={(e) => {
                add(e.target.value);
                invalidate();
              }}
            />
          </div>
        </details>
        <div className="actions">
          <button disabled={busy || input.trim().length < 3}>{busy ? "Checking…" : "Run checks"}</button>
          {busy && <button className="run" type="button" onClick={() => {
            active.current?.abort();
            wait(false);
            warn("Check cancelled. Your input is still here.");
          }}>Cancel</button>}
          <button
            type="button"
            disabled={busy}
            className="run"
            onClick={() => {
              set(EXAMPLE_TEXT);
              add("");
              void runScan(EXAMPLE_TEXT, "");
            }}
          >
            Try example text
          </button>
        </div>
      </form>
      <small>
        Your text goes to the PubBug server to run these checks, and paper IDs go to public research indexes. Nothing is published automatically. Use public text only.
      </small>
      {busy && (
        <div className="loading-card" role="status" aria-live="polite">
          <span className="pulse-dot" aria-hidden="true" />
          <span>Fetching the paper and checking the numbers…</span>
        </div>
      )}
      {error && (
        <div role="alert" className="notice">
          <p>{error}</p>
          {input.trim().length >= 3 && (
            <div className="actions" style={{ marginTop: 8 }}>
              <button
                type="button"
                className="run"
                disabled={busy}
                onClick={() => void runScan(input, extra)}
              >
                Try again
              </button>
            </div>
          )}
        </div>
      )}
      {!report && !busy && <div className="actions">
        <a href="/start">Try a guided audit</a>
        <a href="/studio">Check a PDF locally</a>
        <a href="/lab">Compare figures</a>
        <a href="/supplements">Screen a spreadsheet</a>
      </div>}
      {stale && !busy && (
        <p role="status">
          Input changed. Run checks again to see updated results.
        </p>
      )}
      {report && paper && (
        <section>
          <h2>{paper.title}</h2>
          <PaperChecks report={report} />
          {report.coverage.detectorErrors.length > 0 && <p className="notice">The scan was incomplete. These checks failed to run ({report.coverage.detectorErrors.join(", ")}).</p>}
          {paper.doi && paper.source !== "raw" && <>
            {report.questions?.map(q => <div key={q.slug} className="check-call">
              Open question · <a href={"/checks/" + q.slug}>{q.question}</a>
            </div>)}
            <div className="actions">
              <a className="cta" href={source(paper.doi)} target="_blank" rel="noreferrer">Read original ↗</a>
              <a className="run" href={paperLink(paper.doi) + "#compose-comment"}>Add a source note</a>
            </div>
            <div className="actions">
            <a href={"/screen?source=" + encodeURIComponent(paper.doi)}>Check references</a>
            <a href={"/lab?q=" + encodeURIComponent(paper.doi)}>Open in Lab</a>
            <a href={"/studio?q=" + encodeURIComponent(paper.doi)}>Audit with an agent</a>
          </div></>}
          <p>
            {paper.fullTextSource} · {report.scannedCharCount.toLocaleString()}{" "}
            characters · {paper.totalReferencesChecked} references checked
            {paper.source !== "raw" && (
              <>
                {" "}
                ·{" "}
                <a href={"/paper/" + encodeURIComponent(paper.doi)}>
                  Read the paper’s cases and comments
                </a>
              </>
            )}
          </p>
          {paper.fullTextTruncated && paper.fullTextOriginalLength && (
            <p className="notice">
              Scanned the first 180,000 of{" "}
              {paper.fullTextOriginalLength.toLocaleString()} characters (plus
              later tab-delimited tables where available). Paste later results
              text above to check them directly.
            </p>
          )}
          {paper.updates?.length > 0 && (
            <div className="notice">
              <b>Publisher notices in Crossref:</b>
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
            paper.fullTextFallbackReason.startsWith("PMC full-text retrieval failed for ") ? (
              <div className="notice">
                <p>
                  {report.scannedCharCount > 0
                    ? "Could not load full text from PubMed Central, so only the abstract was scanned. Paste the results and tables above to check the whole paper."
                    : "Could not load full text or abstract from PubMed Central. Paste the results text above to run checks."}
                </p>
                <details>
                  <summary>Technical details</summary>
                  <small>{paper.fullTextFallbackReason}</small>
                </details>
              </div>
            ) : (
              <p className="notice">{paper.fullTextFallbackReason}</p>
            )
          )}
          {report.existingFindings.map((c) => (
            <p key={c.id}>
              <a href={c.canonicalPath}>
                Existing {c.community ? "community " : ""}case ({c.status}) ·{" "}
                {c.title}
              </a>
            </p>
          ))}
          {!report.scannedCharCount && (
            <p>
              No readable text came back. Paste the results section above to check it directly.
            </p>
          )}
          {report.totalFlags > 0 && <h3 role="status">
            {report.totalFlags} {report.totalFlags === 1 ? "lead" : "leads"} to review
          </h3>}
          {report.existingFindings.length > 0 && (
            <p>
              The existing cases above come from separate human and agent reviews. Automated checks can miss errors across tables or sections.
            </p>
          )}
          {report.totalFlags > 0 && <p>
            Check the original paper for rounding, test direction and weighting before drawing conclusions.
          </p>}
          {paper.isRetracted && (
            <div className="alert-retracted" role="alert">
              <div>
                <b>Retraction recorded</b>
                <p>
                  OpenAlex marks this paper as retracted. Check the publisher's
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
              <b>Things to check before flagging:</b>
              {report.contextGuardrails.map((g) => (
                <div key={g.id} style={{ marginTop: 4 }}>
                  <strong>{g.label}:</strong> {g.advice}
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
                      reported: g.mean.toFixed(g.decimals),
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
            <article key={f.id} className="card">
              <div className="meta">
                <span className="pill pill-challenge">
                  {f.kind === "TORTURED_PHRASE"
                    ? "Tortured phrase"
                    : f.kind === "LLM_ARTIFACT"
                      ? "LLM artifact"
                      : f.kind}
                </span>
                <span>
                  &ldquo;{f.phrase}&rdquo; instead of &ldquo;{f.canonicalTerm}&rdquo;
                </span>
              </div>
              <blockquote>{f.snippet}</blockquote>
            </article>
          ))}
          <div className="actions">
            <button onClick={() => open()}>Build report</button>
            <Copy label="Copy agent task" value={report.adversarialPrompt} />
          </div>
          <details>
            <summary>See the agent prompt and source text</summary>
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
