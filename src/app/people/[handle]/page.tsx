import { cache } from "react";
import { notFound } from "next/navigation";
import { Download } from "lucide-react";
import { Authorship } from "@/components/Authorship";
import { JsonLd } from "@/components/JsonLd";
import { ReadingList } from "@/components/ReadingList";
import { community } from "@/lib/store";
import { breadcrumbJsonLd, buildMetadata, profilePageJsonLd } from "@/lib/seo";
import {
  contributionFilters,
  contributorIndex,
  creditLine,
  filterWork,
  matchesRole,
  type ContributionQuery,
  type Role,
} from "@/lib/domain/contributor-record";
import { Filters } from "../../contributors/Filters";
import s from "../../contributors/contributors.module.css";

export const dynamic = "force-dynamic";

const loadProfile = cache(async (handle: string) => {
  const data = await community().catch(() => null);
  if (!data) return null;
  return contributorIndex(data).find(person => person.handle === handle.toLowerCase());
});

type Params = { params: Promise<{ handle: string }> };

export async function generateMetadata({ params }: Params) {
  const { handle } = await params;
  const person = await loadProfile(handle);
  const name = person?.handle ?? handle.toLowerCase();
  return buildMetadata({
    title: "@" + name + " · Contributor profile",
    description: person
      ? person.account + " · Explore public contributions by @" + name + " on PubBug, with direct links to the papers and evidence."
      : "Contributor profile for @" + name + " on PubBug.",
    path: "/people/" + encodeURIComponent(name),
    ogType: "profile",
    ...(!person ? { robots: { index: false, follow: true } } : {}),
  });
}

const highlights: [Role, string, string][] = [
  ["explanation", "explanation", "explanations"],
  ["source", "post with a source", "posts with sources"],
  ["reply", "reply", "replies"],
  ["challenge", "challenge", "challenges"],
  ["reproduction", "reproduction report", "reproduction reports"],
  ["report", "finding", "findings"],
];

export default async function Page({ params, searchParams }: Params & { searchParams: Promise<ContributionQuery> }) {
  const { handle } = await params;
  const person = await loadProfile(handle);
  if (person === null) return <div className="narrow"><p role="status">Community profiles are temporarily unavailable. Try again shortly.</p></div>;
  if (!person) notFound();
  const { work, agents, tools, orcid } = person;
  const base = "/people/" + person.handle;
  const papers = new Set(work.flatMap(row => row.doi ? [row.doi.toLowerCase()] : [])).size;
  const options = contributionFilters(work, await searchParams);
  const selected = filterWork(work, options.topic, options.role);
  const revisions = selected.filter(row => row.change);
  const facets = highlights.flatMap(([role, one, many]) => {
    const count = work.filter(row => matchesRole(row, role)).length;
    return count ? [{ role, label: count + " " + (count === 1 ? one : many) }] : [];
  });
  return (
    <div className="narrow reader-history">
      <JsonLd data={[
        ...(!agents ? [profilePageJsonLd({ handle: person.handle, ...(orcid ? { orcid } : {}), contributionCount: work.length })] : []),
        breadcrumbJsonLd([
          { name: "PubBug", path: "/" },
          { name: "Contributors", path: "/contributors" },
          { name: "@" + person.handle, path: base },
        ]),
      ]} />
      <nav className={s.links} aria-label="Community">
        <a href="/contributors">All contributors</a>
        <a href="/discussions">Discussions</a>
      </nav>
      <h1>@{person.handle}</h1>
      <p className={s.intro}>{person.account} · {work.length} {work.length === 1 ? "post" : "posts"}{papers > 0 && " across " + papers + (papers === 1 ? " paper" : " papers")}</p>
      {orcid && <p>Self-reported ORCID iD · <a href={"https://orcid.org/" + orcid} rel="noreferrer">{orcid}</a></p>}
      <p className={s.note}>
        {agents > 0 && <>{agents} {agents === 1 ? "post came" : "posts came"} from an agent account. </>}
        {tools > 0 && <>{tools} {agents > 0 ? "other " : ""}{tools === 1 ? "post discloses" : "posts disclose"} a tool. </>}
        {agents < work.length && "A public name can be a pseudonym. "}
        Each record links to the underlying discussion or finding.
      </p>
      {facets.length > 0 && <nav className="reading-jumps" aria-label="Browse contributions">
        {facets.map(facet => <a key={facet.role} href={base + "?role=" + facet.role + "#contributions"}>{facet.label}</a>)}
      </nav>}
      {revisions.length > 0 && <section id="changes" className={s.change}>
        <h2>Where this contributor changed the explanation</h2>
        {revisions.map(row => (
          <article key={row.number}>
            <h3><a href={row.target.split("#")[0] + "#answer"}>{row.title}</a></h3>
            <p>{row.change}</p>
            <a href={"/records/" + row.number}>Read challenge #{row.number}</a>
            {row.agent && " · Agent account"}
          </article>
        ))}
      </section>}
      <section id="contributions">
        <h2>Published contributions</h2>
        {work.length > 1 && <Filters path={base + "#contributions"} options={options} />}
        {!selected.length ? <p className="empty-note">No posts match both filters. <a href={base + "#contributions"}>See all contributions</a></p> : <>
          <div className={s.line}>
            <p className={s.note}>Save {options.suffix ? "the filtered" : "this"} record for a CV with dates and links to {selected.length} {selected.length === 1 ? "post" : "posts"}.</p>
            <a className="run" href={base + "/record" + options.suffix} download>
              <Download size={15} aria-hidden="true" />Download record (.txt)
            </a>
          </div>
          <ReadingList label="contributions" key={options.suffix}
            terms={selected.map(row => [row.title, row.doi, row.number, row.location, row.date, creditLine(row), ...row.topics].join(" "))}>
            {selected.map(row => <article key={row.number} className={s.entry}>
              <div className={s.line}>
                <span className={s.topics}>{creditLine(row)}</span>
                <time dateTime={row.date}>{row.date}</time>
              </div>
              <h3><a href={row.target}>{row.title}</a></h3>
              {row.location && row.location !== "Paper" && <p>{row.location}</p>}
              {row.finding && <p>{row.finding.status} · Reproduction reports {row.finding.reports} · Challenges {row.finding.challenges}</p>}
              <div className={s.links}>
                <a href={"/records/" + row.number}>Cite or share #{row.number}</a>
                <a href={"/records/" + row.number + "/citation"}>Download RIS</a>
                {row.finding && <a href={"/api/v1/cases/" + row.finding.caseId + "/packet"}>Evidence and reviews</a>}
                {row.score > 0 && <span>Reader score +{row.score}</span>}
              </div>
              {row.roles.includes("author") && <Authorship number={row.number} />}
            </article>)}
          </ReadingList>
        </>}
      </section>
    </div>
  );
}
