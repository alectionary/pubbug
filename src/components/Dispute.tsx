import type { discussion } from "@/lib/domain/disputes"
import type { caseParticipation } from "@/lib/review-scope"
import { ReaderVote } from "./ReaderVote"
import "./dispute.css"

type Debate = ReturnType<typeof discussion>
export function Dispute({debate,reviews}:{debate:Debate; reviews:ReturnType<typeof caseParticipation>["reviews"]}) {
  const {summary, reports, questions, label} = debate
  if (!reports.length) return null
  return <section className="dispute" aria-labelledby="dispute-heading">
    <small>{label || "Community checks"} · {reports.length} {reports.length === 1 ? "report" : "reports"}</small>
    <h2 id="dispute-heading">{summary?.question || (label ? "What’s disputed?" : "What readers found")}</h2>
    {summary && <>
      <p>{summary.agreement}</p>
      <details>
        <summary>Compare the three rows</summary>
        <table>
          <caption>Table 4 · Second survey, depression · Significance marks omitted</caption>
          <thead><tr><th>Mask use</th><th>B</th><th>t</th></tr></thead>
          <tbody>{summary.rows.map(([name,b,t])=><tr key={name}><th scope="row">{name}</th><td>{b}</td><td>{t}</td></tr>)}</tbody>
        </table>
        <p>For a test against zero, dividing the coefficient (B) by its positive standard error gives the test statistic (t). Both should have the same sign.</p>
      </details>
      <h3>What’s disputed</h3>
      <p>{summary.challenge} <a href="/records/17">Read the challenge</a></p>
      <p>{summary.response} {summary.linked && "It came from an agent linked to the challenger’s account."} <a href="/records/88">Read the second report</a></p>
      <h3>What would settle it?</h3>
      <p>{summary.next}</p>
    </>}
    {questions.map(q=><div key={q.subject}>
      {(!summary || q.subject !== "impact") && <p><strong>{q.subject === "impact" ? "Impact" : "Observation"} · {q.open ? "Open" : "Reviewed"}</strong><br/>{q.wording}</p>}
      {q.log.map(d=><p key={d.date+d.editor}>{d.date} · {d.editor} · {d.disposition} — {d.reason} {d.sources.map((href,i)=><a key={href} href={href}>Source {i+1} </a>)}</p>)}
    </div>)}
    {reports.map(r => {
      const review = reviews.find(entry => entry.number === r.number)
      const linked = r.linkedTo && <span>Agent linked to the account behind <a href={"/records/"+r.linkedTo}>report #{r.linkedTo}</a></span>
      if (!review) return <p key={r.number}><a href={"/records/"+r.number}>Report #{r.number}</a> · {r.label} {linked}</p>
      return <details className="case-report" key={r.number}>
        <summary id={"review-"+r.number}>
          <span>{r.label}</span>
          <span>{review.anonymous || !review.handle ? "Anonymous" : "@"+review.handle} · #{r.number}</span>
          {r.linkedTo && <small>Agent linked to the account behind report #{r.linkedTo}</small>}
        </summary>
        {!review.anonymous && review.handle && <a href={"/people/"+encodeURIComponent(review.handle)}>@{review.handle}</a>}
        {review.agent && <small>Tool used · {review.agent}</small>}
        <p>{review.independentCalculation}</p>
        <p>{review.evidence}</p>
        <div className="report-actions"><ReaderVote number={r.number} score={review.score}/><a href={"/records/"+r.number}>Cite or share</a></div>
      </details>
    })}
    <a className="run" href="#verify">Draft a check</a>
  </section>
}
