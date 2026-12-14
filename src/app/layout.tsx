import "./globals.css";
import { Bug, ArrowUpRight } from "lucide-react";
import { repo } from "@/lib/proof";
export const metadata = {
  alternates: { types: { "application/rss+xml": "/feed.xml" } },
  metadataBase: new URL("https://pubbug.org"),
  title: {
    default: "PubBug · Post-publication peer review with executable proofs",
    template: "%s · PubBug",
  },
  description:
    "Check the numbers in published science, run automated statistical forensics, screen BibTeX/Zotero libraries, and post verifiable post-publication peer review on any paper.",
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <header>
          <nav>
            <a className="brand" href="/">
              <Bug size={27} strokeWidth={2.4} />
              PubBug
            </a>
            <a href="/checks">Open checks</a>
            <a href="/workbench">Workbench</a>
            <a href="/screen">Screen</a>
            <a href="/tools/p-value-checker">Calculators</a>
            <a href="/community">Community</a>
            <a href="/extension">Extension</a>
            <a href="/me">My work</a>
            <a href={repo}>GitHub ↗</a>
            <a className="cta" href="/audit">
              Check a paper
            </a>
          </nav>
        </header>
        <main>{children}</main>
        <footer>
          <b>PubBug</b>
          <a href="/screen">Bulk screener</a>
          <a href="/tools/p-value-checker">Calculators</a>
          <a href="/contribute">Report a finding</a>
          <a href="/review">Moderation queue</a>
          <a href="/extension">Browser extension</a>
          <a href="/agents">API &amp; Agents</a>
          <a href="/api/dataset">Open data</a>
          <a href={repo + "/blob/main/CONTRIBUTING.md"}>Build a check</a>
          <a href={repo + "/discussions"}>Discussions</a>
          <a href="/feed.xml">RSS</a>
          <a href={repo}>
            GitHub <ArrowUpRight size={14} />
          </a>
        </footer>
      </body>
    </html>
  );
}
