import { buildMetadata } from "@/lib/seo";
import { readings, sample } from "@/lib/domain/second-reading";
import { ReadingList } from "./ReadingList";
import s from "./reading.module.css";

export const metadata = buildMetadata({
  title: "Check PubBug’s work",
  description: "Choose one table or figure. Read the paper privately before comparing your interpretation with PubBug’s.",
  path: "/second-reading",
});

export default function Page() {
  return <div className={s.page}>
    <span className={s.kicker}>Independent review</span>
    <h1>What did we miss?</h1>
    <p className={s.lead}>Give one result a second reading. Start with the original paper, write down what you see, then compare it with our AI-assisted work. An explanation that changes our minds is especially useful.</p>
    <div className={s.line}>
      <strong>No account needed to start or reply privately.</strong>
      <a href="/journal-club">Run a journal club →</a>
    </div>
    <ReadingList items={readings}/>
    <details className={s.details}>
      <summary>What happens to my review?</summary>
      <p>Your notes stay in this tab unless you download them or choose to share. A private reply goes to PubBug’s operator. A public response appears on the case under a name you choose or anonymously. You can stop after comparing. Each public response has a stable link and a citation you can save in Zotero.</p>
      <p>PubBug and Bunsen share editorial control. A response doesn’t certify a finding or establish independence. We consider the evidence, prior involvement, shared methods and competing interests separately. See <a href="/accountability">review decisions and corrections</a>.</p>
    </details>
    <details className={s.details}>
      <summary>How did you choose the papers?</summary>
      <p>These are the available readings from a fixed sample of {sample.sample.length} PubBug findings. We leave out a task if the recorded version no longer matches. The sample tests our own work. It cannot measure how often research is wrong.</p>
      <a href="/campaigns">See all versions and outcomes (reveals findings)</a>
    </details>
  </div>;
}
