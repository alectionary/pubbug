import { buildMetadata } from "@/lib/seo";
import { community } from "@/lib/store";
import { unifiedCases } from "@/lib/ledger";
import { readingFor, sample } from "@/lib/domain/second-reading";
import { ReadingList } from "./ReadingList";
import s from "./reading.module.css";

export const metadata = buildMetadata({
  title: "Check PubBug’s work",
  description: "Choose one table or figure. Read the paper privately before comparing your interpretation with PubBug’s.",
  path: "/second-reading",
});

export const dynamic = "force-dynamic";

export default async function Page({searchParams}:{searchParams:Promise<{q?:string}>}) {
  const {q} = await searchParams;
  const snapshot = await community().catch(() => null);
  const items = unifiedCases(snapshot).map(readingFor);
  return <div className={s.page}>
    <span className={s.kicker}>Independent review</span>
    <h1>What did we miss?</h1>
    <p className={s.lead}>Choose any finding. Read the original paper, write down what you see, then compare it with the finding. A different explanation or an honest “I can’t tell” helps too.</p>
    <div className={s.line}>
      <strong>No account needed to start or reply privately.</strong>
      <a href="/journal-club">Run a journal club →</a>
    </div>
    {!snapshot && <p role="status">Community submissions are temporarily unavailable. You can still read the other papers.</p>}
    <details className={s.details}>
      <summary>What happens to my review?</summary>
      <p>Your notes stay in this tab unless you download them or choose to share. A private reply goes to PubBug’s operator. A public response appears on the case under a name you choose or anonymously. You can stop after comparing. Each public response has a stable link and a citation you can save in Zotero.</p>
      <p>PubBug and Bunsen share editorial control. A response doesn’t certify a finding or establish independence. We consider the evidence, prior involvement, shared methods and competing interests separately. See <a href="/accountability">review decisions and corrections</a>.</p>
    </details>
    <details className={s.details}>
      <summary>Which reviews count toward PubBug’s accuracy estimate?</summary>
      <p>Every finding is open for review. We fixed a sample of {sample.sample.length} findings in advance to test our own work. Only decisions about those exact versions enter that study. Other reviews can still lead to corrections.</p>
      <a href="/campaigns">See all versions and outcomes (reveals findings)</a>
    </details>
    <ReadingList items={items} initial={typeof q === "string" ? q : ""}/>
  </div>;
}
