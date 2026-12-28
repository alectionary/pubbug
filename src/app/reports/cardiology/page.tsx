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
      <p className={s.deck}>A heart-attack test hits 100% sensitivity and 100% specificity. How can overall accuracy be 78.5%?</p>
      <p>From <a href="/cases/sadiq-2022-heart-attack-blood-test">one row in a blood-test study</a>. Other checks cover patient counts, positive calls, and trial group rates. Every entry shows the table, arithmetic, and open questions.</p>
      <nav className={list.jump} aria-label="In this collection">
        {groups.map(g => (
          <a key={g.start} href={"#group-" + g.start}>
            {g.title}
            <span className={list.jumpCount}>{g.end - g.start}</span>
          </a>
        ))}
      </nav>
      {groups.map(g => (
        <section key={g.start} id={"group-" + g.start}>
          <h2>{g.title}</h2>
          <ol className={list.cases} start={g.start + 1}>
            {articles.slice(g.start, g.end).map(({ record, reading }, idx) => (
              <li key={record.caseId}>
                <span className={list.num}>{String(g.start + idx + 1).padStart(2, "0")}</span>
                <div className={list.body}>
                  <h3><a href={record.canonicalPath}>{reading.title}</a></h3>
                  <p>{reading.lead}</p>
                  <small>{record.journal} · {record.year} · <a href={"https://doi.org/" + record.doi}>{record.doi}</a></small>
                </div>
              </li>
            ))}
          </ol>
        </section>
      ))}
      <section>
        <h2>How to read these findings</h2>
        <p>Bunsen screened 3,226 full texts for 14 papers; a separate count check added the 15th. This sample cannot estimate cardiology error rates.</p>
        <p>Two AI reviewers checked published tables: one rebuilt the math, the other verified wording against the source. Patient-level data could resolve open questions.</p>
        <p>Records keep evidence and publication dates; add reproductions, challenges, or earlier links on any case. Dates mark our posting, though others may have noted an issue first.</p>
        <p><a href="https://bunsen.science/audits/cardiology/">Source tables and calculations on Bunsen</a></p>
      </section>
    </article>
  );
}
