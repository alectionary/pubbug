import { JsonLd } from "@/components/JsonLd";
import { reviewCoverage } from "@/lib/domain/review-coverage";
import {
  breadcrumbJsonLd,
  buildMetadata,
  collectionListJsonLd,
} from "@/lib/seo";
import { community } from "@/lib/store";
import { unifiedCases } from "@/lib/ledger";
import { pilot, readingFor, sample } from "@/lib/domain/second-reading";
import { FirstCheck } from "./FirstCheck";
import { ReadingList } from "./ReadingList";
import s from "./reading.module.css";

const secondReadingDescription =
  "Choose one table or figure. Read the paper privately before comparing your interpretation with PubBug’s.";

export const metadata = buildMetadata({
  title: "Second reading · Check a paper independently",
  description: secondReadingDescription,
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
    <JsonLd
      data={[
        collectionListJsonLd({
          name: "Second reading · Source-first paper checks",
          description: secondReadingDescription,
          path: "/second-reading",
          totalItems: items.length,
          items: items.slice(0, 30).map(item => ({
            name: item.question,
            path: item.path,
            description: `${item.place} · ${item.paper}`,
          })),
        }),
        breadcrumbJsonLd([
          { name: "PubBug", path: "/" },
          { name: "Second reading", path: "/second-reading" },
        ]),
      ]}
    />
    <div className={s.line}>
      <span className={s.kicker}>Check PubBug’s work</span>
      {practice && <a href="#questions">Choose a paper ↓</a>}
    </div>
    <h1>What did we miss?</h1>
    <p className={s.lead}>Read the evidence first. Then compare your answer with our AI-assisted review.</p>
    {practice && <FirstCheck source={practice.source.url}/>}
    <section className={s.directory}>
      <h2 id="questions">Choose a question</h2>
      <p>Read the source and write down what you find. Consider another explanation. If you share your review, tell us about any prior involvement or AI assistance.</p>
      {!query && starter && <a className="cta" href={starter.path}>Start with one table about swallowing tests →</a>}
      <div className={s.line}>
        <span>Private until you share. No account needed to start.</span>
        <a href="/journal-club">Run a journal club →</a>
      </div>
      {!snapshot && <p role="status">Community submissions are temporarily unavailable. You can still read the other papers.</p>}
      <ReadingList items={items} initial={query} studyOnly={studyOnly}/>
    </section>
    <section>
      <h2>Who can see your review?</h2>
      <p>Your notes stay in this browser until you clear them. You can stop after comparing, download a copy, send a private reply to PubBug’s operator or post publicly under a name you choose or anonymously.</p>
      <p>PubBug and Bunsen share an editor. We check the evidence and the reviewer’s independence separately. <a href="/accountability">How we review and correct findings</a></p>
    </section>
    <section>
      <h2>How often does PubBug get it right?</h2>
      <p>We chose {sample.sample.length} findings in advance to test our accuracy. {sample.results.length ? `${sample.results.length} have a recorded decision.` : "All are awaiting review."} Only decisions about those versions count toward the estimate. Any review can lead to a correction.</p>
      <p>Our first goal is an outside review on 20 findings. {coverage ? `${coverage.human} findings have a human-reviewed report from outside the reporting account.` : "Review counts are unavailable."} Challenges count as much as matches.</p>
      <a href="/second-reading?study=1#questions">Show only the registered sample</a> · <a href="/campaigns">See all versions and outcomes (reveals findings)</a>
    </section>
    <p className={s.hint}><a href="/right-to-check">The right to check</a> · <a href="/contribute">Report a calculation of your own</a></p>
  </div>;
}
