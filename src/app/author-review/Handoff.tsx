import { rows } from "./rows";
import { useState } from "react";
import { handoff, record, responses } from "@/lib/project-review";
import type { Version } from "@/lib/author-review";
import s from "./review.module.css";
export default function Handoff({
  v,
  draft,
  download,
}: {
  v: Version;
  draft: number;
  download: (name: string, body: string) => void;
}) {
  const [all, setAll] = useState(false);
  const [map, setMap] = useState(!!v.map);
  const items = handoff(v, all, map);
  return (
    <details className={s.changes}>
      <summary>
        Prepare for co-author review · {items.length} outstanding
      </summary>
      <p>
        Check conclusions, analyses and earlier concerns. Disputed findings stay
        on this list. Marking something addressed records your decision.
      </p>
      <label className={s.consent}>
        <input
          type="checkbox"
          checked={all}
          onChange={(e) => setAll(e.target.checked)}
        />
        Include wording concerns
      </label>
      <label className={s.consent}>
        <input
          type="checkbox"
          checked={map}
          onChange={(e) => setMap(e.target.checked)}
        />
        Require a second reading of traced claims and flag unresolved links
      </label>
      {responses(v).map((r) => (
        <details key={r.file}>
          <summary>
            {r.open ? "Review needed" : "Possible response found"} · {r.request}
          </summary>
          {r.links.length ? (
            r.links.map((l) => (
              <blockquote key={l.claim.quote}>
                {l.claim.quote}
                <small>
                  {l.review?.reason ?? "Second reading unavailable"}
                </small>
              </blockquote>
            ))
          ) : (
            <p>
              No linked passage. Check manually or run a deep investigation.
            </p>
          )}
        </details>
      ))}
      {items.length ? (
        <ul>
          {rows(items, (i) => i).map(({ value: item, key }) => (
            <li key={key}>{item}</li>
          ))}
        </ul>
      ) : (
        <p>
          No outstanding items under these settings. Check the coverage before
          submitting.
        </p>
      )}
      <p>
        The private record includes decisions, names, excerpts and replies.
        Review it before sharing.
      </p>
      <button
        className={s.soft}
        onClick={async () =>
          download(
            "draft-" + draft + "-handoff.txt",
            await record(v, draft, all, map),
          )
        }
      >
        Download co-author record
      </button>
    </details>
  );
}
