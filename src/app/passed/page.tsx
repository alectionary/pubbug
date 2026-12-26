import { JsonLd } from "@/components/JsonLd";
import { SavedPaperChecks } from "@/components/SavedPaperChecks";
import { paperLink } from "@/lib/community";
import { unifiedCases } from "@/lib/ledger";
import { original, paperKey, selectChecks, tasks, visibleChecks } from "@/lib/paper-checks";
import {
  breadcrumbJsonLd,
  buildMetadata,
  collectionListJsonLd,
} from "@/lib/seo";
import { community } from "@/lib/store";
import s from "./page.module.css";

const passedDescription =
  "See which calculations in published papers checked out, compare them with the abstracts and find the checks still outstanding.";

export const metadata = buildMetadata({
  title: "Papers that passed a check",
  description: passedDescription,
  path: "/passed",
});

const filters = {
  groups: "Group sizes and weights",
  intervals: "Confidence intervals",
  notice: "Publisher corrections",
  full: "Full paper",
  tables: "Tables in the PDF",
  numbers: "Find a calculation",
};
const size = 12;
const number = (n: number) => n.toLocaleString("en");

export default async function Page({searchParams}: {
  searchParams: Promise<{q?: string; show?: string; task?: string; page?: string}>;
}) {
  const params = await searchParams;
  const query = String(params.q || "").trim().slice(0, 250);
  const task = params.task && Object.hasOwn(filters, params.task) ? params.task : "";
  const snapshot = await community().catch(() => null);
  const papers = visibleChecks(unifiedCases(snapshot));
  const results = selectChecks(papers, query, task);
  const passed = results.filter(r => r.matches.length);
  const screens = results.filter(r => !r.matches.length);
  const onlyScreens = params.show === "screens" || (!params.show && !passed.length && screens.length > 0);
  const rows = onlyScreens ? screens : passed;
  const other = onlyScreens ? passed : screens;
  const pages = Math.ceil(rows.length / size);
  const count = passed.reduce((n, r) => n + r.matches.length, 0);
  const page = Math.max(1, Math.min(Number.parseInt(String(params.page), 10) || 1, pages));
  const start = size * (page - 1);
  function url(screen: boolean, to = 1) {
    const p = new URLSearchParams({show: screen ? "screens" : "passed"});
    if (query) p.set("q", query);
    if (task) p.set("task", task);
    if (to > 1) p.set("page", String(to));
    return "/passed?" + p + "#results";
  }

  return <div className={s.page}>
    <JsonLd
      data={[
        collectionListJsonLd({
          name: "Papers that passed a check",
          description: passedDescription,
          path: "/passed",
          totalItems: rows.length,
          items: rows.slice(start, start + size).map((row) => ({
            name: row.title,
            path: paperLink(paperKey(row)),
          })),
        }),
        breadcrumbJsonLd([
          { name: "PubBug", path: "/" },
          { name: "Papers that passed a check", path: "/passed" },
        ]),
      ]}
    />
    <h1>{onlyScreens ? "Screens with no flags" : "Papers that passed a check"}</h1>
    <p className={s.lead}>{onlyScreens
      ? "The rules ran without raising a flag. We have no confirmed calculation for these papers, so they get no green ticks."
      : "Each tick marks one numerical check in an abstract. It tells you which numbers agree, without judging the study as a whole."}{" "}
      <a href="/scans">Browse all scanned papers (images, spreadsheets, random-number checks and statistics) →</a>
    </p>
    <form role="search" className={s.search} action="/passed">
      {onlyScreens && <input type="hidden" name="show" value="screens"/>}
      <input type="search" name="q" maxLength={250} aria-label="Search checked papers" placeholder="Title, DOI, PubMed ID or journal" defaultValue={query}/>
      <select aria-label="Outstanding check" name="task" defaultValue={task}>
        <option value="">All outstanding checks</option>
        {Object.entries(filters).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select>
      <button className="run">Search</button>
    </form>
    <div className={s.tabs} id="results">
      <a aria-current={!onlyScreens ? "page" : undefined} href={url(false)}>Passed a check <b>{number(passed.length)} {passed.length === 1 ? "paper" : "papers"}</b></a>
      <a aria-current={onlyScreens ? "page" : undefined} href={url(true)}>Screened only <b>{number(screens.length)} {screens.length === 1 ? "paper" : "papers"}</b></a>
      {(query || task) && <a href="/passed">Clear filters</a>}
    </div>
    {!snapshot && <p>Live community findings are unavailable. These results use saved records.</p>}
    {task && <p className={s.applied}>{tasks[task as keyof typeof filters]}</p>}
    {rows.length ? <>
      <div className={s.count}>
        <span>{number(start + 1)}–{number(Math.min(start + size, rows.length))} of {number(rows.length)} {rows.length === 1 ? "paper" : "papers"}
          {!onlyScreens && " · " + number(count) + (count === 1 ? " check passed" : " checks passed")}</span>
        <a href="#method">How we checked</a>
      </div>
      {rows.slice(start, start + size).map(row => {
        const id = paperKey(row);
        return <article className={s.paper} key={id}>
          <div className={s.byline}>{[row.journal, row.year].filter(Boolean).join(" · ")}</div>
          <h2><a href={paperLink(id) + "#checks"}>{row.title}</a></h2>
          <SavedPaperChecks row={row}/>
          <div className={s.links}>
            <a href={original(row)}>Read the {row.pmid ? "abstract" : "paper"}</a>
            <a href={row.doi || row.pmid ? "/validate?q=" + encodeURIComponent(id) : "/validate?mode=pdf"}>Run a new check</a>
            <span>{id}</span>
          </div>
        </article>;
      })}
      {pages > 1 && <div className={s.paging}>
        {page > 1 && <a href={url(onlyScreens, page - 1)}>← Previous</a>}
        <span>Page {page} of {pages}</span>
        {page < pages && <a href={url(onlyScreens, page + 1)}>Next →</a>}
      </div>}
    </> : other.length ? <p className={s.empty}>
      {onlyScreens ? "No papers match under “Screened only”." : "No papers match under “Passed a check”."}{" "}
      <a href={url(!onlyScreens)}>View {number(other.length)} {other.length === 1 ? "paper" : "papers"} {onlyScreens ? "with passed checks" : "with screening results only"}</a>
    </p> : <p className={s.empty}>No papers match these filters. <a href="/passed">Clear filters</a> or <a href="/validate">check a paper</a>.</p>}
    <section className={s.method} id="method">
      <h2>How we checked</h2>
      <p>On 20 December 2026 we checked one percentage per abstract in our <a href="/reports/percentages">PLOS One sample</a>. We also ran PubBug on abstracts from Europe PMC for papers in two earlier Bunsen scans. We kept results with a matching paper ID and set aside unresolved flags and inconclusive calculations.</p>
      <p>We allow for rounding to the printed precision. A whole-person check asks whether a percentage could represent a whole number of people. An interval check asks whether the estimate falls inside its stated limits. Neither recovers the original data.</p>
      <p>The earlier scans covered research across journals on 15 December and open-access literature from 18–20 December. When we could read tables, we ran extra checks on them. A rule can finish without finding a relevant result to test.</p>
      <p>Outstanding checks are suggested next steps. Some require files the authors may not have shared. This list covers saved public research batches. Private drafts, visitor searches and <a href="/campaigns">runs with totals only</a> stay out.</p>
      <a href="/passed/results.json" download>Download the full list and outstanding checks (JSON)</a>
    </section>
  </div>;
}
