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
  title: "PubBug desktop and companion app for Mac and Windows",
  description:
    "Download PubBug for Mac or Windows, connect Codex, Claude Code, Gemini CLI, OpenCode, or Antigravity locally with zero-click pairing, and review privacy details.",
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
        <PrivacyBadge boundary="local-browser" />
        <span className="pill">Zero API markup · macOS &amp; Windows</span>
      </div>
      <h1>PubBug desktop and companion</h1>
      <p className="page-lead">
        Run full-paper AI cross-checks locally using your existing{" "}
        <strong>Codex</strong>, <strong>Claude Code</strong>,{" "}
        <strong>Gemini CLI</strong>, <strong>OpenCode</strong>, or{" "}
        <strong>Antigravity</strong> login. No PubBug account and zero-click pairing on launch.
      </p>

      <section className="card">
        <h2 style={{ marginTop: 0 }}>Download for your computer</h2>
        <p>
          Both installers bundle Node and Codex so you can start immediately, and auto-detect Claude Code, Gemini CLI, OpenCode, or Antigravity already installed on your machine.
        </p>
        <div className="comparison-grid" style={{ marginTop: 14, marginBottom: 14 }}>
          <div className="card" style={{ marginBottom: 0, background: "var(--canvas)" }}>
            <strong style={{ display: "block", marginBottom: 4 }}>macOS 14+</strong>
            <small style={{ marginBottom: 12 }}>Apple silicon &amp; Intel · signed &amp; notarized</small>
            <a
              className="cta companion-dl-btn"
              href={repo + "/releases/download/companion-v1.1.0/PubBug-Companion.dmg"}
            >
              Download for Mac ↓
            </a>
          </div>
          <div className="card" style={{ marginBottom: 0, background: "var(--canvas)" }}>
            <strong style={{ display: "block", marginBottom: 4 }}>Windows 10/11 x64</strong>
            <small style={{ marginBottom: 12 }}>Unsigned installer (SHA-256 checksums below)</small>
            <a
              className="run companion-dl-btn"
              href={repo + "/releases/download/windows-v1.1.0/PubBug-Setup.exe"}
            >
              Download for Windows ↓
            </a>
          </div>
        </div>
        <div className="tracker-footer-tools" style={{ marginTop: 8 }}>
          <span className="tracker-footer-label">Next</span>
          <a href="/studio?mode=presubmit">Open Pre-submission Studio →</a>
          <a href="/agents">Connect via MCP (T3 Code, Claude, Codex) →</a>
        </div>
      </section>

      <section className="card">
        <h2>Terminal launcher (Mac, Linux, Windows)</h2>
        <p>
          Already have Node 22.13+ and a signed-in agent CLI? Start the local
          companion and open Studio already paired in one command:
        </p>
        <pre>{terminalCmd}</pre>
        <div className="actions" style={{ marginBottom: 14 }}>
          <Copy label="Copy launch command" value={terminalCmd} />
        </div>
        <h3>Offline pre-submission check (CLI &amp; GitHub Actions)</h3>
        <p>
          Verify a local manuscript folder (<code>.tex</code>, <code>.md</code>,{" "}
          <code>.xlsx</code>, <code>.csv</code>, <code>.py</code>,{" "}
          <code>.ipynb</code>, <code>.bib</code>) offline with a JSON
          Verification Receipt:
        </p>
        <pre>{ciCmd}</pre>
        <div className="actions">
          <Copy label="Copy verify command" value={ciCmd} />
        </div>
      </section>

      <section className="card">
        <h2 id="privacy">Privacy policy</h2>
        <p>
          Studio extracts PDF text, inspects Excel/CSV source data, analyzes
          images/spectra, and parses Zotero <code>.bib</code> files locally in
          your browser. Papers and reviews are stored in browser IndexedDB on
          your device. Clear site data for pubbug.org to remove local sessions.
          Uninstalling the companion leaves browser data and provider sign-ins
          in place.
        </p>
        <p>
          When you look up a DOI, PubMed ID or arXiv ID, PubBug receives the
          identifier and queries public research services for the paper. Our
          hosting provider{" "}
          <a href="https://vercel.com/legal/privacy-policy">Vercel</a> processes
          web requests. PubBug uses IP addresses to limit repeated requests.
        </p>
        <p>
          The companion listens only on your computer at <code>127.0.0.1:3976</code>.
          Auto-pairing passes a single-use 6-digit code in the browser URL
          fragment (<code>#pair=…</code>), which browsers never transmit over
          HTTP, and rotates the code immediately on exchange. When you run an
          agent review, the selected tool sends paper text, attached summaries,
          and any included prior reviews directly to its provider under your
          account. See the privacy policies for{" "}
          <a href="https://openai.com/policies/privacy-policy/">OpenAI</a>,{" "}
          <a href="https://www.anthropic.com/legal/privacy">Anthropic</a>, and{" "}
          <a href="https://policies.google.com/privacy">Google</a>. Only use
          material you have permission to share.
        </p>
        <p>
          Quit the companion from its tray or menu bar icon to stop the local
          service. Reviews stay private until you choose to export or share
          them.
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
          <a href="https://github.com/dnncha">Donncha O'Toole</a> is the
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
