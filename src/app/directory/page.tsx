import { ArrowUpRight } from "lucide-react";
import { repo } from "@/lib/proof";
import { NAV_MENU_GROUPS } from "@/lib/domain/surface-architecture";
import { buildMetadata } from "@/lib/seo";

export const metadata = buildMetadata({
  title: "All pages and tools",
  description: "Find PubBug’s paper checks, review guides, data downloads and tools.",
  path: "/directory",
});

export default function Page() {
  return (
    <div className="directory-index">
      <h1>All pages and tools</h1>
      <div className="directory-links">
        {NAV_MENU_GROUPS.map(group => <section key={group.pillar}>
          <h2>{group.title}</h2>
          {group.items.map(item => <a key={item.href} href={item.href}>{item.label}</a>)}
        </section>)}
        <section>
          <h2>Reading and teaching</h2>
          <a href="/?papers=1">Find a paper</a>
          <a href="/?following=1">Following</a>
          <a href="/investigations">Investigations</a>
          <a href="/observations">Statistical observations</a>
          <a href="/outcomes">Corrections and responses</a>
          <a href="/journal-club">Journal club guide</a>
          <a href="/weekly">Weekly review</a>
          <a href="/reports/trust-in-science">Trust in science</a>
          <a href="/standard">Open Result Standard</a>
          <a href="/moderation">Review policy</a>
          <a href="/review">Moderation queue</a>
          <a href="/missions">Blind review queue</a>
        </section>
        <section>
          <h2>Data and development</h2>
          <a href="/audit">Quick paper scan</a>
          <a href="/compute">Volunteer computing</a>
          <a href="/research.txt">Agent research guide</a>
          <a href="/openapi.json">OpenAPI specification</a>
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
