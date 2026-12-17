import "./globals.css";
import { Inbox } from "@/components/Inbox";
import { Nav } from "@/components/Nav";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import { ArrowUpRight } from "lucide-react";
import { BrandMark } from "@/components/BrandMark";
import { repo } from "@/lib/proof";

const ogImage = {
  url: "/og.jpg?v=6afe6ab9",
  width: 1200,
  height: 630,
  type: "image/jpeg",
  alt: "PubBug: audit published calculations and share reproducible evidence.",
};

export const metadata = {
  alternates: { types: { "application/rss+xml": "/feed.xml" } },
  metadataBase: new URL("https://pubbug.org"),
  title: {
    default: "PubBug · Audit a research paper",
    template: "%s · PubBug",
  },
  description:
    "Check a paper’s numbers in your browser. Review the evidence with Codex or Claude and share findings for others to check.",
  openGraph: {
    type: "website",
    siteName: "PubBug",
    url: "https://pubbug.org",
    title: "PubBug · Audit a research paper",
    description:
      "Check a paper’s numbers in your browser. Review the evidence with Codex or Claude and share findings for others to check.",
    images: [ogImage],
  },
  twitter: {
    card: "summary_large_image",
    title: "PubBug · Audit a research paper",
    description:
      "Check a paper’s numbers in your browser. Review the evidence with Codex or Claude and share findings for others to check.",
    images: [ogImage.url],
  },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={GeistSans.variable + " " + GeistMono.variable}>
      <body>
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
                Open-source workbench for auditing published science with
                reproducible calculations.
              </p>
              <a className="footer-sister" href="https://bunsen.science/">
                A sister project of Bunsen <ArrowUpRight size={13} />
              </a>
            </div>
            <div className="footer-col">
              <strong>Check a paper</strong>
              <a href="/studio">Audit Studio</a>
              <a href="/lab">Forensic Lab</a>
              <a href="/audit">Quick paper scan</a>
              <a href="/screen">Reference screener</a>
              <a href="/tools">All tools &amp; calculators</a>
              <a href="/extension">Browser extension</a>
            </div>
            <div className="footer-col">
              <strong>Community</strong>
              <a href="/checks">Open checks</a>
              <a href="/community">Community review</a>
              <a href="/ideas">Ideas &amp; roadmap</a>
              <a href="/contribute">Report a finding</a>
              <a href="/review">Moderation queue</a>
              <a href="/journal-club">Journal club guide</a>
              <a href="/me">My work</a>
            </div>
            <div className="footer-col">
              <strong>Agents &amp; open data</strong>
              <a href="/agents">Connect AI agents (MCP)</a>
              <a href="/api/dataset">Open data (JSON)</a>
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
