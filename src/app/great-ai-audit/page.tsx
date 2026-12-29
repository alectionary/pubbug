import { JsonLd } from "@/components/JsonLd";
import { paperLink } from "@/lib/community-meta";
import { scanTotals, snapshot } from "@/lib/external-reports";
import { rechecks } from "@/lib/rechecks";
import { searchReports } from "@/lib/report-search";
import { breadcrumbJsonLd, buildMetadata, collectionListJsonLd } from "@/lib/seo";
import reading from "../investigations/reading.module.css";
import styles from "./audit.module.css";

const path = "/great-ai-audit";
const directory = "/investigations/rechecks";
const title = "The Great AI Audit of Science";
const description =
  "Search scientific papers by title, author or DOI. Compare original audit reports with PubBug’s independent checks of spreadsheets, figures and statistics.";

export const metadata = buildMetadata({
  title: title + " · Findings by paper",
  description,
  path,
  ogImage: "/api/og/great-ai-audit",
});

const examples = [
  {
    id: "wood",
    topic: "Random numbers · Wood strength",
    heading: "How did 40 random numbers match 80 measurements?",
    text: "Three columns in the Figure 6 workbook follow the same 20 numbers, each on a different scale. The next 20 reproduce a fourth column. PubBug repeated the calculation from seed 834 and matched all 80 values to eight decimal places. The testing machine’s records could show which measurements went into the figure.",
  },
  {
    id: "flies",
    topic: "Repeated data · Fruit flies",
    heading: "Twelve readings appear twice. Does the middle value move?",
    text: "The Metascience Observatory spotted a repeated block in a study of insulin-producing cells. Rows 18–29 and 30–41 match in order. When we removed one copy, the median stayed at 102.033597. We would need the analysis file to know which rows the researchers used in their test.",
  },
  {
    id: "engineering",
    topic: "Survey results · Engineering students",
    heading: "The spreadsheet gives 3.64. The paper reports 4.17.",
    text: "We reproduced the pattern Audit Science reported in all 1,538 grades and 4,056 survey answers using a random number generator with seed 42. A separate question remains. The first four questions average 3.64 in the file. Different weights for respondents or a different survey export could explain the gap with Table 3.",
  },
].map(({ id, topic, heading, text }) => {
  const check = rechecks.find((item) => item.id === id);
  if (!check) throw new Error("Missing audit example " + id);
  return { id, topic, heading, text, paper: paperLink(check.doi) };
});

const format = (count: number) => count.toLocaleString("en");

export default function GreatAiAudit() {
  const { total, sources, counts, topics } = searchReports({});
  return (
    <div className={reading.page}>
      <JsonLd data={[
        breadcrumbJsonLd([
          { name: "PubBug", path: "/" },
          { name: "Investigations", path: "/investigations" },
          { name: title, path },
        ]),
        collectionListJsonLd({
          name: title, description, path,
          items: examples.map((item) => ({ name: item.heading, path: item.paper })),
        }),
      ]} />
      <div className={reading.eyebrow}>
        <a href="/investigations">Investigations</a>
        <span>Independent guide by PubBug</span>
      </div>
      <h1>{title}</h1>
      <p className="page-lead">
        Several groups used AI and statistical tests to look for errors in published research.
        In one spreadsheet, a random number generator reproduced 80 values. In another,
        removing 12 repeated readings left the median unchanged.
      </p>
      <form className={styles.search} action={directory} role="search">
        <label htmlFor="audit-query">Find a paper in the audit reports</label>
        <div>
          <input id="audit-query" type="search" name="q" placeholder="Title, author, DOI or PMID" maxLength={300} />
          <button type="submit">Search</button>
        </div>
        <a href={directory}>Browse {format(total)} papers</a> across {sources.length} sources
        {" · "}<a href={directory + "?rechecked=1"}>{counts.rechecked} with PubBug rechecks</a>
      </form>
      <p>
        A listing means someone published a report about a paper. It doesn’t establish an error or misconduct.
        A PubBug recheck covers a specific comparison and can raise a different question from the original report.
      </p>
      <h2>What did the audits find?</h2>
      {examples.map((item) => (
        <article key={item.id} id={item.id}>
          <small>{item.topic}</small>
          <h3><a href={directory + "#" + item.id}>{item.heading}</a></h3>
          <p>{item.text}</p>
          <div className={styles.links}>
            <a href={directory + "#" + item.id}>See the calculation and files</a>
            <a href={item.paper + "#external-reports"}>Reports and discussion</a>
          </div>
        </article>
      ))}
      <a href={directory + "#rechecks"}>Read the other independent rechecks →</a>
      <h2>How often did the numbers match?</h2>
      <p>
        PubBug screened spreadsheets from {format(scanTotals.tested)} papers with suitable data
        in a group of {format(scanTotals.papers)} papers already flagged by auditors.
        In {scanTotals.matched}, at least 12 consecutive cells matched a sequence from a random
        number generator after scaling and shifting. We tried seven starting numbers, or seeds.
        This selected sample can’t tell us how often that happens across science.
      </p>
      <p>
        Researchers use random numbers for simulations too. In{" "}
        <a href="/investigations/blacklight">three rechecks of Blacklight reports</a>,
        AI wrote the scripts to repeat the published formulas. Two matched every value we checked.
        The third missed 11. The original measurements and analysis files could explain how the numbers were used.
      </p>
      <h2>Browse by topic</h2>
      <div className={reading.index}>
        {Object.entries(topics).map(([key, label]) => counts[key] ? (
          <a key={key} href={directory + "?topic=" + key}>{label}<span>{format(counts[key])} papers →</span></a>
        ) : null)}
      </div>
      <h2>Who reported the findings?</h2>
      <p>
        “Great AI Audit” is a <a href="https://www.statnews.com/2026/12/21/great-ai-audit-science-skeptics-exploit-findings-fuel-skepticism/">name used in press coverage</a> for several projects.
        PubBug brings their reports together using paper identifiers. The directory includes{" "}
        <a href={snapshot}>Evidence Guide’s December 25, 2026 snapshot</a> and{" "}
        <a href={directory + "#directory"}>additional reports</a>. Sources and topics overlap.
        Check each original for later replies and revisions.
      </p>
      <div className={reading.index}>
        {sources.map((source) => (
          <a key={source} href={directory + "?source=" + encodeURIComponent(source)}>
            {source}<span>{format(counts[source] ?? 0)} papers →</span>
          </a>
        ))}
      </div>
      <h2>Did the paper change?</h2>
      <p>
        Check the journal’s version of the paper for notices. PubBug also tracks{" "}
        <a href="/outcomes">corrections, retractions and replies</a> across its own cases.
        To share an explanation or a newer file, open the paper and join its discussion.
      </p>
    </div>
  );
}
