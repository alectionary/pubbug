import { ArrowUpRight } from "lucide-react";
import { JsonLd } from "@/components/JsonLd";
import { repo } from "@/lib/proof";
import { NAV_MENU_GROUPS } from "@/lib/domain/surface-architecture";
import {
  breadcrumbJsonLd,
  buildMetadata,
  collectionListJsonLd,
} from "@/lib/seo";
import s from "./directory.module.css";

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
  { href: "/image-audits", label: "Image audits" },
  { href: "/observations", label: "Paper observations" },
  { href: "/outcomes", label: "Corrections and responses" },
  { href: "/journal-club", label: "Journal club guide" },
  { href: "/weekly", label: "Weekly review" },
  { href: "/reports/cardiology", label: "15 cardiology papers checked" },
  { href: "/great-ai-audit", label: "The Great AI Audit of Science" },
  { href: "/investigations/auditors", label: "Central audit index for AI auditors" },
  { href: "/investigations/rechecks", label: "Search research paper audits and rechecks" },
  { href: "/reports/software-checks", label: "Statistical software checks" },
  { href: "/reports/percentages", label: "100 published percentages" },
  { href: "/reports/trust-in-science", label: "Trust in science" },
  { href: "/author-review/benchmark", label: "Manuscript check benchmark" },
  { href: "/join", label: "How to review a paper" },
  { href: "/pubpeer-alternatives", label: "PubPeer alternatives compared" },
  { href: "/compare/pubpeer", label: "PubBug vs PubPeer" },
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
  const dataLinks = [
    { href: "/audit", label: "Quick paper scan", external: false },
    { href: "/compute", label: "Volunteer computing", external: false },
    { href: "/research.txt", label: "Agent research guide", external: false },
    { href: "/openapi.json", label: "OpenAPI spec", external: false },
    { href: "/papers.json", label: "Paper records", external: false },
    { href: "/sources.json", label: "Shared datasets and code", external: false },
    { href: "/leaderboard.json", label: "Contributor activity", external: false },
    { href: "/api/dataset", label: "Open data", external: false },
    { href: repo + "/blob/main/CONTRIBUTING.md", label: "Build a check", external: true },
    { href: "/companion#privacy", label: "Companion privacy", external: false },
    { href: "/feed.xml", label: "RSS feed", external: false },
    { href: repo, label: "GitHub", external: true },
  ];
  return (
    <div className={s.page + " directory-index"}>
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
      <header className={s.header}>
        <h1>All pages and tools</h1>
        <p className={s.lead}>Explorers, verification guides, review queues, and open data endpoints.</p>
      </header>
      <div className={s.grid}>
        {NAV_MENU_GROUPS.map(group => <section key={group.pillar} className={s.card}>
          <div className={s.cardHead}>
            <h2>{group.title}</h2>
            <span className={s.count}>{group.items.length}</span>
          </div>
          <div className={s.list}>
            {group.items.map(item => <a key={item.href} href={item.href} className={s.link}><span>{item.label}</span></a>)}
          </div>
        </section>)}
        <section className={s.card}>
          <div className={s.cardHead}>
            <h2>Reading and teaching</h2>
            <span className={s.count}>{readingLinks.length}</span>
          </div>
          <div className={s.list}>
            {readingLinks.map((link) => (
              <a key={link.href} href={link.href} className={s.link}>
                <span>{link.label}</span>
              </a>
            ))}
          </div>
        </section>
        <section className={s.card}>
          <div className={s.cardHead}>
            <h2>Data and development</h2>
            <span className={s.count}>{dataLinks.length}</span>
          </div>
          <div className={s.list}>
            {dataLinks.map((link) => (
              <a key={link.href} href={link.href} className={s.link}>
                <span>{link.label}</span>
                {link.external && <ArrowUpRight size={14} className={s.extIcon} aria-hidden="true" />}
              </a>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
