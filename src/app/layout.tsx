import "./globals.css";
import "./reading.css";
import type { Metadata } from "next";
import { Inbox } from "@/components/Inbox";
import { calculators } from "@/lib/tools";
import { researchTools } from "@/lib/research-tools";
import { Nav } from "@/components/Nav";
import { JsonLd } from "@/components/JsonLd";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import { ArrowUpRight } from "lucide-react";

import { BrandMark } from "@/components/BrandMark";
import {
  DEFAULT_OG_IMAGE,
  SITE_NAME,
  SITE_URL,
  organizationAndWebsiteJsonLd,
} from "@/lib/seo";

const toolLinks = [
  ...calculators.map(({ slug, label, title }) => ({ href: "/tools/" + slug, label, hint: title })),
  ...researchTools.map(({ slug, title }) => ({ href: "/tools/" + slug, label: title, hint: "Check in this browser" })),
];

const defaultTitle =
  "PubBug · Open paper verification ledger & local checker";
const defaultDescription =
  "Look up any DOI across replayable proofs, 11 external AI audits, and passed scans, or check your own draft privately in this browser.";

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
    "PubPeer alternatives",
    "PubPeer alternative",
  ],
  alternates: {
    types: { "application/rss+xml": "/feed.xml" },
  },
  icons: {
    icon: [
      { url: "/icon.svg", type: "image/svg+xml" },
      { url: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [
      { url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" },
    ],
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
        <link rel="service-desc" type="application/ai-catalog+json" href="/.well-known/ai-catalog.json" title="PubBug AI catalog" />
        <link rel="service-desc" type="application/mcp-server-card+json" href="/api/mcp/server-card" title="PubBug paper audit MCP" />
        <link rel="preload" href="/fonts/newsreader/latin.woff2" as="font" type="font/woff2" crossOrigin="anonymous" />
        <link
          rel="alternate"
          type="text/plain"
          href="/llms.txt"
          title="AI agent guide: records, MCP tools, and contributions"
        />
        <link
          rel="alternate"
          type="text/plain"
          href="/research.txt"
          title="AI research guide: check a paper before citing it"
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
          <Nav tools={toolLinks} />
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
                Open paper verification ledger and local manuscript checker.
              </p>
              <a className="footer-sister" href="https://bunsen.science/">
                Sister project of Bunsen <ArrowUpRight size={13} />
              </a>
            </div>
            <div className="footer-col">
              <strong>Verification ledger</strong>
              <a href="/cases">Findings</a>
              <a href="/great-ai-audit">Great AI Audit index</a>
              <a href="/scans">Scanned papers</a>
              <a href="/investigations/rechecks">Research paper audits</a>
              <a href="/outcomes">Corrections</a>
              <a href="/methodology">How checks work</a>
            </div>
            <div className="footer-col">
              <strong>Take part</strong>
              <a href="/discussions">Discussions</a>
              <a href="/contributors">Contributors</a>
              <a href="/checks">Review a finding</a>
              <a href="/contribute">Report a calculation</a>
              <a href="/community">Community</a>
              <a href="/privacy">Posting privacy</a>
              <a href="/accountability">Who checks PubBug?</a>
            </div>
            <div className="footer-col">
              <strong>Tools &amp; API</strong>
              <a href="/author-review">Check a draft privately</a>
              <a href="/tools">Tools &amp; calculators</a>
              <a href="/swarm">AI audit swarm</a>
              <a href="/agents">MCP &amp; open data</a>
              <a href="/zotero">PubBug for Zotero</a>
              <a href="/pubpeer-alternatives">PubPeer alternatives</a>
              <a href="/maths">Maths</a>
              <a href="/preprints">Preprints (beta)</a>
              <a href="/feed.xml">RSS feed</a>
              <a href="/directory">All pages and tools</a>
            </div>
          </div>
        </footer>
      </body>
    </html>
  );
}
