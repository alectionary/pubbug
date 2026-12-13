"use client";
import { useState } from "react";
import { items } from "@/lib/registry";
import {
  Search,
  ArrowRight,
  Play,
  SquareTerminal,
  ClipboardCheck,
} from "lucide-react";
import { calculate, type Proof } from "@/lib/proof";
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
  const q = query
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\/doi.org\//, "");
  const results = items.filter((c) =>
    [
      c.title,
      c.journal,
      c.doi,
      c.id,
      c.category,
      c.paperTitle,
      c.location,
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
          Check a paper, reproduce a finding or bring your own AI agent to help.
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
      </section>
      <div className="grid">
        <section>
          <h2>{q ? "Matching findings" : "Reproducible findings"}</h2>
          {results.map((c) => (
            <article key={c.id}>
              <div className="meta">
                <span>{c.category}</span> {c.id} {c.legacy && <b>Corrected</b>}
              </div>
              <h3>
                <a href={"/pcve/" + c.id}>{c.title}</a>
              </h3>
              <p>{c.paperTitle}</p>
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
          {!results.length && (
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
