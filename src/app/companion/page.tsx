import { repo } from "@/lib/proof";

export const metadata = { title: "Companion privacy and code signing" };

export default function Page() {
  return (
    <div className="narrow">
      <a className="kicker" href="/studio">
        ← Audit Studio
      </a>
      <h1>PubBug Companion</h1>
      <p className="page-lead">
        The companion connects <a href="/studio">Audit Studio</a> to Codex,
        Claude Code, or Google Antigravity CLI on your computer. You choose which tab can connect and which
        provider reviews a paper. Both 1.1.0 installers include Codex. For Claude Code or Antigravity CLI, install the CLI separately and sign in before connecting.
      </p>

      <section className="card">
        <h2 id="privacy">Privacy policy</h2>
        <p>
          Studio extracts PDF text in your browser and saves papers and reviews
          in browser storage. Clear site data for pubbug.org to remove local
          sessions from this browser. Uninstalling the companion leaves browser
          data and provider sign-ins in place.
        </p>
        <p>
          When you look up a DOI, PubMed ID or arXiv ID, PubBug receives the
          identifier and queries public research services for the paper. Our
          hosting provider{" "}
          <a href="https://vercel.com/legal/privacy-policy">Vercel</a> processes
          web requests. PubBug uses IP addresses to limit repeated requests.
        </p>
        <p>
          The companion listens on your computer at <code>127.0.0.1</code>. It
          checks local sign-in status. When you run a review, the selected tool
          sends paper text, instructions and any included prior reviews to its
          provider under your account. See the privacy policies for{" "}
          <a href="https://openai.com/policies/privacy-policy/">OpenAI</a>,{" "}
          <a href="https://www.anthropic.com/legal/privacy">Anthropic</a>, and{" "}
          <a href="https://policies.google.com/privacy">Google</a>. Only
          use material you have permission to share. Provider retention and
          deletion settings apply separately.
        </p>
        <p>
          Closing the connection window disconnects the tab. Quit the companion
          from its tray or menu bar icon to stop the local service. Reviews stay
          private until you choose to share them. Findings you submit to PubBug
          go to moderation and may be published with your chosen attribution.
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
          <code style={{ overflowWrap: "anywhere" }}>0b7e08364c00ca42dbf7bbb9d7051fae9339620f4602f8bc30eb043185847b93</code>
        </p>
        <p>
          We are seeking free Windows code signing from{" "}
          <a href="https://signpath.io/">SignPath.io</a> with a certificate from{" "}
          <a href="https://signpath.org/">SignPath Foundation</a>. No Windows
          release currently carries that signature.
        </p>
        <p>
          <a href="https://github.com/dnncha">Donncha O’Toole</a> is the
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
