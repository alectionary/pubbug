import { JsonLd } from "@/components/JsonLd";
import { paperLink } from "@/lib/community";
import { feature, workbook } from "@/lib/challenge";
import { Copy } from "@/components/Submit";
import { pilot, readings } from "@/lib/domain/second-reading";
import { breadcrumbJsonLd, buildMetadata } from "@/lib/seo";
import s from "../second-reading/reading.module.css";

export const metadata = buildMetadata({
  title: "Host a 30-minute journal club",
  description: "Start with one table. Write separately, compare your reasoning with PubBug’s and decide what to share.",
  path: "/journal-club",
  ogImage: "/api/og/page-journal-club",
});

export default function Page() {
  const task = readings.find(r => r.id === pilot && r.inSample);
  return <div className={s.page}>
    <JsonLd
      data={breadcrumbJsonLd([
        { name: "PubBug", path: "/" },
        { name: "Second reading", path: "/second-reading" },
        { name: "Journal club", path: "/journal-club" },
      ])}
    />
    <span className={s.kicker}>Journal club · 30 minutes</span>
    <h1>One paper, two readings</h1>
    <p className={s.lead}>Give everyone the same source and a chance to think before the group hears our interpretation. No sign-up, recording or public post required.</p>
    {task && <section className={s.source}>
      <span className={s.kicker}>Start here · {task.field}</span>
      <h2>{task.question}</h2>
      <p>{task.place} · Rofes et al. ({task.year})</p>
      <div className="actions">
        <a className="cta" href={task.path}>Open reader sheet</a>
        <Copy label="Copy reader link" value={"https://pubbug.org"+task.path}/>
        <a download href="/journal-club/first-reading.pdf">Fillable PDF</a>
      </div>
    </section>}
    <a href="/second-reading">Choose another paper by subject →</a>
    <section className={s.step}>
      <h2>Before the meeting</h2>
      <p>Send only the reader link or blank sheet. Tell the group that AI helped PubBug examine the paper. Ask privately about conflicts, previous exposure to the finding and any role in the study or audit. Let people pass.</p>
      <h2>0–10 minutes · Read separately</h2>
      <p>Everyone opens the paper and writes a first interpretation on their own device. Note the source, method, uncertainties and any tools used. Allow more time if needed.</p>
      <h2>10–20 minutes · Compare</h2>
      <p>When everyone is ready, choose “Compare with PubBug”. Which reading fits the paper best? What evidence could change your minds? Keep disagreements visible.</p>
      <h2>20–30 minutes · Suggest an edit</h2>
      <p>Invite each reader to suggest one sentence to keep, change or remove. Let them decide whether to download their notes, send a private reply or prepare a public response.</p>
      {task && <a href={paperLink(task.doi)+"?ask=1#compose-comment"}>Draft a question about this paper</a>}
      <p>Get permission for the exact text and credit before sharing anyone’s words. Don’t imply institutional endorsement. A joint note is one contribution. A meeting alone cannot establish independent confirmation.</p>
      {task && <a href="/journal-club/host-guide.pdf" download>Host guide for the swallowing study (PDF, reveals the finding)</a>}
    </section>
    <details className={s.details}>
      <summary>Another exercise · Read a spectroscopy workbook</summary>
      <p>Open Figure 1G of <a href="https://doi.org/10.1038/s41467-024-49308-8">Feng et al. (2024)</a>. One person can compare the energy axes in the workbook. Another can check how the caption and methods describe calibration. Compare notes before reading our case.</p>
      <div className="actions">
        <a href={workbook}>Download workbook</a>
        <a href={"/cases/"+feature+"#evidence"}>Compare the finding</a>
        <a href="/weekly?via=club">This week’s paper</a>
      </div>
    </details>
  </div>;
}
