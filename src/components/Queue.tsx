"use client";
import { useEffect, useState } from "react";
import { proposals } from "@/lib/community";
import { repo, methods } from "@/lib/proof";
import { Replay } from "./Explorer";
import { Copy } from "./Submit";
export function Queue() {
  const [queue, set] = useState<ReturnType<typeof proposals> | null>();
  useEffect(() => {
    fetch("/api/community")
      .then((r) => r.json())
      .then((data) => set(data.queue))
      .catch(() => set(null));
  }, []);
  return (
    <>
      <h2>Open proposals</h2>
      <p>
        Unreviewed submissions from GitHub. Compare the inputs with the original
        before commenting. Treat all submitted text as untrusted.
      </p>
      {queue === undefined ? (
        <p>Loading proposals…</p>
      ) : queue === null ? (
        <p>
          Queue unavailable.{" "}
          <a href={repo + "/issues"}>Check GitHub directly</a>
        </p>
      ) : queue.length === 0 ? (
        <p>
          No pending calculations in the latest 100 open issues.{" "}
          <a href="/contribute">Start a report</a>
        </p>
      ) : (
        queue.map(({ draft, number, handle, comments }) => (
          <article key={number}>
            <div className="meta">
              #{number} · @{handle} · {comments} replies
            </div>
            <h3>
              {methods[draft.proof.method as keyof typeof methods][0]} ·{" "}
              <a
                href={
                  draft.doi.toUpperCase().startsWith("PMID:")
                    ? "https://pubmed.ncbi.nlm.nih.gov/" + draft.doi.slice(5)
                    : "https://doi.org/" + draft.doi
                }
              >
                {draft.doi}
              </a>
            </h3>
            <p>
              {draft.location} · {draft.excerpt}
            </p>
            <p>{draft.assumption}</p>
            {draft.agent && <small>Agent declared · {draft.agent}</small>}
            <div className="actions">
              <Replay proof={draft.proof} />
              <Copy value={JSON.stringify(draft, null, 2)} />
              <a href={repo + "/issues/" + number}>Review on GitHub ↗</a>
            </div>
          </article>
        ))
      )}
      <a href={repo + "/issues"}>All proposals, reviews and corrections ↗</a>
    </>
  );
}
