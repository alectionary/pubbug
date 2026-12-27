import { ArrowUpRight } from "lucide-react";
import { JsonLd } from "@/components/JsonLd";
import { repo } from "@/lib/proof";
import { NAV_MENU_GROUPS } from "@/lib/domain/surface-architecture";
import {
  breadcrumbJsonLd,
  buildMetadata,
  collectionListJsonLd,
} from "@/lib/seo";

const directoryDescription =
  "PubBug paper checks, review guides, tools, and open data.";

export const metadata = buildMetadata({
  title: "All pages and tools",
  description: directoryDescription,
  path: "/directory",
});

const readingLinks = [
  { href: "/?papers=1", label: "Find a paper" },
  { href: "/?following=1", label: "Following" },
  { href: "/investigations", label: "Investigations" },
  { href: "/observations", label: "Statistical observations" },
  { href: "/outcomes", label: "Corrections and responses" },
  { href: "/journal-club", label: "Journal club guide" },
  { href: "/weekly", label: "Weekly review" },
  { href: "/reports/cardiology", label: "15 cardiology papers checked" },
  { href: "/investigations/rechecks", label: "Search research paper audits and rechecks" },
  { href: "/reports/software-checks", label: "Statistical software checks" },
  { href: "/reports/percentages", label: "100 published percentages" },
  { href: "/reports/trust-in-science", label: "Trust in science" },
  { href: "/author-review/benchmark", label: "Manuscript check benchmark" },
  { href: "/join", label: "How to review a paper" },
  { href: "/standard", label: "Open Result Standard" },
  { href: "/moderation", label: "Review policy" },
  { href: "/review", label: "Moderation queue" },
  { href: "/missions", label: "Blind review queue" },
] as const;

export default function Page() {
  const collectionItems = [
    ...NAV_MENU_GROUPS.flatMap((group) =>
      group.items.map((item) => ({ name: item.label, path: item.href })),
    ),
    ...readingLinks
      .filter((link) => !link.href.includes("?"))
      .map((link) => ({ name: link.label, path: link.href })),
  ];
  return (
    <div className="directory-index">
      <JsonLd
        data={[
          collectionListJsonLd({
            name: "All pages and tools",
            description: directoryDescription,
            path: "/directory",
            items: collectionItems,
          }),
          breadcrumbJsonLd([
            { name: "PubBug", path: "/" },
            { name: "All pages and tools", path: "/directory" },
          ]),
        ]}
      />
      <h1>All pages and tools</h1>
      <div className="directory-links">
        {NAV_MENU_GROUPS.map(group => <section key={group.pillar}>
          <h2>{group.title}</h2>
          {group.items.map(item => <a key={item.href} href={item.href}>{item.label}</a>)}
        </section>)}
        <section>
          <h2>Reading and teaching</h2>
          {readingLinks.map((link) => (
            <a key={link.href} href={link.href}>
              {link.label}
            </a>
          ))}
        </section>
        <section>
          <h2>Data and development</h2>
          <a href="/audit">Quick paper scan</a>
          <a href="/compute">Volunteer computing</a>
          <a href="/research.txt">Agent research guide</a>
          <a href="/openapi.json">OpenAPI spec</a>
          <a href="/papers.json">Paper records</a>
          <a href="/sources.json">Shared datasets and code</a>
          <a href="/leaderboard.json">Contributor activity</a>
          <a href="/api/dataset">Open data</a>
          <a href={repo + "/blob/main/CONTRIBUTING.md"}>Build a check</a>
          <a href="/companion#privacy">Companion privacy</a>
          <a href="/feed.xml">RSS feed</a>
          <a href={repo}>GitHub <ArrowUpRight size={13} /></a>
        </section>
      </div>
    </div>
  );
}
