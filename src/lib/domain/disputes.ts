import { decisions } from "./decisions";
import { createHash } from "node:crypto"
import type { UnifiedCase } from "../ledger"
import type { caseParticipation } from "../review-scope"
import { describe, type Positions } from "../positions"

type Participation = ReturnType<typeof caseParticipation>
type Row = Participation["reviews"][number] | Participation["comments"][number]
type Subject = "observation" | "impact"
export type Decision = {
  caseId: string
  revision: string
  subject: Subject
  target: string
  records: number[]
  date: string
  editor: string
  reason: string
  sources: string[]
  disposition: "retained" | "amended" | "withdrawn" | "reopened"
}


export function impactTarget(c: UnifiedCase) {
  return c.impact?.impactNote || c.proofStandard?.impactTest?.counterfactualSummary || ""
}

function digest(row: Row) {
  const r = row.comment
  return createHash("sha256").update(JSON.stringify(r
    ? [r.body,r.excerpt,null,null,r.outcome,null]
    : [null,null,row.independentCalculation,row.evidence,null,row.action])).digest("hex")
}

export function creditedChallenge(c: UnifiedCase, rows: Participation["assessments"]) {
  const answer = c.answer
  if (!answer || answer.caseId !== c.caseId || answer.revision !== c.claimRevisionHash || answer.doi !== c.doi) return
  return rows.find(({entry,outcome}) => entry.number === answer.record && outcome === "Challenge" &&
    entry.status === "published" && digest(entry) === answer.digest)?.entry
}

function editorial(c: UnifiedCase, rows: Row[]) {
  if (c.caseId !== "BSN-P-9360AE52" || c.claimRevisionHash !== "ac357ecbddff422598107925cb98b04677278942c56b53b010ad61e270ad38ce" ||
      c.impact.impactOutcome !== "reverses-headline" ||
      impactTarget(c) !== "Three conflicting regression signs reverse the headline association between mask use and lower depression") return null
  const a = rows.find(r => r.number === 17)
  const b = rows.find(r => r.number === 88)
  if (!a || !b || a.anonymous || b.anonymous || !a.handle || !b.handle ||
      digest(a) !== "ee43dec025c2f03725e70615b77cacb691dc331d8c43128c6cdfdbb2992c55d1" ||
      digest(b) !== "af57750a05ee75d4a64f2ae60831f5fb330052a6d09be2dfae4f8e2daee54aa9") return null
  return {
    question:"Do the errors reverse the paper’s conclusion?",
    agreement:"Reports 17 and 88 both found three sign conflicts in Table 4. The printed numbers alone can’t tell us whether mask use was associated with higher or lower depression scores in those groups.",
    challenge:"Bunsen classifies the result as a reversal. The challenger suggests that minus signs went missing in typesetting and the conclusion stands.",
    response:"The second report leaves the direction open.",
    next:"The original regression output would show which signs the analysis produced. Comparing Supplementary Table A.3 with Table 4 could show whether the conflict appears in both.",
    rows:[["Always","1.05","−3.25"],["Most of the time","0.85","−2.58"],["Sometime","0.91","−2.58"]],
    linked:Boolean(b.agentMeta?.ownerHandle && b.agentMeta.ownerHandle === a.handle)
  }
}

export function discussion(c: UnifiedCase, participation: Participation, history:Decision[] = decisions) {
  const rows: Row[] = [...participation.reviews, ...participation.comments.filter(r =>
    r.comment.outcome && !r.comment.replyTo && !r.comment.authorDeclared && r.comment.kind !== "author-response")]
    .filter(r => r.status === "published").toSorted((a,b) => a.number-b.number)
  const summary = editorial(c, rows)
  const target = impactTarget(c)
  const reports = rows.map(r => {
    const data = r.comment ? r.comment : r
    const action = r.comment ? r.comment.outcome : r.action
    const positions: Positions | undefined = data.positions ?? (summary && r.number === 17 ?
      { observation:"Verify", impact:"Challenge", target } : undefined)
    const previous = Boolean(positions?.impact && positions.target !== target)
    const linkedTo = !r.anonymous && r.handle && r.agentMeta?.ownerHandle ?
      rows.find(other=>other.number !== r.number && !other.anonymous && other.handle === r.agentMeta?.ownerHandle)?.number : undefined
    return { number:r.number, action, positions, previous, linkedTo, attribution:data.positions ? "contributor" : positions ? "editorial" : "legacy",
      label:positions ? describe(positions) + (previous ? " · Earlier wording" : "") :
        action === "Challenge" ? "Challenge recorded" : action === "Verify" ? "Reproduction reported" : "Unclear" }
  })
  const questions = (["observation","impact"] as const).flatMap(subject => {
    const challenges = reports.filter(r => r.positions?.[subject] === "Challenge" && !(subject === "impact" && r.previous))
    if (!challenges.length) return []
    const wording = subject === "impact" ? target : c.question
    const log = history.filter(d => d.caseId === c.caseId && d.revision === (c.claimRevisionHash || "original") &&
      d.subject === subject && d.target === wording && d.sources.length && d.reason.trim() && d.editor.trim() &&
      d.records.every(id => reports.some(r => r.number === id)))
    const last = log.at(-1)
    const open = !last || last.disposition === "reopened" || challenges.some(r => !last.records.includes(r.number))
    return [{subject, wording, open, log}]
  })
  const unknown = reports.some(r => !r.positions && r.action === "Challenge")
  const active = questions.filter(q => q.open)
  const label = unknown || active.length > 1 ? "Challenge recorded" : active.length ?
    active[0]?.subject === "impact" ? "Impact disputed" : "Observation disputed" :
    questions.length ? "Decision recorded" : null
  return {summary, reports, questions, label}
}
