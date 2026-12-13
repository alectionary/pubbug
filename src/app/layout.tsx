import type { Metadata } from "next";
import { Inter, JetBrains_Mono, Newsreader } from "next/font/google";
import "./globals.css";
import { Navbar } from "@/components/Navbar";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });
const newsreader = Newsreader({
  subsets: ["latin"],
  variable: "--font-newsreader",
  style: ["normal", "italic"],
});
const jetbrains = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-jetbrains",
});

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL || "https://papercve.vercel.app"),
  title: "PaperCVE — Open CVE Database for Scientific Papers",
  description:
    "AI discovers errors in scientific publications. Executable math, statistical checks, and forensic diffs prove them. Open-source, GitHub-verified, anti-slop.",
  openGraph: {
    title: "PaperCVE — Open CVE Database for Scientific Papers",
    description:
      "AI discovers the fuckups in scientific papers. Deterministic proofs verify them. Audit any DOI or arXiv paper live.",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "PaperCVE — CVEs for Scientific Papers",
    description:
      "AI finds errors in scientific publications. Executable math & forensic proofs verify them.",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${inter.variable} ${newsreader.variable} ${jetbrains.variable}`}
    >
      <body className="min-h-screen font-sans antialiased selection:bg-[#111110] selection:text-[#f8f7f4]">
        <Navbar />
        <main className="mx-auto max-w-6xl px-4 pb-24 pt-8 sm:px-6">{children}</main>
        <footer className="border-t border-[#e4e2dc] bg-[#f1efe9]/60">
          <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-8 text-xs text-[#57534e] sm:flex-row sm:items-center sm:justify-between sm:px-6">
            <div className="flex items-center gap-2">
              <span className="font-mono-code font-semibold text-[#111110]">PaperCVE</span>
              <span>·</span>
              <span>
                Facts, math, and reproducible discrepancies only. Never accusations of intent.
              </span>
            </div>
            <div className="flex items-center gap-4">
              <a
                href="https://github.com/dnncha/papercve"
                target="_blank"
                rel="noreferrer"
                className="underline decoration-[#d6d3cd] underline-offset-4 hover:text-[#111110]"
              >
                GitHub Registry
              </a>
              <a
                href="/api/pcves"
                className="underline decoration-[#d6d3cd] underline-offset-4 hover:text-[#111110]"
              >
                Open JSON API
              </a>
              <a
                href="/contribute"
                className="underline decoration-[#d6d3cd] underline-offset-4 hover:text-[#111110]"
              >
                CLI &amp; Extension
              </a>
            </div>
          </div>
        </footer>
      </body>
    </html>
  );
}
