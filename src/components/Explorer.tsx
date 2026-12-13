"use client";
import { useState, useEffect } from "react";
import { calculators } from "@/lib/tools";
import { items } from "@/lib/registry";
import { Search, ArrowRight, Play } from "lucide-react";
import type { publicData } from "@/lib/community";
import {
  calculate,
  methods,
  normalizeIdentifier,
  type Proof,
} from "@/lib/proof";

export function Replay({
  proof,
  defaultOpen = false,
}: {
  proof: Proof;
  defaultOpen?: boolean;
}) {
  const [run, setRun] = useState<ReturnType<typeof calculate> | undefined>(() =>
    defaultOpen ? calculate(proof) : undefined,
  );
  return (
    <div>
      <button
        type="button"
        className="run"
        onClick={() => setRun(run ? undefined : calculate(proof))}
      >
        <Play size={14} fill="currentColor" />
        {run ? "Hide proof" : "Run proof"}
      </button>
      {run && (
        <div className="output" role="status">
          <b>
            {run.inconclusive
              ? "Inconclusive"
              : run.mismatch
                ? "Discrepancy reproduced"
                : "Consistent"}
          </b>
          <code>{run.formula}</code>Reported {proof.operator} {proof.reported} ·
          Computed <strong>{run.result}</strong>
          <small>
            Recalculated on this device. Check the source and assumptions
            separately.
          </small>
        </div>
      )}
    </div>
  );
}

function looksLikePaperCheck(raw: string) {
  const t = raw.trim();
  if (!t) return true;
  if (/^10\.\d{4,9}\//i.test(normalizeIdentifier(t))) return true;
  if (/^(?:pmid[:\s]*|https?:\/\/pubmed\.ncbi\.nlm\.nih\.gov\/)?\d{5,9}\/?$/i.test(t))
    return true;
  if (/^(?:arxiv:|https?:\/\/arxiv\.org\/)?\d{4}\.\d{4,5}/i.test(t)) return true;
  if (t.length >= 24 || /[=%<>()]/.test(t)) return true;
  return false;
}

export function Explorer() {
  const [query, set] = useState("");
  const [reports, show] = useState<ReturnType<typeof publicData>["queue"]>([]);
  const [reviews, setReviews] = useState<
    ReturnType<typeof publicData>["reviews"]
  >([]);
  useEffect(() => {
    fetch("/api/community")
      .then((r) => r.json())
      .then((data) => {
        show(data.queue || []);
        setReviews(data.reviews || []);
      })
      .catch(() => {});
  }, []);
  const challengedIds = new Set(
    reviews.filter((r) => r.action === "Challenge").map((r) => r.finding),
  );
  const verifiedCounts = new Map<string, number>();
  for (const r of reviews) {
    if (r.action === "Verify")
      verifiedCounts.set(r.finding, 1 + (verifiedCounts.get(r.finding) || 0));
  }
  const q = normalizeIdentifier(query).toLowerCase();
  const matching = reports.filter(({ draft, handle, number }) =>
    [
      draft.doi,
      draft.meta?.paperTitle || "",
      draft.meta?.journal || "",
      draft.location,
      draft.excerpt,
      handle,
      "C-" + number,
      methods[draft.proof.method as keyof typeof methods][0],
    ]
      .join(" ")
      .toLowerCase()
      .includes(q),
  );
  const results = items.filter((c) =>
    [
      c.title,
      c.journal,
      c.doi,
      c.pmid || "",
      c.pmcid || "",
      c.id,
      c.category,
      c.paperTitle,
      c.location,
      c.excerpt,
      c.question,
      c.credit ? "Bunsen" : "",
      c.year,
    ]
      .join(" ")
      .toLowerCase()
      .includes(q),
  );
  const totalMatches = results.length + matching.length;
  return (
    <>
      <section className="intro">
        <h1>Find the bugs in published science.</h1>
        <p>
          Check a paper’s numbers for free. Paste a DOI or try a calculator. No
          account needed.
        </p>
        <form
          action="/audit"
          className="search"
          onSubmit={(e) => {
            if (!looksLikePaperCheck(query) && totalMatches > 0) {
              e.preventDefault();
              document
                .querySelector("#findings")
                ?.scrollIntoView({ behavior: "smooth" });
            }
          }}
        >
          <Search size={22} />
          <input
            aria-label="Search papers"
            name="q"
            placeholder="Search findings or paste a DOI, PMID or arXiv ID"
            value={query}
            onChange={(e) => set(e.target.value)}
          />
          <button>
            {query.trim() && !looksLikePaperCheck(query) && totalMatches > 0
              ? `Show ${totalMatches} match${totalMatches === 1 ? "" : "es"}`
              : "Check paper"}{" "}
            <ArrowRight size={16} />
          </button>
        </form>
        <div className="tool-links">
          <strong>Quick checks</strong>
          {calculators.map((c) => (
            <a key={c.slug} href={"/tools/" + c.slug}>
              {c.label}
            </a>
          ))}
        </div>
      </section>
      <div className="grid">
        <section id="findings">
          <h2>{q ? "Matching findings" : "Reproducible findings"}</h2>
          {results.map((c) => (
            <article key={c.id}>
              <div className="meta">
                <span>{c.category}</span> {c.id}{" "}
                {c.credit && <a href={c.credit}>Bunsen ↗</a>}{" "}
                {c.corrected && <b>Corrected</b>}
                {challengedIds.has(c.id) && (
                  <b className="badge-challenge">Challenged</b>
                )}
                {!challengedIds.has(c.id) && verifiedCounts.get(c.id) && (
                  <b className="badge-verified">
                    {verifiedCounts.get(c.id)} verified
                  </b>
                )}
              </div>
              <h3>
                <a href={"/pcve/" + c.id}>{c.title}</a>
              </h3>
              <p>{c.paperTitle}</p>
              <a className="prompt" href={"/pcve/" + c.id + "#review"}>
                {c.question}
              </a>
              <small>
                {c.journal} · {c.year}
              </small>
              <div className="actions">
                <Replay proof={c.proof} />
                <a href={"/pcve/" + c.id}>
                  Check source <ArrowRight size={14} />
                </a>
              </div>
            </article>
          ))}
          {matching.map(({ number, draft, handle }) => {
            const id = "C-" + number;
            return (
              <article key={number}>
                <div className="meta">
                  <span>Community</span> {id} · @{handle}
                  {challengedIds.has(id) && (
                    <b className="badge-challenge">Challenged</b>
                  )}
                  {!challengedIds.has(id) && verifiedCounts.get(id) && (
                    <b className="badge-verified">
                      {verifiedCounts.get(id)} verified
                    </b>
                  )}
                </div>
                <h3>
                  <a href={"/pcve/" + id}>
                    {methods[draft.proof.method as keyof typeof methods][0]} ·{" "}
                    {draft.meta?.paperTitle || draft.doi}
                  </a>
                </h3>
                <p>
                  {draft.location} · {draft.excerpt}
                </p>
                {draft.meta?.journal && (
                  <small>
                    {draft.meta.journal}
                    {draft.meta.year ? " · " + draft.meta.year : ""}
                  </small>
                )}
                <div className="actions">
                  <Replay proof={draft.proof} />
                  <a href={"/pcve/" + id}>Verify or challenge →</a>
                </div>
              </article>
            );
          })}
          {!results.length && !matching.length && (
            <p>
              No match in the registry.{" "}
              <a href={"/audit?q=" + encodeURIComponent(query)}>
                Start a check
              </a>{" "}
              with an identifier or excerpt.
            </p>
          )}
        </section>
        <aside>
          <h2>Contribute</h2>
          <a href="/contribute">
            Report a discrepancy
            <small>Submit a source-linked calculation for community review.</small>
          </a>
          <a href="/community">
            Verify or challenge a finding
            <small>Check an open finding, earn credit or flag a correction.</small>
          </a>
          <a href="/extension">
            Get PubBug for Chrome
            <small>See findings on PubMed and journal pages as you read.</small>
          </a>
          <p>
            Every calculation has limits. A mismatch alone cannot establish
            fraud.
          </p>
        </aside>
      </div>
    </>
  );
}
