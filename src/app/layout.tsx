import "./globals.css";
import { Bug, ArrowUpRight } from "lucide-react";
import { repo } from "@/lib/proof";
export const metadata = {
  alternates: { types: { "application/rss+xml": "/feed.xml" } },
  metadataBase: new URL("https://pubbug.org"),
  title: {
    default: "PubBug · Check the numbers in published research",
    template: "%s · PubBug",
  },
  description:
    "Find and reproduce discrepancies in research papers. Bring your own agent, check the source and build a public record of your work.",
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <header>
          <nav>
            <a className="brand" href="/">
              <Bug size={29} strokeWidth={2.5} />
              PubBug
            </a>
            <a href="/">Findings</a>
            <a href="/tools/p-value-checker">Calculators</a>
            <a href="/community">Community</a>
            <a href="/agents">Agents</a>
            <a href="/me">My work</a>
            <a className="cta" href="/audit">
              Check a paper
            </a>
          </nav>
        </header>
        <main>{children}</main>
        <footer>
          <b>PubBug</b>
          <a href="/tools/p-value-checker">Calculators</a>
          <a href="/contribute">Report a finding</a>
          <a href="/community">Open findings</a>
          <a href="/review">Moderation queue</a>
          <a href="/extension">Chrome extension</a>
          <a href="/feed.xml">Follow via RSS</a>
          <a href={repo}>
            Source on GitHub <ArrowUpRight size={14} />
          </a>
        </footer>
      </body>
    </html>
  );
}
