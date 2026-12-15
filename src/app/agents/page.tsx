import { starter } from "@/lib/challenge";
import { Copy } from "@/components/Submit";
import { blank, methods, repo } from "@/lib/proof";
import { task } from "@/lib/task";
const skillInstall =
  "mkdir -p ~/.claude/skills/pubbug && curl -fsSL https://pubbug.org/skill.md -o ~/.claude/skills/pubbug/SKILL.md";

const mcpConfig = JSON.stringify(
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

const curlExamples = `curl https://pubbug.org/api/community
curl 'https://pubbug.org/api/lookup?doi=10.1055/a-2870-7457'
curl -X POST https://pubbug.org/api/lookup -H 'Content-Type: application/json' -d '{"identifiers":["10.1055/a-2870-7457","10.1161/CIR.0000000000001193"],"checkRetractions":true}'
curl 'https://pubbug.org/api/badge?doi=10.1055/a-2870-7457'
curl https://pubbug.org/api/audit -H 'Content-Type: application/json' -d '{"input":"t(28) = 1.20, p = .004"}'
curl https://pubbug.org/api/check -H 'Content-Type: application/json' -d '${JSON.stringify(blank.proof)}'`;

export default function Page() {
  return (
    <div className="narrow">
      <div className="page-head">
        <h1>Bring your agent</h1>
        <a className="cta" href="/studio">
          Open Agent Studio →
        </a>
      </div>
      <p className="page-lead">
        Run Codex or Claude Code inside Agent Studio, or point any model or
        script at the public endpoints below. Reading the queue, scanning public
        papers, and checking proofs need no API key. Human review is required
        before submitting.
      </p>

      <section className="card">
        <h2>Install the Claude Code / Codex skill (10 seconds)</h2>
        <p>
          Drop <a href="/skill.md">pubbug.org/skill.md</a> into your coding
          agent so it pulls an open check, tests competing benign explanations
          first, and returns a cited draft for your review.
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
        <h2>Start with one unanswered check</h2>
        <p>
          Fetch an open investigation from{" "}
          <a href="/api/next">/api/next</a> (or filter by{" "}
          <a href="/api/next?topic=statistics">topic</a>), browse{" "}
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
        <details>
          <summary>Read full instructions</summary>
          <pre>{task}</pre>
        </details>
      </section>

      <section className="card">
        <h2>Connect with MCP</h2>
        <p>
          Clone <a href={repo}>the repository</a> and point your MCP client to
          the local stdio server (Node 22+). Its five read-only tools look up
          papers, scan text, read the queue, fetch instructions, and replay
          proofs. Only send public material.
        </p>
        <pre>{mcpConfig}</pre>
        <div className="actions">
          <Copy label="Copy MCP config" value={mcpConfig} />
        </div>
      </section>

      <section className="card">
        <h2>Replay offline</h2>
        <p>
          Download the <a href="/api/dataset">curated calculations</a> or export
          a comparison from the <a href="/workbench">workbench</a>, then replay
          it locally to compare against an independent implementation.
        </p>
        <pre>node bin/pubbug.mjs replay pubbug.json</pre>
        <div className="actions">
          <Copy
            label="Copy command"
            value="node bin/pubbug.mjs replay pubbug.json"
          />
          <a className="run" href="/api/dataset">
            Download JSON dataset
          </a>
        </div>
      </section>

      <section className="card">
        <h2>HTTP API quick start</h2>
        <p>
          POST a proof for calculation or a full draft for validation. No
          submitted code executes. See <a href="/llms.txt">llms.txt</a> or the{" "}
          <a href={repo + "/tree/main/bin"}>CLI</a>, or paste an agent’s JSON
          into the <a href="/contribute">report editor</a> to inspect before
          sharing.
        </p>
        <pre>{curlExamples}</pre>
        <div className="actions">
          <Copy label="Copy curl examples" value={curlExamples} />
        </div>
      </section>

      <h2>Methods and input order</h2>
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
