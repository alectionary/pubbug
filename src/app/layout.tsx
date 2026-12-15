import "./globals.css";
import { Inbox } from "@/components/Inbox";
import { Nav } from "@/components/Nav";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import { Bug, ArrowUpRight } from "lucide-react";
import { repo } from "@/lib/proof";

const ogImage = {
  url: "/og.jpg?v=badde13d",
  width: 1200,
  height: 630,
  type: "image/jpeg",
  alt: "PubBug — Find bugs in published science. Check a paper's math in 30 seconds and share open proofs with researchers and AI.",
};

export const metadata = {
  alternates: { types: { "application/rss+xml": "/feed.xml" } },
  metadataBase: new URL("https://pubbug.org"),
  title: {
    default: "PubBug · Post-publication peer review with executable proofs",
    template: "%s · PubBug",
  },
  description:
    "The open verification layer for published science. Replay statistical proofs, screen source spreadsheets locally for PRNG seeds and cloned curves, check BibTeX libraries, or audit papers with Claude Code and Codex.",
  openGraph: {
    type: "website",
    siteName: "PubBug",
    url: "https://pubbug.org",
    title: "PubBug · Verify bugs in published science",
    description:
      "Replay a paper's math in 30 seconds, screen source spreadsheets locally for PRNG seeds and cloned columns, or run cited checks with Claude Code and Codex.",
    images: [ogImage],
  },
  twitter: {
    card: "summary_large_image",
    title: "PubBug · Verify bugs in published science",
    description:
      "Replay a paper's math in 30 seconds, screen source spreadsheets locally for PRNG seeds and cloned columns, or run cited checks with Claude Code and Codex.",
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
                <Bug size={18} strokeWidth={2.3} aria-hidden="true" />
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
              <strong>Tools</strong>
              <a href="/tools">All tools</a>
              <a href="/lab">Forensic Lab</a>
              <a href="/audit">Paper checker</a>
              <a href="/tools/source-data-checker">Source Data checker</a>
              <a href="/supplements">PRNG &amp; supplement screener</a>
              <a href="/workbench">Audit workbench</a>
              <a href="/studio">Agent Studio</a>
              <a href="/screen">Bulk screener</a>
              <a href="/tools#calculators">Calculators</a>
              <a href="/extension">Browser extension</a>
            </div>
            <div className="footer-col">
              <strong>Community</strong>
              <a href="/weekly">Weekly review</a>
              <a href="/join">Founding contributors</a>
              <a href="/participation">Participation &amp; metrics</a>
              <a href="/challenge">100-check challenge</a>
              <a href="/checks">Open checks</a>
              <a href="/contribute">Report a finding</a>
              <a href="/review">Moderation queue</a>
              <a href="/journal-club">Journal club guide</a>
              <a href="/me">My work</a>
            </div>
            <div className="footer-col">
              <strong>Open project</strong>
              <a href="/agents">API &amp; Agents</a>
              <a href="/api/dataset">Open data (JSON)</a>
              <a href={repo + "/blob/main/CONTRIBUTING.md"}>Build a check</a>
              <a href={repo + "/discussions"}>Discussions</a>
              <a href="/companion#privacy">Companion privacy</a>
              <a href="/companion#signing">Code signing policy</a>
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
