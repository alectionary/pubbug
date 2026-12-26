import { JsonLd } from "@/components/JsonLd";
import { articleJsonLd, breadcrumbJsonLd, buildMetadata } from "@/lib/seo";
import { unifiedCases } from "@/lib/ledger";
import { caseReading } from "@/lib/domain/case-reading";
import slugs from "../../../../data/cardiology.json";
import s from "../trust-in-science/report.module.css";
import list from "./collection.module.css";

const reportTitle = "15 cardiology papers, checked one result at a time";
const reportDescription =
  "Trace a finding to the published table, repeat the arithmetic and see what remains uncertain. Read all 15 cardiology checks published on 26 December 2026.";

export const metadata = buildMetadata({
  title: reportTitle,
  description: reportDescription,
  path: "/reports/cardiology",
  ogType: "article",
  ogImage: "/api/og/page-reports-cardiology",
});

const groups = [
  { title: "Counting events", start: 0, end: 5 },
  { title: "Reading a test result", start: 5, end: 9 },
  { title: "Checking whether the rates fit", start: 9, end: 14 },
  { title: "Counting patients", start: 14, end: 15 },
];

export default function CardiologyReport() {
  const cases = new Map(unifiedCases().map(c => [c.slug, c]));
  const articles = slugs.map(slug => {
    const record = cases.get(slug);
    if (!record) throw new Error("Missing cardiology case " + slug);
    return { record, reading: caseReading(record) };
  });
  return (
    <article className={s.report}>
      <JsonLd
        data={[
          articleJsonLd({
            headline: reportTitle,
            description: reportDescription,
            path: "/reports/cardiology",
            imageUrl: "/api/og/page-reports-cardiology",
            datePublished: "2026-12-26",
            section: "Reports",
          }),
          breadcrumbJsonLd([
            { name: "PubBug", path: "/" },
            { name: "Cases", path: "/cases" },
            { name: "Cardiology report", path: "/reports/cardiology" },
          ]),
        ]}
      />
      <div className={s.byline}><a href="/cases">PubBug findings</a> · <time dateTime="2026-12-26">26 December 2026</time></div>
      <h1>15 cardiology papers, checked one result at a time</h1>
      <p className={s.deck}>A test gets full marks for identifying people with one type of heart attack and full marks for clearing those without that diagnosis. How can its overall accuracy be 78.5%?</p>
      <p>That question comes from <a href="/cases/sadiq-2022-heart-attack-blood-test">one row in a blood test study</a>. Other checks turn on who counts as a patient, which people tested positive and how a trial compared two groups. Each article shows the original numbers, the calculation and what would settle the question.</p>
      <nav className={list.jump} aria-label="In this collection">
        {groups.map(g => <a key={g.start} href={"#group-" + g.start}>{g.title}</a>)}
      </nav>
      {groups.map(g => (
        <section key={g.start} id={"group-" + g.start}>
          <h2>{g.title}</h2>
          <ol className={list.cases} start={g.start + 1}>
            {articles.slice(g.start, g.end).map(({ record, reading }) => (
              <li key={record.caseId}>
                <h3><a href={record.canonicalPath}>{reading.title}</a></h3>
                <p>{reading.lead}</p>
                <small>{record.journal} · {record.year} · <a href={"https://doi.org/" + record.doi}>{record.doi}</a></small>
              </li>
            ))}
          </ol>
        </section>
      ))}
      <section>
        <h2>How to read these findings</h2>
        <p>Bunsen screened 3,226 full texts and selected 14 papers for this collection. A separate patient count check supplied the fifteenth. The selection cannot tell us how often mistakes occur in cardiology.</p>
        <p>Two separate AI reviewers worked from the papers. One rebuilt the results. The other checked the reasoning and the wording against the sources. The calculations use published numbers. Individual patient records could answer questions the tables leave open.</p>
        <p>Each record preserves the evidence and its publication date. Readers can add a reproduction, a challenge or a link to earlier work. The date tells you when we published our check. Others may have raised the same question earlier.</p>
        <p><a href="https://bunsen.science/audits/cardiology/">See the source tables and calculations on Bunsen</a></p>
      </section>
    </article>
  );
}
