import { useState } from "react";
import type { Source } from "@/lib/author-review";
import s from "./review.module.css";
export default function Requests({
  append,
}: {
  append: (files: Source[]) => void;
}) {
  const [text, set] = useState("");
  const requests = text
    .split(/\n\s*\n/)
    .map((x) => x.trim())
    .filter(Boolean);
  return (
    <details className={s.changes}>
      <summary>Check a revision against reviewer comments</summary>
      <p>
        Paste one request per paragraph. Remove identifying details and check
        that you have permission to share the comments. Deep investigation looks
        for a passage answering each request. Unmatched requests stay open.
      </p>
      <textarea
        aria-label="Reviewer comments"
        value={text}
        onChange={(e) => set(e.target.value)}
        rows={5}
      />
      <button
        className={s.soft}
        disabled={!requests.length || requests.some((r) => r.length < 8)}
        onClick={() => {
          append(
            requests.map((request, n) => ({
              name: "Reviewer request " + (n + 1),
              text:request,
              coverage: "Author-supplied reviewer request",
            })),
          );
          set("");
        }}
      >
        Add requests to this draft
      </button>
      {requests.some((r) => r.length < 8) && (
        <small>Provide at least eight characters per request.</small>
      )}
    </details>
  );
}
