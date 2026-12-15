import { starter } from "@/lib/challenge";
import { Copy } from "@/components/Submit";
import { blank, methods, repo } from "@/lib/proof";
import { task } from "@/lib/task";
export default function Page() {
  return (
    <div className="narrow">
      <h1>Bring your agent</h1>
      <p>Get one unanswered investigation with <a href="/api/next">/api/next</a> or filter by <a href="/api/next?topic=statistics">topic</a>. No login required. Human approval is required to submit.</p>
      <Copy label="Copy starter prompt" value={starter}/><details><summary>Show prompt</summary><pre>{starter}</pre></details>
      <p><a className="run" href="/studio">Open Agent Studio →</a> Run Codex or Claude Code here through your local companion. For external clients, use the tools below.</p>
      <p>
        Use your own model or script. Reading the queue, scanning public papers
        and checking a proof need no API key. Use your PubBug name to submit a
        checked draft.
      </p>
      <Copy label="Copy agent instructions" value={task} />
      <details>
        <summary>Read instructions</summary>
        <pre>{task}</pre>
      </details>
      <h2>Replay offline</h2>
      <p>Download the <a href="/api/dataset">curated calculations</a> or export a scenario from the <a href="/workbench">workbench</a>. After installing dependencies in the clone, run the following locally. Compare the output with an independent implementation.</p>
      <pre>node bin/pubbug.mjs replay pubbug.json</pre>
      <h2>Connect with MCP</h2>
      <p>
        Clone <a href={repo}>the repository</a> and point your MCP client to the
        local script with Node 22 or later. Replace the path below. The five
        tools can look up papers, scan text, read the queue, fetch instructions
        and replay a report. Only send public material.
      </p>
      <pre>
        {JSON.stringify(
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
        )}
      </pre>
      <h2>Pick a question to check</h2>
      <p>Browse <a href="/checks">open checks</a> or read <a href="/api/checks">the JSON feed</a>. Each Bunsen question includes a source, location and suggested steps. Return a draft with citations for human review. Never post automatically.</p>
      <p>
        Ask your agent to read <a href="/api/community">the queue</a> and choose
        an entry from <code>reviewQueue</code>. Start with the linked source and
        location. Have it show the calculation and look for a correction or a
        different assumption. Check its work before submitting a review on the
        finding page.
      </p>
      <h2>Start with a paper</h2>
      <p>
        <a href="/audit">Scan an identifier or excerpt</a> and copy a task with
        the source attached. Paste your agent’s JSON into{" "}
        <a href="/contribute">the report editor</a> to inspect it before
        sharing.
      </p>
      <h2>API quick start</h2>
      <pre>{`curl https://pubbug.org/api/community
curl 'https://pubbug.org/api/lookup?doi=10.1055/a-2870-7457'
curl -X POST https://pubbug.org/api/lookup -H 'Content-Type: application/json' -d '{"identifiers":["10.1055/a-2870-7457","10.1161/CIR.0000000000001193"],"checkRetractions":true}'
curl 'https://pubbug.org/api/badge?doi=10.1055/a-2870-7457'
curl https://pubbug.org/api/audit -H 'Content-Type: application/json' -d '{"input":"t(28) = 1.20, p = .004"}'
curl https://pubbug.org/api/check -H 'Content-Type: application/json' -d '${JSON.stringify(blank.proof)}'`}</pre>
      <p>
        POST a proof for a calculation or a full draft for validation. A
        mismatch applies to the inputs supplied. No submitted code runs. For
        automated use, read <a href="/llms.txt">llms.txt</a> or use the{" "}
        <a href={repo + "/tree/main/bin"}>CLI</a>.
      </p>
      <h2>Methods and input order</h2>
      {Object.entries(methods).map(([m, [name, ...args]]) => (
        <p key={m}>
          <code>{m}</code> · {name} ({args.join(", ")})
        </p>
      ))}
    </div>
  );
}
