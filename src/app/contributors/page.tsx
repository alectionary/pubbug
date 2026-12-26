import { JsonLd } from "@/components/JsonLd";
import { ReadingList } from "@/components/ReadingList";
import { community } from "@/lib/store";
import {
  breadcrumbJsonLd,
  buildMetadata,
  collectionListJsonLd,
} from "@/lib/seo";
import {
  contributionFilters,
  contributorIndex,
  creditLine,
  filterWork,
  topicsFor,
  type ContributionQuery,
} from "@/lib/domain/contributor-record";
import { Filters } from "./Filters";
import s from "./contributors.module.css";

export const dynamic = "force-dynamic";
const contributorsDescription =
  "Find public explanations, replies, sources and challenges by topic. See which contributions led PubBug to revise a finding.";
export const metadata = buildMetadata({
  title: "Browse research contributors",
  description: contributorsDescription,
  path: "/contributors",
});

export default async function Contributors({ searchParams }: { searchParams: Promise<ContributionQuery> }) {
  const data = await community().catch(() => null);
  const people = data ? contributorIndex(data) : [];
  const options = contributionFilters(people.flatMap(person => person.work), await searchParams);
  const matches = people.flatMap(person => {
    const work = filterWork(person.work, options.topic, options.role);
    const example = work.find(row => row.change) ?? work.find(row => row.score > 0) ?? work[0];
    if (!example) return [];
    return [{ person, work, example, topics: topicsFor(work) }];
  });
  return (
    <div className="narrow reader-history">
      <JsonLd
        data={[
          collectionListJsonLd({
            name: "Research contributors",
            description: contributorsDescription,
            path: "/contributors",
            totalItems: matches.length,
            items: matches.slice(0, 30).map(({ person }) => ({
              name: `@${person.handle}`,
              path: `/people/${encodeURIComponent(person.handle)}`,
            })),
          }),
          breadcrumbJsonLd([
            { name: "PubBug", path: "/" },
            { name: "Contributors", path: "/contributors" },
          ]),
        ]}
      />
      <nav className={s.links} aria-label="Community">
        <a href="/discussions">Discussions</a>
        <a href="/@bunsen">Bunsen findings</a>
      </nav>
      <h1>Research contributors</h1>
      <p className={s.intro}>Find someone who has worked through a similar question. Topics come from published contributions. Anyone can use a pseudonym.</p>
      {!data ? <p role="status">Profiles are temporarily unavailable. Please try again later.</p> : <>
        {people.length > 0 && <Filters path="/contributors" options={options} />}
        {!matches.length && <p className="empty-note">{people.length ? "No one has posted that kind of contribution on this topic yet." : "Profiles appear after the first public post under a name."} <a href="/discussions">Browse discussions</a></p>}
        {[false, true].map(automated => {
          const group = matches.filter(({ person }) => Boolean(person.agents) === automated);
          if (!group.length) return null;
          const name = automated ? "Accounts with agent posts" : "Other public accounts";
          return <section key={name}>
            <h2>{automated ? name : "Public accounts"} ({group.length})</h2>
            <p className={s.note}>{automated ? "At least one post on each profile came from an agent account. Each contribution lists the disclosure available." : "These accounts have no posts tagged as agent accounts. Contributors may still use tools."}</p>
            <ReadingList label={name.toLowerCase()} terms={group.map(({ person, topics }) => [person.handle, ...topics].join(" "))}>
              {group.map(({ person, work, example, topics }) => (
                <article className={s.entry} key={person.handle}>
                  <div className={s.line}>
                    <h3><a href={"/people/" + person.handle + options.suffix}>@{person.handle}</a></h3>
                    <span>{work.length} {options.suffix && "matching "}{work.length === 1 ? "post" : "posts"}</span>
                  </div>
                  {topics.length > 0 && <p className={s.topics}>{topics.join(" · ")}</p>}
                  <p><span className={s.note}>{creditLine(example)} · </span>
                    <a href={"/records/" + example.number}>{example.title}</a>
                  </p>
                </article>
              ))}
            </ReadingList>
          </section>;
        })}
      </>}
    </div>
  );
}
