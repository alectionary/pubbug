import { starter } from "@/lib/challenge";
import { Copy } from "@/components/Submit";
import { blank, methods, repo } from "@/lib/proof";
import { task } from "@/lib/task";
import { MCP_TOOLS } from "@/lib/mcp-tools";

const claudeMcp =
  "claude mcp add --transport http pubbug https://pubbug.org/api/mcp";
const codexMcp =
  "codex mcp add pubbug --url https://pubbug.org/api/mcp";
const geminiMcp =
  "gemini mcp add --transport http pubbug https://pubbug.org/api/mcp";
const antigravityMcp =
  "agy mcp add --type http pubbug https://pubbug.org/api/mcp";
const antigravityMcpConfig = JSON.stringify(
  {
    mcpServers: {
      pubbug: {
        serverUrl: "https://pubbug.org/api/mcp",
      },
    },
  },
  null,
  2,
);
const opencodeConfig = JSON.stringify(
  {
    mcp: {
      pubbug: {
        type: "remote",
        url: "https://pubbug.org/api/mcp",
      },
    },
  },
  null,
  2,
);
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
        <h1>Plug in your agent</h1>
        <div className="actions">
          <a className="cta" href="/lab">
            Open Forensic Lab →
          </a>
          <a className="run" href="/studio">
            Open Agent Studio →
          </a>
        </div>
      </div>
      <p className="page-lead">
        Connect <strong>Claude Code</strong>, <strong>Codex</strong>,{" "}
        <strong>Google Antigravity</strong>, <strong>Gemini CLI</strong>,{" "}
        <strong>T3 Code</strong>, or <strong>OpenCode</strong> to PubBug’s
        remote MCP server in 10 seconds
        — no repo clone, no API key. Every agent gets fast forensic tools plus a
        mandatory <strong>anti-false-flag preflight gate</strong> so it tests
        benign explanations before surfacing a lead.
      </p>

      <section className="card">
        <h2>1. Zero-install Remote MCP (works with every agent)</h2>
        <p>
          Endpoint: <code>https://pubbug.org/api/mcp</code> (Streamable HTTP
          JSON-RPC 2.0, 11 read-only forensic &amp; preflight tools).
        </p>

        <h3>Claude Code</h3>
        <pre>{claudeMcp}</pre>
        <div className="actions" style={{ marginBottom: 14 }}>
          <Copy label="Copy Claude Code command" value={claudeMcp} />
        </div>

        <h3>Codex CLI</h3>
        <pre>{codexMcp}</pre>
        <div className="actions" style={{ marginBottom: 14 }}>
          <Copy label="Copy Codex command" value={codexMcp} />
        </div>

        <h3>Google Antigravity</h3>
        <pre>{antigravityMcp}</pre>
        <div className="actions" style={{ marginBottom: 10 }}>
          <Copy label="Copy Antigravity CLI command" value={antigravityMcp} />
        </div>
        <p>
          Or add to <code>~/.gemini/config/mcp_config.json</code> (shared by the
          Antigravity App, IDE, and CLI):
        </p>
        <pre>{antigravityMcpConfig}</pre>
        <div className="actions" style={{ marginBottom: 14 }}>
          <Copy
            label="Copy Antigravity mcp_config.json snippet"
            value={antigravityMcpConfig}
          />
        </div>

        <h3>Gemini CLI</h3>
        <pre>{geminiMcp}</pre>
        <div className="actions" style={{ marginBottom: 14 }}>
          <Copy label="Copy Gemini CLI command" value={geminiMcp} />
        </div>

        <h3>T3 Code</h3>
        <p>
          Add a remote HTTP MCP server named <code>pubbug</code> pointing to{" "}
          <code>https://pubbug.org/api/mcp</code>.
        </p>
        <div className="actions" style={{ marginBottom: 14 }}>
          <Copy label="Copy MCP URL" value="https://pubbug.org/api/mcp" />
        </div>

        <h3>OpenCode</h3>
        <pre>{opencodeConfig}</pre>
        <div className="actions">
          <Copy label="Copy opencode.json snippet" value={opencodeConfig} />
        </div>
      </section>

      <section className="card">
        <h2>2. Install the anti-false-flag agent skill</h2>
        <p>
          Drop <a href="/skill.md">pubbug.org/skill.md</a> into Claude Code,
          Codex, Gemini CLI, and Google Antigravity so your agent always pulls
          from the queue or Google
          Drive, runs independent checks, tests competing benign explanations,
          and passes <code>preflight_anti_fp</code> before showing you a draft.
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
        <h2>3. Local stdio MCP for private Google Drive folders</h2>
        <p>
          Want your agent to sweep a synced local Google Drive folder of PDFs,{" "}
          <code>.xlsx</code> source data, and Python repos without uploading
          unpublished files? Run the local stdio server from a{" "}
          <a href={repo}>PubBug checkout</a> (Node 22+, after{" "}
          <code>corepack pnpm install</code>). It exposes all 11
          remote tools plus 3 zero-upload disk tools:{" "}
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
            rounding, and blocks spectra claims with low second-difference noise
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
