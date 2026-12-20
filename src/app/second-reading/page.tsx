import { reviewCoverage } from "@/lib/domain/review-coverage";
import { buildMetadata } from "@/lib/seo";
import { community } from "@/lib/store";
import { unifiedCases } from "@/lib/ledger";
import { pilot, readingFor, sample } from "@/lib/domain/second-reading";
import { FirstCheck } from "./FirstCheck";
import { ReadingList } from "./ReadingList";
import s from "./reading.module.css";

export const metadata = buildMetadata({
  title: "Check PubBug’s work",
  description: "Choose one table or figure. Read the paper privately before comparing your interpretation with PubBug’s.",
  path: "/second-reading",
});

export const dynamic = "force-dynamic";

export default async function Page({searchParams}:{searchParams:Promise<{q?:string; study?:string}>}) {
  const {q, study} = await searchParams;
  const snapshot = await community().catch(() => null);
  const cases = unifiedCases(snapshot);
  const coverage = snapshot && reviewCoverage(cases,snapshot,Date.now());
  const items = cases.map(readingFor);
  const starter = items.find(item => item.id === pilot && item.inSample && !item.reviewed);
  const example = cases.find(c => c.pbId === "PB-021")?.answer;
  const query = typeof q === "string" ? q : "";
  const studyOnly = study === "1";
  const practice = !query && !studyOnly && example;
  return <div className={s.page}>
    <div className={s.line}>
      <span className={s.kicker}>Check PubBug’s work</span>
      {practice && <a href="#questions">Choose a paper ↓</a>}
    </div>
    <h1>What did we miss?</h1>
    <p className={s.lead}>Read the evidence first. Then compare your answer with our AI-assisted review.</p>
    {practice && <FirstCheck source={practice.source.url}/>}
    <section className={s.directory}>
      <h2 id="questions">Can you reproduce our findings?</h2>
      <p>Our first goal is an outside human review on 20 findings. {coverage ? `${coverage.human} findings have a human-reviewed report from outside the reporting account.` : "Review counts are unavailable."} A challenge counts as much as a match. We check independence separately.</p>
      <p>Read the source before seeing our answer. Tell us what you observed, which explanations fit and whether it changes the conclusion. If you helped produce the finding or used an AI assistant, say so.</p>
      <p>We picked {sample.sample.length} findings in advance to check our own accuracy. {sample.results.length ? `${sample.results.length} have a recorded decision.` : "All are awaiting review."}</p>
      <a href="/second-reading?study=1#questions">Show only the registered sample</a>
      {!query && starter && <a className="cta" href={starter.path}>Start with one table about swallowing tests →</a>}
      <div className={s.line}>
        <span>Private until you share. No account needed to start.</span>
        <a href="/journal-club">Run a journal club →</a>
      </div>
      {!snapshot && <p role="status">Community submissions are temporarily unavailable. You can still read the other papers.</p>}
      <ReadingList items={items} initial={query} studyOnly={studyOnly}/>
    </section>
    <details className={s.details}>
      <summary>What happens to my review?</summary>
      <p>Your notes stay in this browser until you clear them. You choose whether to download or share them. A private reply goes to PubBug’s operator. A public response appears on the case under a name you choose or anonymously. You can stop after comparing. Each public response has a stable link and a citation you can save in Zotero.</p>
      <p>PubBug and Bunsen share editorial control. A response doesn’t certify a finding or establish independence. We consider the evidence, prior involvement, shared methods and competing interests separately. See <a href="/accountability">review decisions and corrections</a>.</p>
    </details>
    <details className={s.details}>
      <summary>Which reviews count toward PubBug’s accuracy estimate?</summary>
      <p>Every finding is open for review. We fixed a sample of {sample.sample.length} findings in advance to test our own work. Only decisions about those exact versions enter that study. Other reviews can still lead to corrections.</p>
      <a href="/campaigns">See all versions and outcomes (reveals findings)</a>
    </details>
    <p className={s.hint}><a href="/right-to-check">The right to check</a> · <a href="/contribute">Report a calculation of your own</a></p>
  </div>;
}
