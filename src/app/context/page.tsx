import contexts from "../../../data/claim-context.json";
import { Copy } from "@/components/CopyButton";
import { evidenceRecord } from "@/lib/domain/accountability";
import { caseReading } from "@/lib/domain/case-reading";
import { unifiedCases } from "@/lib/ledger";
import { community } from "@/lib/store";
import { buildMetadata } from "@/lib/seo";
import styles from "./context.module.css";

export const dynamic = "force-dynamic";

export const metadata = buildMetadata({
  title: "What can an AI audit tell us?",
  description: "Compare claims about cancer and vaccine studies with the original figures, trial outcomes, and open questions.",
  path: "/context",
});

export default async function Context() {
  const snapshot = await community().catch(() => null);
  const cases = new Map(unifiedCases(snapshot).map(c => [c.caseId, c]));
  const examples = Object.keys(contexts).flatMap(id => {
    const c = cases.get(id);
    if (!c) return [];
    const e = evidenceRecord(c, snapshot);
    return e.context ? [{ c, e, context: e.context }] : [];
  });
  const topics = [...new Set(examples.map(row => row.context.topic))];
  return <div className={styles.page}>
    <span className={styles.eyebrow}>Context &amp; limits</span>
    <h1>What can an AI audit tell us?</h1>
    <p className={styles.lead}>Two plots can match for many reasons, and one trial can settle one outcome while leaving another open. Compare the claim you saw with the paper.</p>
    <div role="navigation" className={styles.index} aria-label="Studies by topic">
      <a href="/?claim=1">Check a claim or a public X post <span>→</span></a>
      {topics.map(topic => <a key={topic} href={"#" + examples.find(row => row.context.topic === topic)?.c.caseId}>
        {topic} <span>{examples.filter(row => row.context.topic === topic).length === 1 ? "1 check" : examples.filter(row => row.context.topic === topic).length + " checks"} ↓</span>
      </a>)}
      <a href="/">Find another paper by title or DOI <span>→</span></a>
    </div>
    <p className={styles.introNote}><a href="/second-reading">Give a paper a second reading</a> before seeing our conclusion.</p>
    <details>
      <summary>Can we estimate how much research is wrong?</summary>
      <p>These papers were picked because someone raised a question. Even if every check holds, they cannot estimate error rates across science. That requires a representative sample, a fixed definition, and independent checks of all papers.</p>
      <a href="/campaigns">See what was screened and what came back negative</a>
    </details>
    <details>
      <summary>Who is checking the AI?</summary>
      <p>Bunsen and PubBug share editors. Another AI can repeat the same column or group error, and humans who match a calculation can still disagree on its impact.</p>
      <p>For health decisions, consult a clinician on the wider evidence. These checks cover single results.</p>
      <a href="/accountability">Ownership, conflicts and challenges</a> · <a href="/outcomes">Corrections</a>
    </details>
    {examples.map(({ c, e, context }) => {
      const reading = caseReading(c);
      const review = !e.standing ? "Review data unavailable" : e.standing.independent
        ? "Independent human reproduction recorded" : "Independent human reproduction unconfirmed";
      const status = [
        e.sourceStatus === "corrected" && "Correction recorded",
        e.challenges && "Challenge recorded",
        e.authorResponses?.length && "Author response on file (self-declared)",
        review,
        e.clinicalInterpretation && "No specialist assessment recorded for this version",
      ].filter(Boolean).join(" · ");
      const note = [context.limit, reading.lead, status, c.paperTitle, "https://doi.org/" + c.doi, e.current + "#evidence-record"].join("\n");
      return <article className={styles.card} id={c.caseId} key={c.caseId}>
        <small className={styles.meta}>{context.topic} · {c.journal} · {c.year}</small>
        <h2>{context.question}</h2>
        <p><strong>{context.limit}</strong></p>
        <p>{reading.lead}</p>
        <p>{context.check}</p>
        <p><a href={"https://doi.org/" + c.doi}>{c.paperTitle}</a></p>
        <small className={styles.status}>{status}</small>
        <div className={styles.actions}>
          <a href={c.canonicalPath + "#evidence-record"}>Inspect or challenge this check</a>
          <Copy label="Copy answer with sources" value={note} />
        </div>
      </article>;
    })}
  </div>;
}
