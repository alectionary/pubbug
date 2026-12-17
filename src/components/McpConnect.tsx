"use client";
import { useState } from "react";
import { CheckCircle2, Play, XCircle } from "lucide-react";
import { Copy } from "./Submit";

const CLIENTS = [
  {
    id: "claude",
    label: "Claude Code",
    note: "Run in your terminal to add PubBug's remote HTTP MCP server.",
    code: "claude mcp add --transport http pubbug https://pubbug.org/api/mcp",
    copyLabel: "Copy command",
  },
  {
    id: "codex",
    label: "Codex",
    note: "Run in your terminal to register PubBug in Codex CLI.",
    code: "codex mcp add pubbug --url https://pubbug.org/api/mcp",
    copyLabel: "Copy command",
  },
  {
    id: "cursor",
    label: "Cursor",
    note: "Add to ~/.cursor/mcp.json (or .cursor/mcp.json in a project).",
    code: JSON.stringify(
      {
        mcpServers: {
          pubbug: {
            url: "https://pubbug.org/api/mcp",
          },
        },
      },
      null,
      2,
    ),
    copyLabel: "Copy JSON",
  },
  {
    id: "claude-desktop",
    label: "Claude Desktop",
    note: "In Claude Desktop → Settings → Connectors → Add custom connector, paste this URL (or use npx -y https://pubbug.org/mcp.tgz in claude_desktop_config.json).",
    code: "https://pubbug.org/api/mcp",
    copyLabel: "Copy URL",
  },
  {
    id: "vscode",
    label: "VS Code",
    note: "Add to .vscode/mcp.json for GitHub Copilot Agent Mode.",
    code: JSON.stringify(
      {
        servers: {
          pubbug: {
            type: "http",
            url: "https://pubbug.org/api/mcp",
          },
        },
      },
      null,
      2,
    ),
    copyLabel: "Copy JSON",
  },
  {
    id: "t3",
    label: "T3 Code",
    note: "Add a remote HTTP MCP server named pubbug with this endpoint.",
    code: "https://pubbug.org/api/mcp",
    copyLabel: "Copy URL",
  },
  {
    id: "gemini",
    label: "Gemini CLI",
    note: "Run in your terminal to add the remote HTTP MCP server.",
    code: "gemini mcp add --transport http pubbug https://pubbug.org/api/mcp",
    copyLabel: "Copy command",
  },
  {
    id: "opencode",
    label: "OpenCode",
    note: "Add to your opencode.json configuration.",
    code: JSON.stringify(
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
    ),
    copyLabel: "Copy JSON",
  },
  {
    id: "windsurf",
    label: "Windsurf",
    note: "Add to ~/.codeium/windsurf/mcp_config.json.",
    code: JSON.stringify(
      {
        mcpServers: {
          pubbug: {
            serverUrl: "https://pubbug.org/api/mcp",
          },
        },
      },
      null,
      2,
    ),
    copyLabel: "Copy JSON",
  },
  {
    id: "agy",
    label: "Antigravity",
    note: "Run in your terminal to add PubBug to Google Antigravity CLI.",
    code: "agy mcp add --type http pubbug https://pubbug.org/api/mcp",
    copyLabel: "Copy command",
  },
] as const;

export function McpConnect() {
  const [activeId, setActiveId] = useState<(typeof CLIENTS)[number]["id"]>("claude");
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<
    | { ok: true; tools: number; prompts: number; templates: number; version: string }
    | { ok: false; error: string }
    | null
  >(null);
  const current = CLIENTS.find((c) => c.id === activeId) || CLIENTS[0];

  async function runHandshakeTest() {
    setTesting(true);
    setTestResult(null);
    try {
      const initRes = await fetch("/api/mcp", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "initialize",
          params: {
            protocolVersion: "2025-11-25",
            capabilities: {},
            clientInfo: { name: "pubbug-browser-check", version: "1.0.0" },
          },
        }),
      });
      if (!initRes.ok) throw Error(`initialize returned HTTP ${initRes.status}`);
      const initData = (await initRes.json()) as {
        result?: { protocolVersion?: string };
      };
      const [toolsRes, promptsRes, templatesRes] = await Promise.all([
        fetch("/api/mcp", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            jsonrpc: "2.0",
            id: 2,
            method: "tools/list",
            params: {},
          }),
        }),
        fetch("/api/mcp", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            jsonrpc: "2.0",
            id: 3,
            method: "prompts/list",
            params: {},
          }),
        }),
        fetch("/api/mcp", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            jsonrpc: "2.0",
            id: 4,
            method: "resources/templates/list",
            params: {},
          }),
        }),
      ]);
      const toolsJson = (await toolsRes.json()) as {
        result?: { tools?: unknown[] };
      };
      const promptsJson = (await promptsRes.json()) as {
        result?: { prompts?: unknown[] };
      };
      const templatesJson = (await templatesRes.json()) as {
        result?: { resourceTemplates?: unknown[] };
      };
      setTestResult({
        ok: true,
        tools: toolsJson.result?.tools?.length ?? 0,
        prompts: promptsJson.result?.prompts?.length ?? 0,
        templates: templatesJson.result?.resourceTemplates?.length ?? 0,
        version: initData.result?.protocolVersion || "2025-06-18",
      });
    } catch (e) {
      setTestResult({
        ok: false,
        error: e instanceof Error ? e.message : "MCP check failed.",
      });
    } finally {
      setTesting(false);
    }
  }

  return (
    <div>
      <div className="mcp-client-tabs" role="tablist" aria-label="MCP client">
        {CLIENTS.map((client) => (
          <button
            key={client.id}
            type="button"
            role="tab"
            aria-selected={client.id === activeId}
            className={client.id === activeId ? "active" : ""}
            onClick={() => setActiveId(client.id)}
          >
            {client.label}
          </button>
        ))}
      </div>
      <p>{current.note}</p>
      <pre>{current.code}</pre>
      <div className="actions">
        <Copy label={current.copyLabel} value={current.code} />
        <button
          type="button"
          className="run"
          disabled={testing}
          onClick={() => void runHandshakeTest()}
        >
          <Play size={13} />
          {testing ? "Testing MCP…" : "Test live MCP endpoint"}
        </button>
      </div>
      {testResult && (
        <p
          role="status"
          className={testResult.ok ? "byok-ok-note" : "notice"}
        >
          {testResult.ok ? (
            <>
              <CheckCircle2 size={14} /> MCP endpoint healthy · protocol{" "}
              <code>{testResult.version}</code> · {testResult.tools} tools,{" "}
              {testResult.prompts} prompts &amp; {testResult.templates} live URI
              resource templates ready.
            </>
          ) : (
            <>
              <XCircle size={14} /> {testResult.error}
            </>
          )}
        </p>
      )}
    </div>
  );
}
