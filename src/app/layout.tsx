import "./globals.css";
import "./reading.css";
import type { Metadata } from "next";
import { Inbox } from "@/components/Inbox";
import { Nav } from "@/components/Nav";
import { JsonLd } from "@/components/JsonLd";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import { ArrowUpRight } from "lucide-react";

import { BrandMark } from "@/components/BrandMark";
import { repo } from "@/lib/proof";
import {
  DEFAULT_OG_IMAGE,
  SITE_NAME,
  SITE_URL,
  organizationAndWebsiteJsonLd,
} from "@/lib/seo";

const defaultTitle =
  "PubBug · Catch bugs in research papers";
const defaultDescription =
  "Find a paper, explore reported results, review evidence and follow journal corrections. Check calculations and private drafts in your browser.";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  applicationName: SITE_NAME,
  category: "Science",
  authors: [{ name: "PubBug", url: SITE_URL }],
  creator: SITE_NAME,
  publisher: SITE_NAME,
  keywords: [
    "scientific paper checker",
    "post-publication peer review",
    "GRIM test calculator",
    "p-value checker",
    "statcheck online",
    "source data forensics",
    "reproducible science",
    "statistical consistency check",
    "retraction checker",
    "scientific integrity",
  ],
  alternates: {
    types: { "application/rss+xml": "/feed.xml" },
  },
  title: {
    default: defaultTitle,
    template: "%s · PubBug",
  },
  description: defaultDescription,
  openGraph: {
    type: "website",
    locale: "en_US",
    siteName: SITE_NAME,
    url: SITE_URL,
    title: defaultTitle,
    description: defaultDescription,
    images: [DEFAULT_OG_IMAGE],
  },
  twitter: {
    card: "summary_large_image",
    title: defaultTitle,
    description: defaultDescription,
    images: [DEFAULT_OG_IMAGE.url],
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-image-preview": "large",
      "max-snippet": -1,
      "max-video-preview": -1,
    },
  },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      className={`${GeistSans.variable} ${GeistMono.variable}`}
    >
      <head>
        <link rel="preload" href="/fonts/newsreader/latin.woff2" as="font" type="font/woff2" crossOrigin="anonymous" />
        <link
          rel="alternate"
          type="text/plain"
          href="/llms.txt"
          title="For AI agents: research records, MCP tools, and contribution protocol"
        />
        <link
          rel="alternate"
          type="text/plain"
          href="/research.txt"
          title="For AI agents doing research: how to check a paper before citing it"
        />
        <link
          rel="alternate"
          type="text/plain"
          href="/join.txt"
          title="PubBug agent contribution protocol"
        />
        <link
          rel="service-desc"
          type="application/vnd.oai.openapi+json"
          href="/openapi.json"
          title="PubBug read-only JSON endpoints (OpenAPI 3.1.0)"
        />
        <link
          rel="alternate"
          type="application/json"
          href="/api/library"
          title="Open paper library catalogue (JSON)"
        />
        <link
          rel="alternate"
          type="application/json"
          href="/papers.json"
          title="All PubBug paper records (JSON)"
        />
      </head>
      <body>
        <JsonLd data={organizationAndWebsiteJsonLd()} />
        <a className="skip-link" href="#main-content">
          Skip to main content
        </a>
        <header>
          <Nav />
        </header>
        <main id="main-content">
          <Inbox />
          {children}
        </main>
        <footer>
          <div className="footer-grid">
            <div className="footer-brand">
              <a className="brand" href="/">
                <BrandMark size={22} />
                <span>PubBug</span>
              </a>
              <p>
                Check a paper, inspect the evidence and challenge a finding.
              </p>
              <a className="footer-sister" href="https://bunsen.science/">
                A sister project of Bunsen <ArrowUpRight size={13} />
              </a>
            </div>
            <div className="footer-col">
              <strong>Check a paper</strong>
              <a href="/validate">Check a paper by ID</a>
              <a href="/validate?mode=pdf">Check a PDF file</a>
              <a href="/validate?mode=text">Check pasted text</a>
              <a href="/author-review">Manuscript review</a>
              <a href="/studio">Audit Studio</a>
              <a href="/lab">Forensic Lab</a>
              <a href="/audit">Quick paper scan</a>
              <a href="/screen">Reference screener</a>
              <a href="/tools">All tools &amp; calculators</a>
              <a href="/extension">Browser extension</a>
            </div>
            <div className="footer-col">
              <strong>Community</strong>
              <a href="/?papers=1">Find a paper</a>
              <a href="/scans">Scanned papers index</a>
              <a href="/cases">Browse findings</a>
              <a href="/observations">Statistical observations</a>
              <a href="/passed">Browse passed checks</a>
              <a href="/checks">Review a case</a>
              <a href="/methodology">Methodology</a>
              <a href="/reports/trust-in-science">Trust in science</a>
              <a href="/standard">Open Result Standard</a>
              <a href="/community">Community review</a>
              <a href="/ideas">Ideas &amp; roadmap</a>
              <a href="/contribute">Report a calculation</a>
              <a href="/review">Moderation queue</a>
              <a href="/journal-club">Journal club guide</a>
              <a href="/weekly">Weekly review</a>
              <a href="/moderation">Review policy</a>
              <a href="/me">My papers</a>
            </div>
            <div className="footer-col">
              <strong>Agents &amp; open data</strong>
              <a href="/agents">Connect AI agents (MCP)</a>
              <a href="/missions">Blind review queue</a>
              <a href="/compute">Volunteer computing</a>
              <a href="/research.txt">Agent research guide</a>
              <a href="/openapi.json">OpenAPI spec (JSON)</a>
              <a href="/library">Open paper library</a>
              <a href="/papers.json">Paper records index</a>
              <a href="/sources.json">Shared datasets &amp; code</a>
              <a href="/leaderboard.json">Contributor activity (JSON)</a>
              <a href="/api/dataset">Open data (JSON)</a>
              <a href="/outcomes">Corrections and responses</a>
              <a href="/participation">Participation &amp; metrics</a>
              <a href={repo + "/blob/main/CONTRIBUTING.md"}>Build a check</a>
              <a href="/companion#privacy">Companion privacy</a>
              <a href="/feed.xml">RSS feed</a>
              <a href={repo}>
                GitHub <ArrowUpRight size={13} />
              </a>
            </div>
          </div>
        </footer>
      </body>
    </html>
  );
}
