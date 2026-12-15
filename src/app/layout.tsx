import "./globals.css";
import { Inbox } from "@/components/Inbox";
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
    "Check the numbers in published science, run automated statistical forensics, screen BibTeX/Zotero libraries, and post verifiable post-publication peer review on any paper.",
  openGraph: {
    type: "website",
    siteName: "PubBug",
    url: "https://pubbug.org",
    title: "PubBug · Find bugs in published science",
    description:
      "Check a paper's math in 30 seconds. Share open proofs, challenge findings, or audit papers with Codex and Claude.",
    images: [ogImage],
  },
  twitter: {
    card: "summary_large_image",
    title: "PubBug · Find bugs in published science",
    description:
      "Check a paper's math in 30 seconds. Share open proofs, challenge findings, or audit papers with Codex and Claude.",
    images: [ogImage.url],
  },
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={GeistSans.variable+" "+GeistMono.variable}>
      <body>
        <header>
          <nav>
            <a className="brand" href="/">
              <Bug size={21} strokeWidth={2.4} />
              PubBug
            </a>
            <a className="nav-main" href="/challenge">Challenge</a>
            <a className="nav-main" href="/workbench">Workbench</a>
            <a className="nav-main" href="/community">Community</a>
            <a className="studio-link" href="/studio">Agent Studio</a>
            <details className="nav-more">
              <summary>Menu</summary>
              <div>
                <a className="mobile-only" href="/audit">Check a paper</a>
                <a className="mobile-only" href="/challenge">Challenge</a>
                <a href="/checks">Open checks</a>
                <a className="mobile-only" href="/workbench">Workbench</a>
                <a className="mobile-only" href="/community">Community</a>
                <a href="/screen">Bulk screener</a>
                <a href="/tools/p-value-checker">Calculators</a>
                <a href="/extension">Browser extension</a>
                <a href="/me">My work</a>
                <a href={repo}>GitHub ↗</a>
                <a href="https://bunsen.science/">Bunsen ↗</a>
              </div>
            </details>
            <a className="nav-main" href={repo}>GitHub ↗</a>
            <a className="cta" href="/audit">
              Check a paper
            </a>
          </nav>
        </header>
        <main><Inbox/>{children}</main>
        <footer>
          <b>PubBug</b>
          <a href="https://bunsen.science/">Bunsen ↗</a>
          <a href="/screen">Bulk screener</a>
          <a href="/tools/p-value-checker">Calculators</a>
          <a href="/contribute">Report a finding</a>
          <a href="/review">Moderation queue</a>
          <a href="/extension">Browser extension</a>
          <a href="/agents">API &amp; Agents</a>
          <a href="/api/dataset">Open data</a>
          <a href={repo + "/blob/main/CONTRIBUTING.md"}>Build a check</a>
          <a href={repo + "/discussions"}>Discussions</a>
          <a href="/companion#privacy">Companion privacy</a>
          <a href="/companion#signing">Code signing policy</a>
          <a href="/feed.xml">RSS</a>
          <a href={repo}>
            GitHub <ArrowUpRight size={14} />
          </a>
        </footer>
      </body>
    </html>
  );
}
