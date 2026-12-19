"use client";
import { useEffect, useState } from "react";
export function RevisionCompare({
  id,
  history,
  current,
  source,
}: {
  id: string;
  history: string[];
  current: string;
  source: string;
}) {
  const [before, set] = useState("");
  const [status, update] = useState("");
  const [pending, busy] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/source-status?case=" + encodeURIComponent(id), { signal: controller.signal })
      .then((res) => res.json())
      .then((data) => {
        if (!controller.signal.aborted && data.changed) update(data.message);
        return data;
      })
      .catch(() => {});
    return () => controller.abort();
  }, [id]);
  return (
    <>
      {status && <p role="status">{status}</p>}
      <details>
        <summary>Compare versions and check Bunsen</summary>
        {history.map((hash) => (
          <button
            className="run"
            disabled={pending}
            key={hash}
            type="button"
            onClick={async () => {
              busy(true);
              try {
                const res = await fetch("/proof/" + id + "/" + hash + "/record.json");
                const old = await res.json();
                if (old.caseId !== id || old.claimRevisionHash !== hash || typeof old.summary !== "string")
                  throw Error();
                set(hash.slice(0, 10) + " · " + old.summary);
              } catch {
                set("Archived wording unavailable.");
              } finally {
                busy(false);
              }
            }}
          >
            Earlier wording · {hash.slice(0, 10)}
          </button>
        ))}
        {before && (
          <div aria-live="polite">
            <p>
              <strong>Superseded</strong> · {before}
            </p>
            <p>
              <strong>Current</strong> · {current}
            </p>
          </div>
        )}
        <p>
          <a href={source}>Bunsen source</a> ·{" "}
          <button
            className="run"
            type="button"
            onClick={async () => {
              update("Checking…");
              try {
                update(
                  (await (await fetch("/api/source-status?case=" + encodeURIComponent(id))).json()).message,
                );
              } catch {
                update("Source unavailable.");
              }
            }}
          >
            Check for a newer revision
          </button>
        </p>
      </details>
    </>
  );
}
