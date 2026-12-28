import type { Entry } from "@/lib/community-meta";

export function Assessment({entry}: {entry:Entry}) {
  const m=entry.moderation;
  const note = entry.editorial;
  const decisions = {
    consistent: "Evidence supports the stated comparison",
    limited: "Evidence supports part of the submission",
    conflict: "The numbers disagree",
    insufficient: "More evidence needed",
  };
  return <>
    {note && (
      <section className="panel" aria-label="PubBug evidence assessment">
        <small>PubBug · {note.method === "panel" ? "Two AI checks" : "AI-assisted source assessment"} · {note.date}</small>
        <p><strong>{decisions[note.decision]}</strong></p>
        <p>{note.reason}</p>
        <p><b>What to check next</b> · {note.next}</p>
        <a href="/moderation#editorial">How we assessed this submission</a>
      </section>
    )}
    {entry.reviewLabel && <p><a href="/moderation">{note && entry.reviewLabel === "Open · Unverified" ? "Open for independent human review" : entry.reviewLabel}</a></p>}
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
