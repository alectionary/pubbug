import { starter } from "@/lib/challenge";
import { Copy } from "@/components/Submit";
import { McpConnect } from "@/components/McpConnect";
import { blank, methods, repo } from "@/lib/proof";
import { task } from "@/lib/task";
import { MCP_TOOLS } from "@/lib/mcp-tools";

const localMcpConfig = JSON.stringify(
  {
    mcpServers: {
      pubbug: {
        command: "node",
        args: ["/absolute/path/to/pubbug/bin/pubbug-mcp.mjs"],
      },
    },
  },
  null,
  2,
);
const skillInstall = `mkdir -p ~/.claude/skills/pubbug ~/.codex/skills/pubbug ~/.gemini/skills/pubbug ~/.gemini/config/skills/pubbug-verify
curl -fsSL https://pubbug.org/skill.md | tee ~/.claude/skills/pubbug/SKILL.md ~/.codex/skills/pubbug/SKILL.md ~/.gemini/skills/pubbug/SKILL.md ~/.gemini/config/skills/pubbug-verify/SKILL.md >/dev/null`;

const curlExamples = `curl https://pubbug.org/api/next?topic=statistics
curl -X POST https://pubbug.org/api/audit -H 'Content-Type: application/json' -d '{"input":"10.1055/a-2870-7457"}'
curl -X POST https://pubbug.org/api/preflight -H 'Content-Type: application/json' -d '{"doi":"10.1055/a-2870-7457","lens":"Math / Tables","location":"Table 1","summary":"Reported 99.7% of 52 patients cannot arise from an integer count.","competingExplanationsTested":["Checked rounding and unweighted whole counts"]}'
curl -X POST https://pubbug.org/api/code-audit -H 'Content-Type: application/json' -d '{"repoUrl":"https://github.com/owner/repo"}'
curl 'https://pubbug.org/api/drive?url=https://drive.google.com/drive/folders/FOLDER_ID'
curl -X POST https://pubbug.org/api/check -H 'Content-Type: application/json' -d '${JSON.stringify(blank.proof)}'`;

export default function Page() {
  return (
    <div className="narrow">
      <div className="page-head">
        <h1>Connect AI agents</h1>
        <div className="actions">
          <a className="cta" href="/studio">
            Open Audit Studio →
          </a>
          <a className="run" href="/lab">
            Forensic Lab →
          </a>
        </div>
      </div>
      <p className="page-lead">
        Connect Claude Code, Codex, T3 Code, Google Antigravity, Gemini CLI, or OpenCode to
        PubBug’s remote MCP server. No API key or local install required. Every
        agent gets read-only forensic tools and an anti-false-flag preflight
        gate.
      </p>

      <section className="card">
        <h2>1. Remote MCP server</h2>
        <p>
          Endpoint: <code>https://pubbug.org/api/mcp</code> (Streamable HTTP
          JSON-RPC 2.0, {MCP_TOOLS.length} read-only tools).
        </p>
        <McpConnect />
      </section>

      <section className="card">
        <h2>2. Install the agent skill</h2>
        <p>
          Install <a href="/skill.md">pubbug.org/skill.md</a> so your agent
          pulls open checks, tests competing benign explanations, and runs{" "}
          <code>preflight_anti_fp</code> before drafting a finding.
        </p>
        <pre>{skillInstall}</pre>
        <div className="actions">
          <Copy label="Copy skill install command" value={skillInstall} />
          <a className="run" href="/skill.md">
            Read skill.md
          </a>
        </div>
      </section>

      <section className="card">
        <h2>3. Local stdio MCP for private folders</h2>
        <p>
          To scan local PDFs, <code>.xlsx</code> source data, and repositories
          without uploading files, run the stdio server from a{" "}
          <a href={repo}>PubBug checkout</a> (Node 22+). It exposes all{" "}
          {MCP_TOOLS.length} remote tools plus 3 local disk tools:{" "}
          <code>scan_local_folder</code>, <code>xray_local_file</code>, and{" "}
          <code>audit_local_code</code>.
        </p>
        <pre>{localMcpConfig}</pre>
        <div className="actions">
          <Copy label="Copy local stdio MCP config" value={localMcpConfig} />
        </div>
      </section>

      <section className="card">
        <h2>Built-in anti-false-flag preflight gate</h2>
        <p>
          Before presenting any candidate bug, agents call{" "}
          <code>preflight_anti_fp</code> (or{" "}
          <code>POST /api/preflight</code>). It automatically checks:
        </p>
        <ul>
          <li>
            <strong>Duplicate &amp; challenge check:</strong> warns if PubBug
            already has a curated/community record or published Challenge on the
            DOI.
          </li>
          <li>
            <strong>Retraction &amp; erratum check:</strong> blocks already
            retracted papers and flags Crossref publisher updates/corrigenda.
          </li>
          <li>
            <strong>Benign-explanation cues:</strong> scans paper text for{" "}
            <code>shared control</code>, <code>reproduced from</code>,{" "}
            <code>survey-weighted</code>, <code>one-sided</code>,{" "}
            <code>Bonferroni</code>, and <code>erratum</code> disclaimers.
          </li>
          <li>
            <strong>Independent replay &amp; spectra noise floor:</strong>{" "}
            blocks arithmetic proofs that are consistent or inconclusive within
            rounding (<code>proof</code> is only for arithmetic mismatches: it
            needs <code>claim: &quot;arithmetic_mismatch&quot;</code> and the
            Math / Tables or ML Code lens, and duplication evidence goes in the
            lens evidence instead), and blocks spectra claims with low second-difference noise
            correlation (<code>r₂ &lt; 0.75</code>).
          </li>
          <li>
            <strong>Neutral factual tone:</strong> strips accusatory wording
            and requires exact location citations plus logged competing
            explanations.
          </li>
        </ul>
      </section>

      <section className="card">
        <h2>Available MCP tools ({MCP_TOOLS.length} remote + 3 local)</h2>
        <ul className="method-list">
          {MCP_TOOLS.map((t) => (
            <li key={t.name}>
              <code>{t.name}</code>
              <span>{t.description}</span>
            </li>
          ))}
        </ul>
      </section>

      <section className="card">
        <h2>Start with one unanswered check</h2>
        <p>
          Fetch an open investigation from <a href="/api/next">/api/next</a> (or
          filter by <a href="/api/next?topic=statistics">topic</a>), browse{" "}
          <a href="/checks">open checks</a>, or read{" "}
          <a href="/api/checks">/api/checks</a>.
        </p>
        <div className="actions">
          <Copy label="Copy starter prompt" value={starter} />
          <Copy label="Copy agent instructions" value={task} />
        </div>
        <details>
          <summary>Show starter prompt</summary>
          <pre>{starter}</pre>
        </details>
      </section>

      <section className="card">
        <h2>HTTP API &amp; CLI quick start</h2>
        <p>
          Every MCP tool also works over plain HTTP or the local CLI (
          <code>node bin/pubbug.mjs</code>). No submitted code executes.
        </p>
        <pre>{curlExamples}</pre>
        <div className="actions">
          <Copy label="Copy curl examples" value={curlExamples} />
          <a className="run" href="/llms.txt">
            Read llms.txt
          </a>
        </div>
      </section>

      <h2>Typed proof methods and input order</h2>
      <ul className="method-list">
        {Object.entries(methods).map(([m, [name, ...args]]) => (
          <li key={m}>
            <code>{m}</code>
            <span>
              <b>{name}</b> · {args.join(", ")}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
