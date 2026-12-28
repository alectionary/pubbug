import { JsonLd } from "@/components/JsonLd";
import { paperLink } from "@/lib/community-meta";
import { feature, workbook } from "@/lib/challenge";
import { Copy } from "@/components/CopyButton";
import { pilot, readings } from "@/lib/domain/second-reading";
import { breadcrumbJsonLd, buildMetadata } from "@/lib/seo";
import s from "../second-reading/reading.module.css";
import jc from "./journal-club.module.css";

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
    <p className={s.lead}>Read the source and form your own view before seeing PubBug’s take. No sign-up, recording, or public post needed.</p>
    {task && <section className={s.source}>
      <span className={s.kicker}>Start here · {task.field}</span>
      <h2>{task.question}</h2>
      <p>{task.place} · Rofes et al. ({task.year})</p>
      <div className={`actions ${jc.sourceActions}`}>
        <a className="cta" href={task.path}>Open reader sheet</a>
        <Copy label="Copy reader link" value={"https://pubbug.org"+task.path}/>
        <a download href="/journal-club/first-reading.pdf">Fillable PDF</a>
      </div>
    </section>}
    <a className={jc.altLink} href="/second-reading">Choose another paper by subject →</a>
    <section className={jc.agenda} aria-label="30-minute journal club agenda">
      <div className={jc.phase}>
        <h2>Before the meeting</h2>
        <p>Share only the reader link or blank sheet and note AI assisted PubBug’s check. Ask privately about conflicts, prior exposure, or roles in the study/audit; let anyone pass.</p>
      </div>
      <div className={jc.phase}>
        <h2>0–10 minutes · Read separately</h2>
        <p>Read the paper independently and note source, method, uncertainties, and tools used. Take extra time if needed.</p>
      </div>
      <div className={jc.phase}>
        <h2>10–20 minutes · Compare</h2>
        <p>Click “Compare with PubBug”. Ask which reading fits best and what evidence would change minds; keep disagreements visible.</p>
      </div>
      <div className={jc.phase}>
        <h2>20–30 minutes · Suggest an edit</h2>
        <p>Ask each person for one sentence to keep, change, or cut. Each reader chooses whether to download notes, reply privately, or draft a public post. Get permission for exact wording and credit before sharing anyone’s notes. Never imply institutional endorsement. A joint note is one contribution; one meeting cannot establish independent confirmation.</p>
        {task && (
          <div className={jc.phaseLinks}>
            <a href={paperLink(task.doi)+"?ask=1#compose-comment"}>Draft a question about this paper</a>
            <a href="/journal-club/host-guide.pdf" download>Host guide for the swallowing study (PDF, reveals the finding)</a>
          </div>
        )}
      </div>
    </section>
    <details className={`${s.details} ${jc.detailsGap}`}>
      <summary>Another exercise · Read a spectroscopy workbook</summary>
      <p>Open Figure 1G of <a href="https://doi.org/10.1038/s41467-024-49308-8">Feng et al. (2024)</a>. One reader checks workbook energy axes while another checks caption/methods calibration, then compare before viewing our case.</p>
      <div className="actions">
        <a href={workbook}>Download workbook</a>
        <a href={"/cases/"+feature+"#evidence"}>Compare the finding</a>
        <a href="/weekly?via=club">This week’s paper</a>
      </div>
    </details>
  </div>;
}
