import type { Entry } from "@/lib/community";

export function Assessment({entry}: {entry:Entry}) {
  const m=entry.moderation;
  return <>
    {entry.reviewLabel && <p><a href="/moderation">{entry.reviewLabel}</a></p>}
    {entry.status === "published" && entry.reviewLabel === "Open · Unverified" && m && (
      <p role="status">{m.state === "queued" ? "AI review is queued." : m.state === "running" ? "AI review is in progress." : "This report is public and still needs human review."}</p>
    )}
    {m && (m.reviews?.length ? <details open={entry.status==="pending"}>
      <summary>AI review{m.checked !== undefined ? ` · ${new Date(m.checked).toISOString().slice(0,10)}` : ""}</summary>
      {m.reviews.map(r=><p key={r.role}><b>{r.role} · {r.verdict}</b><br/>{r.rationale}<br/><small>{r.model}</small></p>)}
      {m.sha256 && <p style={{overflowWrap:"anywhere"}}>Workbook results · {m.answers?.join(", ")}<br/><small>SHA-256 · {m.sha256}</small></p>}
      {entry.status==="pending" && <p>Awaiting human review. To make changes, save a copy, withdraw and submit again.</p>}
    </details> : entry.status==="pending" && <p role="status">{m.state==="human" ? "AI review incomplete. Community reviewers can still decide." : "AI review "+m.state+" · This page updates automatically."}</p>)}
  </>;
}
