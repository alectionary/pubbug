"use client";
import { useEffect, useState } from "react";
type Comparison = { checked: number; differences: { id: string; message: string }[] };
export function SourceDifferences() {
  const [results, set] = useState<Comparison | null>();
  useEffect(() => {
    fetch("/api/source-status")
      .then((res) => (res.ok ? res.json() : null))
      .then(set)
      .catch(() => set(null));
  }, []);
  return (
    <section>
      <h2>Do the Bunsen records match?</h2>
      <p>
        PubBug compares the DOI, claim revision and publication status against the{" "}
        <a href="https://bunsen.science/audits/ledger.json">Bunsen catalogue</a>. A mismatch needs review
        before the archived evidence changes.
      </p>
      {results ? (
        <details>
          <summary>
            {results.differences.length} differences across {results.checked} records
          </summary>
          {results.differences.map((r) => (
            <p key={r.id}>
              <a href={"/cases/" + r.id}>{r.id}</a> · {r.message}
            </p>
          ))}
        </details>
      ) : (
        <p>{results === undefined ? "Comparing records…" : "Source comparison unavailable."}</p>
      )}
    </section>
  );
}
