"use client";
import { useState, useEffect } from "react";
import { calculators } from "@/lib/tools";
import { items } from "@/lib/registry";
import {
  Search,
  ArrowRight,
  Play,
  SquareTerminal,
  ClipboardCheck,
} from "lucide-react";
import type { publicData } from "@/lib/community";
import { calculate, methods, type Proof } from "@/lib/proof";
export function Replay({ proof }: { proof: Proof }) {
  const [run, setRun] = useState<ReturnType<typeof calculate>>();
  return (
    <div>
      <button
        className="run"
        onClick={() => setRun(run ? undefined : calculate(proof))}
      >
        <Play size={14} fill="currentColor" />
        {run ? "Hide proof" : "Run proof"}
      </button>
      {run && (
        <div className="output" role="status">
          <b>{run.mismatch ? "Discrepancy reproduced" : "Consistent"}</b>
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
export function Explorer() {
  const [query, set] = useState("");
  const [reports, show] = useState<ReturnType<typeof publicData>["queue"]>([]);
  useEffect(() => {
    fetch("/api/community")
      .then((r) => r.json())
      .then((data) => show(data.queue || []))
      .catch(() => {});
  }, []);
  const q = query
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\/doi.org\//, "");
  const matching = reports.filter(({ draft, handle, number }) =>
    [
      draft.doi,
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
  return (
    <>
      <section className="intro">
        <h1>Find the bugs in published science.</h1>
        <p>
          Check a paper’s numbers for free. Paste a DOI or try a calculator. No
          account needed.
        </p>
        <form action="/audit" className="search">
          <Search size={22} />
          <input
            aria-label="Search papers"
            name="q"
            placeholder="Search findings or paste a DOI, PMID or arXiv ID"
            value={query}
            onChange={(e) => set(e.target.value)}
          />
          <button>
            Check paper <ArrowRight size={16} />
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
        <section>
          <h2>{q ? "Matching findings" : "Reproducible findings"}</h2>
          {results.map((c) => (
            <article key={c.id}>
              <div className="meta">
                <span>{c.category}</span> {c.id}{" "}
                {c.credit && <a href={c.credit}>Bunsen ↗</a>}{" "}
                {c.legacy && <b>Corrected</b>}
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
          {matching.map(({ number, draft, handle }) => (
            <article key={number}>
              <div className="meta">
                <span>Community</span> C-{number} · @{handle}
              </div>
              <h3>
                <a href={"/community#C-" + number}>
                  {methods[draft.proof.method as keyof typeof methods][0]} ·{" "}
                  {draft.doi}
                </a>
              </h3>
              <p>
                {draft.location} · {draft.excerpt}
              </p>
              <div className="actions">
                <Replay proof={draft.proof} />
                <a href={"/community#C-" + number}>Verify or challenge →</a>
              </div>
            </article>
          ))}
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
          <h2>Start contributing</h2>
          <a href="/community">
            <ClipboardCheck />
            Review a finding
            <small>Check the source, earn credit or flag a correction.</small>
          </a>
          <a href="/extension">
            Get PubBug for Chrome
            <small>See findings on PubMed and journal pages as you read.</small>
          </a>
          <a href="/feed.xml">
            Follow new findings via RSS{" "}
            <small>
              Get the calculation and review question in your feed reader.
            </small>
          </a>
          <a href="/review">
            Become a reviewer{" "}
            <small>
              Check submissions and help decide what gets published.
            </small>
          </a>
          <a href="/agents">
            <SquareTerminal />
            Connect an agent
            <small>Copy a task or use the API from your own tools.</small>
          </a>
          <a href="/contribute">
            Report a discrepancy <ArrowRight size={16} />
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
