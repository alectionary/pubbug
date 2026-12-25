import {
  ArrowRight,
  Download,
  FileCheck2,
  Laptop,
  Lock,
  Monitor,
  ShieldAlert,
  ShieldCheck,
  Terminal,
} from "lucide-react";
import { Copy } from "@/components/Submit";
import { PrivacyBadge } from "@/components/SurfaceChrome";
import { repo } from "@/lib/proof";
import { JsonLd } from "@/components/JsonLd";
import {
  breadcrumbJsonLd,
  buildMetadata,
  webApplicationJsonLd,
} from "@/lib/seo";
import styles from "./companion.module.css";

export const metadata = buildMetadata({
  title: "PubBug desktop app for Mac and Windows",
  description:
    "Download PubBug for Mac or Windows to pair Codex, Claude Code, Gemini CLI, Grok Build, OpenCode or Antigravity locally. Includes privacy and signing details.",
  path: "/companion",
  ogImage: {
    url: "/api/og/page-companion",
    width: 1200,
    height: 630,
    type: "image/png",
    alt: "PubBug Desktop and Companion App for Mac and Windows",
  },
});

const terminalCmd = "npx -y https://pubbug.org/companion.tgz --open";
const ciCmd = "node bin/pubbug.mjs verify ./manuscript --ci";
const windowsSha =
  "0b7e08364c00ca42dbf7bbb9d7051fae9339620f4602f8bc30eb043185847b93";

export default function Page() {
  return (
    <div className="narrow">
      <JsonLd
        data={[
          webApplicationJsonLd({
            name: "PubBug Desktop & Companion",
            description:
              "Local desktop companion for macOS and Windows that connects Codex, Claude Code, Gemini CLI, Grok Build, OpenCode, and Antigravity to PubBug Audit Studio.",
            path: "/companion",
            category: "UtilitiesApplication",
            operatingSystem: "macOS 14+, Windows 10/11, Linux",
            softwareVersion: "1.1.0",
            downloadUrl:
              repo + "/releases/download/companion-v1.1.0/PubBug-Companion.dmg",
          }),
          breadcrumbJsonLd([
            { name: "PubBug", path: "/" },
            { name: "Desktop Companion", path: "/companion" },
          ]),
        ]}
      />
      <nav className="breadcrumb-bar" aria-label="Breadcrumb">
        <a href="/studio">Audit Studio</a>
        <span aria-hidden="true">/</span>
        <span className="breadcrumb-id">Desktop Companion</span>
      </nav>

      <header className={styles.hero}>
        <div className="eyebrow-row">
          <PrivacyBadge boundary="studio-review" />
        </div>
        <h1 className={styles.title}>PubBug desktop and companion</h1>
        <p className={styles.lead}>
          Connect Studio to your signed-in <strong>Codex</strong>,{" "}
          <strong>Claude Code</strong>, <strong>Gemini CLI</strong>,{" "}
          <strong>Grok Build</strong>, <strong>OpenCode</strong>, or{" "}
          <strong>Antigravity</strong> account.
          The companion runs locally on your computer. When you request a cloud
          review, your AI provider receives the paper text and any reviews you
          include. <a href="#privacy">What gets shared?</a>
        </p>
      </header>

      <section className={styles.surface}>
        <div className={styles.sectionHeader}>
          <h2 className={styles.sectionTitle}>Download for your computer</h2>
          <p className={styles.sectionSub}>
            Each installer bundles Node and Codex and automatically detects
            Claude Code, Gemini CLI, Grok Build, OpenCode, or Antigravity when installed.
          </p>
        </div>

        <div className={styles.dlGrid}>
          <article className={styles.dlCard}>
            <div className={styles.dlCardTop}>
              <div className={styles.dlIconBox} aria-hidden="true">
                <Laptop size={17} />
              </div>
              <span className={styles.badgeSigned}>
                <ShieldCheck size={12} aria-hidden="true" />
                Signed &amp; notarized
              </span>
            </div>
            <div>
              <h3 className={styles.dlName}>macOS 14+</h3>
              <p className={styles.dlDetail}>
                Apple silicon &amp; Intel · Companion v1.1.0 DMG
              </p>
            </div>
            <a
              className={styles.dlBtnPrimary}
              href={repo + "/releases/download/companion-v1.1.0/PubBug-Companion.dmg"}
            >
              <Download size={14} aria-hidden="true" />
              Download for Mac
            </a>
          </article>

          <article className={styles.dlCard}>
            <div className={styles.dlCardTop}>
              <div className={styles.dlIconBox} aria-hidden="true">
                <Monitor size={17} />
              </div>
              <span className={styles.badgeUnsigned}>
                <ShieldAlert size={12} aria-hidden="true" />
                Unsigned · SHA-256 verified
              </span>
            </div>
            <div>
              <h3 className={styles.dlName}>Windows 10/11 x64</h3>
              <p className={styles.dlDetail}>
                May show &ldquo;Unknown publisher&rdquo; · Verify checksum below
              </p>
            </div>
            <a
              className={styles.dlBtnSecondary}
              href={repo + "/releases/download/windows-v1.1.0/PubBug-Setup.exe"}
            >
              <Download size={14} aria-hidden="true" />
              Download for Windows
            </a>
          </article>
        </div>

        <div className={styles.nextLinks}>
          <span className={styles.nextLabel}>Next</span>
          <a className={styles.nextLink} href="/studio?mode=presubmit">
            Open Pre-submission Studio
            <ArrowRight size={13} aria-hidden="true" />
          </a>
          <a className={styles.nextLink} href="/agents">
            Connect via MCP (Claude, Codex, Gemini, Grok Build, Antigravity)
            <ArrowRight size={13} aria-hidden="true" />
          </a>
        </div>
      </section>

      <section className={styles.surface}>
        <div className={styles.sectionHeader}>
          <h2 className={styles.sectionTitle}>Run from a terminal</h2>
          <p className={styles.sectionSub}>
            Launch the companion without an installer or run deterministic
            manuscript checks directly in CI.
          </p>
        </div>

        <div className={styles.cmdGrid}>
          <div className={styles.cmdCard}>
            <h3 className={styles.cmdTitle}>
              <Terminal size={14} aria-hidden="true" />
              Start &amp; pair in one command
            </h3>
            <p className={styles.cmdDesc}>
              With Node 22.13+ and a signed-in agent CLI, starts the local bridge
              and opens Studio already paired via URL fragment.
            </p>
            <div className={styles.terminal}>
              <code className={styles.terminalCode}>
                <span className={styles.terminalPrompt} aria-hidden="true">$</span>
                {terminalCmd}
              </code>
              <div className={styles.terminalActions}>
                <Copy label="Copy" value={terminalCmd} />
              </div>
            </div>
          </div>

          <div className={styles.cmdCard}>
            <h3 className={styles.cmdTitle}>
              <FileCheck2 size={14} aria-hidden="true" />
              Offline pre-submission check (CI)
            </h3>
            <p className={styles.cmdDesc}>
              Verify a local folder (<code>.tex</code>, <code>.md</code>,{" "}
              <code>.xlsx</code>, <code>.csv</code>, <code>.py</code>,{" "}
              <code>.ipynb</code>, <code>.bib</code>) offline and emit a JSON
              receipt.
            </p>
            <div className={styles.terminal}>
              <code className={styles.terminalCode}>
                <span className={styles.terminalPrompt} aria-hidden="true">$</span>
                {ciCmd}
              </code>
              <div className={styles.terminalActions}>
                <Copy label="Copy" value={ciCmd} />
              </div>
            </div>
          </div>
        </div>
      </section>

      <div className={styles.policyGrid}>
        <section className={styles.policyCard}>
          <h2 id="privacy" className={styles.policyTitle}>
            <Lock size={15} aria-hidden="true" />
            Privacy policy
          </h2>
          <p className={styles.policyText}>
            Studio reads PDFs, Excel/CSV files, images, spectra and Zotero{" "}
            <code>.bib</code> files inside your browser. It saves papers and
            reviews in your browser&rsquo;s IndexedDB. Clear site data for
            pubbug.org to erase them. Uninstalling the companion leaves browser
            data and tool logins alone.
          </p>
          <p className={styles.policyText}>
            When you look up a DOI, PubMed ID or arXiv ID, PubBug sends that ID
            to public research services. Our host,{" "}
            <a href="https://www.digitalocean.com/legal/privacy-policy">
              DigitalOcean
            </a>
            , processes web requests, and PubBug uses IP addresses to rate-limit
            traffic.
          </p>
          <p className={styles.policyText}>
            The companion runs only on your computer at{" "}
            <code>127.0.0.1:3976</code>. It pairs with a one-time 6-digit code
            in the URL fragment (<code>#pair=…</code>), which browsers never
            send over HTTP, then rotates the code right away. When you run an AI
            review, that tool sends your paper text, summaries and any included
            prior reviews straight to its provider under your account. Read the
            privacy policies for{" "}
            <a href="https://openai.com/policies/privacy-policy/">OpenAI</a>,{" "}
            <a href="https://www.anthropic.com/legal/privacy">Anthropic</a> and{" "}
            <a href="https://policies.google.com/privacy">Google</a>. Only share
            files you are allowed to upload.
          </p>
          <p className={styles.policyText}>
            Quit from the tray or menu bar icon to stop the companion. Reviews
            stay private until you export or share them.
          </p>
        </section>

        <section className={styles.policyCard}>
          <h2 id="signing" className={styles.policyTitle}>
            <ShieldCheck size={15} aria-hidden="true" />
            Code signing policy
          </h2>
          <p className={styles.policyText}>
            The Windows 1.1.0 installer is unsigned. Check its SHA-256 against
            the{" "}
            <a href={repo + "/releases/tag/windows-v1.1.0"}>release record</a>{" "}
            before running it. The Mac 1.1.0 download is signed and notarized.
          </p>
          <div className={styles.hashBox}>
            <span className={styles.hashLabel}>Windows installer SHA-256</span>
            <code className={styles.hashValue}>{windowsSha}</code>
          </div>
          <p className={styles.policyText}>
            We are seeking free Windows code signing from{" "}
            <a href="https://signpath.io/">SignPath.io</a> with a certificate
            from <a href="https://signpath.org/">SignPath Foundation</a>. No
            Windows release currently carries that signature.
          </p>
          <p className={styles.policyText}>
            <a href="https://github.com/dnncha">Donncha (dnncha)</a> is the
            committer, reviewer and release approver. External changes require
            maintainer review, including changes to dependencies and build
            scripts. Only builds from the{" "}
            <a href={repo + "/actions/workflows/windows.yml"}>
              public Windows workflow
            </a>{" "}
            qualify for Windows release signing.
          </p>
          <p className={styles.policyText}>
            For support or privacy questions,{" "}
            <a href={repo + "/issues/new"}>open an issue</a> without including
            paper text, private identifiers or credentials.
          </p>
        </section>
      </div>
    </div>
  );
}
