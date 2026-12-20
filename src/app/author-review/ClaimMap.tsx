import { locate, type Version } from "@/lib/author-review";
import s from "./review.module.css";

export default function ClaimMap({ v }: { v: Version }) {
  const map = v.map;
  if (!map?.entries.length) return null;
  const shared = new Map<string, number[]>();
  map.entries.forEach((entry, n) =>
    entry.links.forEach((link) => {
      const key = JSON.stringify([link.file, link.quote]);
      shared.set(key, [...(shared.get(key) ?? []), n + 1]);
    }),
  );
  return (
    <details className={s.changes}>
      <summary>
        <span>What supports each claim?</span>
        <span>
          {map.entries.length} traced ·{" "}
          {map.entries.filter((e) => e.review?.status === "Tension").length} in
          tension
        </span>
      </summary>
      <p>
        Each quotation occurs once in its source. The links and judgements are
        AI interpretations. A match alone cannot establish that the claim is
        true.
      </p>
      {!!map.omitted && (
        <small>
          {map.omitted} proposed claim groups omitted because they were
          incomplete, duplicated, ambiguous or beyond the review limit.
        </small>
      )}
      {map.entries.map(({ claim, links, assumption, review }, n) => (
        <details key={claim.quote}>
          <summary>
            {n + 1}. {claim.quote} ·{" "}
            {review?.status ?? "Second reading unavailable"}
          </summary>
          <small>{locate(v.files, claim)?.where}</small>
          <h3>What has to be true</h3>
          <p>{assumption}</p>
          {review && (
            <>
              <h3>What holds up</h3>
              <p>{review.survives}</p>
              <p>{review.reason}</p>
              <h3>Strongest defence</h3>
              <p>{review.defense}</p>
              <h3>How to test it</h3>
              <p>{review.test}</p>
            </>
          )}
          {links.map((link) => {
            const others = shared
              .get(JSON.stringify([link.file, link.quote]))
              ?.filter((j) => j !== n + 1);
            return (
              <blockquote key={JSON.stringify([link.file, link.quote])}>
                <small>
                  {link.role} · {locate(v.files, link)?.where}
                </small>
                {link.quote}
                {!!others?.length && (
                  <small>
                    Shared with {others.length === 1 ? "claim" : "claims"}{" "}
                    {others.join(", ")}
                  </small>
                )}
              </blockquote>
            );
          })}
        </details>
      ))}
    </details>
  );
}
