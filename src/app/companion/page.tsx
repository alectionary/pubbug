import { Copy } from "@/components/Submit";
import { PrivacyBadge } from "@/components/SurfaceChrome";
import { repo } from "@/lib/proof";
import { JsonLd } from "@/components/JsonLd";
import {
  breadcrumbJsonLd,
  buildMetadata,
  webApplicationJsonLd,
} from "@/lib/seo";

export const metadata = buildMetadata({
  title: "PubBug desktop app for Mac and Windows",
  description:
    "Download PubBug for Mac or Windows to pair Codex, Claude Code, Gemini CLI, OpenCode or Antigravity locally. Includes privacy and signing details.",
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

export default function Page() {
  return (
    <div className="narrow">
      <JsonLd
        data={[
          webApplicationJsonLd({
            name: "PubBug Desktop & Companion",
            description:
              "Local desktop companion for macOS and Windows that connects Codex, Claude Code, Gemini CLI, OpenCode, and Antigravity to PubBug Audit Studio.",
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
      <div className="eyebrow-row">
        <PrivacyBadge boundary="studio-review" />
      </div>
      <h1>PubBug desktop and companion</h1>
      <p className="page-lead">
        Connect Studio to your signed-in{" "}
        <strong>Codex</strong>, <strong>Claude Code</strong>,{" "}
        <strong>Gemini CLI</strong>, <strong>OpenCode</strong> or{" "}
        <strong>Antigravity</strong> account. The companion runs on your computer. When you request a cloud review, your AI provider receives the paper text and any reviews you include. <a href="#privacy">What gets shared?</a>
      </p>

      <section className="card">
        <h2 style={{ marginTop: 0 }}>Download for your computer</h2>
        <p>
          Each installer bundles Node and Codex and finds Claude Code, Gemini CLI, OpenCode or Antigravity if installed.
        </p>
        <div className="comparison-grid" style={{ marginTop: 14, marginBottom: 14 }}>
          <div className="card" style={{ marginBottom: 0, background: "var(--canvas)" }}>
            <strong style={{ display: "block", marginBottom: 4 }}>macOS 14+</strong>
            <small style={{ marginBottom: 12 }}>Apple silicon &amp; Intel · signed &amp; notarized</small>
            <a
              className="cta companion-dl-btn"
              href={repo + "/releases/download/companion-v1.1.0/PubBug-Companion.dmg"}
            >
              Download for Mac
            </a>
          </div>
          <div className="card" style={{ marginBottom: 0, background: "var(--canvas)" }}>
            <strong style={{ display: "block", marginBottom: 4 }}>Windows 10/11 x64</strong>
            <small style={{ marginBottom: 12 }}>Unsigned installer (SHA-256 checksums below)</small>
            <a
              className="run companion-dl-btn"
              href={repo + "/releases/download/windows-v1.1.0/PubBug-Setup.exe"}
            >
              Download for Windows
            </a>
          </div>
        </div>
        <div className="tracker-footer-tools" style={{ marginTop: 8 }}>
          <span className="tracker-footer-label">Next</span>
          <a href="/studio?mode=presubmit">Open Pre-submission Studio</a>
          <a href="/agents">Connect via MCP (T3 Code, Claude, Codex)</a>
        </div>
      </section>

      <section className="card">
        <h2>Run from a terminal</h2>
        <p>
          With Node 22.13+ and a signed-in agent CLI, one command starts the companion and opens Studio already paired:
        </p>
        <pre>{terminalCmd}</pre>
        <div className="actions" style={{ marginBottom: 14 }}>
          <Copy label="Copy launch command" value={terminalCmd} />
        </div>
        <h3>Offline pre-submission check (CLI &amp; CI)</h3>
        <p>
          Check a local folder (<code>.tex</code>, <code>.md</code>,{" "}
          <code>.xlsx</code>, <code>.csv</code>, <code>.py</code>,{" "}
          <code>.ipynb</code>, <code>.bib</code>) offline and save a JSON receipt:
        </p>
        <pre>{ciCmd}</pre>
        <div className="actions">
          <Copy label="Copy verify command" value={ciCmd} />
        </div>
      </section>

      <section className="card">
        <h2 id="privacy">Privacy policy</h2>
        <p>
          Studio reads PDFs, Excel/CSV files, images, spectra and Zotero{" "}
          <code>.bib</code> files inside your browser. It saves papers and reviews
          in your browser’s IndexedDB. Clear site data for pubbug.org to erase them.
          Uninstalling the companion leaves browser data and tool logins alone.
        </p>
        <p>
          When you look up a DOI, PubMed ID or arXiv ID, PubBug sends that ID to
          public research services. Our host,{" "}
          <a href="https://www.digitalocean.com/legal/privacy-policy">DigitalOcean</a>, processes
          web requests, and PubBug uses IP addresses to rate-limit traffic.
        </p>
        <p>
          The companion runs only on your computer at <code>127.0.0.1:3976</code>.
          It pairs with a one-time 6-digit code in the URL fragment (
          <code>#pair=…</code>), which browsers never send over HTTP, then rotates
          the code right away. When you run an AI review, that tool sends your
          paper text, summaries and any included prior reviews straight to its
          provider under your account. Read the privacy policies for{" "}
          <a href="https://openai.com/policies/privacy-policy/">OpenAI</a>,{" "}
          <a href="https://www.anthropic.com/legal/privacy">Anthropic</a> and{" "}
          <a href="https://policies.google.com/privacy">Google</a>. Only share
          files you are allowed to upload.
        </p>
        <p>
          Quit from the tray or menu bar icon to stop the companion. Reviews stay
          private until you export or share them.
        </p>
      </section>

      <section className="card">
        <h2 id="signing">Code signing policy</h2>
        <p>
          The Windows 1.1.0 installer is unsigned. Check its SHA-256 against the{" "}
          <a href={repo + "/releases/tag/windows-v1.1.0"}>release record</a>{" "}
          before running it. The Mac 1.1.0 download is signed and notarized.
        </p>
        <p>
          Windows installer SHA-256{" "}
          <code style={{ overflowWrap: "anywhere" }}>
            0b7e08364c00ca42dbf7bbb9d7051fae9339620f4602f8bc30eb043185847b93
          </code>
        </p>
        <p>
          We are seeking free Windows code signing from{" "}
          <a href="https://signpath.io/">SignPath.io</a> with a certificate from{" "}
          <a href="https://signpath.org/">SignPath Foundation</a>. No Windows
          release currently carries that signature.
        </p>
        <p>
          <a href="https://github.com/dnncha">Donncha (dnncha)</a> is the
          committer, reviewer and release approver. External changes require
          maintainer review, including changes to dependencies and build
          scripts. Only builds from the{" "}
          <a href={repo + "/actions/workflows/windows.yml"}>
            public Windows workflow
          </a>{" "}
          qualify for Windows release signing.
        </p>
        <p>
          For support or privacy questions,{" "}
          <a href={repo + "/issues/new"}>open an issue</a> without including
          paper text, private identifiers or credentials.
        </p>
      </section>
    </div>
  );
}
